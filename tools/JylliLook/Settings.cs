// The Windows settings listed in lib/look/settings.json (built into this exe): the only registry values and system parameters
// the helper may change by id. A value arrives as the option name, true/false or a number; anything else is ignored.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace JylliLook
{
    static class Settings
    {
        public const string Prefix = "set:";
        static readonly Dictionary<string, Dictionary<string, object>> byId = new Dictionary<string, Dictionary<string, object>>();
        static readonly Dictionary<string, object> keys;
        public static readonly List<string> Ids = new List<string>();

        static Settings()
        {
            using (Stream s = typeof(Settings).Assembly.GetManifestResourceStream("settings.json"))
            using (StreamReader r = new StreamReader(s))
            {
                Dictionary<string, object> doc = J.Parse(r.ReadToEnd());
                keys = J.Map(doc, "keys");
                foreach (object o in J.List(doc, "settings"))
                {
                    Dictionary<string, object> e = (Dictionary<string, object>)o;
                    byId[J.Str(e, "id")] = e;
                    Ids.Add(J.Str(e, "id"));
                }
            }
        }

        public static bool Has(string key) { return key != null && key.StartsWith(Prefix) && byId.ContainsKey(key.Substring(Prefix.Length)); }

        /// Where one setting's value lives: a registry value, "spi|id" or "special|id".
        public static bool Target(string id, out string key, out string name)
        {
            key = name = null;
            Dictionary<string, object> e;
            if (!byId.TryGetValue(id, out e)) return false;
            List<object> reg = J.List(e, "reg");
            if (reg.Count == 2) { key = J.Str(keys, (string)reg[0]); name = (string)reg[1]; }
            else { key = e.ContainsKey("spi") ? "spi" : "special"; name = id; }
            return true;
        }

        /// The number to write for a wanted value, or null when the value does not fit the setting.
        public static int? Number(string id, object value)
        {
            Dictionary<string, object> e;
            if (value == null || !byId.TryGetValue(id, out e)) return null;
            List<object> range = J.List(e, "range");
            if (range.Count == 2)
            {
                if (!(value is int || value is long || value is decimal || value is double)) return null;
                int n = Convert.ToInt32(value, CultureInfo.InvariantCulture);
                return Math.Max(Convert.ToInt32(range[0]), Math.Min(Convert.ToInt32(range[1]), n));
            }
            Dictionary<string, object> values = J.Map(e, "values");
            if (value is bool) { string b = (bool)value ? "true" : "false"; return values == null ? ((bool)value ? 1 : 0) : values.ContainsKey(b) ? (int?)Convert.ToInt32(values[b]) : null; }
            string s = value as string;
            return values != null && s != null && values.ContainsKey(s) ? (int?)Convert.ToInt32(values[s]) : null;
        }

        static object Meaning(Dictionary<string, object> e, int? number)
        {
            object def = e["def"];
            if (number == null) return def;
            if (e.ContainsKey("range")) return number.Value;
            Dictionary<string, object> values = J.Map(e, "values");
            if (values == null) return number.Value != 0;
            foreach (KeyValuePair<string, object> kv in values)
                if (Convert.ToInt32(kv.Value) == number.Value) return def is bool ? (object)(kv.Key == "true") : kv.Key;
            return def;
        }

        /// What every setting is set to now.
        public static Dictionary<string, object> Current()
        {
            Dictionary<string, object> all = J.Obj();
            foreach (string id in Ids)
            {
                try
                {
                    string key, name;
                    Target(id, out key, out name);
                    int? n = null;
                    if (key == "spi" || key == "special") n = Read(key, id);
                    else using (RegistryKey k = Registry.CurrentUser.OpenSubKey(key)) { object v = k == null ? null : k.GetValue(name); if (v is int) n = (int)v; }
                    all[id] = Meaning(byId[id], n);
                }
                catch (Exception e) { Log.Write("read setting " + id + ": " + e.Message); }
            }
            return all;
        }

        // ── system parameters and the two shell switches ─────────────────────
        [DllImport("user32.dll", SetLastError = true)] static extern bool SystemParametersInfo(uint action, uint ui, IntPtr pv, uint flags);
        [DllImport("shell32.dll")] static extern IntPtr SHAppBarMessage(uint message, ref APPBARDATA data);
        [DllImport("shell32.dll")] public static extern void SHChangeNotify(int eventId, uint flags, IntPtr a, IntPtr b);

        [StructLayout(LayoutKind.Sequential)]
        struct APPBARDATA { public int cbSize; public IntPtr hWnd; public uint uCallbackMessage, uEdge; public Native.RECT rc; public IntPtr lParam; }

        static uint Code(Dictionary<string, object> e, int i) { return Convert.ToUInt32((string)J.List(e, "spi")[i], 16); }

        public static int Read(string kind, string id)
        {
            if (kind == "spi")
            {
                IntPtr p = Marshal.AllocHGlobal(8);
                try
                {
                    Marshal.WriteInt64(p, 0);
                    if (!SystemParametersInfo(Code(byId[id], 0), 0, p, 0)) throw new InvalidOperationException("cannot read " + id);
                    return Marshal.ReadInt32(p);
                }
                finally { Marshal.FreeHGlobal(p); }
            }
            if (id == "taskbarAutoHide")
            {
                APPBARDATA a = new APPBARDATA();
                a.cbSize = Marshal.SizeOf(typeof(APPBARDATA));
                return ((long)SHAppBarMessage(4, ref a) & 1) != 0 ? 1 : 0;
            }
            using (RegistryKey k = Registry.CurrentUser.OpenSubKey(J.Str(keys, "ADV")))
            {
                object v = k == null ? null : k.GetValue("HideIcons");
                return v is int && (int)v != 0 ? 0 : 1;
            }
        }

        public static void Put(string kind, string id, int value)
        {
            if (kind == "spi")
            {
                bool ui = (string)J.List(byId[id], "spi")[2] == "ui";
                if (!SystemParametersInfo(Code(byId[id], 1), ui ? (uint)value : 0, ui ? IntPtr.Zero : (IntPtr)value, 3))
                    throw new InvalidOperationException("Windows refused " + id);
                return;
            }
            if (id == "taskbarAutoHide")
            {
                APPBARDATA a = new APPBARDATA();
                a.cbSize = Marshal.SizeOf(typeof(APPBARDATA));
                a.hWnd = Native.FindWindow("Shell_TrayWnd", null);
                a.lParam = (IntPtr)(value != 0 ? 1 : 2);       // auto-hide, or always on top
                SHAppBarMessage(10, ref a);
                return;
            }
            if (Read(kind, id) == value) return;
            IntPtr view = DesktopView();
            if (view == IntPtr.Zero) throw new InvalidOperationException("the desktop was not found");
            Native.SendMessage(view, 0x111, (IntPtr)0x7402, IntPtr.Zero);       // Explorer's own "Show desktop icons" command
        }

        static IntPtr DesktopView()
        {
            IntPtr view = Native.FindWindowEx(Native.FindWindow("Progman", null), IntPtr.Zero, "SHELLDLL_DefView", null);
            if (view != IntPtr.Zero) return view;
            Native.EnumWindows(delegate(IntPtr h, IntPtr l)
            {
                IntPtr v = Native.FindWindowEx(h, IntPtr.Zero, "SHELLDLL_DefView", null);
                if (v != IntPtr.Zero) view = v;
                return view == IntPtr.Zero;
            }, IntPtr.Zero);
            return view;
        }
    }
}
