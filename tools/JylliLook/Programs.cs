// Which process owns a window, and whether Jylli may touch it: never elevated or protected processes, games or anti-cheat.
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

namespace JylliLook
{
    class Proc
    {
        public uint Pid;
        public string Exe = "";      // lower-case file name
        public string Path = "";
        public long Started;
        public bool Reachable;       // false = elevated or protected
    }

    static class Programs
    {
        static readonly HashSet<string> Never = new HashSet<string>(new string[] {
            "jylli tool.exe", "jyllilook.exe", "jyllisensor.exe", "nvidia overlay.exe", "nvidia app.exe", "gamebar.exe", "gamebarftserver.exe",
            "easyanticheat.exe", "easyanticheat_eos.exe", "beservice.exe", "vgtray.exe", "vgc.exe", "faceitclient.exe",
            "textinputhost.exe", "startmenuexperiencehost.exe", "searchhost.exe", "shellexperiencehost.exe", "lockapp.exe", "logonui.exe",
            "gta5.exe", "gta5_enhanced.exe", "fivem.exe", "cs2.exe", "valorant-win64-shipping.exe", "fortniteclient-win64-shipping.exe", "r5apex.exe", "rocketleague.exe"
        }, StringComparer.OrdinalIgnoreCase);

        static readonly string[] GameFolders = { "\\steamapps\\common\\", "\\epic games\\", "\\xboxgames\\", "\\riot games\\", "\\fivem\\fivem.app\\" };

        public static bool IsNever(Proc p)
        {
            if (Never.Contains(p.Exe) || (p.Exe.StartsWith("fivem_") && p.Exe.EndsWith(".exe"))) return true;
            string path = p.Path.ToLowerInvariant();
            foreach (string f in GameFolders) if (path.Contains(f)) return true;
            return false;
        }

        static int Integrity(IntPtr process)
        {
            IntPtr token;
            if (!Native.OpenProcessToken(process, 0x0008, out token)) return int.MaxValue;
            try
            {
                int needed;
                Native.GetTokenInformation(token, 25, IntPtr.Zero, 0, out needed);
                if (needed <= 0) return int.MaxValue;
                IntPtr buf = Marshal.AllocHGlobal(needed);
                try
                {
                    if (!Native.GetTokenInformation(token, 25, buf, needed, out needed)) return int.MaxValue;
                    IntPtr sid = Marshal.ReadIntPtr(buf);
                    int count = Marshal.ReadByte(Native.GetSidSubAuthorityCount(sid));
                    return Marshal.ReadInt32(Native.GetSidSubAuthority(sid, (uint)(count - 1)));
                }
                finally { Marshal.FreeHGlobal(buf); }
            }
            finally { Native.CloseHandle(token); }
        }

        public static Proc Of(uint pid)
        {
            Proc p = new Proc();
            p.Pid = pid;
            IntPtr h = Native.OpenProcess(0x1000, false, pid);      // PROCESS_QUERY_LIMITED_INFORMATION
            if (h == IntPtr.Zero) return p;
            try
            {
                StringBuilder s = new StringBuilder(1024);
                int size = s.Capacity;
                if (Native.QueryFullProcessImageName(h, 0, s, ref size))
                {
                    p.Path = s.ToString();
                    p.Exe = System.IO.Path.GetFileName(p.Path).ToLowerInvariant();
                }
                long c, e, k, u;
                if (Native.GetProcessTimes(h, out c, out e, out k, out u)) p.Started = c;
                p.Reachable = p.Exe.Length > 0 && Integrity(h) <= 0x2000;   // medium or lower
            }
            finally { Native.CloseHandle(h); }
            return p;
        }

        /// The process a window belongs to. Store apps are drawn inside a shared host window, so their child tells the real one.
        public static Proc OfWindow(IntPtr window)
        {
            uint pid;
            Native.GetWindowThreadProcessId(window, out pid);
            Proc p = Of(pid);
            if (p.Exe != "applicationframehost.exe") return p;
            IntPtr core = Native.FindWindowEx(window, IntPtr.Zero, "Windows.UI.Core.CoreWindow", null);
            if (core == IntPtr.Zero) return p;
            Native.GetWindowThreadProcessId(core, out pid);
            Proc inner = Of(pid);
            if (inner.Exe.Length > 0) { inner.Pid = p.Pid; inner.Started = p.Started; inner.Reachable = p.Reachable; return inner; }
            return p;
        }

        /// A window that covers its whole monitor without a title bar is a full-screen game or video.
        public static bool IsFullscreen(IntPtr h)
        {
            if ((Native.Style(h) & Native.WS_CAPTION) == Native.WS_CAPTION) return false;
            Native.RECT r;
            if (!Native.GetWindowRect(h, out r)) return false;
            Native.MONITORINFO mi = new Native.MONITORINFO();
            mi.cbSize = Marshal.SizeOf(typeof(Native.MONITORINFO));
            if (!Native.GetMonitorInfo(Native.MonitorFromWindow(h, 2), ref mi)) return false;
            return r.Left <= mi.rcMonitor.Left && r.Top <= mi.rcMonitor.Top && r.Right >= mi.rcMonitor.Right && r.Bottom >= mi.rcMonitor.Bottom;
        }
    }
}
