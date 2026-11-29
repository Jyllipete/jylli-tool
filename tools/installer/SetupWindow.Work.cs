// The working half of the window: running a job, its progress, and the done and error pages.
using System;
using System.Collections.Generic;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Shapes;
using System.Windows.Shell;
using System.Windows.Threading;

namespace JylliSetup
{
    partial class SetupWindow
    {
        class StepRow
        {
            public Step Step;
            public TextBlock Label, Amount, Mark;
            public Ellipse Pending;
            public Path Spinner;
        }

        readonly List<StepRow> stepRows = new List<StepRow>();

        // ---- carousel ----------------------------------------------------------------------

        void BuildDots()
        {
            StackPanel dots = G<StackPanel>("Dots");
            for (int i = 0; i < SlideGlyph.Length; i++)
            {
                Button b = new Button { Style = (Style)w.Resources["Dot"] };
                int index = i;
                b.Click += delegate { SetSlide(index, false); carousel.Stop(); carousel.Start(); };
                dots.Children.Add(b);
            }
            SetSlide(0, false);
        }

        void SetSlide(int i, bool animate)
        {
            slide = i;
            G<TextBlock>("SlideIcon").Text = SlideGlyph[i];
            G<TextBlock>("SlideTitle").Text = T("s" + (i + 1) + "t");
            G<TextBlock>("SlideText").Text = T("s" + (i + 1) + "d");
            StackPanel dots = G<StackPanel>("Dots");
            for (int d = 0; d < dots.Children.Count; d++)
            {
                Button b = (Button)dots.Children[d];
                b.Background = d == i ? Res("Accent") : Res("Line3");
                System.Windows.Automation.AutomationProperties.SetName(b, T("slide_n", d + 1, SlideGlyph.Length));
            }
            if (animate && motion) G<Grid>("Slide").BeginAnimation(UIElement.OpacityProperty, Ease(0, 1, 320));
        }

        // ---- work --------------------------------------------------------------------------

        public void StartJob()
        {
            if (busy) return;
            JobSpec spec = new JobSpec();
            spec.Mode = mode;
            spec.Dir = InstallDir;
            spec.AllUsers = facts.Existing != null && facts.Existing.AllUsers;
            spec.Desktop = G<CheckBox>("ChkDesktop").IsChecked == true;
            spec.StartMenu = G<CheckBox>("ChkStart").IsChecked == true;
            spec.DeleteData = mode == Mode.Uninstall && ChkRemove.IsChecked == true;
            spec.FreshInstall = mode == Mode.Install;

            Prepare();
            Thread t = new Thread(delegate()
            {
                JobResult r;
                try
                {
                    r = sys.Run(spec, delegate(JobProgress p) { w.Dispatcher.BeginInvoke(new Action(delegate { OnProgress(p); })); });
                }
                catch (Exception e)
                {
                    Log.Write("job crashed: " + e);
                    r = new JobResult { Code = -1, Failure = FailureKind.Unknown, FailedStep = Step.Close };
                }
                w.Dispatcher.BeginInvoke(new Action(delegate { Finish(r); }));
            });
            t.IsBackground = false;     // the process must outlive the window until NSIS is done and checked
            t.Start();
        }

        // Everything that changes on screen when work begins.
        void Prepare()
        {
            busy = true;
            result = null;
            launched = launchFailed = false;
            shownOverall = 0;
            progress = new JobProgress { Step = Step.Close };
            started = DateTime.UtcNow;
            watch.Stop();

            Border fill = G<Border>("Fill");
            fill.BeginAnimation(FrameworkElement.WidthProperty, null);
            fill.Width = 0;
            G<TextBlock>("Pct").Text = "0";
            BuildSteps();
            See(G<Border>("Carousel"), mode != Mode.Uninstall);
            RenderProgressTexts();
            Go(PageId.Progress);
            clock.Start();
            if (mode != Mode.Uninstall) carousel.Start();
            w.TaskbarItemInfo.ProgressState = TaskbarItemProgressState.Normal;
            w.TaskbarItemInfo.ProgressValue = 0;

            Border sheen = G<Border>("Sheen");
            See(sheen, motion);
            if (motion)
            {
                // Moves while the installer process runs, also through the stretches where the folders don't grow.
                DoubleAnimation a = new DoubleAnimation(-90, 560, TimeSpan.FromSeconds(1.8)) { RepeatBehavior = RepeatBehavior.Forever };
                G<TranslateTransform>("SheenMove").BeginAnimation(TranslateTransform.XProperty, a);
            }
        }

        List<Step> PlannedSteps()
        {
            List<Step> list = new List<Step>();
            list.Add(Step.Close);
            if (mode == Mode.Uninstall) list.Add(Step.Remove);
            else
            {
                list.Add(Step.Unpack);
                if (mode != Mode.Install && facts.InstalledBytes > 0) list.Add(Step.Remove);
                list.Add(Step.Extract);
                list.Add(Step.Copy);
            }
            list.Add(Step.Finish);
            return list;
        }

        string StepName(Step s)
        {
            bool un = mode == Mode.Uninstall;
            return T("step_" + s + (un && (s == Step.Remove || s == Step.Finish) ? "Un" : ""));
        }

        void BuildSteps()
        {
            StackPanel host = G<StackPanel>("Steps");
            host.Children.Clear();
            stepRows.Clear();
            foreach (Step s in PlannedSteps())
            {
                StepRow r = new StepRow { Step = s };
                Grid mark = new Grid { Width = 16, Height = 16 };
                r.Pending = new Ellipse { Width = 8, Height = 8, Stroke = Res("Line3"), StrokeThickness = 1.5 };
                r.Spinner = new Path { Data = Geometry.Parse("M8,2 A6,6 0 1 1 2,8"), Stroke = Res("Accent"), StrokeThickness = 2, StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round, RenderTransform = new RotateTransform(0, 8, 8) };
                r.Mark = new TextBlock { Text = "", FontFamily = (FontFamily)w.Resources["Icons"], FontSize = 12, Foreground = Res("Ok"), HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
                if (motion)
                    ((RotateTransform)r.Spinner.RenderTransform).BeginAnimation(RotateTransform.AngleProperty, new DoubleAnimation(0, 360, TimeSpan.FromSeconds(0.9)) { RepeatBehavior = RepeatBehavior.Forever });
                mark.Children.Add(r.Pending);
                mark.Children.Add(r.Spinner);
                mark.Children.Add(r.Mark);

                r.Label = new TextBlock { Margin = new Thickness(10, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center, FontSize = 12.5 };
                r.Amount = new TextBlock { VerticalAlignment = VerticalAlignment.Center, FontSize = 12, Foreground = Res("T3") };
                System.Windows.Documents.Typography.SetNumeralAlignment(r.Amount, FontNumeralAlignment.Tabular);
                DockPanel line = new DockPanel { Height = 25 };
                DockPanel.SetDock(r.Amount, Dock.Right);
                DockPanel.SetDock(mark, Dock.Left);
                line.Children.Add(r.Amount);
                line.Children.Add(mark);
                line.Children.Add(r.Label);
                host.Children.Add(line);
                stepRows.Add(r);
            }
        }

        void RenderSteps(bool allDone)
        {
            foreach (StepRow r in stepRows)
            {
                bool done = allDone || (progress != null && r.Step < progress.Step);
                bool active = !done && progress != null && r.Step == progress.Step;
                See(r.Mark, done);
                See(r.Spinner, active);
                See(r.Pending, !done && !active);
                r.Label.Text = StepName(r.Step);
                r.Label.Foreground = active ? Res("T1") : done ? Res("T2") : Res("T3");
                r.Label.FontWeight = active ? FontWeights.SemiBold : FontWeights.Normal;
                if (active && progress.Total > 0) r.Amount.Text = T("amount", Bytes(progress.Done), Bytes(progress.Total));
                else if (!active) r.Amount.Text = "";
            }
        }

        void RenderProgressTexts()
        {
            G<TextBlock>("ProgTitle").Text = T("p_" + mode, version);
            SetSlide(slide, false);
            RenderSteps(result != null && result.Ok);
            RenderElapsed();
            RenderKeepOpen();
        }

        void RenderElapsed()
        {
            TimeSpan t = busy ? DateTime.UtcNow - started : took;
            G<TextBlock>("Elapsed").Text = T("elapsed", string.Format("{0}:{1:00}", (int)t.TotalMinutes, t.Seconds));
        }

        void RenderKeepOpen()
        {
            TextBlock k = G<TextBlock>("KeepOpen");
            bool warn = closeNotice.IsEnabled;
            k.Text = T(warn ? "cant_stop" : "keep_open");
            k.Foreground = warn ? Res("Warn") : Res("T3");
        }

        void ShowCantStop()
        {
            closeNotice.Stop();
            closeNotice.Start();
            RenderKeepOpen();
            if (motion) G<TextBlock>("KeepOpen").BeginAnimation(UIElement.OpacityProperty, Ease(0.2, 1, 400));
        }

        void OnProgress(JobProgress p)
        {
            if (!busy) return;
            progress = p;
            shownOverall = Math.Max(shownOverall, Math.Min(0.99, p.Overall));
            SetBar(shownOverall);
            RenderSteps(false);
        }

        void SetBar(double p)
        {
            double full = G<Grid>("Track").ActualWidth;
            if (full <= 0) full = 560;
            Border fill = G<Border>("Fill");
            if (motion) fill.BeginAnimation(FrameworkElement.WidthProperty, new DoubleAnimation(full * p, TimeSpan.FromMilliseconds(300)));
            else fill.Width = full * p;
            G<TextBlock>("Pct").Text = ((int)Math.Floor(p * 100)).ToString();
            w.TaskbarItemInfo.ProgressValue = p;
        }

        void StopWork()
        {
            busy = false;
            took = DateTime.UtcNow - started;
            clock.Stop();
            carousel.Stop();
            closeNotice.Stop();
            G<TranslateTransform>("SheenMove").BeginAnimation(TranslateTransform.XProperty, null);
            See(G<Border>("Sheen"), false);
        }

        void Finish(JobResult r)
        {
            StopWork();
            result = r;
            if (!r.Ok)
            {
                w.TaskbarItemInfo.ProgressState = TaskbarItemProgressState.Error;
                w.TaskbarItemInfo.ProgressValue = 1;
                RenderError();
                Go(PageId.Error);
                return;
            }
            SetBar(1);
            RenderSteps(true);
            RenderElapsed();
            DispatcherTimer pause = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(600) };
            pause.Tick += delegate { pause.Stop(); ShowDone(); };
            pause.Start();
        }

        void ShowDone()
        {
            if (result == null || !result.Ok) return;
            w.TaskbarItemInfo.ProgressState = TaskbarItemProgressState.None;
            if (mode != Mode.Uninstall && ChkLaunch.IsChecked == true)
            {
                launched = sys.Launch(InstallDir);
                launchFailed = !launched;
                if (launched)
                {
                    countdown = AutoCloseSeconds;
                    countdownMouse = null;
                    autoClose.Start();
                }
            }
            RenderDone();
            Go(PageId.Done);
            DrawCheck();
        }

        void StopCountdown()
        {
            if (!autoClose.IsEnabled) return;
            autoClose.Stop();
            RenderDone();
        }

        void DrawCheck()
        {
            Path check = G<Path>("Check");
            if (!motion) return;
            const double length = 9.2;      // path length in stroke widths
            check.StrokeDashArray = new DoubleCollection(new double[] { length, length * 2 });
            check.StrokeDashCap = PenLineCap.Round;
            DoubleAnimation a = Ease(length + 1, 0, 600);
            a.BeginTime = TimeSpan.FromMilliseconds(120);
            check.StrokeDashOffset = length + 1;
            check.BeginAnimation(Shape.StrokeDashOffsetProperty, a);
        }

        void RenderDone()
        {
            bool un = mode == Mode.Uninstall;
            G<TextBlock>("DoneTitle").Text = T("done_" + mode, version);
            string sub;
            if (un) sub = result.DataDeleted ? T("done_un_deleted") : ChkRemove.IsChecked == true ? T("done_un_partial") : T("done_un_kept");
            else if (autoClose.IsEnabled) sub = T("done_opening", countdown);
            else if (launched) sub = T("done_opened");
            else sub = T(launchFailed ? "done_launchfail" : "done_idle");
            G<TextBlock>("DoneSub").Text = sub;

            bool dataLeft = un && !result.DataDeleted && facts.DataBytes > 0;
            StackPanel f = G<StackPanel>("DoneFacts");
            f.Children.Clear();
            f.Children.Add(Fact(T("f_time"), Text.Duration(took), false));
            f.Children.Add(Fact(T(un ? "f_freed" : "f_size"), Bytes(result.Bytes), true));
            if (!un) f.Children.Add(Fact(T("f_folder"), InstallDir, true));
            else if (dataLeft) f.Children.Add(Fact(T("f_data"), facts.DataDir, true));

            Button folder = G<Button>("BtnFolder"), open = G<Button>("BtnDoneOpen"), close = G<Button>("BtnDoneClose");
            folder.Content = T("b_folder");
            See(folder, !un || dataLeft);
            open.Content = T("b_open");
            See(open, !un && !launched);
            close.Content = T("b_close");
            close.Style = (Style)w.Resources[open.Visibility == Visibility.Visible ? "BtnGhost" : "Btn"];
        }

        FrameworkElement Fact(string label, string value, bool line)
        {
            TextBlock a = new TextBlock { Text = label, Foreground = Res("T3"), FontSize = 12.5, Width = 140 };
            TextBlock b = new TextBlock { Text = value, FontSize = 12.5, TextTrimming = TextTrimming.CharacterEllipsis, ToolTip = value };
            System.Windows.Documents.Typography.SetNumeralAlignment(b, FontNumeralAlignment.Tabular);
            DockPanel row = new DockPanel();
            DockPanel.SetDock(a, Dock.Left);
            row.Children.Add(a);
            row.Children.Add(b);
            return new Border { Child = row, Padding = new Thickness(0, 8, 0, 8), BorderBrush = Res("Line"), BorderThickness = new Thickness(0, line ? 1 : 0, 0, 0) };
        }

        void RenderError()
        {
            bool un = mode == Mode.Uninstall;
            FailureKind kind = result.Failure == FailureKind.None ? FailureKind.Unknown : result.Failure;
            G<TextBlock>("ErrTitle").Text = T(un && kind == FailureKind.Unknown ? "e_un_t" : "e_" + kind + "_t");
            G<TextBlock>("ErrText").Text = T("e_" + kind);

            TextBlock state = G<TextBlock>("ErrState");
            bool had = mode != Mode.Install;
            string s = !had ? "" : result.AppPresent ? T("e_present") : un ? "" : T("e_incomplete");
            state.Text = s;
            state.Foreground = result.AppPresent ? Res("T3") : Res("Warn");
            See(state, s.Length > 0);

            StackPanel f = G<StackPanel>("ErrFacts");
            f.Children.Clear();
            f.Children.Add(Fact(T("e_step"), StepName(result.FailedStep), false));
            f.Children.Add(Fact(T("e_code"), result.Code.ToString(), true));
            f.Children.Add(Fact(T("e_log"), sys.LogPath, true));

            G<Button>("BtnLog").Content = T("b_log");
            G<Button>("BtnCopy").Content = T("b_copy");
            G<Button>("BtnErrClose").Content = T("b_close");
            G<Button>("BtnRetry").Content = T("b_retry");
        }

        void CopyDetails()
        {
            string text = string.Format("Jylli Tool Setup {0} ({1})\r\n{2}\r\n{3}\r\n{4}: {5}\r\n{6}: {7}\r\n{8}: {9}",
                version, mode, facts.WindowsName, G<TextBlock>("ErrTitle").Text,
                T("e_step"), StepName(result.FailedStep), T("e_code"), result.Code, T("e_log"), sys.LogPath);
            try
            {
                Clipboard.SetDataObject(text, true);
                G<Button>("BtnCopy").Content = T("b_copied");
                copied.Stop();
                copied.Start();
            }
            catch (Exception e) { Log.Write("clipboard: " + e.Message); }
        }
    }
}
