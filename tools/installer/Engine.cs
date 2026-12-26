// Windows plumbing: registry, processes, files and the log.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace JylliSetup
{
    static class Log
    {
        public static readonly string FilePath = Path.Combine(Path.GetTempPath(), "Jylli Tool Setup.log");
        static readonly object Gate = new object();

        public static void Write(string line)
        {
            try
            {
                lock (Gate)
                {
                    FileInfo f = new FileInfo(FilePath);
                    if (f.Exists && f.Length > 512 * 1024) f.Delete();
                    File.AppendAllText(FilePath, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + "  " + line + Environment.NewLine, Encoding.UTF8);
                }
            }
            catch { }
        }
    }

    static class Engine
    {
        public const string AppName = "Jylli Tool";
        public const string AppExe = "Jylli Tool.exe";
        public const string NsisUninstaller = "Uninstall Jylli Tool.exe";
        public const string CustomUninstaller = "Jylli Tool Uninstaller.exe";
        public const string TempPrefix = "JylliUn-";
        const string UninstallRoot = @"Software\Microsoft\Windows\CurrentVersion\Uninstall";
        const int MaxInstallPath = 180;   // the program has deep folders inside; longer than this breaks MAX_PATH

        public static ExistingInstall FindExisting()
        {
            RegistryHive[] hives = { RegistryHive.CurrentUser, RegistryHive.LocalMachine };
            RegistryView[] views = { RegistryView.Registry64, RegistryView.Registry32 };
            foreach (RegistryHive hive in hives)
            {
                foreach (RegistryView view in views)
                {
                    try
                    {
                        using (RegistryKey bas = RegistryKey.OpenBaseKey(hive, view))
                        using (RegistryKey root = bas.OpenSubKey(UninstallRoot))
                        {
                            if (root == null) continue;
                            foreach (string name in root.GetSubKeyNames())
                            {
                                using (RegistryKey k = root.OpenSubKey(name))
                                {
                                    if (k == null) continue;
                                    string dn = k.GetValue("DisplayName") as string;
                                    if (dn == null || !(dn == AppName || dn.StartsWith(AppName + " "))) continue;
                                    // "Jylli Tool Something" is another product: only a version may follow the name.
                                    if (dn.Length > AppName.Length && (dn.Length == AppName.Length + 1 || !char.IsDigit(dn[AppName.Length + 1]))) continue;
                                    string loc = k.GetValue("InstallLocation") as string;
                                    if (string.IsNullOrEmpty(loc))
                                    {
                                        string us = k.GetValue("UninstallString") as string;
                                        if (!string.IsNullOrEmpty(us))
                                        {
                                            int q = us.IndexOf('"', 1);
                                            string exe = us.StartsWith("\"") && q > 0 ? us.Substring(1, q - 1) : us;
                                            try { loc = Path.GetDirectoryName(exe); } catch { }
                                        }
                                    }
                                    if (string.IsNullOrEmpty(loc) || !Directory.Exists(loc)) continue;
                                    ExistingInstall e = new ExistingInstall();
                                    e.Version = (k.GetValue("DisplayVersion") as string) ?? "";
                                    e.Location = loc.TrimEnd('\\');
                                    e.AllUsers = hive == RegistryHive.LocalMachine;
                                    return e;
                                }
                            }
                        }
                    }
                    catch (Exception ex) { Log.Write("registry " + hive + "/" + view + ": " + ex.Message); }
                }
            }
            return null;
        }

        public static ExistingInstall FindInFolder(string dir)
        {
            try
            {
                string exe = Path.Combine(dir, AppExe);
                if (!File.Exists(exe)) return null;
                ExistingInstall e = new ExistingInstall();
                e.Location = dir.TrimEnd('\\');
                Version v;
                string product = FileVersionInfo.GetVersionInfo(exe).ProductVersion;
                e.Version = Versions.TryParse(product, out v) ? v.ToString(v.Revision > 0 ? 4 : 3) : "";
                Log.Write("no uninstall entry, but " + exe + " exists (" + product + ")");
                return e;
            }
            catch (Exception ex)
            {
                Log.Write("looking in " + dir + ": " + ex.Message);
                return null;
            }
        }

        // Files appear and vanish while NSIS works, so one unreadable folder must not zero the whole total.
        public static long DirSize(string path)
        {
            long total = 0;
            if (string.IsNullOrEmpty(path)) return 0;
            Stack<DirectoryInfo> todo = new Stack<DirectoryInfo>();
            try
            {
                DirectoryInfo root = new DirectoryInfo(path);
                if (!root.Exists) return 0;
                todo.Push(root);
            }
            catch { return 0; }
            while (todo.Count > 0)
            {
                DirectoryInfo d = todo.Pop();
                try
                {
                    foreach (FileSystemInfo i in d.EnumerateFileSystemInfos())
                    {
                        FileInfo f = i as FileInfo;
                        if (f != null) { try { total += f.Length; } catch { } }
                        else if ((i.Attributes & FileAttributes.ReparsePoint) == 0) todo.Push((DirectoryInfo)i);
                    }
                }
                catch { }
            }
            return total;
        }

        // What the silent installer has extracted so far: %TEMP%\ns*.tmp\7z-out folders created by this run.
        public static long StagingSize(DateTime sinceUtc)
        {
            long total = 0;
            try
            {
                foreach (DirectoryInfo d in new DirectoryInfo(Path.GetTempPath()).GetDirectories("ns*.tmp"))
                {
                    if (d.CreationTimeUtc < sinceUtc) continue;
                    total += DirSize(Path.Combine(d.FullName, "7z-out"));
                }
            }
            catch { }
            return total;
        }

        public static bool TryDriveSpace(string path, out long free, out long total)
        {
            free = 0;
            total = 0;
            try
            {
                DriveInfo d = new DriveInfo(Path.GetPathRoot(path));
                free = d.AvailableFreeSpace;
                total = d.TotalSize;
                return true;
            }
            catch { return false; }
        }

        // While setup works the temp drive holds the unwrapped installer, its inner archive and the extracted files;
        // the target drive then receives the program (an existing copy is removed first and gives its space back).
        public static SpaceCheck CheckSpace(string dir, long alreadyThere, long unpacked, long payload)
        {
            SpaceCheck c = new SpaceCheck();
            long needTarget = Math.Max(0, unpacked - alreadyThere) + (32L << 20);
            long needTemp = payload * 2 + unpacked;
            string temp = Path.GetTempPath();
            long free, total, tFree, tTotal;
            if (!TryDriveSpace(dir, out free, out total)) return c;
            string drive = DriveName(dir);
            bool same = string.Equals(drive, DriveName(temp), StringComparison.OrdinalIgnoreCase);
            c.Known = true;
            c.Drive = drive;
            c.Free = free;
            c.Total = total;
            c.Needed = same ? needTarget + needTemp : needTarget;
            c.Ok = free >= c.Needed;
            if (c.Ok && !same && TryDriveSpace(temp, out tFree, out tTotal) && tFree < needTemp)
            {
                c.Ok = false;
                c.Drive = DriveName(temp);
                c.Free = tFree;
                c.Total = tTotal;
                c.Needed = needTemp;
            }
            return c;
        }

        static string DriveName(string path)
        {
            try { return Path.GetPathRoot(path).TrimEnd('\\').ToUpperInvariant(); }
            catch { return ""; }
        }

        static bool IsUnder(string path, string folder)
        {
            if (string.IsNullOrEmpty(folder)) return false;
            string a = path.TrimEnd('\\') + "\\", b = folder.TrimEnd('\\') + "\\";
            return a.StartsWith(b, StringComparison.OrdinalIgnoreCase);
        }

        public static PathProblem CheckPath(string input)
        {
            string p = (input ?? "").Trim();
            if (p.Length == 0) return PathProblem.Empty;
            if (p.StartsWith(@"\\")) return PathProblem.Network;
            if (p.IndexOfAny(new char[] { '"', '<', '>', '|', '*', '?' }) >= 0 || p.IndexOfAny(Path.GetInvalidPathChars()) >= 0) return PathProblem.BadCharacters;
            if (p.Length < 3 || !char.IsLetter(p[0]) || p[1] != ':' || (p[2] != '\\' && p[2] != '/')) return PathProblem.NotAbsolute;
            if (p.IndexOf(':', 2) >= 0) return PathProblem.BadCharacters;
            foreach (string part in p.Substring(3).Split(new char[] { '\\', '/' }, StringSplitOptions.RemoveEmptyEntries))
                if (part.EndsWith(".") || part.EndsWith(" ")) return PathProblem.BadCharacters;
            if (p.Length > MaxInstallPath) return PathProblem.TooLong;
            try
            {
                string full = Path.GetFullPath(p).TrimEnd('\\');
                string root = Path.GetPathRoot(full + "\\");
                DriveInfo drive = new DriveInfo(root);
                if (!drive.IsReady) return PathProblem.NoDrive;
                if (drive.DriveType == DriveType.Network) return PathProblem.Network;
                if (full.Length <= root.TrimEnd('\\').Length) return PathProblem.DriveRoot;
                if (IsUnder(full, Environment.GetFolderPath(Environment.SpecialFolder.Windows)) || IsUnder(full, Path.GetTempPath()))
                    return PathProblem.SystemFolder;

                // Writable: try the nearest folder that already exists.
                string probe = full;
                while (!Directory.Exists(probe))
                {
                    if (File.Exists(probe)) return PathProblem.NotWritable;
                    probe = Path.GetDirectoryName(probe);
                    if (probe == null) return PathProblem.NoDrive;
                }
                string test = Path.Combine(probe, ".jylli-" + Guid.NewGuid().ToString("N") + ".tmp");
                using (new FileStream(test, FileMode.CreateNew, FileAccess.Write, FileShare.None, 16, FileOptions.DeleteOnClose)) { }
                return PathProblem.None;
            }
            catch (UnauthorizedAccessException) { return PathProblem.NotWritable; }
            catch (IOException) { return PathProblem.NotWritable; }
            catch { return PathProblem.BadCharacters; }
        }

        // The program always gets its own folder: the uninstaller removes that folder as a whole.
        public static string NormalizeInstallDir(string picked)
        {
            string p = (picked ?? "").Trim().Replace('/', '\\').TrimEnd('\\');
            if (p.Length == 0) return p;
            int i = p.LastIndexOf('\\');
            string last = i < 0 ? p : p.Substring(i + 1);
            return string.Equals(last, AppName, StringComparison.OrdinalIgnoreCase) ? p : p + "\\" + AppName;
        }

        public static bool IsAppRunning()
        {
            Process[] list = Process.GetProcessesByName(AppName);
            foreach (Process p in list) p.Dispose();
            return list.Length > 0;
        }

        public static void CloseApp()
        {
            foreach (string n in new string[] { AppName, "JylliSensor" })
            {
                foreach (Process p in Process.GetProcessesByName(n))
                {
                    try
                    {
                        Log.Write("closing " + n + " (" + p.Id + ")");
                        p.CloseMainWindow();
                        if (!p.WaitForExit(3000)) p.Kill();
                    }
                    catch (Exception e) { Log.Write("could not close " + n + ": " + e.Message); }
                }
            }
        }

        // Anything still running from the install folder (helper processes, sensors, PowerShell children) makes the old NSIS uninstaller
        // fail with exit code 2 in silent mode. Kill them all and wait until they are gone.
        public static void CloseAppIn(string dir)
        {
            CloseApp();
            if (string.IsNullOrEmpty(dir)) return;
            string root = Path.GetFullPath(dir).TrimEnd('\\') + "\\";
            // A bad registry entry must never make "everything under the folder" mean a drive or Windows.
            if (root.Length <= 3 || IsUnder(root, Environment.GetFolderPath(Environment.SpecialFolder.Windows))) return;
            int self = Process.GetCurrentProcess().Id;
            for (int pass = 0; pass < 3; pass++)
            {
                bool any = false;
                foreach (Process p in Process.GetProcesses())
                {
                    try
                    {
                        if (p.Id == self) continue;
                        string path = p.MainModule.FileName;
                        if (path == null || !path.StartsWith(root, StringComparison.OrdinalIgnoreCase)) continue;
                        if (string.Equals(Path.GetFileName(path), CustomUninstaller, StringComparison.OrdinalIgnoreCase)) continue;
                        any = true;
                        Log.Write("stopping " + path + " (" + p.Id + ")");
                        p.Kill();
                        p.WaitForExit(3000);
                    }
                    catch { }
                }
                if (!any) break;
                System.Threading.Thread.Sleep(500);
            }
        }

        public static long PayloadLength()
        {
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload"))
                return s == null ? 0 : s.Length;
        }

        // Writes the wrapped NSIS installer into dir, reporting how much is written (0..1).
        public static string ExtractPayload(string dir, Action<long, long> report)
        {
            Directory.CreateDirectory(dir);
            string file = Path.Combine(dir, "Jylli-Tool-Setup.exe");
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload"))
            {
                if (s == null) throw new InvalidOperationException("payload missing");
                using (FileStream o = File.Create(file))
                {
                    byte[] buffer = new byte[1 << 20];
                    long done = 0, last = 0;
                    int n;
                    while ((n = s.Read(buffer, 0, buffer.Length)) > 0)
                    {
                        o.Write(buffer, 0, n);
                        done += n;
                        if (done - last >= (8L << 20) || done == s.Length) { last = done; report(done, s.Length); }
                    }
                }
            }
            return file;
        }

        public static Process Start(string exe, string args)
        {
            Log.Write("run \"" + exe + "\" " + args);
            ProcessStartInfo psi = new ProcessStartInfo(exe, args);
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            return Process.Start(psi);
        }

        public static bool Launch(string dir)
        {
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo(Path.Combine(dir, AppExe));
                psi.WorkingDirectory = dir;
                psi.UseShellExecute = true;
                Process.Start(psi);
                return true;
            }
            catch (Exception e)
            {
                Log.Write("launch failed: " + e.Message);
                return false;
            }
        }

        public static void RemoveShortcuts(bool desktop, bool startMenu)
        {
            string lnk = AppName + ".lnk";
            try
            {
                if (!desktop)
                {
                    Delete(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), lnk));
                    Delete(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory), lnk));
                }
                if (!startMenu)
                {
                    Delete(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), lnk));
                    Delete(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms), lnk));
                }
            }
            catch (Exception e) { Log.Write("shortcuts: " + e.Message); }
        }

        static void Delete(string f)
        {
            try { if (File.Exists(f)) File.Delete(f); }
            catch (Exception e) { Log.Write("delete " + f + ": " + e.Message); }
        }

        public static bool DeleteDir(string d)
        {
            try
            {
                if (Directory.Exists(d)) Directory.Delete(d, true);
                return true;
            }
            catch (Exception e)
            {
                Log.Write("delete " + d + ": " + e.Message);
                return false;
            }
        }

        // Routines made on the app's Scheduler tab (\JylliTool\Scheduler\JT_*) and the tasks of the older tab (\JT_*) run as
        // SYSTEM and would keep running after the program is gone, so uninstalling removes them.
        static readonly Regex OurTask = new Regex(@"^\\(JylliTool\\Scheduler\\)?JT_[A-Za-z0-9_\-]{1,80}$");

        // Task paths of ours in the output of "schtasks /Query /FO CSV /NH" (the first column; one line per trigger).
        public static List<string> ScheduledTasks(string csv)
        {
            List<string> found = new List<string>();
            foreach (string raw in (csv ?? "").Split('\n'))
            {
                string line = raw.Trim();
                if (line.Length < 2 || line[0] != '"') continue;
                int end = line.IndexOf('"', 1);
                if (end < 0) continue;
                string name = line.Substring(1, end - 1);
                if (OurTask.IsMatch(name) && !found.Contains(name)) found.Add(name);
            }
            return found;
        }

        // Personalize: the helper puts the user's own look back before its files are removed. Never blocks the uninstall.
        public static void RestoreLook(string dir)
        {
            try
            {
                string helper = Path.Combine(dir, @"resources\app.asar.unpacked\assets\look\JylliLook.exe");
                if (!File.Exists(helper)) return;
                using (Process p = Start(helper, "--restore"))
                {
                    if (!p.WaitForExit(90000)) Log.Write("look restore: still running after 90 s");   // removing the effects engine can restart Explorer
                    else Log.Write("look restore: exit code " + p.ExitCode);
                }
            }
            catch (Exception e) { Log.Write("look restore: " + e.Message); }
        }

        public static void RemoveScheduledTasks()
        {
            try
            {
                string tool = Path.Combine(Environment.SystemDirectory, "schtasks.exe");
                ProcessStartInfo query = new ProcessStartInfo(tool, "/Query /FO CSV /NH");
                query.UseShellExecute = false;
                query.CreateNoWindow = true;
                query.RedirectStandardOutput = true;
                string output;
                using (Process p = Process.Start(query))
                {
                    output = p.StandardOutput.ReadToEnd();
                    p.WaitForExit(30000);
                }
                foreach (string name in ScheduledTasks(output))
                {
                    using (Process p = Start(tool, "/Delete /TN \"" + name + "\" /F"))
                    {
                        if (!p.WaitForExit(15000) || p.ExitCode != 0) Log.Write("scheduled task not removed: " + name);
                    }
                }
            }
            catch (Exception e) { Log.Write("scheduled tasks: " + e.Message); }
        }

        // The run records those routines wrote. Only our own folder: its parent also holds BIOS files the user may want.
        public static string RoutineRecords()
        {
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "JylliTool", "Scheduler");
        }

        // The app's userData folder (package.json "name"), the updater's download cache, and the folder very old builds used.
        public static string[] DataDirs(string roaming, string local)
        {
            return new string[] {
                Path.Combine(roaming, "jylli-tool"),
                Path.Combine(local, "jylli-tool-updater"),
                Path.Combine(roaming, AppName) };
        }

        public static string[] DataDirs()
        {
            return DataDirs(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData));
        }

        // Only a folder that is ours by name is removed with its contents; anything else is removed only if it is already empty.
        public static string CleanupCommand(IEnumerable<string> dirs)
        {
            string cmd = "/c ping 127.0.0.1 -n 3 >nul";
            foreach (string d in dirs)
            {
                string name = Path.GetFileName(d.TrimEnd('\\'));
                bool ours = string.Equals(name, AppName, StringComparison.OrdinalIgnoreCase) || name.StartsWith(TempPrefix, StringComparison.OrdinalIgnoreCase);
                cmd += " & rmdir " + (ours ? "/s " : "") + "/q \"" + d.TrimEnd('\\') + "\"";
            }
            return cmd;
        }

        // Removes folders after this process has exited (it may still be running from one of them).
        public static void ScheduleCleanup(IEnumerable<string> dirs)
        {
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo("cmd.exe", CleanupCommand(dirs));
                psi.CreateNoWindow = true;
                psi.UseShellExecute = false;
                psi.WorkingDirectory = Environment.SystemDirectory;
                Process.Start(psi);
            }
            catch (Exception e) { Log.Write("cleanup: " + e.Message); }
        }

        public static string WindowsName()
        {
            try
            {
                using (RegistryKey bas = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64))
                using (RegistryKey k = bas.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion"))
                {
                    int build;
                    int.TryParse(k.GetValue("CurrentBuildNumber") as string, out build);
                    string version = k.GetValue("DisplayVersion") as string;
                    // ProductName still says "Windows 10" on Windows 11; the build number is what tells them apart.
                    return (build >= 22000 ? "Windows 11" : "Windows 10") + (string.IsNullOrEmpty(version) ? "" : " " + version);
                }
            }
            catch { return "Windows"; }
        }
    }
}
