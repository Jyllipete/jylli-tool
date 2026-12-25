// The stage on the left: the app's own lock, rendered ahead of time (render-stage.js). Metal and accent light are separate pictures,
// so the light takes the user's theme colour. It seats one ring at a time as the install progresses; a new install also sounds.
using System;
using System.Collections.Generic;
using System.IO;
using System.Media;
using System.Reflection;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;

namespace JylliSetup
{
    partial class SetupWindow
    {
        // the frames where a ring lands (render-stage.js prints them); the last frame is the closed lock
        static readonly int[] Seats = { 6, 25, 44, 63 };

        readonly List<byte[]> metal = new List<byte[]>(), light = new List<byte[]>();
        readonly DispatcherTimer stageTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(50) };
        WriteableBitmap stageBitmap;
        Color stageAccent;
        int stageShown = -1, stageTarget;
        bool muted;
        SoundPlayer player;

        int LastFrame { get { return metal.Count - 1; } }
        bool Sounds { get { return mode == Mode.Install && motion && !muted; } }

        void LoadStage()
        {
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("stage.bin"))
            using (BinaryReader r = new BinaryReader(s))
            {
                int n = r.ReadInt32();
                for (int i = 0; i < n; i++)
                {
                    metal.Add(r.ReadBytes(r.ReadInt32()));
                    light.Add(r.ReadBytes(r.ReadInt32()));
                }
            }
            stageAccent = (Color)w.Resources["AccentColor"];
            stageTimer.Tick += delegate { StageStep(); };
            // a new install and an update start with the rings loose; the rest show the lock as it stands, closed
            ShowFrame(mode == Mode.Install || mode == Mode.Update ? 0 : LastFrame);
            stageTarget = stageShown;
        }

        static byte[] Pixels(byte[] jpeg, PixelFormat format, int bytesPerPixel, out int width, out int height)
        {
            BitmapImage image = new BitmapImage();
            using (MemoryStream m = new MemoryStream(jpeg))
            {
                image.BeginInit();
                image.CacheOption = BitmapCacheOption.OnLoad;
                image.StreamSource = m;
                image.EndInit();
            }
            FormatConvertedBitmap converted = new FormatConvertedBitmap(image, format, null, 0);
            width = converted.PixelWidth;
            height = converted.PixelHeight;
            byte[] pixels = new byte[width * height * bytesPerPixel];
            converted.CopyPixels(pixels, width * bytesPerPixel, 0);
            return pixels;
        }

        void ShowFrame(int frame)
        {
            if (frame == stageShown || frame < 0 || frame >= metal.Count) return;
            stageShown = frame;
            int width, height, lw, lh;
            byte[] p = Pixels(metal[frame], PixelFormats.Bgr32, 4, out width, out height);
            byte[] l = Pixels(light[frame], PixelFormats.Gray8, 1, out lw, out lh);
            int r = stageAccent.R, g = stageAccent.G, b = stageAccent.B;
            for (int i = 0, j = 0; i < p.Length && j < l.Length; i += 4, j++)
            {
                int k = l[j];
                if (k == 0) continue;
                p[i] = (byte)Math.Min(255, p[i] + k * b / 255);
                p[i + 1] = (byte)Math.Min(255, p[i + 1] + k * g / 255);
                p[i + 2] = (byte)Math.Min(255, p[i + 2] + k * r / 255);
            }
            if (stageBitmap == null)
            {
                stageBitmap = new WriteableBitmap(width, height, 96, 96, PixelFormats.Bgr32, null);
                G<Image>("Stage").Source = stageBitmap;
            }
            stageBitmap.WritePixels(new Int32Rect(0, 0, width, height), p, width * 4, 0);
        }

        /// <summary>Progress 0..1 of the running job. Removing leaves the picture still.</summary>
        void StageTo(double progress)
        {
            if (mode == Mode.Uninstall) return;
            stageTarget = Math.Max(stageTarget, (int)Math.Round(progress * LastFrame));
            if (!motion) ShowFrame(stageTarget);
            else stageTimer.Start();
        }

        void StagePage()
        {
            if (mode == Mode.Uninstall || metal.Count == 0) return;
            if (page == PageId.Progress)
            {
                Play("start.wav");
                stageTarget = 0;
                ShowFrame(0);
                StageTo(0);
            }
            else if (page == PageId.Done) StageTo(1);
            else if (page == PageId.Error) stageTimer.Stop();
        }

        void StageStep()
        {
            if (stageShown >= stageTarget)
            {
                stageTimer.Stop();
                return;
            }
            // a long way behind (the job jumped) catches up faster, but every ring is still seen landing
            int next = Math.Min(stageTarget, stageShown + (stageTarget - stageShown > 30 ? 2 : 1));
            for (int i = 0; i < Seats.Length; i++)
                if (stageShown < Seats[i] && next >= Seats[i]) Play("ring" + i + ".wav");
            if (next == LastFrame) Play("done.wav");
            ShowFrame(next);
        }

#if PREVIEW
        internal Action<string> SoundLog;   // the video recorder notes each sound instead of playing it
#endif

        void Play(string name)
        {
            if (!Sounds) return;
#if PREVIEW
            if (SoundLog != null) { SoundLog(name); return; }
#endif
            try
            {
                byte[] next;
                using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
                using (MemoryStream m = new MemoryStream())
                {
                    s.CopyTo(m);
                    next = m.ToArray();
                }
                // SoundPlayer plays one thing at a time: what is left of the last sound is laid under the new one, so nothing is cut off
                if (playing != null) next = Mix(next, playing, WavHeader + (int)(sincePlay.Elapsed.TotalSeconds * SampleRate) * 2);
                playing = next;
                sincePlay.Restart();
                if (player != null) player.Dispose();
                player = new SoundPlayer(new MemoryStream(next));
                player.Play();
            }
            catch (Exception e) { Log.Write("sound: " + e.Message); }
        }

        const int WavHeader = 44, SampleRate = 22050;   // as render-stage.js writes them: 16-bit mono
        byte[] playing;
        readonly System.Diagnostics.Stopwatch sincePlay = new System.Diagnostics.Stopwatch();

        /// <summary>`fresh` with the rest of `old` (from byte `from`) added on top.</summary>
        internal static byte[] Mix(byte[] fresh, byte[] old, int from)
        {
            int rest = Math.Max(0, old.Length - from);
            byte[] both = new byte[Math.Max(fresh.Length, WavHeader + rest)];
            Array.Copy(fresh, both, fresh.Length);
            for (int i = 0; i + 1 < rest; i += 2)
            {
                int sum = BitConverter.ToInt16(both, WavHeader + i) + BitConverter.ToInt16(old, from + i);
                short v = (short)Math.Max(short.MinValue, Math.Min(short.MaxValue, sum));
                both[WavHeader + i] = (byte)v;
                both[WavHeader + i + 1] = (byte)(v >> 8);
            }
            Array.Copy(BitConverter.GetBytes(both.Length - 8), 0, both, 4, 4);
            Array.Copy(BitConverter.GetBytes(both.Length - WavHeader), 0, both, 40, 4);
            return both;
        }

        void RenderSoundButton()
        {
            Button b = G<Button>("BtnSound");
            See(b, mode == Mode.Install && motion);
            b.Content = muted ? "\uE74F" : "\uE767";
            b.ToolTip = T(muted ? "tip_unmute" : "tip_mute");
            System.Windows.Automation.AutomationProperties.SetName(b, T(muted ? "tip_unmute" : "tip_mute"));
        }
    }
}
