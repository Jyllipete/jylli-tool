// The real machine behind the window: reads the facts, and runs the silent NSIS installer and uninstaller.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;

namespace JylliSetup
{
    class RealSystem : ISystem
    {
        const int SampleMs = 300;
        long payloadBytes;

        public string LogPath { get { return Log.FilePath; } }

        public Facts ReadFacts(bool uninstall, string installDir)
        {
            Facts f = new Facts();
            ExistingInstall found = Engine.FindExisting();
            if (uninstall)
            {
                // The folder this uninstaller was started from is the one it removes.
                ExistingInstall e = new ExistingInstall();
                e.Location = (installDir ?? "").TrimEnd('\\');
                bool same = found != null && string.Equals(found.Location, e.Location, StringComparison.OrdinalIgnoreCase);
                e.Version = same ? found.Version : BuildInfo.Version;
                e.AllUsers = same && found.AllUsers;
                f.Existing = e;
            }
            f.DefaultDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Engine.AppName);
            // A copy in the default folder with no registry entry is still a copy: treat it as installed, not as an empty folder.
            if (!uninstall) f.Existing = found ?? Engine.FindInFolder(f.DefaultDir);
            string[] data = Engine.DataDirs();
            f.DataDir = data[0];
            AppData.ReadPrefs(Path.Combine(data[0], "jt_settings.json"), out f.Language, out f.Theme);
            f.WindowsName = Engine.WindowsName();
            payloadBytes = uninstall ? 0 : Engine.PayloadLength();
            f.PayloadBytes = payloadBytes;

            if (f.Existing != null)
            {
                f.InstalledBytes = Engine.DirSize(f.Existing.Location);
                f.HasUninstaller = File.Exists(Path.Combine(f.Existing.Location, Engine.CustomUninstaller));
            }
            if (uninstall)
            {
                foreach (string d in data) f.DataBytes += Engine.DirSize(d);
                string journal = Path.Combine(data[0], "jt_journal.jsonl");
                try { if (File.Exists(journal)) f.OpenChanges = AppData.CountOpenChanges(File.ReadAllLines(journal)); }
                catch (Exception ex) { Log.Write("journal unreadable: " + ex.Message); }
            }
            Log.Write(string.Format("--- {0} v{1} on {2}; installed: {3}", uninstall ? "uninstaller" : "installer", BuildInfo.Version, f.WindowsName,
                f.Existing == null ? "nothing" : f.Existing.Version + " in " + f.Existing.Location + (f.Existing.AllUsers ? " (all users)" : "")));
            return f;
        }

        public bool IsAppRunning() { return Engine.IsAppRunning(); }
        public PathProblem CheckPath(string dir) { return Engine.CheckPath(dir); }
        public SpaceCheck CheckSpace(string dir, long alreadyThere) { return Engine.CheckSpace(dir, alreadyThere, BuildInfo.UnpackedSize, payloadBytes); }
        public bool Launch(string dir) { return Engine.Launch(dir); }

        // Electron shows its window only once the first page is drawn, so a window here means the app can be seen.
        public bool IsAppShown()
        {
            bool shown = false;
            foreach (Process p in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(Engine.AppExe)))
                using (p) shown |= p.MainWindowHandle != IntPtr.Zero;
            return shown;
        }

        public void OpenFolder(string dir) { Shell("explorer.exe", "\"" + dir + "\""); }
        public void OpenLog() { Shell("notepad.exe", "\"" + Log.FilePath + "\""); }

        static void Shell(string exe, string args)
        {
            try { Process.Start(new ProcessStartInfo(exe, args) { UseShellExecute = true }); }
            catch (Exception e) { Log.Write("open " + exe + ": " + e.Message); }
        }

        public JobResult Run(JobSpec spec, Action<JobProgress> report)
        {
            JobResult r = new JobResult();
            Step at = Step.Close;
            Action<Step, double, long, long> say = delegate(Step step, double overall, long done, long total)
            {
                if (step != at) Log.Write("step " + step);
                at = step;
                JobProgress p = new JobProgress();
                p.Step = step; p.Overall = overall; p.Done = done; p.Total = total;
                report(p);
            };
            try
            {
                if (spec.Mode == Mode.Uninstall) Uninstall(spec, say, r);
                else Install(spec, say, r);
                if (!r.Ok) r.Failure = Failures.Classify(r.Code, at, null);
            }
            catch (Exception e)
            {
                Log.Write("failed at " + at + ": " + e);
                r.Ok = false;
                r.Code = -1;
                r.Failure = Failures.Classify(-1, at, e);
            }
            r.FailedStep = at;
            r.AppPresent = File.Exists(Path.Combine(spec.Dir, Engine.AppExe));
            Log.Write(string.Format("finished: ok={0} code={1} failure={2} step={3} appPresent={4}", r.Ok, r.Code, r.Failure, at, r.AppPresent));
            return r;
        }

        void Install(JobSpec spec, Action<Step, double, long, long> say, JobResult r)
        {
            say(Step.Close, 0.01, 0, 0);
            long before = Engine.DirSize(spec.Dir);
            SpaceCheck space = CheckSpace(spec.Dir, before);
            if (!space.Ok) { Log.Write("not enough space on " + space.Drive + ": " + space.Free + " free, " + space.Needed + " needed"); r.Code = -4; return; }
            Engine.CloseAppIn(spec.Dir);

            say(Step.Unpack, 0.02, 0, payloadBytes);
            string temp = Path.Combine(Path.GetTempPath(), "JylliSetup-" + Guid.NewGuid().ToString("N"));
            try
            {
                string payload = Engine.ExtractPayload(temp, delegate(long done, long total)
                {
                    say(Step.Unpack, 0.02 + 0.10 * done / Math.Max(1, total), done, total);
                });
                string args = "/S " + (spec.AllUsers ? "/allusers" : "/currentuser") + " /D=" + spec.Dir;   // /D must be last and unquoted

                double reached = 0;
                // The old version's uninstaller can fail on a lock that is released a moment later: close everything again and retry once.
                for (int attempt = 0; attempt < 2; attempt++)
                {
                    ProgressModel model = new ProgressModel(Engine.DirSize(spec.Dir), BuildInfo.UnpackedSize);
                    DateTime since = DateTime.UtcNow.AddSeconds(-2);
                    Process p = Engine.Start(payload, args);
                    while (!p.WaitForExit(SampleMs))
                    {
                        model.Sample(Engine.DirSize(spec.Dir), Engine.StagingSize(since));
                        reached = Math.Max(reached, model.Overall);
                        say(model.Step, reached, model.Done, model.Total);
                    }
                    r.Code = p.ExitCode;
                    Log.Write("installer exit code " + r.Code + " (attempt " + (attempt + 1) + ")");
                    if (r.Code == 0 || attempt == 1) break;
                    Engine.CloseAppIn(spec.Dir);
                    System.Threading.Thread.Sleep(2000);
                }
            }
            finally { Engine.DeleteDir(temp); }
            if (r.Code != 0) return;

            say(Step.Finish, 0.98, 0, 0);
            if (!Verify(spec.Dir)) { r.Code = -3; return; }
            if (spec.FreshInstall) Engine.RemoveShortcuts(spec.Desktop, spec.StartMenu);
            r.Bytes = Engine.DirSize(spec.Dir);
            r.Ok = true;
        }

        // Exit code 0 is not proof: the program must be there, and be the version this installer carries.
        static bool Verify(string dir)
        {
            string exe = Path.Combine(dir, Engine.AppExe);
            if (!File.Exists(exe)) { Log.Write("verify: " + exe + " is missing"); return false; }
            Version have, want;
            string product = FileVersionInfo.GetVersionInfo(exe).ProductVersion;
            Log.Write("verify: " + exe + " is version " + product);
            if (!Versions.TryParse(product, out have) || !Versions.TryParse(BuildInfo.Version, out want)) return true;
            return have.Major == want.Major && have.Minor == want.Minor && have.Build == want.Build;
        }

        void Uninstall(JobSpec spec, Action<Step, double, long, long> say, JobResult r)
        {
            say(Step.Close, 0.02, 0, 0);
            string nsis = Path.Combine(spec.Dir, Engine.NsisUninstaller);
            if (!File.Exists(nsis)) { Log.Write("missing " + nsis); r.Code = -2; return; }
            Engine.RestoreLook(spec.Dir);
            Engine.CloseAppIn(spec.Dir);

            long initial = Math.Max(1, Engine.DirSize(spec.Dir));
            say(Step.Remove, 0.05, 0, initial);
            Process p = Engine.Start(nsis, "/S " + (spec.AllUsers ? "/allusers" : "/currentuser") + " _?=" + spec.Dir);
            double reached = 0.05;
            while (!p.WaitForExit(SampleMs))
            {
                long gone = Math.Max(0, initial - Engine.DirSize(spec.Dir));
                reached = Math.Max(reached, 0.05 + 0.85 * gone / initial);
                say(Step.Remove, reached, gone, initial);
            }
            r.Code = p.ExitCode;
            Log.Write("uninstaller exit code " + r.Code);
            if (r.Code != 0) return;

            say(Step.Finish, 0.92, 0, 0);
            Engine.RemoveScheduledTasks();      // only after the program is really gone; an update runs NSIS silently and never comes here
            r.Bytes = initial;
            if (spec.DeleteData)
            {
                Engine.DeleteDir(Engine.RoutineRecords());
                bool all = true;
                foreach (string d in Engine.DataDirs())
                {
                    long size = Engine.DirSize(d);
                    if (Engine.DeleteDir(d)) r.Bytes += size;
                    else all = false;
                }
                r.DataDeleted = all;
            }
            r.Ok = true;
        }
    }
}
