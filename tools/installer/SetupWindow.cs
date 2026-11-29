// The window: one state (mode, page, choices) and render methods that put it on screen. All machine work goes through ISystem.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using System.Windows.Shell;
using System.Windows.Threading;

namespace JylliSetup
{
    enum PageId { Welcome, Progress, Done, Error }

    partial class SetupWindow
    {
        const double DesignWidth = 936, DesignHeight = 636;
        const int NotesShown = 5;
        const int AutoCloseSeconds = 3;
        static readonly string[] SlideGlyph = { "\uE945", "\uE9D9", "\uE74D", "\uE7FC", "\uE777", "\uE81C" };

        readonly Window w;
        readonly ISystem sys;
        readonly Facts facts;
        readonly SetupData data;
        readonly Mode mode;
        readonly string version = BuildInfo.Version;
        readonly bool motion;

        int lang;
        PageId page = PageId.Welcome;
        string typedDir;
        PathProblem pathProblem = PathProblem.None;
        SpaceCheck space = new SpaceCheck();
        bool optionsOpen, notesAll, appRunning, busy, launched, launchFailed;
        JobResult result;
        JobProgress progress;
        double shownOverall;
        DateTime started;
        TimeSpan took;
        int slide, countdown;
        Point? countdownMouse;

        readonly DispatcherTimer watch = new DispatcherTimer();        // is the app running
        readonly DispatcherTimer carousel = new DispatcherTimer();
        readonly DispatcherTimer clock = new DispatcherTimer();        // elapsed time
        readonly DispatcherTimer autoClose = new DispatcherTimer();
        readonly DispatcherTimer closeNotice = new DispatcherTimer();
        readonly DispatcherTimer copied = new DispatcherTimer();

        public Window Window { get { return w; } }
        public bool WantUninstall { get; private set; }
        public bool Removed { get { return mode == Mode.Uninstall && result != null && result.Ok; } }

        string InstallDir { get { return mode == Mode.Install ? Engine.NormalizeInstallDir(typedDir) : facts.Existing.Location; } }
        bool Finnish { get { return lang == 1; } }
        CultureInfo Culture { get { return CultureInfo.GetCultureInfo(Finnish ? "fi-FI" : "en-US"); } }

        public SetupWindow(ISystem system, Facts f, SetupData d, bool uninstall, bool animate)
        {
            sys = system;
            facts = f;
            data = d;
            motion = animate;
            mode = uninstall ? Mode.Uninstall : Versions.Decide(f.Existing, version);
            typedDir = f.Existing != null ? f.Existing.Location : f.DefaultDir;
            string language = f.Language ?? CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
            lang = language == "fi" ? 1 : 0;

            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("ui.xaml"))
                w = (Window)XamlReader.Load(s);
            LoadIcon();
            ApplyAccent();
            w.TaskbarItemInfo = new TaskbarItemInfo();

            appRunning = sys.IsAppRunning();
            CheckFolder();
            Wire();
            ChkLaunch.IsChecked = true;
            ChkRemove.IsChecked = false;
            PathBox.Text = typedDir;
            BuildDots();
            Render();
        }

        T G<T>(string name) where T : class
        {
            T found = w.FindName(name) as T;
            if (found == null) throw new InvalidOperationException("ui.xaml has no " + typeof(T).Name + " named " + name);
            return found;
        }

        string T(string key, params object[] a)
        {
            string v = Strings.All[key][lang];
            return a.Length == 0 ? v : string.Format(Culture, v, a);
        }

        string Bytes(long b) { return Text.Bytes(b, Culture); }

        Brush Res(string key) { return (Brush)w.Resources[key]; }

        static void See(UIElement e, bool visible) { e.Visibility = visible ? Visibility.Visible : Visibility.Collapsed; }

        void LoadIcon()
        {
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("icon.png"))
            {
                BitmapImage bi = new BitmapImage();
                bi.BeginInit();
                bi.StreamSource = s;
                bi.CacheOption = BitmapCacheOption.OnLoad;
                bi.EndInit();
                bi.Freeze();
                G<Border>("BrandMark").Background = new ImageBrush(bi) { Stretch = Stretch.UniformToFill };
                w.Icon = bi;
            }
        }

        static Color ToColor(string hex, byte alpha)
        {
            byte[] c = Palette.Rgb(hex);
            return Color.FromArgb(alpha, c[0], c[1], c[2]);
        }

        // The user's own theme accent when the app has one, with text colours picked so every pair stays readable.
        void ApplyAccent()
        {
            string accent;
            if (facts.Theme == null || !data.Accents.TryGetValue(facts.Theme, out accent)) accent = Palette.DefaultAccent;
            Action<string, string, byte> set = delegate(string key, string hex, byte alpha)
            {
                SolidColorBrush b = new SolidColorBrush(ToColor(hex, alpha));
                b.Freeze();
                w.Resources[key] = b;
            };
            set("Accent", accent, 255);
            set("AccentHover", Palette.Mix(accent, "#FFFFFF", 0.14), 255);
            set("OnAccent", Palette.OnAccent(accent), 255);
            set("AccentText", Palette.AccentText(accent), 255);
            set("AccentTint", accent, 0x24);
            set("AccentLine", accent, 0x59);
            w.Resources["AccentColor"] = ToColor(accent, 255);
            G<GradientStop>("GlowStop").Color = ToColor(accent, 0x38);
        }

        // A 1366x768 screen at 150 % has only about 470 units of height: scale the whole window down to fit.
        public void FitToScreen(Size area)
        {
            double scale = Math.Min(1.0, Math.Min(area.Width / DesignWidth, area.Height / DesignHeight));
            if (scale >= 1.0) return;
            G<Grid>("Scaler").LayoutTransform = new ScaleTransform(scale, scale);
            w.Width = Math.Floor(DesignWidth * scale);
            w.Height = Math.Floor(DesignHeight * scale);
            TextOptions.SetTextFormattingMode(w, TextFormattingMode.Ideal);
        }

        // ---- events ------------------------------------------------------------------------

        Button BtnPrimary { get { return G<Button>("BtnPrimary"); } }
        CheckBox ChkLaunch { get { return G<CheckBox>("ChkLaunch"); } }
        CheckBox ChkRemove { get { return G<CheckBox>("ChkRemove"); } }
        TextBox PathBox { get { return G<TextBox>("PathBox"); } }

        void Click(string name, Action a)
        {
            G<Button>(name).Click += delegate { a(); };
        }

        void Wire()
        {
            MouseButtonEventHandler drag = delegate(object s, MouseButtonEventArgs e) { try { w.DragMove(); } catch (InvalidOperationException) { } };
            G<Grid>("TitleBar").MouseLeftButtonDown += drag;
            G<Border>("Rail").MouseLeftButtonDown += drag;
            Click("BtnMin", delegate { w.WindowState = WindowState.Minimized; });
            Click("BtnX", delegate { w.Close(); });
            Click("BtnLang", delegate { lang = 1 - lang; Render(); });

            Click("BtnPrimary", Primary);
            Click("BtnSecondary", Secondary);
            Click("BtnChange", ToggleOptions);
            Click("BtnBrowse", Browse);
            Click("BtnReset", delegate { PathBox.Text = facts.DefaultDir; });
            Click("BtnNotesAll", delegate { notesAll = !notesAll; RenderNotes(); });
            Click("BtnUninstallLink", delegate { WantUninstall = true; w.Close(); });
            Click("BtnChangesOpen", delegate { if (sys.Launch(InstallDir)) w.Close(); });
            PathBox.TextChanged += delegate
            {
                if (PathBox.Text == typedDir) return;
                typedDir = PathBox.Text;
                CheckFolder();
                RenderWelcome();
                RenderRail();
            };
            ChkRemove.Click += delegate { RenderUninstallCard(); };

            Click("BtnDoneClose", delegate { w.Close(); });
            Click("BtnDoneOpen", delegate { Open(); });
            Click("BtnFolder", delegate { sys.OpenFolder(mode == Mode.Uninstall ? facts.DataDir : InstallDir); });
            Click("BtnErrClose", delegate { w.Close(); });
            Click("BtnRetry", StartJob);
            Click("BtnLog", delegate { sys.OpenLog(); });
            Click("BtnCopy", CopyDetails);

            w.PreviewKeyDown += OnKey;
            w.PreviewMouseDown += delegate { StopCountdown(); };
            w.PreviewMouseWheel += delegate { StopCountdown(); };
            w.PreviewMouseMove += delegate(object s, MouseEventArgs e)
            {
                if (!autoClose.IsEnabled) return;
                Point p = e.GetPosition(w);
                // A page appearing under a resting pointer also raises a move: only real travel counts.
                if (countdownMouse == null) countdownMouse = p;
                else if ((p - countdownMouse.Value).Length > 6) StopCountdown();
            };
            w.Closing += delegate(object s, System.ComponentModel.CancelEventArgs e)
            {
                if (!busy) return;
                e.Cancel = true;        // NSIS keeps running if this process goes away, with nobody left to check or report it
                ShowCantStop();
            };

            watch.Interval = TimeSpan.FromSeconds(2);
            watch.Tick += delegate
            {
                if (page != PageId.Welcome) return;
                bool now = sys.IsAppRunning();
                if (now != appRunning) { appRunning = now; RenderWelcome(); }
            };
            carousel.Interval = TimeSpan.FromSeconds(5);
            carousel.Tick += delegate { if (!G<Border>("Carousel").IsMouseOver) SetSlide((slide + 1) % SlideGlyph.Length, true); };
            clock.Interval = TimeSpan.FromSeconds(1);
            clock.Tick += delegate { RenderElapsed(); };
            autoClose.Interval = TimeSpan.FromSeconds(1);
            autoClose.Tick += delegate
            {
                if (--countdown <= 0) { autoClose.Stop(); w.Close(); }
                else RenderDone();
            };
            closeNotice.Interval = TimeSpan.FromSeconds(5);
            closeNotice.Tick += delegate { closeNotice.Stop(); RenderKeepOpen(); };
            copied.Interval = TimeSpan.FromSeconds(2);
            copied.Tick += delegate { copied.Stop(); G<Button>("BtnCopy").Content = T("b_copy"); };

            w.Loaded += delegate { watch.Start(); Enter(PageGrid(page)); };
            w.Closed += delegate { watch.Stop(); carousel.Stop(); clock.Stop(); autoClose.Stop(); };
        }

        void OnKey(object sender, KeyEventArgs e)
        {
            StopCountdown();
            if (e.Key == Key.Escape)
            {
                e.Handled = true;
                if (page == PageId.Welcome && optionsOpen) ToggleOptions();
                else w.Close();         // refused by Closing while work is running
            }
            else if (e.Key == Key.Enter && !(Keyboard.FocusedElement is Button))
            {
                e.Handled = true;
                if (Keyboard.FocusedElement is TextBox)
                {
                    PathBox.Text = Engine.NormalizeInstallDir(PathBox.Text);
                    BtnPrimary.Focus();
                    return;
                }
                Button b = page == PageId.Welcome ? BtnPrimary
                    : page == PageId.Done ? G<Button>(G<Button>("BtnDoneOpen").Visibility == Visibility.Visible ? "BtnDoneOpen" : "BtnDoneClose")
                    : page == PageId.Error ? G<Button>("BtnRetry") : null;
                if (b != null && b.IsEnabled) b.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
            }
        }

        void Primary()
        {
            if (mode == Mode.Downgrade) { Open(); return; }
            StartJob();
        }

        void Secondary()
        {
            if (mode == Mode.Downgrade) StartJob();
            else w.Close();
        }

        void Open()
        {
            if (sys.Launch(InstallDir)) { w.Close(); return; }
            launchFailed = true;
            if (page == PageId.Done) RenderDone();
        }

        void Browse()
        {
            using (System.Windows.Forms.FolderBrowserDialog d = new System.Windows.Forms.FolderBrowserDialog())
            {
                if (Directory.Exists(typedDir)) d.SelectedPath = typedDir;
                d.ShowNewFolderButton = true;
                if (d.ShowDialog() != System.Windows.Forms.DialogResult.OK) return;
                PathBox.Text = Engine.NormalizeInstallDir(d.SelectedPath);
            }
        }

        void CheckFolder()
        {
            if (mode == Mode.Uninstall) return;
            string dir = InstallDir;
            pathProblem = mode == Mode.Install ? sys.CheckPath(dir) : PathProblem.None;
            space = pathProblem == PathProblem.None ? sys.CheckSpace(dir, mode == Mode.Install ? 0 : facts.InstalledBytes) : new SpaceCheck();
        }

        void ToggleOptions()
        {
            optionsOpen = !optionsOpen;
            Grid options = G<Grid>("Options");
            options.BeginAnimation(FrameworkElement.HeightProperty, null);
            if (!motion)
            {
                options.Height = double.NaN;
                See(options, optionsOpen);
            }
            else
            {
                options.Visibility = Visibility.Visible;
                StackPanel inner = G<StackPanel>("OptionsInner");
                inner.Measure(new Size(G<Border>("CardLocation").ActualWidth - 34, double.PositiveInfinity));
                double full = inner.DesiredSize.Height;
                DoubleAnimation a = Ease(optionsOpen ? 0 : full, optionsOpen ? full : 0, 200);
                bool opening = optionsOpen;
                a.Completed += delegate
                {
                    if (opening != optionsOpen) return;
                    options.BeginAnimation(FrameworkElement.HeightProperty, null);
                    options.Height = double.NaN;
                    See(options, optionsOpen);
                    if (optionsOpen) options.BringIntoView();
                };
                options.BeginAnimation(FrameworkElement.HeightProperty, a);
            }
            RenderWelcome();
        }

        // ---- render ------------------------------------------------------------------------

        void Render()
        {
            AutomationProperties.SetName(G<Button>("BtnMin"), T("tip_min"));
            AutomationProperties.SetName(G<Button>("BtnX"), T("tip_close"));
            AutomationProperties.SetName(G<Button>("BtnLang"), T("tip_lang"));
            G<Button>("BtnMin").ToolTip = T("tip_min");
            G<Button>("BtnX").ToolTip = T("tip_close");
            G<Button>("BtnLang").ToolTip = T("tip_lang");
            G<Button>("BtnLang").Content = Finnish ? "EN" : "FI";
            RenderRail();
            RenderWelcome();
            RenderProgressTexts();
            if (result != null && result.Ok) RenderDone();
            if (result != null && !result.Ok) RenderError();
        }

        void RenderRail()
        {
            G<TextBlock>("Tagline").Text = T("tagline");
            string shown = mode == Mode.Uninstall ? facts.Existing.Version : version;
            G<TextBlock>("VersionChip").Text = "v" + shown;
            G<TextBlock>("FactSystem").Text = facts.WindowsName;
            TextBlock drive = G<TextBlock>("FactDrive");
            SpaceCheck s = space;
            if (mode == Mode.Uninstall) s = sys.CheckSpace(facts.Existing.Location, 0);
            drive.Text = s.Known ? T("rail_free", s.Drive, Bytes(s.Free)) : "";

            StackPanel journey = G<StackPanel>("Journey");
            journey.Children.Clear();
            string middle = mode == Mode.Uninstall ? "rail_remove" : mode == Mode.Update ? "rail_update" : mode == Mode.Repair ? "rail_repair" : "rail_install";
            string[] labels = { T("rail_review"), T(middle), T("rail_done") };
            int at = page == PageId.Welcome ? 0 : page == PageId.Done ? 3 : 1;
            for (int i = 0; i < labels.Length; i++)
            {
                bool done = i < at, active = i == at, failed = active && page == PageId.Error;
                Grid dot = new Grid { Width = 24, Height = 24 };
                Ellipse ring = new Ellipse { StrokeThickness = 1.5 };
                ring.Stroke = failed ? Res("Danger") : active ? Res("Accent") : done ? Res("AccentLine") : Res("Line3");
                ring.Fill = failed ? Res("DangerTint") : active || done ? Res("AccentTint") : Brushes.Transparent;
                dot.Children.Add(ring);
                TextBlock mark = new TextBlock { HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center, FontSize = 11, FontWeight = FontWeights.SemiBold };
                if (done || failed)
                {
                    mark.Text = failed ? "" : "";
                    mark.FontFamily = (FontFamily)w.Resources["Icons"];
                }
                else mark.Text = (i + 1).ToString();
                mark.Foreground = failed ? Res("Danger") : active || done ? Res("AccentText") : Res("T3");
                dot.Children.Add(mark);

                StackPanel row = new StackPanel { Orientation = Orientation.Horizontal };
                row.Children.Add(dot);
                row.Children.Add(new TextBlock
                {
                    Text = labels[i], Margin = new Thickness(12, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center,
                    Foreground = active ? Res("T1") : done ? Res("T2") : Res("T3"),
                    FontWeight = active ? FontWeights.SemiBold : FontWeights.Normal
                });
                journey.Children.Add(row);
                if (i < labels.Length - 1)
                    journey.Children.Add(new Rectangle { Width = 1.5, Height = 20, HorizontalAlignment = HorizontalAlignment.Left, Margin = new Thickness(11.25, 4, 0, 4), Fill = done ? Res("AccentLine") : Res("Line2") });
            }
        }

        void RenderWelcome()
        {
            ExistingInstall ex = facts.Existing;
            string title, sub;
            switch (mode)
            {
                case Mode.Update: title = T("u_title", version); sub = T("u_sub", ex.Version); break;
                case Mode.Repair:
                    Version unused;
                    title = T("r_title");
                    sub = Versions.TryParse(ex.Version, out unused) ? T("r_sub", ex.Version) : T("r_sub_unknown", version);
                    break;
                case Mode.Downgrade: title = T("d_title"); sub = T("d_sub", ex.Version, version); break;
                case Mode.Uninstall: title = T("un_title"); sub = T("un_sub", ex.Version); break;
                default: title = T("w_title"); sub = T("w_sub"); break;
            }
            G<TextBlock>("Title").Text = title;
            G<TextBlock>("Sub").Text = sub;

            See(G<Border>("NoticeRunning"), appRunning && mode != Mode.Downgrade);
            G<TextBlock>("RunningText").Text = T(mode == Mode.Uninstall ? "app_open_un" : "app_open");
            See(G<Border>("NoticeDowngrade"), mode == Mode.Downgrade);
            if (mode == Mode.Downgrade)
            {
                G<TextBlock>("DownTitle").Text = T("d_warn_title");
                G<TextBlock>("DownText").Text = T("d_warn", version);
            }
            See(G<Border>("NoticeChanges"), mode == Mode.Uninstall && facts.OpenChanges > 0);
            if (mode == Mode.Uninstall && facts.OpenChanges > 0)
            {
                G<TextBlock>("ChangesTitle").Text = facts.OpenChanges == 1 ? T("changes_one") : T("changes_many", facts.OpenChanges);
                G<TextBlock>("ChangesText").Text = T("changes_body");
                G<Button>("BtnChangesOpen").Content = T("b_open");
            }

            See(G<Border>("CardLocation"), mode == Mode.Install);
            if (mode == Mode.Install) RenderLocation();
            See(G<Border>("CardFeatures"), mode == Mode.Install && !optionsOpen);
            if (mode == Mode.Install) RenderFeatures();

            bool noRoom = mode != Mode.Install && mode != Mode.Uninstall && !space.Ok;
            See(G<Border>("NoticeSpace"), noRoom);
            if (noRoom)
            {
                G<TextBlock>("SpaceTitle").Text = T("sum_full");
                G<TextBlock>("SpaceDetail").Text = T("sum_need_fixed", Bytes(space.Needed), space.Drive, Bytes(space.Free));
            }

            RenderNotes();

            See(G<Border>("CardRepair"), mode == Mode.Repair);
            if (mode == Mode.Repair) RenderRepair();
            See(G<Border>("CardUninstall"), mode == Mode.Uninstall);
            if (mode == Mode.Uninstall) RenderUninstallCard();

            See(ChkLaunch, mode != Mode.Uninstall && mode != Mode.Downgrade);
            ChkLaunch.Content = T("opt_launch");

            Button primary = BtnPrimary, secondary = G<Button>("BtnSecondary");
            primary.Style = (Style)w.Resources[mode == Mode.Uninstall ? "BtnDanger" : "BtnPrimary"];
            primary.Content = T(mode == Mode.Uninstall ? "b_uninstall" : mode == Mode.Update ? "b_update" : mode == Mode.Repair ? "b_repair" : mode == Mode.Downgrade ? "b_open" : "b_install");
            primary.IsEnabled = mode == Mode.Uninstall || mode == Mode.Downgrade || (pathProblem == PathProblem.None && space.Ok);
            secondary.Content = mode == Mode.Downgrade ? T("b_downgrade", version) : T("b_cancel");
            secondary.IsEnabled = mode != Mode.Downgrade || space.Ok;
        }

        void RenderLocation()
        {
            string dir = InstallDir;
            G<TextBlock>("LocTitle").Text = T("installs_to");
            TextBlock path = G<TextBlock>("LocPath");
            path.Text = dir.Length == 0 ? T("path_Empty") : dir;
            path.ToolTip = dir.Length == 0 ? null : dir;
            G<Button>("BtnChange").Content = T(optionsOpen ? "b_hide" : "b_change");
            G<Button>("BtnBrowse").Content = T("b_browse");
            G<Button>("BtnReset").Content = T("b_reset");
            See(G<Button>("BtnReset"), !string.Equals(dir, facts.DefaultDir, StringComparison.OrdinalIgnoreCase));
            G<CheckBox>("ChkDesktop").Content = T("opt_desktop");
            G<CheckBox>("ChkStart").Content = T("opt_start");

            bool bad = pathProblem != PathProblem.None;
            PathBox.Tag = bad ? "bad" : null;
            AutomationProperties.SetName(PathBox, T("installs_to"));
            TextBlock note = G<TextBlock>("PathNote");
            string typed = (typedDir ?? "").Trim().TrimEnd('\\');
            bool moved = !bad && !string.Equals(typed, dir, StringComparison.OrdinalIgnoreCase);
            // The problem is explained under the field being edited, or under the folder when the options are closed.
            See(note, moved || (bad && optionsOpen));
            note.Text = bad ? T("path_" + pathProblem) : moved ? T("final_folder", dir) : "";
            note.Foreground = bad ? Res("Danger") : Res("T3");

            TextBlock text = G<TextBlock>("SpaceText");
            See(text, !(bad && optionsOpen));
            bool meter = !bad && space.Known && space.Total > 0;
            See(G<Grid>("Meter"), meter);
            if (meter)
            {
                double used = Math.Max(0, space.Total - space.Free);
                double need = Math.Min(BuildInfo.UnpackedSize, Math.Max(0, space.Free));
                // Star widths below 0.5 % of the drive would be invisible.
                double floor = space.Total * 0.005;
                G<ColumnDefinition>("ColUsed").Width = new GridLength(Math.Max(used, floor), GridUnitType.Star);
                G<ColumnDefinition>("ColNeed").Width = new GridLength(Math.Max(need, floor), GridUnitType.Star);
                G<ColumnDefinition>("ColFree").Width = new GridLength(Math.Max(space.Free - need, 0), GridUnitType.Star);
                G<Border>("MeterNeed").Background = space.Ok ? Res("Accent") : Res("Danger");
            }
            if (bad) text.Text = T("path_" + pathProblem);
            else if (!space.Ok) text.Text = T("sum_need", Bytes(space.Needed), space.Drive, Bytes(space.Free));
            else if (space.Known) text.Text = T("sum_space", Bytes(BuildInfo.UnpackedSize), Bytes(space.Free), space.Drive);
            else text.Text = "";
            text.Foreground = bad || !space.Ok ? Res("Danger") : Res("T3");
        }

        void RenderNotes()
        {
            List<NoteItem> items = mode == Mode.Update ? data.NotesBetween(facts.Existing.Version, version, Finnish) : new List<NoteItem>();
            See(G<Border>("CardNotes"), items.Count > 0);
            StackPanel list = G<StackPanel>("NotesList");
            list.Children.Clear();
            if (items.Count == 0) return;
            G<TextBlock>("NotesTitle").Text = T("n_title");
            G<TextBlock>("NotesCount").Text = T("n_count", items.Count, facts.Existing.Version);
            int n = notesAll ? items.Count : Math.Min(NotesShown, items.Count);
            for (int i = 0; i < n; i++) list.Children.Add(NoteRow(items[i]));
            See(G<Border>("NotesMore"), items.Count > NotesShown);
            G<Button>("BtnNotesAll").Content = notesAll ? T("b_showfewer") : T("b_showall", items.Count);
        }

        FrameworkElement NoteRow(NoteItem item)
        {
            string key = item.Kind == "new" || item.Kind == "improved" || item.Kind == "fix" || item.Kind == "security" ? "tag_" + item.Kind : "tag_other";
            bool isNew = item.Kind == "new", isSec = item.Kind == "security";
            Border tag = new Border
            {
                CornerRadius = new CornerRadius(6), Padding = new Thickness(7, 1, 7, 2), HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Top,
                Background = isNew ? Res("AccentTint") : isSec ? Res("WarnTint") : Res("S3"),
                Child = new TextBlock { Text = T(key), FontSize = 11, FontWeight = FontWeights.Medium, Foreground = isNew ? Res("AccentText") : isSec ? Res("Warn") : Res("T2") }
            };
            StackPanel text = new StackPanel();
            TextBlock head = new TextBlock { Text = item.Headline, FontSize = 12.5, FontWeight = item.Detail.Length > 0 ? FontWeights.Medium : FontWeights.Normal, TextWrapping = TextWrapping.Wrap, LineHeight = 17 };
            text.Children.Add(head);
            if (item.Detail.Length > 0)
            {
                TextBlock detail = new TextBlock { Text = item.Detail, FontSize = 11.5, Foreground = Res("T3"), Margin = new Thickness(0, 1, 0, 0), TextTrimming = TextTrimming.CharacterEllipsis };
                if (notesAll) detail.TextWrapping = TextWrapping.Wrap;
                else detail.ToolTip = new TextBlock { Text = item.Detail, TextWrapping = TextWrapping.Wrap, MaxWidth = 360 };
                text.Children.Add(detail);
            }
            Grid g = new Grid();
            g.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(82) });
            g.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            Grid.SetColumn(text, 1);
            g.Children.Add(tag);
            g.Children.Add(text);
            return new Border { Child = g, Padding = new Thickness(16, 8, 16, 8), BorderBrush = Res("Line"), BorderThickness = new Thickness(0, 1, 0, 0) };
        }

        // A first-time user decides here: the same five facts the progress page walks through, at a glance.
        void RenderFeatures()
        {
            G<TextBlock>("FeaturesTitle").Text = T("feat_title");
            System.Windows.Controls.Primitives.UniformGrid grid = G<System.Windows.Controls.Primitives.UniformGrid>("Features");
            grid.Children.Clear();
            for (int i = 0; i < SlideGlyph.Length; i++)
            {
                TextBlock glyph = new TextBlock { Text = SlideGlyph[i], FontFamily = (FontFamily)w.Resources["Icons"], FontSize = 14, Foreground = Res("AccentText"), HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
                Border tile = new Border { Width = 30, Height = 30, CornerRadius = new CornerRadius(8), Background = Res("AccentTint"), VerticalAlignment = VerticalAlignment.Center, Child = glyph };
                TextBlock title = new TextBlock { Text = T("s" + (i + 1) + "t"), FontSize = 12.5, Foreground = Res("T2"), TextWrapping = TextWrapping.Wrap, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(10, 0, 8, 0) };
                DockPanel row = new DockPanel { Height = 40, Background = Brushes.Transparent };
                row.ToolTip = new TextBlock { Text = T("s" + (i + 1) + "d"), TextWrapping = TextWrapping.Wrap, MaxWidth = 300 };
                DockPanel.SetDock(tile, Dock.Left);
                row.Children.Add(tile);
                row.Children.Add(title);
                grid.Children.Add(row);
            }
        }

        void RenderRepair()
        {
            G<TextBlock>("RepairTitle").Text = T("rc_title");
            StackPanel list = G<StackPanel>("RepairList");
            list.Children.Clear();
            foreach (string line in new string[] { T("rc_replace", version), T("rc_keep"), T("rc_close") })
            {
                DockPanel row = new DockPanel { Margin = new Thickness(0, 4, 0, 4) };
                TextBlock icon = new TextBlock { Text = "", FontFamily = (FontFamily)w.Resources["Icons"], FontSize = 12, Foreground = Res("AccentText"), Margin = new Thickness(1, 2, 11, 0), VerticalAlignment = VerticalAlignment.Top };
                DockPanel.SetDock(icon, Dock.Left);
                row.Children.Add(icon);
                row.Children.Add(new TextBlock { Text = line, Foreground = Res("T2"), TextWrapping = TextWrapping.Wrap });
                list.Children.Add(row);
            }
            G<TextBlock>("RepairFolderLabel").Text = T("rc_folder");
            G<TextBlock>("RepairFolder").Text = facts.Existing.Location;
            G<TextBlock>("RepairFolder").ToolTip = facts.Existing.Location;
            G<Button>("BtnUninstallLink").Content = T("b_uninstall_link");
            See(G<Button>("BtnUninstallLink"), facts.HasUninstaller);
        }

        void RenderUninstallCard()
        {
            bool delete = ChkRemove.IsChecked == true;
            StackPanel rows = G<StackPanel>("UnRows");
            rows.Children.Clear();
            rows.Children.Add(UnRow(T("un_program"), Bytes(facts.InstalledBytes), T("un_removed"), Res("T2")));
            if (facts.DataBytes > 0)
                rows.Children.Add(UnRow(T("un_data"), Bytes(facts.DataBytes), T(delete ? "un_deleted" : "un_kept"), delete ? Res("Danger") : Res("Ok")));
            ChkRemove.Content = T("chk_data");
            See(ChkRemove, facts.DataBytes > 0);
            TextBlock note = G<TextBlock>("DataNote");
            note.Text = T("data_note");
            See(note, facts.DataBytes > 0);
            Border warn = G<Border>("DataWarn");
            bool newlyShown = delete && facts.OpenChanges > 0 && warn.Visibility != Visibility.Visible;
            See(warn, delete && facts.OpenChanges > 0);
            G<TextBlock>("DataWarnText").Text = T("data_warn");
            // The warning appears below the checkbox: it must be in view when it matters.
            if (newlyShown) w.Dispatcher.BeginInvoke(DispatcherPriority.Loaded, new Action(delegate { G<ScrollViewer>("Body").ScrollToEnd(); }));
        }

        FrameworkElement UnRow(string label, string size, string state, Brush color)
        {
            Grid g = new Grid { Margin = new Thickness(0, 4, 0, 4) };
            g.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            g.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(90) });
            g.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(110) });
            TextBlock a = new TextBlock { Text = label };
            TextBlock b = new TextBlock { Text = size, Foreground = Res("T2"), HorizontalAlignment = HorizontalAlignment.Right };
            System.Windows.Documents.Typography.SetNumeralAlignment(b, FontNumeralAlignment.Tabular);
            TextBlock c = new TextBlock { Text = state, Foreground = color, HorizontalAlignment = HorizontalAlignment.Right, FontWeight = FontWeights.Medium };
            Grid.SetColumn(b, 1);
            Grid.SetColumn(c, 2);
            g.Children.Add(a); g.Children.Add(b); g.Children.Add(c);
            return g;
        }

        // ---- pages -------------------------------------------------------------------------

        Grid PageGrid(PageId p)
        {
            return G<Grid>("Page" + p);
        }

        static DoubleAnimation Ease(double from, double to, int ms)
        {
            DoubleAnimation a = new DoubleAnimation(from, to, TimeSpan.FromMilliseconds(ms));
            a.EasingFunction = new ExponentialEase { Exponent = 4, EasingMode = EasingMode.EaseOut };
            return a;
        }

        void Go(PageId next)
        {
            PageId old = page;
            page = next;
            RenderRail();
            if (old == next) return;
            Grid from = PageGrid(old);
            from.BeginAnimation(UIElement.OpacityProperty, null);
            from.Visibility = Visibility.Collapsed;
            Enter(PageGrid(next));
        }

        void Enter(Grid g)
        {
            g.Visibility = Visibility.Visible;
            if (!motion) return;
            g.BeginAnimation(UIElement.OpacityProperty, Ease(0, 1, 180));
            ((TranslateTransform)g.RenderTransform).BeginAnimation(TranslateTransform.YProperty, Ease(6, 0, 200));
        }
    }
}
