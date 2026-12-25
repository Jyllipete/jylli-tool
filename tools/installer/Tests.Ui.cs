// Preview build only: drives the real window (its real handlers, timers and background job) on the pretend machine.
#if PREVIEW
using System;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Threading;

namespace JylliSetup
{
    static partial class Tests
    {
        class Ui
        {
            public FakeSystem Sys;
            public SetupWindow Setup;
            public bool Closed;
            public Window W { get { return Setup.Window; } }

            public Ui(string scenario, Action<FakeSystem> configure = null)
            {
                Setup = Preview.Create(scenario, "en", null, true, out Sys);
                Sys.Milliseconds = 900;
                if (configure != null) configure(Sys);
                W.WindowStartupLocation = WindowStartupLocation.Manual;
                W.Left = -4000;
                W.Top = 0;
                W.ShowInTaskbar = false;
                W.ShowActivated = false;
                W.Closed += delegate { Closed = true; };
                W.Show();
                Wait(0.3);
            }

            public T Find<T>(string name) where T : class { return W.FindName(name) as T; }
            public bool Visible(string name) { return Find<FrameworkElement>(name).Visibility == Visibility.Visible; }
            public string Text(string name) { return Find<TextBlock>(name).Text; }
            public string Label(string name) { return (Find<ContentControl>(name).Content ?? "").ToString(); }
            public bool Enabled(string name) { return Find<UIElement>(name).IsEnabled; }

            public void Click(string name)
            {
                Find<Button>(name).RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
                Wait(0.35);
            }

            public void Tick(string name, bool value)
            {
                CheckBox c = Find<CheckBox>(name);
                c.IsChecked = value;
                c.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
                Wait(0.1);
            }

            public void Press(Key key)
            {
                W.RaiseEvent(new KeyEventArgs(Keyboard.PrimaryDevice, PresentationSource.FromVisual(W), 0, key) { RoutedEvent = Keyboard.PreviewKeyDownEvent });
                Wait(0.2);
            }

            public bool Until(Func<bool> condition, double seconds)
            {
                DateTime end = DateTime.UtcNow.AddSeconds(seconds);
                while (!condition() && DateTime.UtcNow < end) Wait(0.05);
                return condition();
            }

            public void Dispose() { if (!Closed) W.Close(); }
        }

        static void Wait(double seconds)
        {
            DispatcherFrame frame = new DispatcherFrame();
            DispatcherTimer t = new DispatcherTimer(DispatcherPriority.ApplicationIdle) { Interval = TimeSpan.FromSeconds(seconds) };
            t.Tick += delegate { t.Stop(); frame.Continue = false; };
            t.Start();
            Dispatcher.PushFrame(frame);
        }

        static void UiTests()
        {
            Application app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
            InstallFlow();
            ChoiceFlows();
            UninstallFlows();
            FailureFlow();
            app.Shutdown();
        }

        static void InstallFlow()
        {
            Ui u = new Ui("install");
            Check(u.Visible("PageWelcome") && u.Visible("CardLocation") && u.Visible("BtnSound"), "install page");
            u.Click("BtnChange");
            Check(u.Visible("Options"), "Change opens the options");
            u.Find<TextBox>("PathBox").Text = @"\\server\share";
            Wait(0.1);
            Check(!u.Enabled("BtnPrimary") && u.Visible("PathNote"), "a bad path blocks Install and says why");
            u.Click("BtnReset");
            Check(u.Enabled("BtnPrimary") && !u.Visible("BtnReset"), "default folder restores Install");
            u.Press(Key.Escape);
            Check(!u.Closed && !u.Visible("Options"), "Esc closes the options first");
            u.Click("BtnLang");
            Same("Asenna", u.Label("BtnPrimary"), "language switches");
            u.Click("BtnLang");
            u.Tick("ChkLaunch", true);

            u.Press(Key.Enter);
            Check(u.Visible("PageProgress"), "Enter installs");
            u.Click("BtnX");
            u.Press(Key.Escape);
            Check(!u.Closed, "closing is refused while files change");
            Check(u.Text("KeepOpen").StartsWith("Setup is changing"), "and the window says why");
            Check(u.Until(() => u.Visible("PageDone"), 8), "finishes on the done page");
            Same("100", u.Text("Pct"), "bar full");
            Same(1, u.Sys.Calls.Count(c => c.StartsWith("run ")), "one job");
            Same(1, u.Sys.Calls.Count(c => c.StartsWith("launch ")), "opens the app once");
            Check(u.Text("DoneSub").Contains("closes when"), "says it is waiting for the app");
            Check(u.Until(() => u.Closed, 6), "closes by itself after opening the app");

            u = new Ui("install");
            u.Tick("ChkLaunch", false);
            u.Click("BtnPrimary");
            u.Until(() => u.Visible("PageDone"), 8);
            Wait(4);
            Check(!u.Closed && u.Visible("BtnDoneOpen"), "without opening the app the window stays, with a working button");
            u.Click("BtnDoneOpen");
            Check(u.Sys.Calls.Any(c => c.StartsWith("launch ")) && u.Until(() => u.Closed, 6), "Open Jylli Tool opens, then closes");

            u = new Ui("install");
            u.Sys.ShowsAfter = 6000;
            u.Click("BtnPrimary");
            u.Until(() => u.Visible("PageDone"), 8);
            u.Press(Key.Tab);
            Wait(4);
            Check(!u.Closed, "stays while the app is not on screen yet");
            Check(u.Until(() => u.Closed, 5), "a key press does not keep it open once the app is up");
            u.Dispose();
        }

        static void ChoiceFlows()
        {
            Ui u = new Ui("update", s => s.Running = true);
            Check(u.Until(() => u.Visible("NoticeRunning"), 4) && u.Visible("CardNotes"), "an app opened meanwhile is noticed, next to the notes");
            u.Sys.Running = false;
            Check(u.Until(() => !u.Visible("NoticeRunning"), 4), "notice clears when the app is closed");
            StackPanel notes = u.Find<StackPanel>("NotesList");
            Same(5, notes.Children.Count, "five notes first");
            u.Click("BtnNotesAll");
            Check(notes.Children.Count > 5 && u.Label("BtnNotesAll") == "Show fewer", "Show all lists every change");
            u.Click("BtnSecondary");
            Check(u.Closed && u.Sys.Calls.Count == 0, "Cancel does nothing else");

            u = new Ui("repair");
            u.Click("BtnUninstallLink");
            Check(u.Closed && u.Setup.WantUninstall, "Uninstall… hands over to the uninstaller");

            u = new Ui("downgrade");
            u.Press(Key.Enter);
            Check(u.Until(() => u.Closed, 5) && u.Sys.Calls.Count == 1 && u.Sys.Calls[0].StartsWith("launch "), "newer version: the default only opens it");
            u = new Ui("downgrade");
            u.Click("BtnSecondary");
            Check(u.Visible("PageProgress"), "installing the older one is a deliberate second button");
            u.Until(() => u.Visible("PageDone"), 8);
            u.Dispose();

            u = new Ui("nospace");
            Check(!u.Enabled("BtnPrimary") && u.Visible("NoticeSpace"), "no room blocks repair");
            u.Press(Key.Enter);
            Check(u.Visible("PageWelcome") && u.Sys.Calls.Count == 0, "Enter respects that");
            u.Press(Key.Escape);
            Check(u.Closed, "Esc closes");
        }

        static void UninstallFlows()
        {
            Ui u = new Ui("uninstall");
            Check(u.Visible("NoticeChanges") && !u.Visible("DataWarn") && !u.Visible("ChkLaunch"), "uninstall page");
            u.Tick("ChkRemove", true);
            Check(u.Visible("DataWarn"), "deleting the journal warns while changes are in place");
            u.Tick("ChkRemove", false);
            Check(!u.Visible("DataWarn"), "warning leaves with the tick");
            u.Click("BtnPrimary");
            Check(u.Until(() => u.Visible("PageDone"), 8), "uninstall finishes");
            Check(u.Setup.Removed && u.Text("DoneSub").Contains("still on this PC"), "data kept and said so");
            Check(u.Sys.Calls.All(c => !c.StartsWith("launch ")), "nothing is opened after uninstalling");
            u.Click("BtnDoneClose");
            Check(u.Closed, "closes");

            u = new Ui("uninstall");
            u.Click("BtnChangesOpen");
            Check(u.Closed && !u.Setup.Removed && u.Sys.Calls.Count == 1, "undo first: opens the app, removes nothing");
        }

        static void FailureFlow()
        {
            Ui u = new Ui("fail");
            u.Click("BtnPrimary");
            Check(u.Until(() => u.Visible("PageError"), 8), "a failure lands on the error page");
            Same("A file is still in use", u.Text("ErrTitle"), "cause named");
            Check(u.Visible("ErrState"), "state of the installation shown");
            u.Click("BtnLog");
            Check(u.Sys.Calls.Contains("log"), "Open log");
            u.Sys.Fail = FailureKind.None;
            u.Click("BtnRetry");
            Check(u.Visible("PageProgress"), "Try again runs again");
            Check(u.Until(() => u.Visible("PageDone"), 8), "and can succeed");
            u.Dispose();
        }
    }
}
#endif
