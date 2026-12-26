// Wallpaper through IDesktopWallpaper (documented, per monitor). The original picture is copied before the first change,
// because the user's file may be gone by the time it is put back.
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace JylliLook
{
    [StructLayout(LayoutKind.Sequential)] struct WRect { public int Left, Top, Right, Bottom; }

    [ComImport, Guid("B92B56A9-8B55-4E14-9A89-0199BBB6F93B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IDesktopWallpaper
    {
        void SetWallpaper([MarshalAs(UnmanagedType.LPWStr)] string monitor, [MarshalAs(UnmanagedType.LPWStr)] string wallpaper);
        [return: MarshalAs(UnmanagedType.LPWStr)] string GetWallpaper([MarshalAs(UnmanagedType.LPWStr)] string monitor);
        [return: MarshalAs(UnmanagedType.LPWStr)] string GetMonitorDevicePathAt(uint index);
        uint GetMonitorDevicePathCount();
        WRect GetMonitorRECT([MarshalAs(UnmanagedType.LPWStr)] string monitor);
        void SetBackgroundColor(uint color);
        uint GetBackgroundColor();
        void SetPosition(int position);
        int GetPosition();
        void SetSlideshow(IShellItemArray items);
        IShellItemArray GetSlideshow();
        void SetSlideshowOptions(int options, uint tick);
        void GetSlideshowOptions(out int options, out uint tick);
        void AdvanceSlideshow([MarshalAs(UnmanagedType.LPWStr)] string monitor, int direction);
        int GetStatus();
        void Enable([MarshalAs(UnmanagedType.Bool)] bool enable);
    }

    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellItem
    {
        void BindToHandler(IntPtr bc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
        void GetParent(out IShellItem parent);
        [return: MarshalAs(UnmanagedType.LPWStr)] string GetDisplayName(uint sigdn);
        void GetAttributes(uint mask, out uint attributes);
        void Compare(IShellItem other, uint hint, out int order);
    }

    [ComImport, Guid("B63EA76D-1F85-456F-A19C-48159EFA858B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellItemArray
    {
        void BindToHandler(IntPtr bc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
        void GetPropertyStore(int flags, ref Guid riid, out IntPtr ppv);
        void GetPropertyDescriptionList(IntPtr key, ref Guid riid, out IntPtr ppv);
        void GetAttributes(int flags, uint mask, out uint attributes);
        uint GetCount();
        IShellItem GetItemAt(uint index);
        void EnumItems(out IntPtr items);
    }

    static class Wallpapers
    {
        [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
        static extern void SHCreateItemFromParsingName(string path, IntPtr bc, ref Guid riid, out IShellItem item);
        [DllImport("shell32.dll", PreserveSig = false)]
        static extern void SHCreateShellItemArrayFromShellItem(IShellItem item, ref Guid riid, out IShellItemArray array);

        public static readonly string[] Positions = { "center", "tile", "stretch", "fit", "fill", "span" };

        static IDesktopWallpaper Open()
        {
            return (IDesktopWallpaper)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("C2CF3110-460E-4fc1-B9D0-8A1C0C9CC4BD")));
        }

        /// 0 picture, 1 solid colour, 2 slideshow, 3 Windows Spotlight
        public static int BackgroundType()
        {
            object v = Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Explorer\Wallpapers", "BackgroundType", 0);
            return v is int ? (int)v : 0;
        }

        public static List<object> Monitors()
        {
            IDesktopWallpaper w = Open();
            List<object> list = new List<object>();
            uint n = w.GetMonitorDevicePathCount();
            for (uint i = 0; i < n; i++)
            {
                string id = w.GetMonitorDevicePathAt(i);
                if (string.IsNullOrEmpty(id)) continue;
                WRect r;
                try { r = w.GetMonitorRECT(id); }
                catch (COMException) { continue; }   // a monitor that is remembered but not attached
                if (r.Right <= r.Left) continue;
                Native.RECT nr = new Native.RECT(); nr.Left = r.Left; nr.Top = r.Top; nr.Right = r.Right; nr.Bottom = r.Bottom;
                uint dx = 96, dy = 96;
                try { Native.GetDpiForMonitor(Native.MonitorFromRect(ref nr, 2), 0, out dx, out dy); } catch (Exception) { }
                string path = "";
                try { path = w.GetWallpaper(id) ?? ""; } catch (COMException) { }
                list.Add(J.Obj("id", id, "x", r.Left, "y", r.Top, "w", r.Right - r.Left, "h", r.Bottom - r.Top, "scale", (int)Math.Round(dx * 100.0 / 96), "path", path));
            }
            return list;
        }

        public static string Position() { int p = Open().GetPosition(); return p >= 0 && p < Positions.Length ? Positions[p] : "fill"; }

        public static Dictionary<string, object> Capture(string folder)
        {
            IDesktopWallpaper w = Open();
            int type = BackgroundType();
            string copies = Store.PathOf(folder);
            Directory.CreateDirectory(copies);
            List<object> monitors = new List<object>();
            int n = 0;
            foreach (Dictionary<string, object> m in Monitors())
            {
                string path = (string)m["path"], copy = "";
                if (path.Length > 0 && File.Exists(path))
                {
                    copy = Path.Combine(copies, "original" + (n++) + Path.GetExtension(path));
                    File.Copy(path, copy, true);
                }
                monitors.Add(J.Obj("id", m["id"], "path", path, "copy", copy));
            }
            Dictionary<string, object> s = J.Obj("type", type, "position", w.GetPosition(), "color", (long)w.GetBackgroundColor(), "monitors", monitors);
            if (type == 2)
            {
                IShellItemArray items = w.GetSlideshow();
                List<object> paths = new List<object>();
                for (uint i = 0; i < items.GetCount() && i < 64; i++) paths.Add(items.GetItemAt(i).GetDisplayName(0x80058000));
                int options; uint tick;
                w.GetSlideshowOptions(out options, out tick);
                s["slides"] = paths; s["options"] = options; s["tick"] = (long)tick;
            }
            return s;
        }

        /// Returns false when the original was Windows Spotlight, which no documented call can switch back on.
        public static bool Restore(Dictionary<string, object> s)
        {
            IDesktopWallpaper w = Open();
            w.SetPosition(J.Int(s, "position", 4, 0, 5));
            object color;
            if (s.TryGetValue("color", out color)) w.SetBackgroundColor(unchecked((uint)Convert.ToInt64(color)));
            int type = J.Int(s, "type", 0, 0, 3);
            List<object> slides = J.List(s, "slides");
            if (type == 2 && slides.Count > 0)
            {
                string folder = slides[0] as string;
                if (folder != null && File.Exists(folder)) folder = Path.GetDirectoryName(folder);
                if (folder != null && Directory.Exists(folder))
                {
                    Guid item = typeof(IShellItem).GUID, array = typeof(IShellItemArray).GUID;
                    IShellItem it; IShellItemArray arr;
                    SHCreateItemFromParsingName(folder, IntPtr.Zero, ref item, out it);
                    SHCreateShellItemArrayFromShellItem(it, ref array, out arr);
                    w.SetSlideshow(arr);
                    w.SetSlideshowOptions(J.Int(s, "options", 0, 0, 1), (uint)J.Int(s, "tick", 1800000, 1000, int.MaxValue));
                    return true;
                }
            }
            foreach (object o in J.List(s, "monitors"))
            {
                Dictionary<string, object> m = o as Dictionary<string, object>;
                if (m == null) continue;
                string path = J.Str(m, "path"), copy = J.Str(m, "copy");
                if (!string.IsNullOrEmpty(path) && !File.Exists(path)) path = !string.IsNullOrEmpty(copy) && File.Exists(copy) ? copy : "";
                try { w.SetWallpaper(J.Str(m, "id"), path ?? ""); }
                catch (COMException e) { Log.Write("wallpaper restore: " + e.Message); }
            }
            return type != 3;
        }

        /// desired: { position, items: [ { monitor: id or "*", path } ] }
        public static void Apply(Dictionary<string, object> desired)
        {
            IDesktopWallpaper w = Open();
            int position = Array.IndexOf(Positions, J.Str(desired, "position"));
            if (position >= 0) w.SetPosition(position);
            foreach (object o in J.List(desired, "items"))
            {
                Dictionary<string, object> it = o as Dictionary<string, object>;
                string path = J.Str(it, "path"), monitor = J.Str(it, "monitor");
                if (string.IsNullOrEmpty(path) || !Path.IsPathRooted(path) || !File.Exists(path)) throw new FileNotFoundException("wallpaper file missing");
                string ext = Path.GetExtension(path).ToLowerInvariant();
                if (ext != ".jpg" && ext != ".jpeg" && ext != ".png" && ext != ".bmp") throw new ArgumentException("not a picture");
                w.SetWallpaper(string.IsNullOrEmpty(monitor) || monitor == "*" ? null : monitor, path);
            }
        }

        /// What is on screen now, to notice that somebody else changed it since.
        public static string Signature()
        {
            List<string> parts = new List<string>();
            foreach (Dictionary<string, object> m in Monitors()) parts.Add(((string)m["path"]).ToLowerInvariant());
            return Position() + "|" + string.Join("|", parts.ToArray());
        }
    }
}
