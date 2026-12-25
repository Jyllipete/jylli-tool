// Preview build only (build.ps1 -Preview): the same window on a pretend machine, screenshots of every state, and self-tests.
// Nothing here is compiled into the installer or the uninstaller. Nothing here installs, removes or launches anything.
//   --scenario=<name> [--lang=fi] [--theme=<accent>]   open the window (see Scenarios below)
//   --shot=<folder>                                    render every state to PNG
//   --selftest                                         run the checks, exit code 1 on failure
#if PREVIEW
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;

namespace JylliSetup
{
    partial class SetupWindow
    {
        internal void ShowOptions(string path)
        {
            if (!optionsOpen) ToggleOptions();
            if (path != null) PathBox.Text = path;
        }

        internal void ExpandNotes() { notesAll = true; RenderNotes(); }

        internal void TickRemove() { ChkRemove.IsChecked = true; RenderUninstallCard(); }

        internal void ScrollToEnd() { G<ScrollViewer>("Body").ScrollToEnd(); }

        internal void SetLaunch(bool value) { ChkLaunch.IsChecked = value; }

        internal void PressPrimary() { BtnPrimary.RaiseEvent(new RoutedEventArgs(System.Windows.Controls.Primitives.ButtonBase.ClickEvent)); }

        internal void FreezeProgress(JobProgress p, bool closeRefused)
        {
            Prepare();
            w.UpdateLayout();
            started = DateTime.UtcNow.AddSeconds(-42);
            OnProgress(p);
            RenderElapsed();
            clock.Stop();
            if (closeRefused) ShowCantStop();
            busy = false;
        }

        internal void FreezeResult(JobResult r)
        {
            Prepare();
            StopWork();
            took = TimeSpan.FromSeconds(48);
            result = r;
            if (r.Ok) ShowDone();
            else Finish(r);
            took = TimeSpan.FromSeconds(48);
            if (r.Ok) RenderDone();
        }
    }

    class FakeSystem : ISystem
    {
        public bool Running;
        public bool NoSpace;
        public FailureKind Fail = FailureKind.None;
        public int Milliseconds = 9000;
        public long Installed;
        public readonly List<string> Calls = new List<string>();

        public bool IsAppRunning() { return Running; }
        public PathProblem CheckPath(string dir) { return Engine.CheckPath(dir); }

        public SpaceCheck CheckSpace(string dir, long alreadyThere)
        {
            SpaceCheck c = new SpaceCheck { Known = true, Drive = "C:", Total = 476L << 30, Free = NoSpace ? 612L << 20 : 118L << 30, Needed = 1150L << 20 };
            c.Ok = c.Free >= c.Needed;
            return c;
        }

        public int ShowsAfter = 1000;   // how long the pretend app takes to show its window
        DateTime launched = DateTime.MaxValue;
        public bool IsAppShown() { return launched != DateTime.MaxValue && (DateTime.UtcNow - launched).TotalMilliseconds >= ShowsAfter; }
        public bool Launch(string dir) { launched = DateTime.UtcNow; Calls.Add("launch " + dir); Console.WriteLine("would open " + dir); return true; }
        public void OpenFolder(string dir) { Calls.Add("folder " + dir); Console.WriteLine("would open the folder " + dir); }
        public void OpenLog() { Calls.Add("log"); Console.WriteLine("would open the log"); }
        public string LogPath { get { return Log.FilePath; } }

        // Plays the sizes a real run goes through into the real ProgressModel.
        public JobResult Run(JobSpec spec, Action<JobProgress> report)
        {
            Calls.Add("run " + spec.Mode);
            bool un = spec.Mode == Mode.Uninstall;
            long size = BuildInfo.UnpackedSize;
            const int ticks = 60;
            ProgressModel model = new ProgressModel(Installed, size);
            Step step = Step.Close;
            for (int i = 0; i <= ticks; i++)
            {
                double f = (double)i / ticks;
                JobProgress p = new JobProgress { Step = Step.Close, Overall = 0.01 };
                if (un)
                {
                    if (f > 0.1) p = new JobProgress { Step = f > 0.92 ? Step.Finish : Step.Remove, Overall = f * 0.92, Done = (long)(Installed * Math.Min(1, f / 0.92)), Total = Installed };
                }
                else if (f > 0.05 && f <= 0.18) p = new JobProgress { Step = Step.Unpack, Overall = 0.02 + 0.10 * (f - 0.05) / 0.13, Done = (long)((126L << 20) * (f - 0.05) / 0.13), Total = 126L << 20 };
                else if (f > 0.18)
                {
                    long folder = Installed, staging = 0;
                    double g = (f - 0.18) / 0.82;
                    if (Installed > 0) folder = (long)(Installed * Math.Max(0, 1 - g / 0.2));
                    if (g > 0.2) staging = (long)(size * Math.Min(1, (g - 0.2) / 0.4));
                    if (g > 0.6) folder = (long)(size * (g - 0.6) / 0.4);
                    model.Sample(folder, staging);
                    p = new JobProgress { Step = model.Step, Overall = model.Overall, Done = model.Done, Total = model.Total };
                }
                step = p.Step;
                report(p);
                if (Fail != FailureKind.None && f >= 0.55)
                    return new JobResult { Code = Fail == FailureKind.InUse ? 2 : -1, Failure = Fail, FailedStep = step, AppPresent = false };
                Thread.Sleep(Milliseconds / ticks);
            }
            report(new JobProgress { Step = Step.Finish, Overall = 0.98 });
            Thread.Sleep(400);
            return new JobResult { Ok = true, Bytes = un ? Installed + (spec.DeleteData ? 141L << 20 : 0) : size, DataDeleted = spec.DeleteData, AppPresent = !un };
        }
    }

    static class Preview
    {
        public static readonly string[] Scenarios = { "install", "update", "repair", "downgrade", "uninstall", "uninstall-clean", "nospace", "fail" };

        static string Option(string[] args, string name)
        {
            string p = "--" + name + "=";
            string hit = args.FirstOrDefault(a => a.StartsWith(p, StringComparison.OrdinalIgnoreCase));
            return hit == null ? null : hit.Substring(p.Length);
        }

        static Facts Pretend(string scenario, string lang, string theme, FakeSystem sys)
        {
            Facts f = new Facts
            {
                Language = lang ?? "en", Theme = theme, WindowsName = "Windows 11 25H2", PayloadBytes = 126L << 20, DataBytes = 141L << 20,
                DefaultDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Engine.AppName),
                DataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "jylli-tool"),
            };
            string have = null;
            if (scenario == "update" || scenario == "fail") have = "1.6.0";
            else if (scenario == "repair" || scenario.StartsWith("uninstall") || scenario == "nospace") have = BuildInfo.Version;
            else if (scenario == "downgrade") have = "1.7.0";
            if (have != null)
            {
                f.Existing = new ExistingInstall { Version = have, Location = f.DefaultDir };
                f.InstalledBytes = BuildInfo.UnpackedSize;
                f.HasUninstaller = true;
                sys.Installed = f.InstalledBytes;
            }
            if (scenario == "uninstall") { f.OpenChanges = 3; sys.Running = true; }
            if (scenario == "nospace") sys.NoSpace = true;
            if (scenario == "fail") sys.Fail = FailureKind.InUse;
            return f;
        }

        internal static SetupWindow Create(string scenario, string lang, string theme, bool motion, out FakeSystem sys, bool running = false)
        {
            sys = new FakeSystem();
            Facts f = Pretend(scenario, lang, theme, sys);
            if (running) sys.Running = true;
            return new SetupWindow(sys, f, App.LoadData(), scenario.StartsWith("uninstall"), motion);
        }

        public static int Run(string[] args)
        {
            if (args.Contains("--selftest")) return Tests.Run();
            Application app = new Application();
            string shots = Option(args, "shot");
            if (shots != null)
            {
                app.ShutdownMode = ShutdownMode.OnExplicitShutdown;
                int code = 0;
                try { Shots(Path.GetFullPath(shots)); }
                catch (Exception e) { Console.WriteLine(e); code = 1; }
                app.Shutdown();
                return code;
            }
            string record = Option(args, "record");
            if (record != null) return Record(app, Path.GetFullPath(record), Option(args, "ffmpeg"), Option(args, "lang"));
            FakeSystem sys;
            SetupWindow sw = Create(Option(args, "scenario") ?? "update", Option(args, "lang"), Option(args, "theme"), SystemParameters.ClientAreaAnimation, out sys);
            sw.FitToScreen(new Size(SystemParameters.WorkArea.Width, SystemParameters.WorkArea.Height));
            app.Run(sw.Window);
            Console.WriteLine("calls: " + string.Join(", ", sys.Calls));
            return 0;
        }

        // A new install on a pretend machine, filmed off screen at 30 fps: video.mp4 and sounds.txt (seconds, name) in the folder.
        static int Record(Application app, string folder, string ffmpeg, string lang)
        {
            Directory.CreateDirectory(folder);
            FakeSystem sys;
            SetupWindow sw = Create("install", lang, null, true, out sys);
            sys.Milliseconds = 11000;
            sys.ShowsAfter = 10000;   // the film ends before the pretend app shows
            Window w = sw.Window;
            w.WindowStartupLocation = WindowStartupLocation.Manual;
            w.Left = -4000;
            w.Top = 0;
            w.ShowInTaskbar = false;
            w.ShowActivated = false;
            const double scale = 1.5;
            const int fps = 30;
            System.Diagnostics.Process encoder = null;
            System.Diagnostics.Stopwatch clock = new System.Diagnostics.Stopwatch();
            List<string> sounds = new List<string>();
            sw.SoundLog = delegate(string name) { sounds.Add(clock.Elapsed.TotalSeconds.ToString("0.000", System.Globalization.CultureInfo.InvariantCulture) + " " + name); };
            long written = 0;
            bool pressed = false;
            DispatcherTimer timer = new DispatcherTimer(DispatcherPriority.Render) { Interval = TimeSpan.FromMilliseconds(15) };
            timer.Tick += delegate
            {
                double t = clock.Elapsed.TotalSeconds;
                if (!pressed && t > 2.5) { pressed = true; sw.PressPrimary(); }
                long due = (long)(t * fps);
                if (due <= written) return;
                int width = (int)(w.ActualWidth * scale) & ~1, height = (int)(w.ActualHeight * scale) & ~1;
                RenderTargetBitmap bitmap = new RenderTargetBitmap(width, height, 96 * scale, 96 * scale, PixelFormats.Pbgra32);
                bitmap.Render(w);
                byte[] pixels = new byte[width * height * 4];
                bitmap.CopyPixels(pixels, width * 4, 0);
                if (encoder == null)
                {
                    encoder = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(ffmpeg,
                        "-y -v error -f rawvideo -pix_fmt bgra -s " + width + "x" + height + " -r " + fps + " -i - -c:v libx264 -preset veryfast -crf 14 -pix_fmt yuv420p \"" + Path.Combine(folder, "video.mp4") + "\"")
                        { UseShellExecute = false, RedirectStandardInput = true, CreateNoWindow = true });
                }
                for (; written < due; written++) encoder.StandardInput.BaseStream.Write(pixels, 0, pixels.Length);
                if (t > 2.5 + 11.0 + 4.5) { timer.Stop(); w.Close(); }
            };
            w.ContentRendered += delegate { clock.Start(); timer.Start(); };
            app.Run(w);
            if (encoder != null) { encoder.StandardInput.Close(); encoder.WaitForExit(); }
            File.WriteAllLines(Path.Combine(folder, "sounds.txt"), sounds.ToArray());
            return 0;
        }

        // ---- screenshots -------------------------------------------------------------------

        static void Pump()
        {
            DispatcherFrame frame = new DispatcherFrame();
            Dispatcher.CurrentDispatcher.BeginInvoke(DispatcherPriority.ApplicationIdle, new Action(delegate { frame.Continue = false; }));
            Dispatcher.PushFrame(frame);
        }

        static void Shots(string folder)
        {
            Directory.CreateDirectory(folder);
            Action<string, string, string, Action<SetupWindow>, double, Size?> shot = delegate(string name, string scenario, string lang, Action<SetupWindow> arrange, double dpi, Size? area)
            {
                FakeSystem sys;
                SetupWindow sw = Create(scenario, lang, name.Contains("amber") ? "apricot" : name.Contains("blue") ? "ultramarine" : null, false, out sys, name.Contains("running"));
                if (area != null) sw.FitToScreen(area.Value);
                Window w = sw.Window;
                w.WindowStartupLocation = WindowStartupLocation.Manual;
                w.Left = -4000;
                w.Top = 0;
                w.ShowInTaskbar = false;
                w.ShowActivated = false;
                w.Show();
                Pump();
                if (arrange != null) arrange(sw);
                w.UpdateLayout();
                Pump();
                Save(w, Path.Combine(folder, name + ".png"), dpi);
                w.Close();
                Console.WriteLine(name);
            };

            long size = BuildInfo.UnpackedSize;
            JobProgress copy = new JobProgress { Step = Step.Copy, Overall = 0.77, Done = (long)(size * 0.43), Total = size };
            JobProgress extract = new JobProgress { Step = Step.Extract, Overall = 0.41, Done = (long)(size * 0.47), Total = size };
            JobProgress removing = new JobProgress { Step = Step.Remove, Overall = 0.52, Done = size / 2, Total = size };
            JobResult ok = new JobResult { Ok = true, Bytes = size, AppPresent = true };

            foreach (string lang in new string[] { "en", "fi" })
            {
                string s = "-" + lang;
                shot("01-install" + s, "install", lang, null, 1, null);
                shot("02-install-options" + s, "install", lang, w => { w.ShowOptions(@"D:\Apps"); }, 1, null);
                shot("03-install-badpath" + s, "install", lang, w => { w.ShowOptions(@"\\server\share"); }, 1, null);
                shot("04-update" + s, "update", lang, null, 1, null);
                shot("05-update-all-running" + s, "update", lang, w => w.ExpandNotes(), 1, null);
                shot("06-repair" + s, "repair", lang, null, 1, null);
                shot("07-downgrade" + s, "downgrade", lang, null, 1, null);
                shot("08-nospace" + s, "nospace", lang, null, 1, null);
                shot("09-uninstall" + s, "uninstall", lang, null, 1, null);
                shot("10-uninstall-delete" + s, "uninstall", lang, w => { w.TickRemove(); Pump(); w.ScrollToEnd(); }, 1, null);
                shot("11-uninstall-clean" + s, "uninstall-clean", lang, null, 1, null);
                shot("12-progress-update" + s, "update", lang, w => w.FreezeProgress(copy, false), 1, null);
                shot("13-progress-closing" + s, "install", lang, w => w.FreezeProgress(extract, true), 1, null);
                shot("14-progress-uninstall" + s, "uninstall", lang, w => w.FreezeProgress(removing, false), 1, null);
                shot("15-done-launch" + s, "update", lang, w => w.FreezeResult(ok), 1, null);
                shot("16-done-idle" + s, "install", lang, w => { w.SetLaunch(false); w.FreezeResult(ok); }, 1, null);
                shot("17-done-uninstall" + s, "uninstall", lang, w => w.FreezeResult(new JobResult { Ok = true, Bytes = size }), 1, null);
                shot("18-error-inuse" + s, "update", lang, w => w.FreezeResult(new JobResult { Code = 2, Failure = FailureKind.InUse, FailedStep = Step.Remove }), 1, null);
                shot("19-error-verify" + s, "repair", lang, w => w.FreezeResult(new JobResult { Code = -3, Failure = FailureKind.Verify, FailedStep = Step.Finish, AppPresent = true }), 1, null);
                shot("20-error-uninstall" + s, "uninstall", lang, w => w.FreezeResult(new JobResult { Code = -2, Failure = FailureKind.Missing, FailedStep = Step.Close, AppPresent = true }), 1, null);
            }
            shot("30-update-150", "update", "en", null, 1.5, null);
            shot("31-progress-150", "update", "en", w => w.FreezeProgress(copy, false), 1.5, null);
            shot("32-small-screen-update-running", "update", "fi", null, 1.5, new Size(911, 472));
            shot("33-small-screen-progress", "update", "fi", w => w.FreezeProgress(copy, false), 1.5, new Size(911, 472));
            shot("40-accent-amber", "install", "en", w => w.ShowOptions(null), 1, null);
            shot("41-accent-blue", "update", "en", null, 1, null);
        }

        static void Save(Window w, string file, double scale)
        {
            int width = (int)Math.Ceiling(w.ActualWidth), height = (int)Math.Ceiling(w.ActualHeight);
            RenderTargetBitmap window = new RenderTargetBitmap((int)(width * scale), (int)(height * scale), 96 * scale, 96 * scale, PixelFormats.Pbgra32);
            window.Render(w);
            DrawingVisual v = new DrawingVisual();
            using (DrawingContext d = v.RenderOpen())
            {
                d.DrawRectangle(new SolidColorBrush(Color.FromRgb(0x4A, 0x55, 0x63)), null, new Rect(0, 0, width, height));
                d.DrawImage(window, new Rect(0, 0, width, height));
            }
            RenderTargetBitmap final = new RenderTargetBitmap((int)(width * scale), (int)(height * scale), 96 * scale, 96 * scale, PixelFormats.Pbgra32);
            final.Render(v);
            PngBitmapEncoder png = new PngBitmapEncoder();
            png.Frames.Add(BitmapFrame.Create(final));
            using (FileStream o = File.Create(file)) png.Save(o);
        }
    }
}
#endif
