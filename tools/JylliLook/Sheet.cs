// The "glass sheet": our own window kept directly behind another program's see-through window. It is never activated, never
// in Alt+Tab, and nothing is loaded into the other program. Two kinds: Acrylic blur with a tint, or a plain colour wash.
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Windows.Forms;

namespace JylliLook
{
    class Sheet : Form
    {
        public readonly bool Blur;
        Color tint = Color.Black;
        int alpha, corner = 2;
        bool? dark;
        bool shown;

        public Sheet(bool blur)
        {
            Blur = blur;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            ShowInTaskbar = false;
            Text = "Jylli glass";
            Bounds = new Rectangle(-32000, -32000, 10, 10);
        }

        protected override bool ShowWithoutActivation { get { return true; } }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams p = base.CreateParams;
                p.Style = unchecked((int)0x80000000);                       // WS_POPUP
                p.ExStyle |= (int)(Native.WS_EX_TOOLWINDOW | Native.WS_EX_NOACTIVATE);
                if (!Blur) p.ExStyle |= (int)(Native.WS_EX_LAYERED | Native.WS_EX_TRANSPARENT);
                return p;
            }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            Native.Attr(Handle, Native.DWMWA_BORDER, Native.COLOR_NONE);
            if (!Blur) return;
            Native.MARGINS m = new Native.MARGINS();
            m.l = m.r = m.t = m.b = -1;
            Native.DwmExtendFrameIntoClientArea(Handle, ref m);
            Native.Attr(Handle, Native.DWMWA_BACKDROP, 3);
        }

        public void Look(Color color, int alpha0to255, bool darkMode, int cornerPreference)
        {
            if (!IsHandleCreated) CreateHandle();
            if (color != tint || alpha0to255 != alpha)
            {
                tint = color; alpha = alpha0to255;
                if (!Blur) Native.SetLayeredWindowAttributes(Handle, 0, (byte)alpha, 2);
                Invalidate();
            }
            if (darkMode != dark) { dark = darkMode; Native.Attr(Handle, Native.DWMWA_DARK, darkMode ? 1 : 0); }
            if (cornerPreference != corner) { corner = cornerPreference; Native.Attr(Handle, Native.DWMWA_CORNER, corner); }
        }

        public void Behind(IntPtr target, Native.RECT r)
        {
            Show(target, r);
            if (shown) return;
            shown = true;
            if (!Blur) return;
            // Windows paints the backdrop of a window it thinks is inactive as a flat colour. Telling our own sheet it is active,
            // then showing it once more, makes the blur real (measured on build 26300; a topmost probe window hid this).
            Native.SendMessage(Handle, 0x86, (IntPtr)1, IntPtr.Zero);                 // WM_NCACTIVATE
            Native.ShowWindow(Handle, 0);
            Show(target, r);
            Native.SendMessage(Handle, 0x86, (IntPtr)1, IntPtr.Zero);
        }

        void Show(IntPtr target, Native.RECT r)
        {
            Native.SetWindowPos(Handle, target, r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top,
                Native.SWP_NOACTIVATE | Native.SWP_NOOWNERZORDER | Native.SWP_NOSENDCHANGING | Native.SWP_SHOWWINDOW);
        }

        public void HideSheet() { shown = false; if (IsHandleCreated) Native.ShowWindow(Handle, 0); }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == 0x84) { m.Result = (IntPtr)(-1); return; }      // WM_NCHITTEST: HTTRANSPARENT
            if (m.Msg == 0x21) { m.Result = (IntPtr)3; return; }         // WM_MOUSEACTIVATE: MA_NOACTIVATE
            base.WndProc(ref m);
        }

        protected override void OnPaintBackground(PaintEventArgs e) { if (!Blur) e.Graphics.Clear(tint); }

        protected override void OnPaint(PaintEventArgs e)
        {
            if (!Blur) return;
            // A premultiplied 32-bit fill copied with BitBlt keeps its alpha inside the extended frame.
            int w = Math.Max(1, ClientSize.Width), h = Math.Max(1, ClientSize.Height);
            using (Bitmap b = new Bitmap(w, h, PixelFormat.Format32bppPArgb))
            {
                using (Graphics g = Graphics.FromImage(b)) g.Clear(Color.FromArgb(alpha, tint));
                IntPtr bmp = b.GetHbitmap(Color.FromArgb(0));
                IntPtr dc = e.Graphics.GetHdc();
                IntPtr mem = Native.CreateCompatibleDC(dc);
                IntPtr old = Native.SelectObject(mem, bmp);
                Native.BitBlt(dc, 0, 0, w, h, mem, 0, 0, 0x00CC0020);
                Native.SelectObject(mem, old);
                Native.DeleteDC(mem);
                Native.DeleteObject(bmp);
                e.Graphics.ReleaseHdc(dc);
            }
        }

        protected override void OnSizeChanged(EventArgs e) { base.OnSizeChanged(e); Invalidate(); }
    }
}
