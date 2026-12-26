// Effects on other programs' windows, driven by window events (no polling). Every change is written to windows.json before it
// is made, so a crash can be cleaned up at the next start.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;

namespace JylliLook
{
    /// What one window should look like. Null / 100 / "none" mean "leave it alone".
    class Look
    {
        public string Material = "none";       // none | mica | micaalt | acrylic | clear | glass
        public int Opacity = 100, TintStrength = 0;
        public string Tint, Caption, Border, Text, Corners;
        public bool? DarkTitle;

        public void Merge(Dictionary<string, object> d)
        {
            if (d == null) return;
            string s = J.Str(d, "material"); if (s != null) Material = s;
            Opacity = J.Int(d, "opacity", Opacity, 60, 100);
            TintStrength = J.Int(d, "tintStrength", TintStrength, 0, 100);
            if (J.Str(d, "tint") != null) Tint = J.Str(d, "tint");
            if (J.Str(d, "caption") != null) Caption = J.Str(d, "caption");
            if (J.Str(d, "border") != null) Border = J.Str(d, "border");
            if (J.Str(d, "text") != null) Text = J.Str(d, "text");
            if (J.Str(d, "corners") != null) Corners = J.Str(d, "corners");
            if (J.Bool(d, "darkTitle") != null) DarkTitle = J.Bool(d, "darkTitle");
        }

        /// Glass on: what the machine or the user's settings do not allow is taken away here, nowhere else.
        public void Reduce(bool noTransparency, bool battery, bool sheetsSupported, bool backdropSupported)
        {
            if (noTransparency) { Material = "none"; Opacity = 100; TintStrength = 0; }
            if (battery && (Material == "glass" || Material == "clear" || Material == "acrylic")) { Material = "mica"; Opacity = 100; }
            if (!sheetsSupported && Material == "glass") Material = "clear";
            if (!backdropSupported && (Material == "mica" || Material == "micaalt" || Material == "acrylic")) Material = "none";
        }

        public int BackdropValue { get { return Material == "mica" ? 2 : Material == "acrylic" ? 3 : Material == "micaalt" ? 4 : 0; } }
        public int CornerValue { get { return Corners == "square" ? 1 : Corners == "round" ? 2 : Corners == "small" ? 3 : 0; } }
        public bool SeeThrough { get { return (Material == "glass" || Material == "clear") && Opacity < 100; } }
    }

    class Tracked
    {
        public IntPtr Handle;
        public Proc Proc;
        public bool AddedLayered, ForeignLayered, ColorsSet;
        public int Alpha = 255;
        public readonly Dictionary<int, int> Originals = new Dictionary<int, int>();   // DWM attribute -> value before
        public readonly Dictionary<int, int> Set = new Dictionary<int, int>();         // DWM attribute -> value now
        public Sheet Sheet;
        public bool SheetHidden;
    }

    class WindowLook : IDisposable
    {
        public int Build;
        public Dictionary<string, object> Desired;          // the "windows" section
        public List<object> Rules = new List<object>();
        public List<object> Excluded = new List<object>();
        public string Battery = "reduce";
        public bool OnBattery, AppSaysGame;
        public bool StylePrograms;                              // false = only Windows' own windows are styled
        public string Paused;                               // null, "game", "contrast"

        readonly Dictionary<IntPtr, Tracked> tracked = new Dictionary<IntPtr, Tracked>();
        readonly Dictionary<uint, IntPtr> moveHooks = new Dictionary<uint, IntPtr>();
        readonly List<IntPtr> hooks = new List<IntPtr>();
        readonly Native.WinEventProc onEvent;                // kept alive for the hooks
        readonly Timer settle = new Timer();
        readonly HashSet<IntPtr> pending = new HashSet<IntPtr>();
        IntPtr lastForeground;
        const string JournalFile = "windows.json";

        public WindowLook(int build)
        {
            Build = build;
            onEvent = OnEvent;
            settle.Interval = 160;                           // windows are often not ready the moment they appear
            settle.Tick += delegate
            {
                settle.Stop();
                IntPtr[] list = new IntPtr[pending.Count];
                pending.CopyTo(list);
                pending.Clear();
                foreach (IntPtr h in list) Consider(h);
            };
        }

        public bool Active { get { return Desired != null && J.Bool(Desired, "enabled") == true; } }
        public int Count { get { return tracked.Count; } }
        public int Sheets { get { int n = 0; foreach (Tracked t in tracked.Values) if (t.Sheet != null) n++; return n; } }

        // ── hooks ────────────────────────────────────────────────────────────
        void Hook(uint min, uint max) { hooks.Add(Native.SetWinEventHook(min, max, IntPtr.Zero, onEvent, 0, 0, 2)); }   // out of context, not our own

        void EnsureHooks()
        {
            if (hooks.Count > 0) return;
            Hook(0x0003, 0x0003);       // foreground
            Hook(0x0016, 0x0017);       // minimize start / end
            Hook(0x8001, 0x8003);       // destroy, show, hide
            Hook(0x8017, 0x8018);       // cloaked, uncloaked (virtual desktops)
        }

        void DropHooks()
        {
            foreach (IntPtr h in hooks) Native.UnhookWinEvent(h);
            hooks.Clear();
            foreach (IntPtr h in moveHooks.Values) Native.UnhookWinEvent(h);
            moveHooks.Clear();
        }

        void SyncMoveHooks()
        {
            HashSet<uint> need = new HashSet<uint>();
            foreach (Tracked t in tracked.Values)
            {
                if (t.Sheet == null) continue;
                uint pid;
                Native.GetWindowThreadProcessId(t.Handle, out pid);
                need.Add(pid);
            }
            foreach (uint pid in new List<uint>(moveHooks.Keys))
                if (!need.Contains(pid)) { Native.UnhookWinEvent(moveHooks[pid]); moveHooks.Remove(pid); }
            foreach (uint pid in need)
                if (!moveHooks.ContainsKey(pid)) moveHooks[pid] = Native.SetWinEventHook(0x800B, 0x800B, IntPtr.Zero, onEvent, pid, 0, 0);
        }

        void OnEvent(IntPtr hook, uint ev, IntPtr h, int idObject, int idChild, uint thread, uint time)
        {
            if (idObject != 0 || idChild != 0 || h == IntPtr.Zero) return;
            try
            {
                Tracked t;
                tracked.TryGetValue(h, out t);
                switch (ev)
                {
                    case 0x800B: if (t != null) Guard.Run("glass", delegate { Place(t); }); break;
                    case 0x0003: Foreground(h); break;
                    case 0x8001: if (t != null) Forget(t, false); break;
                    case 0x0016:
                    case 0x8003:
                    case 0x8017: if (t != null && t.Sheet != null) { t.SheetHidden = true; t.Sheet.HideSheet(); } break;
                    case 0x0017:
                    case 0x8002:
                    case 0x8018:
                        if (t != null) t.SheetHidden = false;
                        pending.Add(h); settle.Stop(); settle.Start();
                        break;
                }
            }
            catch (Exception e) { Log.Write("event " + ev + ": " + e.Message); }
        }

        void Foreground(IntPtr h)
        {
            string was = Paused;
            UpdatePause(h);
            if (Paused != was) { Refresh(); lastForeground = h; return; }
            if (Paused != null) { lastForeground = h; return; }
            IntPtr before = lastForeground;
            lastForeground = h;
            if (before != h) Consider(before);
            Consider(h);
            // raising one window changes the stacking of every sheet's neighbour
            foreach (Tracked t in new List<Tracked>(tracked.Values)) if (t.Sheet != null) Guard.Run("glass", delegate { Place(t); });
        }

        void UpdatePause(IntPtr foreground)
        {
            int quns;
            bool game = AppSaysGame || (Native.SHQueryUserNotificationState(out quns) == 0 && quns == 3);
            if (!game && foreground != IntPtr.Zero && Native.IsWindowVisible(foreground))
            {
                Proc p = Programs.OfWindow(foreground);
                string cls = Native.ClassOf(foreground);
                bool shell = cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd" || p.Exe == "explorer.exe";
                game = !shell && p.Exe.Length > 0 && (Programs.IsNever(p) && !p.Exe.StartsWith("jylli") && !p.Exe.Contains("host") || Programs.IsFullscreen(foreground));
            }
            Paused = SystemInformation.HighContrast ? "contrast" : game ? "game" : null;
        }

        // ── which windows ────────────────────────────────────────────────────
        static bool IsAppWindow(IntPtr h)
        {
            if (!Native.IsWindow(h) || !Native.IsWindowVisible(h) || Native.GetAncestor(h, 2) != h) return false;
            long style = Native.Style(h), ex = Native.ExStyle(h);
            if ((style & Native.WS_CHILD) != 0) return false;
            if ((style & Native.WS_CAPTION) != Native.WS_CAPTION && (style & Native.WS_THICKFRAME) == 0) return false;
            if ((ex & (Native.WS_EX_TOOLWINDOW | Native.WS_EX_NOACTIVATE)) != 0) return false;
            string cls = Native.ClassOf(h);
            return cls != "Shell_TrayWnd" && cls != "Shell_SecondaryTrayWnd" && cls != "Progman" && cls != "WorkerW";
        }

        static bool Has(List<object> list, string exe)
        {
            foreach (object o in list)
            {
                string s = o as string;
                if (s != null && string.Equals(s, exe, StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }

        Dictionary<string, object> Rule(string exe)
        {
            foreach (object o in Rules)
            {
                Dictionary<string, object> r = o as Dictionary<string, object>;
                if (string.Equals(J.Str(r, "exe"), exe, StringComparison.OrdinalIgnoreCase)) return r;
            }
            return null;
        }

        /// Parts of Windows itself (File Explorer, Settings, its dialogs and tools) live under the Windows folder.
        static readonly string WindowsDir = Environment.GetFolderPath(Environment.SpecialFolder.Windows).ToLowerInvariant() + "\\";
        static bool IsWindowsPart(Proc p)
        {
            string path = p.Path.ToLowerInvariant();
            return path.StartsWith(WindowsDir) && !path.StartsWith(WindowsDir + "temp\\");
        }

        /// "ok", "excluded", "elevated", "game", "program" (a real program, left alone until the user switches it on)
        string Verdict(Proc p, Dictionary<string, object> rule)
        {
            if (!p.Reachable) return "elevated";
            if (Programs.IsNever(p)) return "game";
            if (J.Str(rule, "mode") == "exclude") return "excluded";
            if (Has(Excluded, p.Exe) && J.Str(rule, "mode") != "custom") return "excluded";
            if (!StylePrograms && J.Str(rule, "mode") != "custom" && !IsWindowsPart(p)) return "program";
            return "ok";
        }

        Look LookFor(Proc p, bool active)
        {
            Look l = new Look();
            l.Merge(Desired);
            if (!active) l.Merge(J.Map(Desired, "inactive"));
            Dictionary<string, object> rule = Rule(p.Exe);
            if (J.Str(rule, "mode") == "custom") l.Merge(J.Map(rule, "windows"));
            bool battery = OnBattery && Battery != "keep";
            l.Reduce(!SystemLook.Transparency(), battery, Build >= 22621, Build >= 22621);
            return l;
        }

        public void Refresh()
        {
            UpdatePause(Native.GetForegroundWindow());
            bool off = !Active || Paused != null || (OnBattery && Battery == "off");
            if (off)
            {
                foreach (Tracked t in new List<Tracked>(tracked.Values)) Forget(t, true);
                foreach (IntPtr h in moveHooks.Values) Native.UnhookWinEvent(h);
                moveHooks.Clear();
                if (!Active) DropHooks(); else EnsureHooks();   // still listening, to notice when the game ends
                SaveJournal();
                return;
            }
            EnsureHooks();
            lastForeground = Native.GetForegroundWindow();
            List<IntPtr> all = new List<IntPtr>();
            Native.EnumWindows(delegate(IntPtr h, IntPtr l) { all.Add(h); return true; }, IntPtr.Zero);
            foreach (IntPtr h in all) if (IsAppWindow(h) || tracked.ContainsKey(h)) Consider(h);
            foreach (Tracked t in new List<Tracked>(tracked.Values)) if (!Native.IsWindow(t.Handle)) Forget(t, false);
            SyncMoveHooks();
        }

        void Consider(IntPtr h)
        {
            if (h == IntPtr.Zero || !Active || Paused != null || (OnBattery && Battery == "off")) return;
            Tracked t;
            tracked.TryGetValue(h, out t);
            if (!IsAppWindow(h)) { if (t != null && !Native.IsWindow(h)) Forget(t, false); return; }
            Proc p = t != null ? t.Proc : Programs.OfWindow(h);
            if (Verdict(p, Rule(p.Exe)) != "ok") { if (t != null) { Forget(t, true); SaveJournal(); } return; }
            Look look = LookFor(p, h == Native.GetForegroundWindow());
            if (t == null) { t = new Tracked(); t.Handle = h; t.Proc = p; tracked[h] = t; }
            Apply(t, look);
            SyncMoveHooks();
        }

        // ── applying ─────────────────────────────────────────────────────────
        static int ColorRef(string hex, int fallback)
        {
            int r, g, b;
            if (hex == "none") return Native.COLOR_NONE;
            return SystemLook.ParseColor(hex, out r, out g, out b) ? SystemLook.Bgr(r, g, b) : fallback;
        }

        /// Attributes Windows lets us read are put back exactly; the three colours can only go back to Windows' default.
        void Attribute(Tracked t, int attr, int? value, bool readable)
        {
            int now;
            if (value == null)
            {
                if (!t.Set.ContainsKey(attr)) return;
                int original;
                Native.Attr(t.Handle, attr, readable ? (t.Originals.TryGetValue(attr, out original) ? original : 0) : Native.COLOR_DEFAULT);
                t.Set.Remove(attr);
                return;
            }
            if (t.Set.TryGetValue(attr, out now) && now == value.Value) return;
            if (readable && !t.Originals.ContainsKey(attr))
            {
                int before;
                if (Native.DwmGetWindowAttribute(t.Handle, attr, out before, 4) == 0) t.Originals[attr] = before;
            }
            t.Set[attr] = value.Value;
            if (!readable) t.ColorsSet = true;
            SaveJournal();
            Native.Attr(t.Handle, attr, value.Value);
        }

        void Apply(Tracked t, Look l)
        {
            bool live = Native.IsWindow(t.Handle);
            if (!live) { Forget(t, false); return; }
            Guard.Run("darkTitle", delegate { Attribute(t, Native.DWMWA_DARK, l.DarkTitle == null ? (int?)null : (l.DarkTitle.Value ? 1 : 0), true); });
            Guard.Run("corners", delegate { Attribute(t, Native.DWMWA_CORNER, l.CornerValue == 0 ? (int?)null : l.CornerValue, true); });
            if (Build >= 22621) Guard.Run("material", delegate { Attribute(t, Native.DWMWA_BACKDROP, l.BackdropValue == 0 ? (int?)null : l.BackdropValue, true); });
            Guard.Run("colors", delegate
            {
                Attribute(t, Native.DWMWA_CAPTION, l.Caption == null ? (int?)null : ColorRef(l.Caption, Native.COLOR_DEFAULT), false);
                Attribute(t, Native.DWMWA_TEXT, l.Text == null ? (int?)null : ColorRef(l.Text, Native.COLOR_DEFAULT), false);
                Attribute(t, Native.DWMWA_BORDER, l.Border == null ? (int?)null : ColorRef(l.Border, Native.COLOR_DEFAULT), false);
            });
            Guard.Run("opacity", delegate { Opacity(t, l.SeeThrough ? (int)Math.Round(l.Opacity * 2.55) : 255); });
            Guard.Run("glass", delegate { Glass(t, l); });
        }

        void Opacity(Tracked t, int alpha)
        {
            long ex = Native.ExStyle(t.Handle);
            if (alpha >= 255)
            {
                if (!t.AddedLayered) return;
                Native.SetWindowLongPtrW(t.Handle, Native.GWL_EXSTYLE, (IntPtr)(ex & ~Native.WS_EX_LAYERED));
                Native.RedrawWindow(t.Handle, IntPtr.Zero, IntPtr.Zero, 0x485);
                t.AddedLayered = false; t.Alpha = 255;
                return;
            }
            if (!t.AddedLayered)
            {
                if ((ex & Native.WS_EX_LAYERED) != 0) { t.ForeignLayered = true; return; }   // the program manages its own transparency
                t.AddedLayered = true;
                SaveJournal();
                Native.SetWindowLongPtrW(t.Handle, Native.GWL_EXSTYLE, (IntPtr)(ex | Native.WS_EX_LAYERED));
            }
            if (!Native.SetLayeredWindowAttributes(t.Handle, 0, (byte)alpha, 2)) throw new InvalidOperationException("opacity not accepted");
            t.Alpha = alpha;
        }

        void Glass(Tracked t, Look l)
        {
            bool blur = l.Material == "glass";
            bool wanted = t.AddedLayered && l.SeeThrough && (blur || l.TintStrength > 0);
            if (!wanted || (t.Sheet != null && t.Sheet.Blur != blur)) DropSheet(t);
            if (!wanted) return;
            if (t.Sheet == null) t.Sheet = new Sheet(blur);
            int r, g, b;
            if (!SystemLook.ParseColor(l.Tint, out r, out g, out b)) { r = g = b = 32; }
            bool dark = l.DarkTitle ?? !SystemLook.AppsLight();
            int corner = Native.IsZoomed(t.Handle) ? 1 : l.CornerValue == 0 ? 2 : l.CornerValue;
            t.Sheet.Look(Color.FromArgb(r, g, b), (int)Math.Round(l.TintStrength * 2.3), dark, corner);
            Place(t);
        }

        void Place(Tracked t)
        {
            if (t.Sheet == null) return;
            if (t.SheetHidden || Native.IsIconic(t.Handle) || !Native.IsWindowVisible(t.Handle) || Native.Cloaked(t.Handle)) { t.Sheet.HideSheet(); return; }
            Native.RECT r;
            if (Native.Frame(t.Handle, out r)) t.Sheet.Behind(t.Handle, r);
        }

        static void DropSheet(Tracked t)
        {
            if (t.Sheet == null) return;
            t.Sheet.Dispose();
            t.Sheet = null;
        }

        // ── reverting ────────────────────────────────────────────────────────
        void Forget(Tracked t, bool revert)
        {
            DropSheet(t);
            if (revert && Native.IsWindow(t.Handle))
            {
                Guard.Run("opacity", delegate { Opacity(t, 255); });
                foreach (int attr in new List<int>(t.Set.Keys))
                {
                    int a = attr;
                    Guard.Run("revert", delegate { Attribute(t, a, null, a != Native.DWMWA_CAPTION && a != Native.DWMWA_TEXT && a != Native.DWMWA_BORDER); });
                }
            }
            tracked.Remove(t.Handle);
        }

        void SaveJournal()
        {
            List<object> list = new List<object>();
            foreach (Tracked t in tracked.Values)
            {
                if (!t.AddedLayered && t.Set.Count == 0) continue;
                uint pid;
                Native.GetWindowThreadProcessId(t.Handle, out pid);
                Dictionary<string, object> attrs = J.Obj();
                foreach (int a in t.Set.Keys)
                {
                    int o;
                    attrs[a.ToString()] = t.Originals.TryGetValue(a, out o) ? (object)o : null;
                }
                list.Add(J.Obj("hwnd", t.Handle.ToInt64(), "pid", (long)pid, "started", t.Proc.Started, "layered", t.AddedLayered, "attrs", attrs));
            }
            Store.Write(JournalFile, J.Obj("v", 1, "windows", list));
        }

        /// After a crash: put back every window that is still the same window of the same process.
        public static int CleanLeftovers()
        {
            int n = 0;
            foreach (object o in J.List(Store.Read(JournalFile), "windows"))
            {
                Dictionary<string, object> w = o as Dictionary<string, object>;
                Guard.Run("recover", delegate
                {
                    IntPtr h = new IntPtr(Convert.ToInt64(w["hwnd"]));
                    if (!Native.IsWindow(h)) return;
                    uint pid;
                    Native.GetWindowThreadProcessId(h, out pid);
                    if (pid != Convert.ToInt64(w["pid"]) || Programs.Of(pid).Started != Convert.ToInt64(w["started"])) return;
                    if (J.Bool(w, "layered") == true)
                    {
                        Native.SetWindowLongPtrW(h, Native.GWL_EXSTYLE, (IntPtr)(Native.ExStyle(h) & ~Native.WS_EX_LAYERED));
                        Native.RedrawWindow(h, IntPtr.Zero, IntPtr.Zero, 0x485);
                    }
                    foreach (KeyValuePair<string, object> a in J.Map(w, "attrs"))
                    {
                        int attr = int.Parse(a.Key);
                        bool color = attr == Native.DWMWA_CAPTION || attr == Native.DWMWA_TEXT || attr == Native.DWMWA_BORDER;
                        Native.Attr(h, attr, color ? Native.COLOR_DEFAULT : a.Value == null ? 0 : Convert.ToInt32(a.Value));
                    }
                    n++;
                });
            }
            Store.Delete(JournalFile);
            return n;
        }

        /// The open programs and what can be done with each (no window titles leave the helper).
        public List<object> List()
        {
            Dictionary<string, object> byExe = new Dictionary<string, object>();
            List<IntPtr> all = new List<IntPtr>();
            Native.EnumWindows(delegate(IntPtr h, IntPtr l) { all.Add(h); return true; }, IntPtr.Zero);
            foreach (IntPtr h in all)
            {
                if (!IsAppWindow(h) || Native.Cloaked(h)) continue;
                Proc p = Programs.OfWindow(h);
                if (p.Exe.Length == 0 || byExe.ContainsKey(p.Exe) || p.Exe.StartsWith("jylli")) continue;
                long style = Native.Style(h);
                Tracked t;
                tracked.TryGetValue(h, out t);
                bool layered = (Native.ExStyle(h) & Native.WS_EX_LAYERED) != 0 && (t == null || !t.AddedLayered);
                byExe[p.Exe] = J.Obj("exe", p.Exe, "path", p.Reachable ? p.Path : "", "status", Verdict(p, Rule(p.Exe)),
                    "ownTitleBar", (style & Native.WS_CAPTION) != Native.WS_CAPTION, "ownTransparency", layered);
            }
            return new List<object>(byExe.Values);
        }

        public void Dispose()
        {
            foreach (Tracked t in new List<Tracked>(tracked.Values)) Forget(t, true);
            DropHooks();
            Store.Delete(JournalFile);
        }
    }
}
