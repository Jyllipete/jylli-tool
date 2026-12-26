// The running helper: the kept theme, the 15 second trial, schedule, battery, high contrast, crash recovery and the commands.
// The app decides what a theme contains (lib/look); this only makes Windows match the document it is given.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Windows.Forms;
using Microsoft.Win32;

namespace JylliLook
{
    class Agent : Form
    {
        public const int Version = 1;
        const string StateFile = "state.json", RunningFile = "running.flag";
        const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run", RunName = "JylliLook";

        readonly int build;
        readonly WindowLook windows;
        Dictionary<string, object> state;
        readonly Timer trial = new Timer(), schedule = new Timer(), idle = new Timer();
        DateTime lastCall = DateTime.UtcNow;
        readonly uint taskbarCreated;
        bool safeMode, leaving;
        readonly Timer watch = new Timer();
        DateTime watchUntil;
        int shellPid;
        bool crashedOut;

        [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
        static extern uint RegisterWindowMessage(string name);

        public static int ReadBuild()
        {
            using (RegistryKey k = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion"))
            {
                int b;
                return k != null && int.TryParse(k.GetValue("CurrentBuild") as string, out b) ? b : 0;
            }
        }

        public Agent()
        {
            build = ReadBuild();
            windows = new WindowLook(build);
            taskbarCreated = RegisterWindowMessage("TaskbarCreated");
            ShowInTaskbar = false;
            FormBorderStyle = FormBorderStyle.None;
        }

        protected override void SetVisibleCore(bool value)
        {
            if (!IsHandleCreated) CreateHandle();
            base.SetVisibleCore(false);
        }

        public void Start()
        {
            if (!IsHandleCreated) CreateHandle();
            state = Store.Read(StateFile) ?? J.Obj("v", 1);
            Recover();
            trial.Interval = 250; trial.Tick += delegate { if (TrialLeft() <= 0 && Pending != null) Safely("trial", RevertTrial); };
            schedule.Tick += delegate { Safely("schedule", Scheduled); };
            idle.Interval = 30000; idle.Tick += delegate { if (!Needed() && Pending == null && !Engine.Busy && DateTime.UtcNow > watchUntil && (DateTime.UtcNow - lastCall).TotalSeconds > 90) Quit(true); };
            idle.Start();
            SystemEvents.PowerModeChanged += OnPower;
            SystemEvents.UserPreferenceChanged += OnPreference;
            SystemEvents.DisplaySettingsChanged += OnDisplay;
            SystemEvents.TimeChanged += OnDisplay;
            SystemEvents.SessionEnding += OnSessionEnd;
            ReadPower();
            LoadWindows(Effective(Kept));
            Safely("schedule", Scheduled);
            Autostart();
            watch.Interval = 5000; watch.Tick += delegate { Safely("watch", Watch); };
            Safely("engine", delegate { ApplyEffects(Effective(Kept)); });
        }

        // ── effects ──────────────────────────────────────────────────────────
        List<object> ApplyEffects(Dictionary<string, object> doc)
        {
            Dictionary<string, object> fx = safeMode ? null : J.Map(doc, "effects");
            bool any = Engine.AnyOn(fx);
            if (any) Engine.Baseline();
            List<object> failed = Engine.Apply(fx);
            if (any && Engine.Installed)
            {
                // Explorer is watched for two minutes after effects change; after that the helper may go.
                crashedOut = false;
                shellPid = Engine.ShellPid();
                watchUntil = DateTime.UtcNow.AddMinutes(2);
                watch.Start();
            }
            else watch.Stop();
            return failed;
        }

        /// Explorer coming back three times within five minutes switches every effect off.
        void Watch()
        {
            if (DateTime.UtcNow > watchUntil && !Needed()) { watch.Stop(); return; }
            int now = Engine.ShellPid();
            if (now == 0 || now == shellPid) return;
            bool first = shellPid == 0;
            shellPid = now;
            if (first) return;
            List<object> recent = new List<object>();
            foreach (object o in J.List(state, "shellCrashes"))
            {
                DateTime t;
                if (DateTime.TryParse(o as string, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out t) && (DateTime.UtcNow - t).TotalMinutes < 5) recent.Add(o);
            }
            recent.Add(DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture));
            state["shellCrashes"] = recent;
            watchUntil = DateTime.UtcNow.AddMinutes(2);
            if (recent.Count >= 3)
            {
                Log.Write("Explorer restarted three times in five minutes: effects are off");
                watch.Stop();
                trial.Stop(); state.Remove("pending");
                Dictionary<string, object> kept = new Dictionary<string, object>(Kept);
                kept.Remove("effects");
                state["kept"] = kept;
                state.Remove("shellCrashes");
                crashedOut = true;
                Engine.Apply(null);
                Autostart();
            }
            Save();
        }

        void Recover()
        {
            List<object> crashes = J.List(state, "crashes");
            if (System.IO.File.Exists(Store.PathOf(RunningFile)))
            {
                crashes.Add(DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture));
                Log.Write("the last run did not end cleanly; cleaning up");
            }
            List<object> recent = new List<object>();
            foreach (object o in crashes)
            {
                DateTime t;
                if (DateTime.TryParse(o as string, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out t) && (DateTime.UtcNow - t).TotalMinutes < 5) recent.Add(o);
            }
            state["crashes"] = recent;
            WindowLook.CleanLeftovers();
            Guard.Run("taskbar", Taskbar.Restore);
            if (Pending != null) RevertTrial();
            if (recent.Count >= 3)
            {
                Log.Write("three unclean exits in five minutes: everything is put back and effects stay off");
                ResetEverything();
                safeMode = true;
            }
            System.IO.File.WriteAllText(Store.PathOf(RunningFile), "1");
            Save();
        }

        // ── documents ────────────────────────────────────────────────────────
        Dictionary<string, object> Kept { get { return J.Map(state, "kept") ?? J.Obj(); } }
        Dictionary<string, object> Pending { get { return J.Map(state, "pending"); } }
        Dictionary<string, object> Active { get { return Pending != null ? J.Map(Pending, "doc") : Kept; } }
        void Save() { Store.Write(StateFile, state); }

        static int Minutes(string hhmm)
        {
            DateTime t;
            return DateTime.TryParseExact(hhmm ?? "", "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out t) ? t.Hour * 60 + t.Minute : -1;
        }

        /// The theme that counts right now: the kept one, with the scheduled variant laid over it.
        Dictionary<string, object> Effective(Dictionary<string, object> doc) { string id; return Effective(doc, out id); }

        Dictionary<string, object> Effective(Dictionary<string, object> doc, out string variantId)
        {
            variantId = "";
            Dictionary<string, object> result = new Dictionary<string, object>(doc ?? J.Obj()), s = J.Map(doc, "schedule"), variant = null;
            string mode = J.Str(s, "mode");
            if (mode == "time")
            {
                int now = DateTime.Now.Hour * 60 + DateTime.Now.Minute, best = -1, last = -1;
                Dictionary<string, object> latest = null;
                foreach (object o in J.List(s, "entries"))
                {
                    Dictionary<string, object> e = o as Dictionary<string, object>;
                    int m = Minutes(J.Str(e, "from"));
                    if (m < 0) continue;
                    if (m <= now && m > best) { best = m; variant = e; }
                    if (m > last) { last = m; latest = e; }
                }
                if (variant == null) variant = latest;       // before the first time of the day: yesterday's last one
                if (variant != null) variantId = "time " + J.Str(variant, "from");
            }
            else if (mode == "theme")
            {
                string side = SystemLook.AppsLight() ? "light" : "dark";
                variant = J.Map(s, side);
                if (variant != null) variantId = "theme " + side;
            }
            if (variant == null) return result;
            Dictionary<string, object> system = new Dictionary<string, object>(J.Map(result, "system") ?? J.Obj());
            Dictionary<string, object> over = J.Map(variant, "system");
            if (over != null)
                foreach (KeyValuePair<string, object> kv in over)
                    if (mode != "theme" || (kv.Key != "appsLight" && kv.Key != "systemLight")) system[kv.Key] = kv.Value;
            result["system"] = system;
            if (J.Map(variant, "windows") != null) result["windows"] = J.Map(variant, "windows");
            return result;
        }

        static List<string> Differing(Dictionary<string, object> a, Dictionary<string, object> b)
        {
            List<string> keys = new List<string>();
            Dictionary<string, object> x = J.Map(a, "system"), y = J.Map(b, "system");
            foreach (string k in SystemLook.Keys)
            {
                object p = null, q = null;
                if (x != null) x.TryGetValue(k, out p);
                if (y != null) y.TryGetValue(k, out q);
                if (J.Text(p) != J.Text(q)) keys.Add(k);
            }
            Dictionary<string, object> m = J.Map(x, "settings"), n = J.Map(y, "settings");
            foreach (string id in Settings.Ids)
            {
                object p = null, q = null;
                if (m != null) m.TryGetValue(id, out p);
                if (n != null) n.TryGetValue(id, out q);
                if (J.Text(p) != J.Text(q)) keys.Add(Settings.Prefix + id);
            }
            return keys;
        }

        void LoadWindows(Dictionary<string, object> doc)
        {
            windows.Desired = safeMode ? null : J.Map(doc, "windows");
            windows.Rules = J.List(doc, "rules");
            windows.Excluded = J.List(doc, "excluded");
            windows.Battery = J.Str(doc, "battery") ?? "reduce";
            windows.StylePrograms = J.Bool(doc, "programs") == true;
            windows.Refresh();
            Guard.Run("taskbar", delegate { Taskbar.Apply(safeMode || SystemInformation.HighContrast ? 0 : J.Int(J.Map(doc, "taskbar"), "seethrough", 0, 0, 100)); });
        }

        // ── apply, keep, put back ────────────────────────────────────────────
        Dictionary<string, object> ApplyDoc(Dictionary<string, object> doc, bool asTrial, int seconds)
        {
            Dictionary<string, object> before = Effective(Active), after = Effective(doc);
            List<string> keys = Differing(before, after);
            Dictionary<string, object> wanted = J.Map(after, "system") ?? J.Obj();
            foreach (object k in SystemLook.ChangedSince(SystemLook.KeysOf(wanted))) if (!keys.Contains((string)k)) keys.Add((string)k);
            safeMode = false;
            if (asTrial)
            {
                Dictionary<string, object> p = Pending;
                Dictionary<string, object> snap = p != null ? J.Map(p, "snapshot") : J.Obj();
                List<string> fresh = new List<string>();
                foreach (string k in keys) if (!snap.ContainsKey(k)) fresh.Add(k);
                foreach (KeyValuePair<string, object> kv in SystemLook.Snapshot(wanted, fresh)) snap[kv.Key] = kv.Value;
                state["pending"] = J.Obj("doc", doc, "snapshot", snap, "until", DateTime.UtcNow.AddSeconds(seconds).ToString("o", CultureInfo.InvariantCulture));
                Save();                       // on disk first: a crash from here on puts everything back
                Autostart();
                trial.Start();
            }
            else { state["kept"] = doc; state.Remove("pending"); trial.Stop(); Save(); }
            Dictionary<string, object> result = SystemLook.Apply(wanted, keys);
            LoadWindows(after);
            List<object> failedEffects = ApplyEffects(after);
            if (failedEffects.Count > 0)
            {
                List<object> all = J.List(result, "failed");
                all.AddRange(failedEffects);
                result["failed"] = all;
            }
            if (!asTrial) { Autostart(); Arm(); }
            return result;
        }

        int TrialLeft()
        {
            DateTime until;
            if (Pending == null || !DateTime.TryParse(J.Str(Pending, "until"), CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out until)) return 0;
            return (int)Math.Ceiling((until - DateTime.UtcNow).TotalSeconds);
        }

        void Keep()
        {
            if (Pending == null) return;
            state["kept"] = J.Map(Pending, "doc");
            state.Remove("pending");
            trial.Stop();
            string id;
            Effective(Kept, out id);
            state["variant"] = id;
            Save();
            Autostart();
            Arm();
        }

        void RevertTrial()
        {
            Dictionary<string, object> p = Pending;
            trial.Stop();
            if (p == null) return;
            SystemLook.PutBack(J.Map(p, "snapshot"));
            state.Remove("pending");
            Save();
            if (windows != null && IsHandleCreated) LoadWindows(Effective(Kept));
            Safely("engine", delegate { ApplyEffects(Effective(Kept)); });
            Autostart();
        }

        Dictionary<string, object> Reset(List<object> what, bool force)
        {
            if (Pending != null) RevertTrial();
            if (what.Contains("all"))
            {
                if (!force)
                {
                    List<object> changed = SystemLook.ChangedSince(SystemLook.ChangedByJylli());
                    if (changed.Count > 0) return J.Obj("conflicts", changed);
                }
                return ResetEverything();
            }
            List<string> keys = new List<string>();
            foreach (object o in what) if (Array.IndexOf(SystemLook.Keys, o as string) >= 0 || Settings.Has(o as string)) keys.Add((string)o);
            if (!force)
            {
                List<object> changed = SystemLook.ChangedSince(keys);
                if (changed.Count > 0) return J.Obj("conflicts", changed);
            }
            Dictionary<string, object> doc = new Dictionary<string, object>(Kept);
            Dictionary<string, object> system = new Dictionary<string, object>(J.Map(doc, "system") ?? J.Obj());
            Dictionary<string, object> listed = new Dictionary<string, object>(J.Map(system, "settings") ?? J.Obj());
            foreach (string k in keys)
            {
                if (Settings.Has(k)) listed.Remove(k.Substring(Settings.Prefix.Length)); else system.Remove(k);
            }
            system["settings"] = listed;
            doc["system"] = system;
            if (what.Contains("windows")) { doc.Remove("windows"); doc.Remove("rules"); }
            if (what.Contains("taskbar")) doc.Remove("taskbar");
            if (what.Contains("effects")) doc.Remove("effects");
            if (what.Contains("schedule")) { doc.Remove("schedule"); state.Remove("variant"); }
            state["kept"] = doc;
            Save();
            Dictionary<string, object> result = SystemLook.Apply(system, keys);
            LoadWindows(Effective(doc));
            ApplyEffects(doc);
            Autostart();
            Arm();
            return result;
        }

        Dictionary<string, object> ResetEverything()
        {
            state.Remove("pending"); state.Remove("kept"); state.Remove("variant");
            trial.Stop(); schedule.Stop();
            Save();
            Guard.Reset();
            LoadWindows(J.Obj());
            Safely("engine", delegate { ApplyEffects(null); });
            Dictionary<string, object> result = SystemLook.RestoreAll();
            Autostart();
            return result;
        }

        // ── schedule and events ──────────────────────────────────────────────
        void Scheduled()
        {
            if (Pending != null || safeMode) return;
            string id;
            Dictionary<string, object> now = Effective(Kept, out id);
            if (id != (J.Str(state, "variant") ?? "") && id.Length > 0)
            {
                Dictionary<string, object> wanted = J.Map(now, "system") ?? J.Obj();
                SystemLook.Apply(wanted, SystemLook.KeysOf(wanted));
                state["variant"] = id;
                Save();
                LoadWindows(now);
            }
            Arm();
        }

        /// One timer for the next time of day, never a polling loop.
        void Arm()
        {
            schedule.Stop();
            Dictionary<string, object> s = J.Map(Kept, "schedule");
            if (J.Str(s, "mode") != "time") return;
            DateTime now = DateTime.Now;
            double wait = 3600;
            foreach (object o in J.List(s, "entries"))
            {
                int m = Minutes(J.Str(o as Dictionary<string, object>, "from"));
                if (m < 0) continue;
                DateTime at = now.Date.AddMinutes(m);
                if (at <= now) at = at.AddDays(1);
                wait = Math.Min(wait, (at - now).TotalSeconds);
            }
            schedule.Interval = (int)Math.Max(1000, wait * 1000 + 500);
            schedule.Start();
        }

        void ReadPower() { windows.OnBattery = SystemInformation.PowerStatus.PowerLineStatus == PowerLineStatus.Offline; }
        void Post(Action a) { if (IsHandleCreated && !leaving) BeginInvoke(a); }
        void OnPower(object s, PowerModeChangedEventArgs e) { Post(delegate { ReadPower(); Safely("power", delegate { windows.Refresh(); Scheduled(); }); }); }
        void OnPreference(object s, UserPreferenceChangedEventArgs e) { Post(delegate { Safely("preference", delegate { Scheduled(); windows.Refresh(); }); }); }
        void OnDisplay(object s, EventArgs e) { Post(delegate { Safely("display", delegate { LoadWindows(Effective(Active)); Scheduled(); }); }); }
        void OnSessionEnd(object s, SessionEndingEventArgs e) { try { System.IO.File.Delete(Store.PathOf(RunningFile)); } catch (Exception) { } }

        static void Safely(string what, Action a)
        {
            try { a(); }
            catch (Exception e) { Log.Write(what + ": " + e.Message); }
        }

        protected override void WndProc(ref Message m)
        {
            if (taskbarCreated != 0 && m.Msg == (int)taskbarCreated)
                Post(delegate { Guard.Run("taskbar", delegate { Taskbar.Apply(J.Int(J.Map(Effective(Active), "taskbar"), "seethrough", 0, 0, 100)); }); });
            base.WndProc(ref m);
        }

        // ── staying around ───────────────────────────────────────────────────
        bool Needed()
        {
            Dictionary<string, object> k = Kept, s = J.Map(k, "schedule");
            string mode = J.Str(s, "mode");
            return J.Bool(J.Map(k, "windows"), "enabled") == true || mode == "time" || mode == "theme" || J.Int(J.Map(k, "taskbar"), "seethrough", 0, 0, 100) > 0;
        }

        /// Starts with sign-in only while a kept theme (or a running trial) needs it.
        void Autostart()
        {
            Safely("autostart", delegate
            {
                if (Environment.GetEnvironmentVariable("JYLLI_LOOK_DIR") != null) return;   // a test run never registers itself
                using (RegistryKey k = Registry.CurrentUser.CreateSubKey(RunKey))
                {
                    if (Needed() || Pending != null || Engine.AnyOn(J.Map(Kept, "effects"))) k.SetValue(RunName, "\"" + Application.ExecutablePath + "\" --signin");
                    else k.DeleteValue(RunName, false);
                }
            });
        }

        public void Quit(bool revert)
        {
            if (leaving) return;
            if (Pending != null) Safely("quit", RevertTrial);
            leaving = true;
            trial.Stop(); schedule.Stop(); idle.Stop();
            SystemEvents.PowerModeChanged -= OnPower;
            SystemEvents.UserPreferenceChanged -= OnPreference;
            SystemEvents.DisplaySettingsChanged -= OnDisplay;
            SystemEvents.TimeChanged -= OnDisplay;
            SystemEvents.SessionEnding -= OnSessionEnd;
            if (revert) { Safely("quit", windows.Dispose); Safely("quit", Taskbar.Restore); }
            else { Safely("quit", windows.Dispose); Safely("quit", Taskbar.Restore); }
            Safely("quit", delegate { System.IO.File.Delete(Store.PathOf(RunningFile)); });
            Application.ExitThread();
        }

        // ── commands ─────────────────────────────────────────────────────────
        Dictionary<string, object> Capabilities()
        {
            return J.Obj("build", build, "win11", build >= 22000, "colors", build >= 22000, "corners", build >= 22000,
                "material", build >= 22621, "glass", build >= 22621, "blurStrength", false, "taskbarSeethrough", build >= 22621);
        }

        Dictionary<string, object> Status()
        {
            Dictionary<string, object> off = J.Obj();
            foreach (KeyValuePair<string, string> kv in Guard.Off) off[kv.Key] = kv.Value;
            Dictionary<string, object> pending = Pending == null ? null : J.Obj("secondsLeft", Math.Max(0, TrialLeft()), "doc", J.Map(Pending, "doc"));
            return J.Obj("version", Version, "caps", Capabilities(), "kept", J.Map(state, "kept"), "pending", pending,
                "current", SystemLook.Current(), "changedByJylli", SystemLook.ChangedByJylli(), "off", off,
                "paused", windows.Paused, "windows", windows.Count, "sheets", windows.Sheets,
                "onBattery", windows.OnBattery, "highContrast", SystemInformation.HighContrast, "safeMode", safeMode,
                "needed", Needed(), "ramMb", PrivateMb(), "engine", Engine.Status(build, PrivateMb()), "crashedOut", crashedOut);
        }

        static int PrivateMb()
        {
            using (System.Diagnostics.Process p = System.Diagnostics.Process.GetCurrentProcess())
                return (int)Math.Round(p.PrivateMemorySize64 / 1048576.0);
        }

        public Dictionary<string, object> Handle_(Dictionary<string, object> q)
        {
            lastCall = DateTime.UtcNow;
            Dictionary<string, object> reply = J.Obj("ok", true);
            string cmd = J.Str(q, "cmd");
            switch (cmd)
            {
                case "status": break;
                case "apply":
                    Dictionary<string, object> doc = J.Map(q, "doc");
                    if (doc == null) return J.Obj("ok", false, "error", "no-document");
                    reply["result"] = ApplyDoc(doc, J.Bool(q, "trial") != false, J.Int(q, "seconds", 15, 5, 60));
                    break;
                case "keep": Keep(); break;
                case "revert": RevertTrial(); break;
                case "reset": reply["result"] = Reset(J.List(q, "what"), J.Bool(q, "force") == true); break;
                case "engine":
                    string action = J.Str(q, "action");
                    if (action == "setup") { if (!Engine.BeginSetup(build)) return J.Obj("ok", false, "error", "engine-unavailable"); }
                    else if (action == "remove")
                    {
                        if (Pending != null) RevertTrial();
                        watch.Stop();
                        Dictionary<string, object> without = new Dictionary<string, object>(Kept);
                        without.Remove("effects");
                        state["kept"] = without;
                        Save();
                        if (!Engine.Remove()) return J.Obj("ok", false, "error", "engine-locked");
                        Autostart();
                    }
                    break;
                case "windows": reply["list"] = windows.List(); return reply;
                case "context":
                    windows.AppSaysGame = J.Bool(q, "gameRunning") == true;
                    windows.Refresh();
                    return reply;
                case "quit":
                    if (Pending != null) RevertTrial();
                    BeginInvoke((Action)delegate { Quit(J.Bool(q, "revert") != false); });
                    return reply;
                default: return J.Obj("ok", false, "error", "unknown-command");
            }
            reply["status"] = Status();
            return reply;
        }
    }
}
