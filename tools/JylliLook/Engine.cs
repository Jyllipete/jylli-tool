// The Windhawk engine for taskbar and Start effects. Opt-in: nothing is downloaded until the user asks. Everything that may be
// fetched or set is pinned in lib/look/effects.json, compiled into this helper; a request only names an effect and its values.
// The engine is portable, never elevated, and injected into the Windows shell processes only.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using Microsoft.Win32;

namespace JylliLook
{
    static class Engine
    {
        const string Marker = "jylli-engine.json", AppliedFile = "engine-applied.json";

        static Dictionary<string, object> spec;
        static volatile string phase = "", error = "";
        static volatile int percent;

        [System.Runtime.InteropServices.DllImport("user32.dll")] static extern IntPtr GetShellWindow();
        [System.Runtime.InteropServices.DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr window, out int pid);

        static Dictionary<string, object> Spec
        {
            get
            {
                if (spec == null)
                    using (Stream s = typeof(Engine).Assembly.GetManifestResourceStream("effects.json"))
                    using (StreamReader r = new StreamReader(s, Encoding.UTF8)) spec = J.Parse(r.ReadToEnd());
                return spec;
            }
        }
        static Dictionary<string, object> Core { get { return J.Map(Spec, "engine"); } }

        public static string Dir
        {
            get
            {
                string over = Environment.GetEnvironmentVariable("JYLLI_LOOK_ENGINE");
                return !string.IsNullOrEmpty(over) ? over
                    : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "JylliTool", "Windhawk");
            }
        }
        static string Exe { get { return Path.Combine(Dir, "windhawk.exe"); } }

        public static bool Busy { get { return phase.Length > 0; } }
        public static bool Installed { get { return File.Exists(Path.Combine(Dir, Marker)) && File.Exists(Exe); } }

        /// A Windhawk the user installed themself is left alone: two engines would inject the same processes twice.
        public static bool Foreign()
        {
            using (RegistryKey k = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Windhawk")) if (k != null) return true;
            foreach (Process p in Process.GetProcessesByName("windhawk"))
                using (p)
                {
                    try { if (!p.MainModule.FileName.StartsWith(Dir + "\\", StringComparison.OrdinalIgnoreCase)) return true; }
                    catch (Exception) { return true; }        // one we may not look into is not ours
                }
            return false;
        }

        static bool Supported(int build)
        {
            return build >= 22000 && Environment.GetEnvironmentVariable("PROCESSOR_ARCHITECTURE") == "AMD64";
        }

        public static Dictionary<string, object> Status(int build, int helperMb)
        {
            string state = !Supported(build) ? "unsupported" : Busy ? "installing" : Installed ? "ready" : Foreign() ? "foreign" : "none";
            bool tested = false;
            foreach (object o in J.List(Core, "testedBuilds")) if (Convert.ToInt32(o, CultureInfo.InvariantCulture) == build) tested = true;
            return J.Obj("state", state, "phase", phase, "percent", percent, "error", error, "tested", tested,
                "ramMb", state == "ready" ? RamMb() : 0);
        }

        // ── setup ────────────────────────────────────────────────────────────
        public static bool BeginSetup(int build)
        {
            if (Busy || !Supported(build) || Foreign()) return false;
            phase = "download"; percent = 0; error = "";
            Thread t = new Thread(delegate()
            {
                try { Setup(); }
                catch (Exception e)
                {
                    Log.Write("engine setup: " + e.Message);
                    error = e is InvalidDataException ? "bad-hash" : e is WebException ? "download-failed" : "failed";
                    try { if (Directory.Exists(Dir)) { Stop(); Directory.Delete(Dir, true); } } catch (Exception x) { Log.Write("engine cleanup: " + x.Message); }
                }
                finally { phase = ""; }
            });
            t.IsBackground = true;
            t.Start();
            return true;
        }

        static void Setup()
        {
            string tmp = Dir + "-setup.exe";
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(Dir));
                Download(J.Str(Core, "url"), tmp, J.Int(Core, "bytes", 0, 0, int.MaxValue));
                Verify(tmp, J.Str(Core, "sha256"));
                phase = "install"; percent = 0;
                if (Directory.Exists(Dir)) { Stop(); Directory.Delete(Dir, true); }
                // The NSIS rule: /D comes last and is never quoted.
                using (Process p = Process.Start(new ProcessStartInfo(tmp, "/S /PORTABLE /D=" + Dir) { UseShellExecute = false }))
                    if (!p.WaitForExit(120000) || p.ExitCode != 0) throw new IOException("installer failed");
                foreach (KeyValuePair<string, object> f in J.Map(Core, "files")) Verify(Path.Combine(Dir, f.Key), (string)f.Value);
                foreach (KeyValuePair<string, object> s in J.Map(Core, "settings")) Must("app", "settings", "set", s.Key, (string)s.Value);
                List<string> include = new List<string>();
                foreach (object o in J.List(Core, "include")) include.Add((string)o);
                Must("app", "settings", "set", "--confirm-app-restart", "engine.exclude", J.Str(Core, "exclude"));
                Must("app", "settings", "set", "--confirm-app-restart", "engine.include", string.Join("|", include.ToArray()));
                phase = "mods";
                List<object> effects = J.List(Spec, "effects");
                for (int i = 0; i < effects.Count; i++)
                {
                    percent = i * 100 / effects.Count;
                    Dictionary<string, object> e = effects[i] as Dictionary<string, object>;
                    string mod = J.Str(e, "mod");
                    Must("mod", "install", "--disabled", mod, J.Str(e, "version"));
                    Verify(Path.Combine(Dir, @"AppData\ModsSource\" + mod + ".wh.cpp"), J.Str(e, "source"));
                    string[] dlls = Directory.GetFiles(Path.Combine(Dir, @"AppData\Engine\Mods\64"), mod + "_" + J.Str(e, "version") + "_*.dll");
                    if (dlls.Length != 1) throw new InvalidDataException("unexpected files for " + mod);
                    Verify(dlls[0], J.Str(e, "dll"));
                }
                Store.Delete(AppliedFile);
                File.WriteAllText(Path.Combine(Dir, Marker), J.Text(J.Obj("version", J.Str(Core, "version"))), new UTF8Encoding(false));
            }
            finally { try { File.Delete(tmp); } catch (Exception) { } }
        }

        static void Download(string url, string to, int expected)
        {
            ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072;      // TLS 1.2
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.UserAgent = "JylliTool";
            req.Timeout = 30000;
            using (WebResponse res = req.GetResponse())
            using (Stream from = res.GetResponseStream())
            using (FileStream file = File.Create(to))
            {
                byte[] buf = new byte[65536];
                long done = 0;
                int n;
                while ((n = from.Read(buf, 0, buf.Length)) > 0)
                {
                    done += n;
                    if (done > expected) throw new InvalidDataException("download is larger than expected");
                    file.Write(buf, 0, n);
                    percent = (int)(done * 100 / Math.Max(1, expected));
                }
            }
        }

        static void Verify(string file, string sha256)
        {
            using (FileStream s = File.OpenRead(file))
            using (SHA256 h = SHA256.Create())
                if (!BitConverter.ToString(h.ComputeHash(s)).Replace("-", "").Equals(sha256, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("hash mismatch: " + Path.GetFileName(file));
        }

        // ── command line ─────────────────────────────────────────────────────
        static string Quote(string a)
        {
            if (a.Length > 0 && a.IndexOfAny(new char[] { ' ', '\t', '"' }) < 0) return a;
            StringBuilder b = new StringBuilder("\"");
            int slashes = 0;
            foreach (char c in a)
            {
                if (c == '\\') { slashes++; continue; }
                b.Append('\\', c == '"' ? slashes * 2 + 1 : slashes);
                slashes = 0;
                b.Append(c);
            }
            return b.Append('\\', slashes * 2).Append('"').ToString();
        }

        static bool Cli(params string[] args)
        {
            StringBuilder line = new StringBuilder("--quiet");
            foreach (string a in args) line.Append(' ').Append(Quote(a));
            ProcessStartInfo info = new ProcessStartInfo(Path.Combine(Dir, "windhawk-cli.exe"), line.ToString())
            { UseShellExecute = false, CreateNoWindow = true, RedirectStandardError = true, RedirectStandardOutput = true };
            using (Process p = Process.Start(info))
            {
                StringBuilder err = new StringBuilder();
                p.ErrorDataReceived += delegate(object s, DataReceivedEventArgs e) { if (e.Data != null) err.AppendLine(e.Data); };
                p.OutputDataReceived += delegate { };
                p.BeginErrorReadLine(); p.BeginOutputReadLine();
                if (!p.WaitForExit(60000)) { p.Kill(); Log.Write("engine command timed out: " + args[0] + " " + args[1]); return false; }
                p.WaitForExit();
                if (p.ExitCode != 0) Log.Write("engine command " + string.Join(" ", args) + ": " + err.ToString().Trim());
                return p.ExitCode == 0;
            }
        }
        static void Must(params string[] args) { if (!Cli(args)) throw new IOException("engine command failed: " + args[0] + " " + args[1]); }

        // ── effects ──────────────────────────────────────────────────────────
        /// The key=value pairs for one effect; only the listed controls, inside their limits, then the fixed values.
        static List<string> Values(Dictionary<string, object> e, Dictionary<string, object> want)
        {
            List<string> pairs = new List<string>();
            foreach (object o in J.List(e, "controls"))
            {
                Dictionary<string, object> c = o as Dictionary<string, object>;
                string key = J.Str(c, "key"), value;
                if (c.ContainsKey("options"))
                {
                    value = J.Str(c, "def");
                    string asked = J.Str(want, key);
                    if (asked != null && J.List(c, "options").Contains(asked)) value = asked;
                }
                else if (c.ContainsKey("on")) value = J.Str(c, (J.Bool(want, key) ?? J.Bool(c, "def") == true) ? "on" : "off");
                else value = J.Int(want, key, J.Int(c, "def", 0, int.MinValue, int.MaxValue), J.Int(c, "min", 0, 0, 100000), J.Int(c, "max", 0, 0, 100000)).ToString(CultureInfo.InvariantCulture);
                pairs.Add(key + "=" + value);
            }
            Dictionary<string, object> fix = J.Map(e, "fixed");
            if (fix != null) foreach (KeyValuePair<string, object> kv in fix) pairs.Add(kv.Key + "=" + (string)kv.Value);
            return pairs;
        }

        public static bool AnyOn(Dictionary<string, object> wanted)
        {
            if (wanted != null) foreach (KeyValuePair<string, object> kv in wanted) if (J.Bool(kv.Value as Dictionary<string, object>, "on") == true) return true;
            return false;
        }

        /// Makes the engine match `wanted` ({ effect: { on, values } }). Returns the effects that could not be changed.
        public static List<object> Apply(Dictionary<string, object> wanted)
        {
            List<object> failed = new List<object>();
            bool any = AnyOn(wanted);
            if (!Installed || Busy)
            {
                if (any) failed.Add("fx:engine");
                return failed;
            }
            Dictionary<string, object> applied = Store.Read(AppliedFile) ?? J.Obj();
            foreach (object o in J.List(Spec, "effects"))
            {
                Dictionary<string, object> e = o as Dictionary<string, object>;
                string id = J.Str(e, "id"), mod = J.Str(e, "mod");
                Dictionary<string, object> want = J.Map(wanted, id);
                bool on = J.Bool(want, "on") == true;
                List<string> pairs = on ? Values(e, want) : new List<string>();
                string sign = on ? "1|" + string.Join("|", pairs.ToArray()) : "0";
                if (sign == (J.Str(applied, id) ?? "0")) continue;
                bool ok = true;
                if (on && pairs.Count > 0)
                {
                    List<string> set = new List<string> { "mod", "settings", "set", mod };
                    set.AddRange(pairs);
                    ok = Cli(set.ToArray());
                }
                ok = ok && Cli("mod", on ? "enable" : "disable", mod);
                if (ok) applied[id] = sign; else failed.Add("fx:" + id);
                Store.Write(AppliedFile, applied);
            }
            if (any) Start(); else Stop();
            return failed;
        }

        static List<Process> Ours()
        {
            List<Process> list = new List<Process>();
            foreach (Process p in Process.GetProcesses())
            {
                bool mine = false;
                try { mine = p.ProcessName.StartsWith("windhawk", StringComparison.OrdinalIgnoreCase) && p.MainModule.FileName.StartsWith(Dir + "\\", StringComparison.OrdinalIgnoreCase); }
                catch (Exception) { }
                if (mine) list.Add(p); else p.Dispose();
            }
            return list;
        }

        public static void Start()
        {
            if (!Installed) return;
            List<Process> running = Ours();
            foreach (Process p in running) p.Dispose();
            if (running.Count == 0) using (Process.Start(new ProcessStartInfo(Exe, "-tray-only") { UseShellExecute = false, WorkingDirectory = Dir })) { }
        }

        public static void Stop()
        {
            if (!File.Exists(Exe)) return;
            List<Process> running = Ours();
            if (running.Count == 0) return;
            foreach (Process p in running) p.Dispose();
            using (Process p = Process.Start(new ProcessStartInfo(Exe, "-exit -wait") { UseShellExecute = false, WorkingDirectory = Dir }))
                if (!p.WaitForExit(20000)) Log.Write("engine did not exit in time");
        }

        public static int ShellPid()
        {
            int pid;
            IntPtr w = GetShellWindow();
            if (w == IntPtr.Zero) return 0;
            GetWindowThreadProcessId(w, out pid);
            return pid;
        }

        static void RestartShell()
        {
            int session = Process.GetCurrentProcess().SessionId;
            foreach (Process p in Process.GetProcessesByName("explorer"))
                using (p) { try { if (p.SessionId == session) { p.Kill(); p.WaitForExit(5000); } } catch (Exception e) { Log.Write("explorer: " + e.Message); } }
            for (int i = 0; i < 20 && ShellPid() == 0; i++) Thread.Sleep(500);
            if (ShellPid() == 0) using (Process.Start(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe"))) { }
        }

        /// Takes the engine off this PC. Explorer is restarted only when it still holds a file of ours.
        public static bool Remove()
        {
            if (Busy) return false;
            if (!Directory.Exists(Dir)) return true;
            Stop();
            Store.Delete(AppliedFile);
            Store.Delete("engine-baseline.json");
            for (int attempt = 0; attempt < 3; attempt++)
            {
                try { Directory.Delete(Dir, true); return true; }
                catch (Exception e)
                {
                    Log.Write("engine remove: " + e.Message);
                    if (attempt == 0) Thread.Sleep(2000); else if (attempt == 1) RestartShell();
                }
            }
            return false;
        }

        // ── memory ───────────────────────────────────────────────────────────
        static long ShellBytes()
        {
            long sum = 0;
            foreach (string name in new string[] { "explorer", "StartMenuExperienceHost", "ShellHost" })
                foreach (Process p in Process.GetProcessesByName(name)) using (p) sum += p.PrivateMemorySize64;
            return sum;
        }

        /// The shell's own memory before the first effect, so later growth can be told apart.
        public static void Baseline()
        {
            if (Store.Read("engine-baseline.json") == null) Store.Write("engine-baseline.json", J.Obj("mb", (int)(ShellBytes() / 1048576)));
        }

        static int RamMb()
        {
            List<Process> running = Ours();
            if (running.Count == 0) return 0;
            long mine = 0;
            foreach (Process p in running) using (p) mine += p.PrivateMemorySize64;
            int before = J.Int(Store.Read("engine-baseline.json"), "mb", 0, 0, 100000);
            long growth = before > 0 ? Math.Max(0, ShellBytes() / 1048576 - before) : 0;
            return (int)Math.Round(mine / 1048576.0 + growth);
        }
    }
}
