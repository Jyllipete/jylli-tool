// Preview build only: --selftest.
#if PREVIEW
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;

namespace JylliSetup
{
    static partial class Tests
    {
        static int passed, failed;

        static void Check(bool ok, string what)
        {
            if (ok) passed++;
            else { failed++; Console.WriteLine("FAIL  " + what); }
        }

        static void Same<T>(T expected, T actual, string what)
        {
            Check(EqualityComparer<T>.Default.Equals(expected, actual), what + ": expected <" + expected + ">, got <" + actual + ">");
        }

        public static int Run()
        {
            VersionTests();
            NoteTests();
            JournalTests();
            PathTests();
            UninstallerTests();
            ProgressTests();
            FailureTests();
            ColourTests();
            StringTests();
            ThisPc();
            UiTests();
            Console.WriteLine(passed + " passed, " + failed + " failed");
            return failed == 0 ? 0 : 1;
        }

        static void VersionTests()
        {
            Func<string, Mode> m = v => Versions.Decide(new ExistingInstall { Version = v }, "1.6.2");
            Same(Mode.Install, Versions.Decide(null, "1.6.2"), "nothing installed");
            Same(Mode.Update, m("1.6.1"), "older");
            Same(Mode.Update, m("1.5.10"), "older minor");
            Same(Mode.Repair, m("1.6.2"), "same");
            Same(Mode.Repair, m("1.6.2.0"), "same with fourth part");
            Same(Mode.Downgrade, m("1.6.3"), "newer");
            Same(Mode.Downgrade, m("1.10.0"), "newer minor, not string order");
            Same(Mode.Repair, m(""), "no version");
            Same(Mode.Repair, m("banana"), "unreadable version");
            Same(Mode.Update, m("v1.6.0-beta.2"), "prefix and suffix");
        }

        static void NoteTests()
        {
            SetupData d = SetupData.Parse("A\tjylli\t#8B7CF6\nV\t2.0.0\tx\nI\ten\tnew\tTab \"A\": does things\nI\tfi\tnew\tVälilehti: tekee\nV\t1.9.0\tx\nI\ten\tfix\tPlain fix\nV\t1.8.0\tx\nI\ten\t\tOld\nV\t1.8.0\tx\nI\ten\t\tOld again\n");
            Same(2, d.NotesBetween("1.8.0", "2.0.0", false).Count, "two releases since 1.8.0");
            Same(1, d.NotesBetween("1.9.0", "2.0.0", false).Count, "one release since 1.9.0");
            Same(0, d.NotesBetween("2.0.0", "2.0.0", false).Count, "nothing new on repair");
            Same(0, d.NotesBetween("2.1.0", "2.0.0", false).Count, "nothing new on downgrade");
            Same(1, d.NotesBetween("?", "2.0.0", false).Count, "unreadable installed version lists the target only");
            Same(3, d.NotesBetween("1.0.0", "2.0.0", false).Count, "a version listed twice counts once");
            Same("Tab \"A\"", d.NotesBetween("1.9.0", "2.0.0", false)[0].Headline, "headline");
            Same("Does things", d.NotesBetween("1.9.0", "2.0.0", false)[0].Detail, "detail");
            Same("Välilehti", d.NotesBetween("1.9.0", "2.0.0", true)[0].Headline, "Finnish");
            Same("Plain fix", d.NotesBetween("1.8.0", "1.9.0", true)[0].Headline, "falls back to English");

            SetupData real = App.LoadData();
            Check(real.Accents.ContainsKey("jylli") && real.Accents.Count >= 8, "accents embedded");
            List<NoteItem> now = real.NotesBetween("1.6.1", BuildInfo.Version, false);
            Check(now.Count > 0, "this build has release notes (WHATS_NEW in main.js has " + BuildInfo.Version + ")");
            Same(now.Count, real.NotesBetween("1.6.1", BuildInfo.Version, true).Count, "both languages list the same number of changes");
            Check(now.All(n => n.Kind.Length > 0 && n.Headline.Length > 0), "every current item has a kind");
        }

        static string Entry(string id, string tweak, string action, string via = "manual", string kinds = "reg", string control = null)
        {
            string changes = string.Join(",", kinds.Split(new char[] { ',' }, StringSplitOptions.RemoveEmptyEntries).Select(k => "{\"kind\":\"" + k + "\"}"));
            return "{\"v\":1,\"id\":\"" + id + "\",\"tweakId\":" + (tweak == null ? "null" : "\"" + tweak + "\"") + ",\"control\":" + (control == null ? "null" : "\"" + control + "\"")
                + ",\"action\":\"" + action + "\",\"via\":\"" + via + "\",\"changes\":[" + changes + "],\"result\":\"ok\"}";
        }

        static int Open(params string[] lines) { return AppData.CountOpenChanges(lines); }

        static void JournalTests()
        {
            string mark = "{\"type\":\"mark\",\"id\":\"1\",\"undoneBy\":\"u\"}";
            Same(0, Open(), "empty journal");
            Same(1, Open(Entry("1", "a", "apply")), "applied");
            Same(1, Open(Entry("1", "a", "apply"), Entry("2", "a", "apply")), "one tweak counts once");
            Same(2, Open(Entry("1", "a", "apply"), Entry("2", "b", "apply")), "two tweaks");
            Same(0, Open(Entry("1", "a", "apply"), mark, Entry("2", "a", "restore", "undo", "")), "undone");
            Same(0, Open(Entry("1", "a", "apply"), Entry("2", "a", "restore")), "restored by hand");
            Same(1, Open(Entry("0", "a", "apply"), Entry("1", "a", "restore"), mark, Entry("3", "a", "apply", "undo", "")), "restore undone");
            Same(0, Open(Entry("1", "clean", "apply", "manual", "unresolved")), "nothing recorded");
            Same(1, Open(Entry("1", "a", "apply", "manual", "unresolved,reg")), "partly recorded");
            Same(1, Open(Entry("1", null, "apply", "auto-opti", "reg", "auto-opti:startup")), "app control");
            Same(1, Open("not json", Entry("1", "a", "apply"), "{\"id\":\"torn"), "damaged lines are skipped");
        }

        static void PathTests()
        {
            Same(PathProblem.Empty, Engine.CheckPath("  "), "empty");
            Same(PathProblem.NotAbsolute, Engine.CheckPath("Apps\\Jylli Tool"), "relative");
            Same(PathProblem.NotAbsolute, Engine.CheckPath("C:Jylli"), "drive relative");
            Same(PathProblem.Network, Engine.CheckPath(@"\\server\share\Jylli Tool"), "network");
            Same(PathProblem.BadCharacters, Engine.CheckPath(@"C:\a<b"), "bad character");
            Same(PathProblem.BadCharacters, Engine.CheckPath(@"C:\a:b"), "second colon");
            Same(PathProblem.BadCharacters, Engine.CheckPath(@"C:\folder. \x"), "trailing dot");
            Same(PathProblem.TooLong, Engine.CheckPath(@"C:\" + new string('a', 200)), "too long");
            Same(PathProblem.DriveRoot, Engine.CheckPath(@"C:\"), "drive root");
            Same(PathProblem.SystemFolder, Engine.CheckPath(Environment.GetFolderPath(Environment.SpecialFolder.Windows) + @"\Jylli Tool"), "Windows folder");
            Same(PathProblem.SystemFolder, Engine.CheckPath(Path.Combine(Path.GetTempPath(), "Jylli Tool")), "temp folder");
            string free = Enumerable.Range('D', 23).Select(i => (char)i + @":\").FirstOrDefault(r => !Directory.Exists(r));
            if (free != null) Same(PathProblem.NoDrive, Engine.CheckPath(free + "Jylli Tool"), "missing drive");
            string good = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Jylli Tool");
            Same(PathProblem.None, Engine.CheckPath(good), "default folder");
            Same(PathProblem.NotWritable, Engine.CheckPath(System.Reflection.Assembly.GetExecutingAssembly().Location + @"\x"), "below a file");

            Same(@"D:\Games\Jylli Tool", Engine.NormalizeInstallDir(@"D:\Games\"), "own folder added");
            Same(@"D:\Games\Jylli Tool", Engine.NormalizeInstallDir("D:/Games/Jylli Tool/"), "own folder kept");
            Same(@"D:\jylli tool", Engine.NormalizeInstallDir(@"D:\jylli tool"), "case");
            Same(@"D:\My Jylli Tool\Jylli Tool", Engine.NormalizeInstallDir(@"D:\My Jylli Tool"), "a longer name is not ours");
            Same(@"C:\Jylli Tool", Engine.NormalizeInstallDir(@"C:\"), "drive root gets a folder");
            Same("", Engine.NormalizeInstallDir("  "), "empty stays empty");

            SpaceCheck c = Engine.CheckSpace(good, 0, 400L << 20, 120L << 20);
            Check(c.Known && c.Needed > (400L << 20) && c.Total >= c.Free, "space check reads the drive");
            Check(!Engine.CheckSpace(good, 0, 1L << 60, 0).Ok, "an impossible size does not fit");

            string[] data = Engine.DataDirs(@"C:\R", @"C:\L");
            Same(@"C:\R\jylli-tool", data[0], "settings folder is the app's userData");
            Same(@"C:\L\jylli-tool-updater", data[1], "updater cache");
        }

        static void UninstallerTests()
        {
            string dir = @"C:\Users\A B\AppData\Local\Programs\Jylli Tool";
            UninstallArgs a = UninstallArgs.Parse("/CurrentUser");
            Check(a.From == null && !a.Silent && a.AllUsers == false, "Settings > Apps, current user");
            Same<bool?>(true, UninstallArgs.Parse("/all").AllUsers, "Settings > Apps, all users");
            Same<bool?>(true, UninstallArgs.Parse("/allusers").AllUsers, "allusers");
            a = UninstallArgs.Parse("--from=\"" + dir + "\" /currentuser");
            Same(dir, a.From, "relocated copy keeps the folder when a mode follows");
            Same<bool?>(false, a.AllUsers, "relocated mode");
            Same(dir, UninstallArgs.Parse("--from=\"" + dir + "\"").From, "relocated without mode");
            Same(@"C:\X", UninstallArgs.Parse(@"--from=C:\X\ /allusers").From, "unquoted");
            a = UninstallArgs.Parse(@"/S /KEEP_APP_DATA --updated _?=C:\Program Files\All Users\Jylli Tool");
            Check(a.Silent && a.AllUsers == null, "updater call");
            Check(!UninstallArgs.Parse("").Silent, "no arguments");

            string cmd = Engine.CleanupCommand(new string[] { dir, @"C:\T\JylliUn-abc" });
            Check(cmd.Contains("rmdir /s /q \"" + dir + "\"") && cmd.Contains("rmdir /s /q \"C:\\T\\JylliUn-abc\""), "our folders are removed whole");
            cmd = Engine.CleanupCommand(new string[] { @"D:\Games" });
            Check(cmd.Contains("rmdir /q \"D:\\Games\"") && !cmd.Contains("/s"), "a shared folder is only removed when empty");

            string csv = "\"\\JylliTool\\Scheduler\\JT_routine_a1b2c3\",\"2.12.2026 3.00.00\",\"Ready\"\r\n"
                + "\"\\JylliTool\\Scheduler\\JT_routine_a1b2c3\",\"9.12.2026 3.00.00\",\"Ready\"\r\n"
                + "\"\\JT_ClearTemp\",\"N/A\",\"Ready\"\r\n"
                + "\"\\JylliTool\\JylliDelay_x\",\"N/A\",\"Ready\"\r\n"
                + "\"\\Microsoft\\Windows\\JT_NotOurs\",\"N/A\",\"Ready\"\r\n"
                + "\"\\JT_bad\\\" & calc\",\"N/A\",\"Ready\"\r\nINFO: nothing\r\n";
            Same("\\JylliTool\\Scheduler\\JT_routine_a1b2c3|\\JT_ClearTemp", string.Join("|", Engine.ScheduledTasks(csv).ToArray()), "only the Scheduler's own tasks are removed");
            Check(Engine.RoutineRecords().EndsWith(@"JylliTool\Scheduler"), "only the Scheduler's records folder");
        }

        static void ProgressTests()
        {
            long size = 400L << 20;
            ProgressModel m = new ProgressModel(0, size);
            Check(!m.Replacing && m.Step == Step.Extract, "fresh install starts extracting");
            m.Sample(0, size / 2);
            Check(m.Step == Step.Extract && m.Done == size / 2 && m.Overall > 0.3, "extracting");
            m.Sample(size / 4, size);
            Check(m.Step == Step.Copy && m.Done == size / 4, "copying");
            m.Sample(size, size);
            Check(Math.Abs(m.Overall - 0.97) < 0.001, "copied");

            m = new ProgressModel(size, size);
            Check(m.Replacing && m.Step == Step.Remove, "update starts removing");
            double last = 0;
            long[][] run = { new long[] { size, 0 }, new long[] { size / 2, 0 }, new long[] { size / 20, 0 }, new long[] { 0, 0 }, new long[] { 0, size / 8 },
                             new long[] { 0, size }, new long[] { size / 3, size }, new long[] { size / 3, 0 }, new long[] { size, 0 } };
            List<Step> seen = new List<Step>();
            bool rising = true;
            foreach (long[] s in run)
            {
                m.Sample(s[0], s[1]);
                rising &= m.Overall >= last;
                last = m.Overall;
                if (seen.Count == 0 || seen[seen.Count - 1] != m.Step) seen.Add(m.Step);
            }
            Check(rising, "never goes backwards");
            Same("Remove,Extract,Copy", string.Join(",", seen), "update steps in order");
            Check(last > 0.96 && last <= 0.97, "update ends full");

            m = new ProgressModel(size, size);
            m.Sample(size, size / 4);
            Check(m.Step == Step.Extract, "files left in place do not count as copied");
            m = new ProgressModel(size, size);
            m.Sample(0, 0);
            m.Sample(size / 2, 0);
            Check(m.Step == Step.Copy, "copying is seen even when extraction was not");
        }

        static void FailureTests()
        {
            Same(FailureKind.InUse, Failures.Classify(2, Step.Remove, null), "NSIS 2");
            Same(FailureKind.Cancelled, Failures.Classify(1, Step.Copy, null), "NSIS 1");
            Same(FailureKind.Missing, Failures.Classify(-2, Step.Close, null), "missing");
            Same(FailureKind.Verify, Failures.Classify(-3, Step.Finish, null), "verify");
            Same(FailureKind.Space, Failures.Classify(-4, Step.Close, null), "space");
            Same(FailureKind.Space, Failures.Classify(-1, Step.Unpack, new IOException("full", unchecked((int)0x80070070))), "disk full while unpacking");
            Same(FailureKind.Blocked, Failures.Classify(-1, Step.Extract, new System.ComponentModel.Win32Exception(225)), "antivirus");
            Same(FailureKind.Unpack, Failures.Classify(-1, Step.Unpack, new InvalidOperationException()), "payload");
            Same(FailureKind.Unknown, Failures.Classify(77, Step.Copy, null), "other code");
        }

        static void ColourTests()
        {
            SetupData d = App.LoadData();
            foreach (KeyValuePair<string, string> a in d.Accents)
            {
                double button = Palette.Contrast(a.Value, Palette.OnAccent(a.Value));
                Check(button >= 4.5, a.Key + " button text " + button.ToString("0.00"));
                string text = Palette.AccentText(a.Value);
                double link = Palette.Contrast(text, Palette.Raised);
                double chip = Palette.Contrast(text, Palette.Mix(Palette.Raised, a.Value, 0.15));
                Check(link >= 4.5 && chip >= 4.5, a.Key + " accent text " + link.ToString("0.00") + " / " + chip.ToString("0.00"));
            }
            foreach (string t in new string[] { "#EDEDEF", "#B4B4BC", "#8B8B96", "#F2555A", "#F5A524", "#3DD68C" })
                Check(Palette.Contrast(t, Palette.Card) >= 4.5, t + " on a card");
        }

        static void StringTests()
        {
            Func<string, string> holes = s => string.Join(",", Regex.Matches(s, @"\{\d").Cast<Match>().Select(x => x.Value).Distinct().OrderBy(x => x));
            foreach (KeyValuePair<string, string[]> k in Strings.All)
            {
                Check(k.Value[0].Length > 0 && k.Value[1].Length > 0, k.Key + " has both languages");
                Same(holes(k.Value[0]), holes(k.Value[1]), k.Key + " placeholders");
            }
            List<string> need = new List<string>();
            foreach (FailureKind f in Enum.GetValues(typeof(FailureKind))) if (f != FailureKind.None) { need.Add("e_" + f); need.Add("e_" + f + "_t"); }
            foreach (PathProblem p in Enum.GetValues(typeof(PathProblem))) if (p != PathProblem.None) need.Add("path_" + p);
            foreach (Mode m in Enum.GetValues(typeof(Mode))) { need.Add("done_" + m); need.Add("p_" + m); }
            foreach (Step s in Enum.GetValues(typeof(Step))) need.Add("step_" + s);
            need.Add("step_RemoveUn");
            need.Add("step_FinishUn");
            foreach (string n in need) Check(Strings.All.ContainsKey(n), "text for " + n);
        }

        // Read-only look at this machine, so the real readers are exercised and their results can be eyeballed.
        static void ThisPc()
        {
            RealSystem sys = new RealSystem();
            Facts f = sys.ReadFacts(false, null);
            Console.WriteLine("this PC: " + f.WindowsName + "; installed: " + (f.Existing == null ? "nothing" : f.Existing.Version + " in " + f.Existing.Location)
                + "; size " + f.InstalledBytes + "; language " + f.Language + "; theme " + f.Theme + "; app running " + sys.IsAppRunning());
            if (f.Existing != null)
            {
                Facts u = sys.ReadFacts(true, f.Existing.Location);
                Console.WriteLine("uninstall view: data " + u.DataBytes + " bytes, open changes " + u.OpenChanges);
            }
            Check(f.DataDir.EndsWith("jylli-tool"), "data folder name");
            byte[] one = new byte[48], two = new byte[50];
            one[44] = 10; two[46] = 5; two[48] = 7;
            byte[] both = SetupWindow.Mix(one, two, 46);
            Check(both.Length == 48 && both[44] == 15 && both[46] == 7 && BitConverter.ToInt32(both, 40) == 4, "sounds are laid over each other");
        }
    }
}
#endif
