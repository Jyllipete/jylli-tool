#pragma warning disable 162
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows;

namespace JylliSetup
{
    static class App
    {
#if UNINSTALLER
        public const bool IsUninstaller = true;
#else
        public const bool IsUninstaller = false;
#endif
        const string WindowTitle = "Jylli Tool Setup";   // Window Title in ui.xaml
        const string MutexName = @"Local\JylliToolSetup";

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern IntPtr FindWindow(string className, string windowName);
        [DllImport("user32.dll")]
        static extern bool ShowWindow(IntPtr window, int command);
        [DllImport("user32.dll")]
        static extern bool SetForegroundWindow(IntPtr window);

        [STAThread]
        static int Main(string[] args)
        {
            AppDomain.CurrentDomain.UnhandledException += delegate(object s, UnhandledExceptionEventArgs e) { Log.Write("unhandled: " + e.ExceptionObject); };
#if PREVIEW
            return Preview.Run(args);
#else
            string self = Assembly.GetExecutingAssembly().Location;
            string selfDir = Path.GetDirectoryName(self);
            string raw = TailOfCommandLine();

            if (!IsUninstaller)
            {
                RunWindow(false, null, null);
                return 0;
            }

            UninstallArgs a = UninstallArgs.Parse(raw);

            // electron-builder's updater calls the registered uninstaller silently: hand straight to NSIS.
            if (a.Silent) return RunSilent(raw, a.From ?? selfDir);

            // Interactive: run from a temp copy so the install folder can be deleted.
            if (a.From == null)
            {
                string tmp = Path.Combine(Path.GetTempPath(), Engine.TempPrefix + Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(tmp);
                string copy = Path.Combine(tmp, Engine.CustomUninstaller);
                File.Copy(self, copy, true);
                string flag = a.AllUsers == null ? "" : (a.AllUsers.Value ? " /allusers" : " /currentuser");
                ProcessStartInfo psi = new ProcessStartInfo(copy, "--from=\"" + selfDir + "\"" + flag);
                psi.UseShellExecute = true;
                Process.Start(psi);
                return 0;
            }

            RunWindow(true, a.From, a.AllUsers);
            return 0;
#endif
        }

        static int RunSilent(string raw, string installDir)
        {
            int ui = raw.IndexOf("_?=", StringComparison.Ordinal);
            string dir = ui >= 0 ? raw.Substring(ui + 3).Trim().Trim('"') : installDir;
            string nsis = Path.Combine(dir, Engine.NsisUninstaller);
            if (!File.Exists(nsis)) { Log.Write("silent uninstall: missing " + nsis); return 2; }
            if (raw.IndexOf("--updated", StringComparison.OrdinalIgnoreCase) < 0) Engine.RestoreLook(dir);
            // Run a temp copy (like electron-builder does) so the NSIS uninstaller is not running from the folder it removes.
            string tmpDir = Path.Combine(Path.GetTempPath(), Engine.TempPrefix + Guid.NewGuid().ToString("N"));
            try
            {
                Directory.CreateDirectory(tmpDir);
                string copy = Path.Combine(tmpDir, Engine.NsisUninstaller);
                File.Copy(nsis, copy, true);
                using (Process p = Engine.Start(copy, raw))
                {
                    p.WaitForExit();
                    return p.ExitCode;
                }
            }
            finally { Engine.DeleteDir(tmpDir); }
        }

        public static SetupData LoadData()
        {
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("data.txt"))
            using (StreamReader r = new StreamReader(s, Encoding.UTF8))
                return SetupData.Parse(r.ReadToEnd());
        }

        static void RunWindow(bool uninstall, string dir, bool? allUsers)
        {
            string startUninstaller = null, flag = "";
            bool first;
            // The installer and the uninstaller work on the same folder, so one window at a time covers both.
            using (Mutex one = new Mutex(true, MutexName, out first))
            {
                if (!first)
                {
                    IntPtr other = FindWindow(null, WindowTitle);
                    if (other != IntPtr.Zero) { ShowWindow(other, 9); SetForegroundWindow(other); }
                    return;
                }
                try
                {
                    Application app = new Application();
                    app.DispatcherUnhandledException += delegate(object s, System.Windows.Threading.DispatcherUnhandledExceptionEventArgs e)
                    {
                        Log.Write("window error: " + e.Exception);
                        e.Handled = true;       // a drawing or clipboard error must not abandon a running install
                    };
                    RealSystem sys = new RealSystem();
                    Facts facts = sys.ReadFacts(uninstall, dir);
                    if (uninstall && allUsers != null) facts.Existing.AllUsers = allUsers.Value;
                    SetupWindow sw = new SetupWindow(sys, facts, LoadData(), uninstall, SystemParameters.ClientAreaAnimation);
                    sw.FitToScreen(new Size(SystemParameters.WorkArea.Width, SystemParameters.WorkArea.Height));
                    app.Run(sw.Window);

                    if (sw.Removed && dir != null) CleanUp(dir);
                    if (sw.WantUninstall)
                    {
                        startUninstaller = Path.Combine(facts.Existing.Location, Engine.CustomUninstaller);
                        flag = facts.Existing.AllUsers ? "/allusers" : "/currentuser";
                    }
                }
                catch (Exception e)
                {
                    Log.Write("setup could not run: " + e);
                    MessageBox.Show("Jylli Tool Setup couldn't start.\n\n" + e.Message + "\n\nLog: " + Log.FilePath, WindowTitle, MessageBoxButton.OK, MessageBoxImage.Error);
                }
                finally { one.ReleaseMutex(); }
            }
            // Started only after the mutex is gone, or the uninstaller would see this window and quit.
            if (startUninstaller != null)
            {
                try { Process.Start(new ProcessStartInfo(startUninstaller, flag) { UseShellExecute = true }); }
                catch (Exception e) { Log.Write("could not start the uninstaller: " + e.Message); }
            }
        }

        static void CleanUp(string installDir)
        {
            System.Collections.Generic.List<string> dirs = new System.Collections.Generic.List<string>();
            dirs.Add(installDir);
            string self = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
            if (!string.Equals(self, installDir, StringComparison.OrdinalIgnoreCase)) dirs.Add(self);
            Engine.ScheduleCleanup(dirs);
        }

        // Everything after the executable token, preserving spacing (NSIS needs "_?=<path with spaces>" intact).
        static string TailOfCommandLine()
        {
            string c = Environment.CommandLine.TrimStart();
            int i;
            if (c.StartsWith("\""))
            {
                i = c.IndexOf('"', 1);
                i = i < 0 ? c.Length : i + 1;
            }
            else
            {
                i = c.IndexOf(' ');
                if (i < 0) i = c.Length;
            }
            return c.Substring(i).Trim();
        }
    }
}
