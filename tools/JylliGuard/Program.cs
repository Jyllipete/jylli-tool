// JylliGuard.exe: the stutter guard of Competitive Mode (docs/COMPETE_EVIDENCE.md). Once a second it looks at which programs use the
// processor or the disk. While one of them competes with the game, its processes get efficiency mode, a lower priority and a lower
// disk priority; when it calms down they get exactly what they had before. It never touches the game, anything under the game's folder,
// a program on the keep list (system, anti-cheat, voice, recording, audio, drivers, launchers), the window in front, or a process
// whose priority somebody else already changed. Every change is written to a state file first, so it can be undone after a crash.
// The app decides the keep list; this file has no list of its own. C# 5 (the compiler that ships with Windows).
//
//   --run --game <pid> --parent <pid> --state <file> --config <file> [--act]      watch (and act); JSON lines on stdout
//   --restore <statefile>                                                       give back what an earlier run left lowered
// Commands on stdin: on, off, game <pid>, stop. Closing stdin, or the parent ending, restores everything and ends the helper.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

namespace JylliGuard
{
    static class Native
    {
        [StructLayout(LayoutKind.Sequential)] public struct PowerThrottling { public uint Version; public uint ControlMask; public uint StateMask; }
        [DllImport("kernel32.dll", SetLastError = true)] public static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
        [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
        [DllImport("kernel32.dll", SetLastError = true)] public static extern uint GetPriorityClass(IntPtr h);
        [DllImport("kernel32.dll", SetLastError = true)] public static extern bool SetPriorityClass(IntPtr h, uint cls);
        [DllImport("kernel32.dll", SetLastError = true)] public static extern bool GetProcessTimes(IntPtr h, out long created, out long exited, out long kernel, out long user);
        [DllImport("kernel32.dll", SetLastError = true)] public static extern bool GetProcessInformation(IntPtr h, int cls, ref PowerThrottling info, int size);
        [DllImport("kernel32.dll", SetLastError = true)] public static extern bool SetProcessInformation(IntPtr h, int cls, ref PowerThrottling info, int size);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder name, ref int size);
        [DllImport("ntdll.dll")] public static extern int NtSetInformationProcess(IntPtr h, int cls, ref int info, int size);
        [DllImport("ntdll.dll")] public static extern int NtQueryInformationProcess(IntPtr h, int cls, ref int info, int size, out int returned);
        [DllImport("ntdll.dll")] public static extern int NtQuerySystemInformation(int cls, IntPtr buffer, int size, out int returned);
        [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);

        public const uint Access = 0x0400 | 0x0200 | 0x1000;            // query, set, query limited
        public const uint Normal = 0x20, BelowNormal = 0x4000;
        public const int PowerThrottlingClass = 4, IoPriorityClass = 33, IoLow = 1;
    }

    class Proc { public int Pid; public string Name; public long Cpu; public long Io; public int Session; public long Created; }

    static class Snapshot
    {
        static int size = 1 << 20;
        /// <summary>Every process with its processor time and disk bytes, in one call and without opening any of them.</summary>
        public static List<Proc> Take()
        {
            while (true)
            {
                IntPtr buffer = Marshal.AllocHGlobal(size);
                try
                {
                    int needed;
                    int status = Native.NtQuerySystemInformation(5, buffer, size, out needed);
                    if (status == unchecked((int)0xC0000004)) { size = Math.Max(size * 2, needed + 65536); continue; }
                    var list = new List<Proc>(400);
                    if (status != 0) return list;
                    long at = 0;
                    while (true)
                    {
                        IntPtr e = new IntPtr(buffer.ToInt64() + at);
                        var p = new Proc();
                        p.Created = Marshal.ReadInt64(e, 32);
                        p.Cpu = Marshal.ReadInt64(e, 40) + Marshal.ReadInt64(e, 48);
                        int length = Marshal.ReadInt16(e, 56);
                        IntPtr text = Marshal.ReadIntPtr(e, 64);
                        string image = length > 0 && text != IntPtr.Zero ? Marshal.PtrToStringUni(text, length / 2) : "";
                        p.Name = image.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? image.Substring(0, image.Length - 4) : image;
                        p.Pid = (int)Marshal.ReadInt64(e, 80);
                        p.Session = Marshal.ReadInt32(e, 100);
                        p.Io = Marshal.ReadInt64(e, 232) + Marshal.ReadInt64(e, 240);
                        list.Add(p);
                        int next = Marshal.ReadInt32(e);
                        if (next == 0) return list;
                        at += next;
                    }
                }
                finally { Marshal.FreeHGlobal(buffer); }
            }
        }
    }

    /// <summary>What a process had before it was lowered.</summary>
    class Held
    {
        public int Pid; public string Name; public long Created; public uint Priority; public uint EcoControl; public uint EcoState; public int Io;
    }

    static class Changes
    {
        static bool SameProcess(IntPtr h, long created)
        {
            long c, x, k, u;
            return Native.GetProcessTimes(h, out c, out x, out k, out u) && (created == 0 || c == created);
        }

        /// <summary>Reads what the process has now. null: not ours to change (no access, another priority than Normal, gone).</summary>
        public static Held Read(Proc p)
        {
            IntPtr h = Native.OpenProcess(Native.Access, false, p.Pid);
            if (h == IntPtr.Zero) return null;
            try
            {
                if (!SameProcess(h, p.Created) || Native.GetPriorityClass(h) != Native.Normal) return null;
                var held = new Held { Pid = p.Pid, Name = p.Name, Created = p.Created, Priority = Native.Normal, Io = 2 };
                var t = new Native.PowerThrottling { Version = 1 };
                if (Native.GetProcessInformation(h, Native.PowerThrottlingClass, ref t, 12)) { held.EcoControl = t.ControlMask; held.EcoState = t.StateMask; }
                int io = 2, got;
                if (Native.NtQueryInformationProcess(h, Native.IoPriorityClass, ref io, 4, out got) == 0) held.Io = io;
                return held;
            }
            finally { Native.CloseHandle(h); }
        }

        /// <summary>true when the lower priority is proven by reading it back.</summary>
        public static bool Lower(Held held)
        {
            IntPtr h = Native.OpenProcess(Native.Access, false, held.Pid);
            if (h == IntPtr.Zero) return false;
            try
            {
                if (!SameProcess(h, held.Created)) return false;
                Native.SetPriorityClass(h, Native.BelowNormal);
                var t = new Native.PowerThrottling { Version = 1, ControlMask = 1, StateMask = 1 };
                Native.SetProcessInformation(h, Native.PowerThrottlingClass, ref t, 12);
                if (held.Io > Native.IoLow) { int low = Native.IoLow; Native.NtSetInformationProcess(h, Native.IoPriorityClass, ref low, 4); }
                return Native.GetPriorityClass(h) == Native.BelowNormal;
            }
            finally { Native.CloseHandle(h); }
        }

        /// <summary>true when nothing of ours is left on the process (including when it has ended).</summary>
        public static bool Restore(Held held)
        {
            IntPtr h = Native.OpenProcess(Native.Access, false, held.Pid);
            if (h == IntPtr.Zero) return Marshal.GetLastWin32Error() == 87;          // no such process
            try
            {
                if (!SameProcess(h, held.Created)) return true;                      // the id belongs to another program now
                bool ok = true;
                uint now = Native.GetPriorityClass(h);
                if (now == Native.BelowNormal) ok = Native.SetPriorityClass(h, held.Priority) && Native.GetPriorityClass(h) == held.Priority;
                var t = new Native.PowerThrottling { Version = 1, ControlMask = held.EcoControl, StateMask = held.EcoState };
                Native.SetProcessInformation(h, Native.PowerThrottlingClass, ref t, 12);
                int io = 0, got;
                if (held.Io > Native.IoLow && Native.NtQueryInformationProcess(h, Native.IoPriorityClass, ref io, 4, out got) == 0 && io == Native.IoLow)
                {
                    int back = held.Io; Native.NtSetInformationProcess(h, Native.IoPriorityClass, ref back, 4);
                }
                return ok;
            }
            finally { Native.CloseHandle(h); }
        }
    }

    static class State
    {
        public static void Save(string file, IEnumerable<Held> list)
        {
            var b = new StringBuilder();
            foreach (var x in list)
                b.Append(x.Pid).Append('|').Append(x.Created).Append('|').Append(x.Priority).Append('|').Append(x.EcoControl).Append('|').Append(x.EcoState).Append('|').Append(x.Io).Append('|').Append(x.Name).Append('\n');
            if (b.Length == 0) { try { File.Delete(file); } catch (IOException) { } return; }
            File.WriteAllText(file + ".tmp", b.ToString());
            if (File.Exists(file)) File.Replace(file + ".tmp", file, null); else File.Move(file + ".tmp", file);
        }

        public static List<Held> Load(string file)
        {
            var list = new List<Held>();
            if (!File.Exists(file)) return list;
            foreach (var line in File.ReadAllLines(file))
            {
                var p = line.Split(new[] { '|' }, 7);
                int pid, io; long created; uint pri, ec, es;
                if (p.Length == 7 && int.TryParse(p[0], out pid) && long.TryParse(p[1], out created) && uint.TryParse(p[2], out pri) && uint.TryParse(p[3], out ec) && uint.TryParse(p[4], out es) && int.TryParse(p[5], out io)
                    && pid > 4 && pri == Native.Normal && io >= 0 && io <= 2 && ec <= 7 && es <= 7)
                    list.Add(new Held { Pid = pid, Created = created, Priority = pri, EcoControl = ec, EcoState = es, Io = io, Name = p[6] });
            }
            return list;
        }
    }

    class Group
    {
        public double Cpu, Io;          // % of the whole processor, MB per second
        public int Over, Under;         // seconds in a row above / below the line
        public bool Held;
        public double PeakCpu, PeakIo; public int Seconds, Times;
    }

    class Guard
    {
        const double CpuOn = 4, IoOn = 8;       // a program is competing from 4 % of the processor or 8 MB/s of disk
        const int OverNeeded = 2, UnderNeeded = 10;

        readonly string stateFile;
        readonly List<Regex> keep = new List<Regex>();
        readonly string gameDir;
        readonly int parent, own, cores;
        int game; int session = -1; string gameName = "";
        bool acting;
        readonly Dictionary<int, Held> held = new Dictionary<int, Held>();
        readonly Dictionary<string, Group> groups = new Dictionary<string, Group>(StringComparer.OrdinalIgnoreCase);
        Dictionary<int, Proc> last = new Dictionary<int, Proc>();
        readonly Stopwatch clock = Stopwatch.StartNew();
        long lastAt;
        int acts, failed;

        public Guard(string stateFile, string configFile, int game, int parent, bool acting)
        {
            this.stateFile = stateFile; this.game = game; this.parent = parent; this.acting = acting;
            own = Process.GetCurrentProcess().Id; cores = Math.Max(1, Environment.ProcessorCount);
            var cfg = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(configFile));
            foreach (var x in (System.Collections.IEnumerable)cfg["keep"])
                keep.Add(new Regex((string)x, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100)));
            object dir;
            gameDir = cfg.TryGetValue("gameDir", out dir) && dir is string && ((string)dir).Length > 3 ? ((string)dir).TrimEnd('\\') + "\\" : null;
            if (keep.Count == 0) throw new InvalidDataException("no keep list");
        }

        bool Keeps(string name) { foreach (var r in keep) if (r.IsMatch(name)) return true; return false; }

        static string PathOf(int pid)
        {
            IntPtr h = Native.OpenProcess(0x1000, false, pid);
            if (h == IntPtr.Zero) return null;
            try { var b = new StringBuilder(1024); int n = b.Capacity; return Native.QueryFullProcessImageName(h, 0, b, ref n) ? b.ToString() : null; }
            finally { Native.CloseHandle(h); }
        }

        public void SetGame(int pid) { game = pid; session = -1; }
        public void SetActing(bool on) { acting = on; if (!on) Release(null); }

        static string J(string s)
        {
            var b = new StringBuilder("\"");
            foreach (char c in s) { if (c == '"' || c == '\\') b.Append('\\').Append(c); else if (c < 32) b.Append(' '); else b.Append(c); }
            return b.Append('"').ToString();
        }
        static string N(double v) { return Math.Round(v, 1).ToString(CultureInfo.InvariantCulture); }
        static void Say(string line) { Console.Out.WriteLine(line); Console.Out.Flush(); }

        /// <summary>Gives back one program (by name) or everything.</summary>
        void Release(string name)
        {
            var gone = new List<int>();
            foreach (var x in held.Values)
                if (name == null || string.Equals(x.Name, name, StringComparison.OrdinalIgnoreCase))
                {
                    if (Changes.Restore(x)) gone.Add(x.Pid); else failed++;
                }
            foreach (var pid in gone) held.Remove(pid);
            State.Save(stateFile, held.Values);
            foreach (var g in groups) if (g.Value.Held && (name == null || string.Equals(g.Key, name, StringComparison.OrdinalIgnoreCase))) { g.Value.Held = false; Say("{\"t\":\"release\",\"n\":" + J(g.Key) + "}"); }
        }

        /// <summary>One look at the PC. false when the helper should end (the app is gone).</summary>
        public bool Tick()
        {
            var now = Snapshot.Take();
            long at = clock.ElapsedTicks;
            double seconds = (at - lastAt) / (double)Stopwatch.Frequency;
            lastAt = at;
            var by = new Dictionary<int, Proc>(now.Count);
            foreach (var p in now) by[p.Pid] = p;
            var before = last; last = by;
            if (parent > 0 && !by.ContainsKey(parent)) return false;

            Proc g;
            bool gameUp = by.TryGetValue(game, out g);
            if (gameUp) { if (session < 0) { session = g.Session; gameName = g.Name; } else gameUp = string.Equals(g.Name, gameName, StringComparison.OrdinalIgnoreCase); }
            if (!gameUp) { if (session >= 0) { Release(null); Say("{\"t\":\"gone\",\"pid\":" + game + "}"); session = -1; game = 0; } return true; }
            if (before.Count == 0 || seconds <= 0.2) return true;

            // Processes that ended need no restoring
            var dead = new List<int>();
            foreach (var x in held.Values) { Proc p; if (!by.TryGetValue(x.Pid, out p) || p.Created != x.Created) dead.Add(x.Pid); }
            foreach (var pid in dead) held.Remove(pid);

            int front = 0;
            Native.GetWindowThreadProcessId(Native.GetForegroundWindow(), out front);
            Proc f; string frontName = by.TryGetValue(front, out f) ? f.Name : null;

            var members = new Dictionary<string, List<Proc>>(StringComparer.OrdinalIgnoreCase);
            var use = new Dictionary<string, double[]>(StringComparer.OrdinalIgnoreCase);
            foreach (var p in now)
            {
                if (p.Pid <= 4 || p.Pid == own || p.Pid == parent || p.Pid == game || p.Session != session || p.Name.Length == 0) continue;
                if (string.Equals(p.Name, gameName, StringComparison.OrdinalIgnoreCase) || Keeps(p.Name)) continue;
                Proc q;
                if (!before.TryGetValue(p.Pid, out q) || q.Created != p.Created) continue;
                double cpu = Math.Max(0, p.Cpu - q.Cpu) / 1e7 / seconds / cores * 100, io = Math.Max(0, p.Io - q.Io) / 1048576.0 / seconds;
                double[] u; if (!use.TryGetValue(p.Name, out u)) { use[p.Name] = u = new double[2]; members[p.Name] = new List<Proc>(); }
                u[0] += cpu; u[1] += io; members[p.Name].Add(p);
            }

            double totalCpu = 0, totalIo = 0;
            foreach (var pair in use)
            {
                Group gr; if (!groups.TryGetValue(pair.Key, out gr)) groups[pair.Key] = gr = new Group();
                gr.Cpu = pair.Value[0]; gr.Io = pair.Value[1];
                bool over = gr.Cpu >= CpuOn || gr.Io >= IoOn;
                bool calm = gr.Cpu < CpuOn / 2 && gr.Io < IoOn / 2;
                gr.Over = over ? gr.Over + 1 : 0; gr.Under = calm ? gr.Under + 1 : 0;
                bool inFront = frontName != null && string.Equals(frontName, pair.Key, StringComparison.OrdinalIgnoreCase);
                if (inFront) { if (gr.Held) Release(pair.Key); gr.Over = 0; continue; }
                if (gr.Held)
                {
                    if (gr.Under >= UnderNeeded) { Release(pair.Key); continue; }
                    gr.Seconds++;
                    Apply(pair.Key, members[pair.Key]);          // processes it started since
                }
                else if (acting && gr.Over >= OverNeeded && !UnderGameFolder(members[pair.Key]))
                {
                    if (Apply(pair.Key, members[pair.Key]) > 0)
                    {
                        gr.Held = true; gr.Times++; acts++;
                        Say("{\"t\":\"act\",\"n\":" + J(pair.Key) + ",\"why\":" + J(gr.Cpu >= CpuOn ? "cpu" : "disk") + ",\"cpu\":" + N(gr.Cpu) + ",\"io\":" + N(gr.Io) + "}");
                    }
                }
                if (gr.Cpu > gr.PeakCpu) gr.PeakCpu = gr.Cpu;
                if (gr.Io > gr.PeakIo) gr.PeakIo = gr.Io;
                if (over) { totalCpu += gr.Cpu; totalIo += gr.Io; }
            }
            // A program that left altogether holds nothing any more
            foreach (var pair in groups) if (pair.Value.Held && !use.ContainsKey(pair.Key)) { pair.Value.Held = false; Say("{\"t\":\"release\",\"n\":" + J(pair.Key) + "}"); }

            var top = new List<KeyValuePair<string, double[]>>(use);
            top.Sort((a, b) => (b.Value[0] + b.Value[1] / 4).CompareTo(a.Value[0] + a.Value[1] / 4));
            var line = new StringBuilder("{\"t\":\"tick\",\"acting\":").Append(acting ? "true" : "false")
                .Append(",\"cpu\":").Append(N(totalCpu)).Append(",\"io\":").Append(N(totalIo)).Append(",\"held\":").Append(held.Count).Append(",\"acts\":").Append(acts).Append(",\"top\":[");
            for (int i = 0; i < top.Count && i < 3; i++)
            {
                Group gr; groups.TryGetValue(top[i].Key, out gr);
                if (i > 0) line.Append(',');
                line.Append("{\"n\":").Append(J(top[i].Key)).Append(",\"cpu\":").Append(N(top[i].Value[0])).Append(",\"io\":").Append(N(top[i].Value[1])).Append(",\"held\":").Append(gr != null && gr.Held ? "true" : "false").Append('}');
            }
            Say(line.Append("]}").ToString());
            return true;
        }

        bool UnderGameFolder(List<Proc> list)
        {
            if (gameDir == null) return false;
            foreach (var p in list) { var path = PathOf(p.Pid); if (path != null && path.StartsWith(gameDir, StringComparison.OrdinalIgnoreCase)) return true; }
            return false;
        }

        int Apply(string name, List<Proc> list)
        {
            var add = new List<Held>();
            foreach (var p in list)
            {
                if (held.ContainsKey(p.Pid)) continue;
                var h = Changes.Read(p);
                if (h != null) add.Add(h);
            }
            if (add.Count == 0) return 0;
            foreach (var h in add) held[h.Pid] = h;
            State.Save(stateFile, held.Values);              // written first: a crash between here and the change restores a no-op
            int done = 0;
            foreach (var h in add) if (Changes.Lower(h)) done++; else { Changes.Restore(h); held.Remove(h.Pid); }
            State.Save(stateFile, held.Values);
            return done;
        }

        public void Finish()
        {
            int before = held.Count;
            Release(null);
            var b = new StringBuilder("{\"t\":\"end\",\"restored\":").Append(before - held.Count).Append(",\"left\":").Append(held.Count).Append(",\"failed\":").Append(failed).Append(",\"acts\":[");
            var list = new List<KeyValuePair<string, Group>>();
            foreach (var pair in groups) if (pair.Value.Times > 0) list.Add(pair);
            list.Sort((a, c) => c.Value.Seconds.CompareTo(a.Value.Seconds));
            for (int i = 0; i < list.Count && i < 8; i++)
            {
                var v = list[i].Value;
                if (i > 0) b.Append(',');
                b.Append("{\"n\":").Append(J(list[i].Key)).Append(",\"times\":").Append(v.Times).Append(",\"seconds\":").Append(v.Seconds).Append(",\"cpu\":").Append(N(v.PeakCpu)).Append(",\"io\":").Append(N(v.PeakIo)).Append('}');
            }
            Say(b.Append("]}").ToString());
        }
    }

    static class Program
    {
        static string Arg(string[] args, string name)
        {
            int i = Array.IndexOf(args, name);
            return i >= 0 && i + 1 < args.Length ? args[i + 1] : null;
        }

        static int Main(string[] args)
        {
            try
            {
                Console.OutputEncoding = new UTF8Encoding(false);
                var restore = Arg(args, "--restore");
                if (restore != null)
                {
                    var left = new List<Held>();
                    int done = 0;
                    foreach (var h in State.Load(restore)) if (Changes.Restore(h)) done++; else left.Add(h);
                    State.Save(restore, left);
                    Console.Out.WriteLine("{\"t\":\"restored\",\"restored\":" + done + ",\"left\":" + left.Count + "}");
                    return left.Count == 0 ? 0 : 1;
                }
                if (Array.IndexOf(args, "--run") < 0) return 2;
                string stateFile = Arg(args, "--state"), config = Arg(args, "--config");
                int game, parent;
                if (stateFile == null || config == null || !int.TryParse(Arg(args, "--game"), out game) || !int.TryParse(Arg(args, "--parent"), out parent)) return 2;
                // Anything an earlier run could not give back goes first
                var stale = State.Load(stateFile);
                if (stale.Count > 0) { var left = new List<Held>(); foreach (var h in stale) if (!Changes.Restore(h)) left.Add(h); State.Save(stateFile, left); }

                var guard = new Guard(stateFile, config, game, parent, Array.IndexOf(args, "--act") >= 0);
                var commands = new Queue<string>();
                var signal = new AutoResetEvent(false);
                var reader = new Thread(() =>
                {
                    string line;
                    while ((line = Console.In.ReadLine()) != null) { lock (commands) commands.Enqueue(line.Trim()); signal.Set(); }
                    lock (commands) commands.Enqueue("stop");          // the app closed the pipe (or ended)
                    signal.Set();
                });
                reader.IsBackground = true;
                reader.Start();
                try
                {
                    var next = Stopwatch.StartNew();
                    if (!guard.Tick()) return 0;
                    while (true)
                    {
                        if (signal.WaitOne((int)Math.Max(0, 1000 - next.ElapsedMilliseconds)))
                        {
                            while (true)
                            {
                                string c;
                                lock (commands) { if (commands.Count == 0) break; c = commands.Dequeue(); }
                                if (c == "stop") return 0;
                                if (c == "on") guard.SetActing(true);
                                else if (c == "off") guard.SetActing(false);
                                else if (c.StartsWith("game ")) { int pid; if (int.TryParse(c.Substring(5), out pid)) guard.SetGame(pid); }
                            }
                            continue;
                        }
                        next.Restart();
                        if (!guard.Tick()) return 0;
                    }
                }
                finally { guard.Finish(); }
            }
            catch (Exception e)
            {
                Console.Error.WriteLine(e.GetType().Name + ": " + e.Message);
                return 1;
            }
        }
    }
}
