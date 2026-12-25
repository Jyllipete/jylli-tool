// Logic with no window and no side effects, so the preview build can test it (Preview.cs --selftest).
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Web.Script.Serialization;

namespace JylliSetup
{
    enum Mode { Install, Update, Repair, Downgrade, Uninstall }

    // The order is the order the work happens in; the progress page compares steps with < and >.
    enum Step { Close, Unpack, Remove, Extract, Copy, Finish }

    enum FailureKind { None, InUse, Space, Unpack, Blocked, Missing, Verify, Cancelled, Unknown }

    enum PathProblem { None, Empty, NotAbsolute, Network, BadCharacters, TooLong, NoDrive, DriveRoot, SystemFolder, NotWritable }

    class ExistingInstall
    {
        public string Version;
        public string Location;
        public bool AllUsers;
    }

    // Everything read from this PC before the window is shown.
    class Facts
    {
        public ExistingInstall Existing;
        public string Language;          // the app's own setting ("en" / "fi"), null when there is none
        public string Theme;             // the app's accent preset name, null when there is none
        public int OpenChanges;          // changes in the app's journal that were never put back
        public long InstalledBytes;      // size of the existing program folder
        public long DataBytes;           // size of settings, history and caches
        public long PayloadBytes;        // size of the wrapped NSIS installer
        public string DefaultDir;
        public string DataDir;           // where settings live, for the text on the last page
        public string WindowsName;
        public bool HasUninstaller;
    }

    class SpaceCheck
    {
        public bool Ok = true;
        public bool Known;               // false when the drive could not be read
        public string Drive = "";        // the drive that decides: "C:"
        public long Free;
        public long Total;
        public long Needed;              // free space needed on that drive while setup works
    }

    class JobSpec
    {
        public Mode Mode;
        public string Dir;
        public bool AllUsers;
        public bool Desktop = true;
        public bool StartMenu = true;
        public bool DeleteData;
        public bool FreshInstall;
    }

    class JobProgress
    {
        public Step Step;
        public double Overall;
        public long Done;
        public long Total;
    }

    class JobResult
    {
        public bool Ok;
        public int Code;
        public FailureKind Failure;
        public Step FailedStep;
        public bool AppPresent;          // is there a runnable Jylli Tool in the folder afterwards
        public long Bytes;               // install: size on disk, uninstall: freed
        public bool DataDeleted;
    }

    interface ISystem
    {
        bool IsAppRunning();
        PathProblem CheckPath(string dir);
        SpaceCheck CheckSpace(string dir, long alreadyThere);
        JobResult Run(JobSpec spec, Action<JobProgress> report);   // called on a background thread
        bool Launch(string dir);
        bool IsAppShown();   // its window is on screen
        void OpenFolder(string dir);
        void OpenLog();
        string LogPath { get; }
    }

    static class Versions
    {
        // "1.6.2", "v1.6", "1.7.0-beta.1" -> comparable four part version
        public static bool TryParse(string text, out Version v)
        {
            v = null;
            if (string.IsNullOrEmpty(text)) return false;
            string s = text.Trim();
            if (s.StartsWith("v") || s.StartsWith("V")) s = s.Substring(1);
            int cut = s.IndexOfAny(new char[] { '-', '+', ' ' });
            if (cut >= 0) s = s.Substring(0, cut);
            if (s.IndexOf('.') < 0) s += ".0";
            Version p;
            if (!Version.TryParse(s, out p)) return false;
            v = new Version(p.Major, p.Minor, Math.Max(0, p.Build), Math.Max(0, p.Revision));
            return true;
        }

        public static Mode Decide(ExistingInstall existing, string target)
        {
            if (existing == null) return Mode.Install;
            Version have, want;
            // A version that can't be read is reinstalled over, never advertised as an update.
            if (!TryParse(existing.Version, out have) || !TryParse(target, out want)) return Mode.Repair;
            int c = have.CompareTo(want);
            return c < 0 ? Mode.Update : (c == 0 ? Mode.Repair : Mode.Downgrade);
        }
    }

    class NoteItem
    {
        public string Version;
        public string Kind;      // new / improved / fix / security / ""
        public string Headline;
        public string Detail;
    }

    class Release
    {
        public string Version;
        public string Date;
        public readonly List<NoteItem> En = new List<NoteItem>();
        public readonly List<NoteItem> Fi = new List<NoteItem>();
    }

    // The data.txt resource written by gen-data.js from the app's own sources.
    class SetupData
    {
        public readonly Dictionary<string, string> Accents = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        public readonly List<Release> Releases = new List<Release>();

        public static SetupData Parse(string text)
        {
            SetupData d = new SetupData();
            Release r = null;
            foreach (string line in (text ?? "").Split('\n'))
            {
                string[] f = line.TrimEnd('\r').Split('\t');
                if (f[0] == "A" && f.Length >= 3) d.Accents[f[1]] = f[2];
                else if (f[0] == "V" && f.Length >= 3)
                {
                    r = new Release();
                    r.Version = f[1];
                    r.Date = f[2];
                    d.Releases.Add(r);
                }
                else if (f[0] == "I" && f.Length >= 4 && r != null)
                {
                    NoteItem n = Split(f[3]);
                    n.Version = r.Version;
                    n.Kind = f[2];
                    (f[1] == "fi" ? r.Fi : r.En).Add(n);
                }
            }
            return d;
        }

        // 'Startup tab "Ignition": startup items sorted...' reads better as a headline and a detail line.
        static NoteItem Split(string text)
        {
            NoteItem n = new NoteItem();
            int i = text.IndexOf(": ", StringComparison.Ordinal);
            if (i > 0 && i <= 64 && text.Length > i + 2)
            {
                n.Headline = text.Substring(0, i);
                string rest = text.Substring(i + 2);
                n.Detail = char.ToUpperInvariant(rest[0]) + rest.Substring(1);
            }
            else
            {
                n.Headline = text;
                n.Detail = "";
            }
            return n;
        }

        // Items of every release newer than the installed one, up to and including the one being installed.
        public List<NoteItem> NotesBetween(string installed, string target, bool finnish)
        {
            List<NoteItem> list = new List<NoteItem>();
            Version from, to;
            if (!Versions.TryParse(target, out to)) return list;
            bool haveFrom = Versions.TryParse(installed, out from);
            foreach (Release r in Releases)
            {
                Version v;
                if (!Versions.TryParse(r.Version, out v) || v > to) continue;
                if (haveFrom ? v <= from : v != to) continue;
                List<NoteItem> src = finnish && r.Fi.Count > 0 ? r.Fi : r.En;
                // Older releases are listed twice in main.js; the first entry of a version wins.
                if (list.Exists(delegate(NoteItem x) { return x.Version == r.Version; })) continue;
                list.AddRange(src);
            }
            return list;
        }
    }

    static class AppData
    {
        static JavaScriptSerializer Json()
        {
            JavaScriptSerializer s = new JavaScriptSerializer();
            s.MaxJsonLength = int.MaxValue;
            return s;
        }

        static string Str(Dictionary<string, object> o, string key)
        {
            object v;
            return o.TryGetValue(key, out v) ? v as string : null;
        }

        public static void ReadPrefs(string settingsFile, out string language, out string theme)
        {
            language = null;
            theme = null;
            try
            {
                if (!File.Exists(settingsFile)) return;
                Dictionary<string, object> o = Json().DeserializeObject(File.ReadAllText(settingsFile)) as Dictionary<string, object>;
                if (o == null) return;
                string l = Str(o, "language");
                if (l == "en" || l == "fi") language = l;
                theme = Str(o, "theme");
            }
            catch (Exception e) { Log.Write("settings unreadable: " + e.Message); }
        }

        // How many tweaks (or app controls) the change journal shows as applied and never put back (lib/journal.js format).
        // Entries with nothing recorded (kind "unresolved": cleanups and one-off fixes) are not counted: nothing says they are still in place.
        public static int CountOpenChanges(IEnumerable<string> lines)
        {
            List<Dictionary<string, object>> entries = new List<Dictionary<string, object>>();
            HashSet<string> undone = new HashSet<string>();
            JavaScriptSerializer json = Json();
            foreach (string line in lines)
            {
                if (string.IsNullOrWhiteSpace(line)) continue;
                Dictionary<string, object> o;
                try { o = json.DeserializeObject(line) as Dictionary<string, object>; }
                catch { continue; }          // a torn last line is skipped, as the app does
                if (o == null) continue;
                string id = Str(o, "id");
                if (id == null) continue;
                if (Str(o, "type") == "mark") undone.Add(id);
                else entries.Add(o);
            }

            Dictionary<string, bool> open = new Dictionary<string, bool>();
            foreach (Dictionary<string, object> e in entries)
            {
                if (undone.Contains(Str(e, "id")) || Str(e, "undoneBy") != null || Str(e, "via") == "undo") continue;
                string key = Str(e, "tweakId");
                if (string.IsNullOrEmpty(key)) key = Str(e, "control");
                if (string.IsNullOrEmpty(key)) continue;
                if (Str(e, "action") != "apply") { open[key] = false; continue; }
                if (HasRecordedChange(e)) open[key] = true;
            }
            int n = 0;
            foreach (bool v in open.Values) if (v) n++;
            return n;
        }

        static bool HasRecordedChange(Dictionary<string, object> entry)
        {
            object c;
            if (!entry.TryGetValue("changes", out c)) return false;
            object[] list = c as object[];
            if (list == null) return false;
            foreach (object item in list)
            {
                Dictionary<string, object> o = item as Dictionary<string, object>;
                if (o != null && Str(o, "kind") != "unresolved") return true;
            }
            return false;
        }
    }

    // Turns two folder sizes sampled while the silent NSIS installer runs into a step and an overall fraction.
    // NSIS order (app-builder-lib templates): remove the old version, extract into %TEMP%\ns*.tmp\7z-out, copy into the folder.
    class ProgressModel
    {
        const long Noise = 8L << 20;
        readonly long initial, target;
        long floor, peakStaging;

        public readonly bool Replacing;
        public Step Step;
        public double Overall;
        public long Done;
        public long Total;

        public ProgressModel(long initialBytes, long targetBytes)
        {
            initial = Math.Max(0, initialBytes);
            target = Math.Max(1, targetBytes);
            floor = initial;
            Replacing = initial > Noise;
            Step = Replacing ? Step.Remove : Step.Extract;
            Overall = 0.12;
        }

        public static double StartOf(Step s, bool replacing)
        {
            switch (s)
            {
                case Step.Close: return 0.00;
                case Step.Unpack: return 0.02;
                case Step.Remove: return 0.12;
                case Step.Extract: return replacing ? 0.22 : 0.12;
                case Step.Copy: return 0.62;
                default: return 0.97;
            }
        }

        static double EndOf(Step s, bool replacing)
        {
            switch (s)
            {
                case Step.Remove: return 0.22;
                case Step.Extract: return 0.62;
                default: return 0.97;
            }
        }

        public void Sample(long folderBytes, long stagingBytes)
        {
            floor = Math.Min(floor, folderBytes);
            peakStaging = Math.Max(peakStaging, stagingBytes);

            if (Step == Step.Remove && (stagingBytes > 0 || (folderBytes > floor + Noise && floor < initial / 2)))
                Step = Step.Extract;
            if (Step == Step.Extract && folderBytes - floor > Noise && (peakStaging == 0 || peakStaging >= target / 2))
                Step = Step.Copy;

            double f = 0;
            if (Step == Step.Remove)
            {
                Done = initial - folderBytes;
                Total = initial;
                f = (double)Done / Math.Max(1, initial);
            }
            else if (Step == Step.Extract)
            {
                Done = Math.Min(peakStaging, target);
                Total = target;
                f = (double)Done / target;
            }
            else if (Step == Step.Copy)
            {
                Done = Math.Max(0, Math.Min(folderBytes - floor, target));
                Total = target;
                f = (double)Done / target;
            }
            f = Math.Max(0, Math.Min(1, f));
            double a = StartOf(Step, Replacing), b = EndOf(Step, Replacing);
            Overall = Math.Max(Overall, a + (b - a) * f);
        }
    }

    static class Failures
    {
        // code: NSIS exit code, or negative for our own checks (-1 exception, -2 files missing, -3 verification, -4 space)
        public static FailureKind Classify(int code, Step step, Exception error)
        {
            if (code == -2) return FailureKind.Missing;
            if (code == -3) return FailureKind.Verify;
            if (code == -4) return FailureKind.Space;
            if (error != null)
            {
                System.ComponentModel.Win32Exception w = error as System.ComponentModel.Win32Exception;
                // access denied, virus or unwanted software, blocked by policy
                if (w != null && (w.NativeErrorCode == 5 || w.NativeErrorCode == 225 || w.NativeErrorCode == 226 || w.NativeErrorCode == 1260 || w.NativeErrorCode == 4551))
                    return FailureKind.Blocked;
                int hr = System.Runtime.InteropServices.Marshal.GetHRForException(error);
                if (hr == unchecked((int)0x80070070) || hr == unchecked((int)0x80070027)) return FailureKind.Space;
                if (hr == unchecked((int)0x800700E1)) return FailureKind.Blocked;
                if (error is UnauthorizedAccessException) return FailureKind.Blocked;
                return step == Step.Unpack ? FailureKind.Unpack : FailureKind.Unknown;
            }
            if (code == 1) return FailureKind.Cancelled;
            if (code == 2) return FailureKind.InUse;
            return FailureKind.Unknown;
        }
    }

    // How Windows or the app's updater called the uninstaller.
    class UninstallArgs
    {
        public string From;          // set when this is the temp copy: the install folder to remove
        public bool Silent;
        public bool? AllUsers;       // null when no mode switch was given

        public static UninstallArgs Parse(string raw)
        {
            UninstallArgs a = new UninstallArgs();
            string rest = raw ?? "";
            int i = rest.IndexOf("--from=", StringComparison.OrdinalIgnoreCase);
            if (i >= 0)
            {
                string value = rest.Substring(i + 7);
                string after = "";
                if (value.StartsWith("\""))
                {
                    int q = value.IndexOf('"', 1);
                    if (q > 0) { after = value.Substring(q + 1); value = value.Substring(1, q - 1); }
                    else value = value.Substring(1);
                }
                else
                {
                    int s = value.IndexOf(" /", StringComparison.Ordinal);
                    if (s >= 0) { after = value.Substring(s); value = value.Substring(0, s); }
                }
                a.From = value.Trim().TrimEnd('\\');
                rest = rest.Substring(0, i) + after;
            }
            // NSIS "_?=<folder>" is always last and may contain spaces: it is not a list of switches.
            int dir = rest.IndexOf("_?=", StringComparison.Ordinal);
            if (dir >= 0) rest = rest.Substring(0, dir);
            foreach (string t in rest.Split(' '))
            {
                string s = t.Trim('"').ToLowerInvariant();
                if (s == "/s") a.Silent = true;
                // The registry entry says /allusers or /currentuser; installer.nsh writes /$installMode, which is /all or /CurrentUser.
                else if (s == "/allusers" || s == "/all") a.AllUsers = true;
                else if (s == "/currentuser") a.AllUsers = false;
            }
            return a;
        }
    }

    static class Text
    {
        public static string Bytes(long b, CultureInfo c)
        {
            if (b >= 100L << 30) return (b / (double)(1L << 30)).ToString("0", c) + " GB";
            if (b >= 1L << 30) return (b / (double)(1L << 30)).ToString("0.0", c) + " GB";
            if (b >= 1L << 20) return (b / (double)(1L << 20)).ToString("0", c) + " MB";
            if (b <= 0) return "0 KB";
            return Math.Max(1, b >> 10).ToString(c) + " KB";
        }

        public static string Duration(TimeSpan t)
        {
            return t.TotalMinutes >= 1 ? string.Format("{0} min {1} s", (int)t.TotalMinutes, t.Seconds) : string.Format("{0} s", Math.Max(1, (int)Math.Round(t.TotalSeconds)));
        }
    }

    // Colour maths for the user's accent. Values are "#RRGGBB".
    static class Palette
    {
        public const string DefaultAccent = "#8B7CF6";
        public const string DarkOnAccent = "#0B0A14";   // css/tokens.css --on-accent
        public const string Card = "#141417";
        public const string Raised = "#1B1B1F";

        public static byte[] Rgb(string hex)
        {
            return new byte[] {
                byte.Parse(hex.Substring(1, 2), NumberStyles.HexNumber),
                byte.Parse(hex.Substring(3, 2), NumberStyles.HexNumber),
                byte.Parse(hex.Substring(5, 2), NumberStyles.HexNumber) };
        }

        public static string Mix(string a, string b, double amountOfB)
        {
            byte[] x = Rgb(a), y = Rgb(b);
            string s = "#";
            for (int i = 0; i < 3; i++) s += ((int)Math.Round(x[i] + (y[i] - x[i]) * amountOfB)).ToString("X2");
            return s;
        }

        static double Channel(byte v)
        {
            double c = v / 255.0;
            return c <= 0.03928 ? c / 12.92 : Math.Pow((c + 0.055) / 1.055, 2.4);
        }

        public static double Contrast(string a, string b)
        {
            byte[] x = Rgb(a), y = Rgb(b);
            double la = 0.2126 * Channel(x[0]) + 0.7152 * Channel(x[1]) + 0.0722 * Channel(x[2]);
            double lb = 0.2126 * Channel(y[0]) + 0.7152 * Channel(y[1]) + 0.0722 * Channel(y[2]);
            return (Math.Max(la, lb) + 0.05) / (Math.Min(la, lb) + 0.05);
        }

        public static string OnAccent(string accent)
        {
            return Contrast(accent, DarkOnAccent) >= Contrast(accent, "#FFFFFF") ? DarkOnAccent : "#FFFFFF";
        }

        // The accent used as text: mixed toward white until it reads on the lightest surface it appears on.
        public static string AccentText(string accent)
        {
            string tint = Mix(Raised, accent, 0.18);
            for (double t = 0.2; t <= 1.0; t += 0.05)
            {
                string c = Mix(accent, "#FFFFFF", t);
                if (Contrast(c, Raised) >= 4.5 && Contrast(c, tint) >= 4.5) return c;
            }
            return "#FFFFFF";
        }
    }
}
