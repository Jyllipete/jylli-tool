// Experimental, off by default: a see-through taskbar. The whole bar fades, icons included. It uses the documented opacity
// call on Explorer's own window, which Microsoft does not describe for the taskbar, and Explorer drops it when it restarts.
using System;
using System.Collections.Generic;

namespace JylliLook
{
    static class Taskbar
    {
        const string Flag = "taskbar.json";

        static List<IntPtr> Bars()
        {
            List<IntPtr> bars = new List<IntPtr>();
            Native.EnumWindows(delegate(IntPtr h, IntPtr l)
            {
                string c = Native.ClassOf(h);
                if (c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd") bars.Add(h);
                return true;
            }, IntPtr.Zero);
            return bars;
        }

        /// opacity 60..99; anything else puts the bar back.
        public static void Apply(int opacity)
        {
            if (opacity < 60 || opacity > 99) { Restore(); return; }
            Store.Write(Flag, J.Obj("on", true));
            foreach (IntPtr h in Bars())
            {
                long ex = Native.ExStyle(h);
                Native.SetWindowLongPtrW(h, Native.GWL_EXSTYLE, (IntPtr)(ex | Native.WS_EX_LAYERED));
                if (!Native.SetLayeredWindowAttributes(h, 0, (byte)Math.Round(opacity * 2.55), 2)) throw new InvalidOperationException("taskbar opacity not accepted");
            }
        }

        /// Only touches the bar when this helper changed it: another program's taskbar effect is left alone.
        public static void Restore()
        {
            if (Store.Read(Flag) == null) return;
            foreach (IntPtr h in Bars())
            {
                Native.SetLayeredWindowAttributes(h, 0, 255, 2);
                Native.SetWindowLongPtrW(h, Native.GWL_EXSTYLE, (IntPtr)(Native.ExStyle(h) & ~Native.WS_EX_LAYERED));
                Native.RedrawWindow(h, IntPtr.Zero, IntPtr.Zero, 0x485);
            }
            Store.Delete(Flag);
        }
    }
}
