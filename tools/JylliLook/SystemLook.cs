// The Windows-wide settings: accent, light/dark, accent on taskbar and title bars, wallpaper.
// Accent and light/dark have no documented setter: these are the registry values Windows' own Settings page writes, followed by
// the message it sends. The desired document is the truth: a key that is missing or null means "as it was before Jylli".
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Threading;
using Microsoft.Win32;

namespace JylliLook
{
    static class SystemLook
    {
        const string Personalize = @"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";
        const string Accent = @"Software\Microsoft\Windows\CurrentVersion\Explorer\Accent";
        const string Dwm = @"Software\Microsoft\Windows\DWM";
        const string Desktop = @"Control Panel\Desktop";
        const string File_ = "backup.json";

        public static readonly string[] Keys = { "appsLight", "systemLight", "accent", "accentOnTaskbar", "accentOnTitles", "wallpaper" };

        /// The setting names a "system" section asks for, the listed Windows settings as "set:id".
        public static List<string> KeysOf(Dictionary<string, object> system)
        {
            List<string> keys = new List<string>();
            foreach (string k in Keys) if (system != null && system.ContainsKey(k)) keys.Add(k);
            Dictionary<string, object> s = J.Map(system, "settings");
            if (s != null) foreach (string id in s.Keys) if (Settings.Has(Settings.Prefix + id)) keys.Add(Settings.Prefix + id);
            return keys;
        }

        class Write
        {
            public string Key, Name; public object Value; public RegistryValueKind Kind;
            public Write(string key, string name, object value, RegistryValueKind kind) { Key = key; Name = name; Value = value; Kind = kind; }
            public string Id { get { return Key + "|" + Name; } }
        }

        // ── colour ───────────────────────────────────────────────────────────
        public static bool ParseColor(string hex, out int r, out int g, out int b)
        {
            r = g = b = 0;
            if (hex == null || hex.Length != 7 || hex[0] != '#') return false;
            int v;
            if (!int.TryParse(hex.Substring(1), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out v)) return false;
            r = (v >> 16) & 255; g = (v >> 8) & 255; b = v & 255;
            return true;
        }
        public static int Bgr(int r, int g, int b) { return r | (g << 8) | (b << 16); }
        static int Abgr(int r, int g, int b) { return unchecked((int)0xFF000000) | Bgr(r, g, b); }
        static int Mix(int c, int to, double t) { return (int)Math.Round(c + (to - c) * t); }

        /// Eight RGBA entries: three lighter shades, the accent, three darker ones, and the complement.
        static byte[] AccentPalette(int r, int g, int b)
        {
            double[] steps = { 0.66, 0.44, 0.22, 0, -0.18, -0.38, -0.58 };
            byte[] p = new byte[32];
            for (int i = 0; i < steps.Length; i++)
            {
                int to = steps[i] > 0 ? 255 : 0;
                double t = Math.Abs(steps[i]);
                p[i * 4] = (byte)Mix(r, to, t); p[i * 4 + 1] = (byte)Mix(g, to, t); p[i * 4 + 2] = (byte)Mix(b, to, t); p[i * 4 + 3] = 0;
            }
            p[28] = (byte)(255 - r); p[29] = (byte)(255 - g); p[30] = (byte)(255 - b); p[31] = 0;
            return p;
        }

        static List<Write> Writes(string key, Dictionary<string, object> desired)
        {
            List<Write> w = new List<Write>();
            bool? on = J.Bool(desired, key);
            if (Settings.Has(key))
            {
                string id = key.Substring(Settings.Prefix.Length), at, name;
                Dictionary<string, object> all = J.Map(desired, "settings");
                object value;
                int? number = all != null && all.TryGetValue(id, out value) ? Settings.Number(id, value) : null;
                if (number != null && Settings.Target(id, out at, out name)) w.Add(new Write(at, name, number.Value, RegistryValueKind.DWord));
                return w;
            }
            if (key == "appsLight" && on != null) w.Add(new Write(Personalize, "AppsUseLightTheme", on.Value ? 1 : 0, RegistryValueKind.DWord));
            if (key == "systemLight" && on != null) w.Add(new Write(Personalize, "SystemUsesLightTheme", on.Value ? 1 : 0, RegistryValueKind.DWord));
            if (key == "accentOnTaskbar" && on != null) w.Add(new Write(Personalize, "ColorPrevalence", on.Value ? 1 : 0, RegistryValueKind.DWord));
            if (key == "accentOnTitles" && on != null) w.Add(new Write(Dwm, "ColorPrevalence", on.Value ? 1 : 0, RegistryValueKind.DWord));
            int r, g, b;
            if (key == "accent" && ParseColor(J.Str(desired, "accent"), out r, out g, out b))
            {
                int colorization = unchecked((int)(0xC4000000u | (uint)((r << 16) | (g << 8) | b)));
                w.Add(new Write(Desktop, "AutoColorization", 0, RegistryValueKind.DWord));
                w.Add(new Write(Accent, "AccentPalette", AccentPalette(r, g, b), RegistryValueKind.Binary));
                w.Add(new Write(Accent, "AccentColorMenu", Abgr(r, g, b), RegistryValueKind.DWord));
                w.Add(new Write(Accent, "StartColorMenu", Abgr(Mix(r, 0, 0.18), Mix(g, 0, 0.18), Mix(b, 0, 0.18)), RegistryValueKind.DWord));
                w.Add(new Write(Dwm, "AccentColor", Abgr(r, g, b), RegistryValueKind.DWord));
                w.Add(new Write(Dwm, "ColorizationColor", colorization, RegistryValueKind.DWord));
                w.Add(new Write(Dwm, "ColorizationAfterglow", colorization, RegistryValueKind.DWord));
            }
            return w;
        }

        // ── registry values as JSON ──────────────────────────────────────────
        static Dictionary<string, object> ReadValue(string key, string name)
        {
            if (key == "spi" || key == "special") return J.Obj("exists", true, "kind", "DWord", "data", Settings.Read(key, name));
            using (RegistryKey k = Registry.CurrentUser.OpenSubKey(key))
            {
                object v = k == null ? null : k.GetValue(name, null, RegistryValueOptions.DoNotExpandEnvironmentNames);
                if (v == null) return J.Obj("exists", false);
                RegistryValueKind kind = k.GetValueKind(name);
                object data = v is byte[] ? (object)Convert.ToBase64String((byte[])v) : v;
                return J.Obj("exists", true, "kind", kind.ToString(), "data", data);
            }
        }

        static string Signature(Dictionary<string, object> v)
        {
            object e, d;
            if (v == null || !v.TryGetValue("exists", out e) || !(e is bool) || !(bool)e) return "-";
            v.TryGetValue("data", out d);
            return Convert.ToString(d, CultureInfo.InvariantCulture);
        }

        static void PutValue(string key, string name, object value, RegistryValueKind kind)
        {
            if (key == "spi" || key == "special") { Settings.Put(key, name, Convert.ToInt32(value, CultureInfo.InvariantCulture)); return; }
            using (RegistryKey k = Registry.CurrentUser.CreateSubKey(key)) k.SetValue(name, value, kind);
        }

        static void RestoreValue(string id, Dictionary<string, object> original)
        {
            string[] p = id.Split('|');
            object e, d;
            if (original == null || !original.TryGetValue("exists", out e) || !(e is bool)) return;
            if (!(bool)e)
            {
                using (RegistryKey k = Registry.CurrentUser.OpenSubKey(p[0], true)) if (k != null) k.DeleteValue(p[1], false);
                return;
            }
            original.TryGetValue("data", out d);
            RegistryValueKind kind = (RegistryValueKind)Enum.Parse(typeof(RegistryValueKind), J.Str(original, "kind"));
            object value = d;
            if (kind == RegistryValueKind.Binary) value = Convert.FromBase64String((string)d);
            else if (kind == RegistryValueKind.DWord) value = Convert.ToInt32(d, CultureInfo.InvariantCulture);
            else if (kind == RegistryValueKind.QWord) value = Convert.ToInt64(d, CultureInfo.InvariantCulture);
            PutValue(p[0], p[1], value, kind);
        }

        // ── apply and restore ────────────────────────────────────────────────
        static Dictionary<string, object> Backup()
        {
            Dictionary<string, object> b = Store.Read(File_) ?? J.Obj("v", 1);
            if (J.Map(b, "originals") == null) b["originals"] = J.Obj();
            if (J.Map(b, "written") == null) b["written"] = J.Obj();
            return b;
        }

        public static List<string> ChangedByJylli() { return new List<string>(J.Map(Backup(), "originals").Keys); }

        /// Keys whose value is no longer what Jylli wrote: Windows or the user changed it since.
        public static List<object> ChangedSince(IEnumerable<string> keys)
        {
            Dictionary<string, object> written = J.Map(Backup(), "written");
            List<object> changed = new List<object>();
            foreach (string key in keys)
            {
                Dictionary<string, object> w = J.Map(written, key);
                if (w == null) continue;
                if (key == "wallpaper") { if (J.Str(w, "signature") != Wallpapers.Signature()) changed.Add(key); continue; }
                foreach (KeyValuePair<string, object> kv in w)
                {
                    string[] p = kv.Key.Split('|');
                    if (Signature(ReadValue(p[0], p[1])) != (string)kv.Value) { changed.Add(key); break; }
                }
            }
            return changed;
        }

        static void RestoreKey(Dictionary<string, object> backup, string key, List<object> notes)
        {
            Dictionary<string, object> originals = J.Map(backup, "originals"), written = J.Map(backup, "written");
            Dictionary<string, object> o = J.Map(originals, key);
            if (o == null) return;
            if (key == "wallpaper") { if (!Wallpapers.Restore(o)) notes.Add("spotlight"); }
            else foreach (KeyValuePair<string, object> kv in o) RestoreValue(kv.Key, kv.Value as Dictionary<string, object>);
            originals.Remove(key);
            written.Remove(key);
            Store.Write(File_, backup);
        }

        /// Makes Windows match `desired`. Returns { failed: [keys], notes: [..] }.
        public static Dictionary<string, object> Apply(Dictionary<string, object> desired, ICollection<string> only)
        {
            Dictionary<string, object> backup = Backup();
            Dictionary<string, object> originals = J.Map(backup, "originals"), written = J.Map(backup, "written");
            List<object> failed = new List<object>(), notes = new List<object>();
            bool touched = false;
            List<string> todo = new List<string>(Keys);
            foreach (string k in KeysOf(desired)) if (!todo.Contains(k)) todo.Add(k);
            foreach (string k in originals.Keys) if (!todo.Contains(k)) todo.Add(k);
            foreach (string key in todo)
            {
                if (only != null && !only.Contains(key)) continue;
                bool wanted = key == "wallpaper" ? J.Map(desired, key) != null : Writes(key, desired).Count > 0;
                if (!wanted && !originals.ContainsKey(key)) continue;
                string k = key;
                bool ok = Guard.Run("system." + k, delegate
                {
                    if (!wanted) { RestoreKey(backup, k, notes); touched = true; return; }
                    if (k == "wallpaper")
                    {
                        if (!originals.ContainsKey(k)) { originals[k] = Wallpapers.Capture("wallpapers"); Store.Write(File_, backup); }
                        Wallpapers.Apply(J.Map(desired, k));
                        written[k] = J.Obj("signature", Wallpapers.Signature());
                    }
                    else
                    {
                        List<Write> writes = Writes(k, desired);
                        if (!originals.ContainsKey(k))
                        {
                            Dictionary<string, object> o = J.Obj();
                            foreach (Write w in writes) o[w.Id] = ReadValue(w.Key, w.Name);
                            originals[k] = o;
                            Store.Write(File_, backup);   // the original is on disk before anything changes
                        }
                        Dictionary<string, object> sig = J.Obj();
                        foreach (Write w in writes)
                        {
                            PutValue(w.Key, w.Name, w.Value, w.Kind);
                            string now = Signature(ReadValue(w.Key, w.Name));
                            string want = Signature(J.Obj("exists", true, "data", w.Value is byte[] ? (object)Convert.ToBase64String((byte[])w.Value) : w.Value));
                            if (now != want) throw new InvalidOperationException("read back differs: " + w.Name);
                            sig[w.Id] = now;
                        }
                        written[k] = sig;
                    }
                    Store.Write(File_, backup);
                    touched = true;
                });
                if (!ok) failed.Add(key);
            }
            if (touched) Announce();
            return J.Obj("failed", failed, "notes", notes);
        }

        // ── the state right before a trial, so "put back" returns exactly to it ──
        public static Dictionary<string, object> Snapshot(Dictionary<string, object> desired, IEnumerable<string> keys)
        {
            Dictionary<string, object> backup = Backup(), originals = J.Map(backup, "originals"), written = J.Map(backup, "written"), snap = J.Obj();
            foreach (string key in keys)
            {
                bool had = originals.ContainsKey(key);
                Dictionary<string, object> entry = J.Obj("had", had, "written", had && written.ContainsKey(key) ? written[key] : null);
                if (key == "wallpaper") entry["wallpaper"] = Wallpapers.Capture("wallpapers-trial");
                else
                {
                    Dictionary<string, object> values = J.Obj();
                    foreach (Write w in Writes(key, desired)) values[w.Id] = ReadValue(w.Key, w.Name);
                    if (had) foreach (string id in J.Map(originals, key).Keys) { string[] p = id.Split('|'); values[id] = ReadValue(p[0], p[1]); }
                    entry["values"] = values;
                }
                snap[key] = entry;
            }
            return snap;
        }

        public static List<object> PutBack(Dictionary<string, object> snap)
        {
            Dictionary<string, object> backup = Backup(), originals = J.Map(backup, "originals"), written = J.Map(backup, "written");
            List<object> failed = new List<object>();
            if (snap == null) return failed;
            foreach (string key in new List<string>(snap.Keys))
            {
                Dictionary<string, object> entry = J.Map(snap, key);
                string k = key;
                if (!Guard.Run("system." + k, delegate
                {
                    Dictionary<string, object> wall = J.Map(entry, "wallpaper"), values = J.Map(entry, "values");
                    if (wall != null) Wallpapers.Restore(wall);
                    if (values != null) foreach (KeyValuePair<string, object> kv in values) RestoreValue(kv.Key, kv.Value as Dictionary<string, object>);
                    if (J.Bool(entry, "had") == true) { if (J.Map(entry, "written") != null) written[k] = J.Map(entry, "written"); }
                    else { originals.Remove(k); written.Remove(k); }
                    Store.Write(File_, backup);
                })) failed.Add(key);
            }
            Announce();
            return failed;
        }

        /// Puts every original back.
        public static Dictionary<string, object> RestoreAll() { return Apply(J.Obj(), null); }

        /// Tells running programs to read the colours again. On a worker thread: one hung window must not stall the helper.
        static void Announce()
        {
            Thread t = new Thread(delegate()
            {
                IntPtr r;
                Native.SendMessageTimeout((IntPtr)0xffff, 0x001A, IntPtr.Zero, "ImmersiveColorSet", 2, 500, out r);
                Native.SendMessageTimeout((IntPtr)0xffff, 0x001A, IntPtr.Zero, "WindowsThemeElement", 2, 500, out r);
                Native.SendMessageTimeout((IntPtr)0xffff, 0x001A, IntPtr.Zero, "TraySettings", 2, 500, out r);        // taskbar and Start
                Native.SendMessageTimeout((IntPtr)0xffff, 0x001A, IntPtr.Zero, "ShellState", 2, 500, out r);          // Explorer's view
                Settings.SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero);                                     // desktop icons
            });
            t.IsBackground = true;
            t.Start();
        }

        static int Dword(string key, string name, int fallback)
        {
            using (RegistryKey k = Registry.CurrentUser.OpenSubKey(key))
            {
                object v = k == null ? null : k.GetValue(name);
                return v is int ? (int)v : fallback;
            }
        }

        public static bool AppsLight() { return Dword(Personalize, "AppsUseLightTheme", 1) != 0; }
        public static bool Transparency() { return Dword(Personalize, "EnableTransparency", 1) != 0; }

        public static Dictionary<string, object> Current()
        {
            int abgr = Dword(Accent, "AccentColorMenu", Dword(Dwm, "AccentColor", unchecked((int)0xFFD47800)));
            string accent = "#" + (abgr & 255).ToString("x2") + ((abgr >> 8) & 255).ToString("x2") + ((abgr >> 16) & 255).ToString("x2");
            return J.Obj("appsLight", AppsLight(), "systemLight", Dword(Personalize, "SystemUsesLightTheme", 1) != 0, "accent", accent,
                "accentOnTaskbar", Dword(Personalize, "ColorPrevalence", 0) != 0, "accentOnTitles", Dword(Dwm, "ColorPrevalence", 0) != 0,
                "transparency", Transparency(), "backgroundType", Wallpapers.BackgroundType(), "position", Wallpapers.Position(), "monitors", Wallpapers.Monitors(),
                "settings", Settings.Current());
        }
    }
}
