'use strict'
// The C# the sampler process compiles once (Add-Type, C# 5). It reads the per-processor counters, the timer resolution and a private
// kernel trace of DPC and interrupt routines, and writes one JJLAT: line a second. It changes nothing on the PC: the only thing it
// creates is its own trace session, which it stops when stdin closes, when "stop" is written to stdin, or when the parent process ends.
// Layout offsets are the 64-bit ones of EVENT_TRACE_PROPERTIES, EVENT_TRACE_LOGFILEW, EVENT_RECORD and RTL_PROCESS_MODULE_INFORMATION
// (docs/LATENCY_EVIDENCE.md); tools/latency-probe checks them against a real PC.

const SOURCE = String.raw`
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace Jylli {

public static class Native {
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] public static extern uint StartTraceW(out ulong handle, string name, IntPtr props);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] public static extern uint ControlTraceW(ulong handle, string name, IntPtr props, uint code);
  [DllImport("advapi32.dll")] public static extern ulong OpenTraceW(IntPtr logfile);
  [DllImport("advapi32.dll")] public static extern uint ProcessTrace([In] ulong[] handles, uint count, IntPtr start, IntPtr end);
  [DllImport("advapi32.dll")] public static extern uint CloseTrace(ulong handle);
  [DllImport("ntdll.dll")] public static extern int NtQueryTimerResolution(out uint coarsest, out uint finest, out uint current);
  [DllImport("ntdll.dll")] public static extern int NtQuerySystemInformation(int cls, IntPtr buffer, int length, out int needed);
  [DllImport("advapi32.dll")] public static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] public static extern bool LookupPrivilegeValueW(string system, string name, out long luid);
  [StructLayout(LayoutKind.Sequential, Pack = 4)] public struct TokenPrivileges { public uint Count; public long Luid; public uint Attributes; }
  [DllImport("advapi32.dll")] public static extern bool AdjustTokenPrivileges(IntPtr token, bool disableAll, ref TokenPrivileges state, int length, IntPtr previous, IntPtr returned);
  [DllImport("kernel32.dll")] public static extern IntPtr GetCurrentProcess();
  [UnmanagedFunctionPointer(CallingConvention.Winapi)] public delegate void EventCallback(IntPtr record);
}

// Kernel module ranges, to turn a routine address into a driver file name. Windows 11 24H2 hides the addresses without SeDebugPrivilege.
public class Modules {
  ulong[] starts = new ulong[0];
  ulong[] ends = new ulong[0];
  string[] names = new string[0];
  public int Count { get { return starts.Length; } }

  public static void EnableDebugPrivilege() {
    IntPtr token;
    if (!Native.OpenProcessToken(Native.GetCurrentProcess(), 0x28, out token)) return;
    Native.TokenPrivileges p = new Native.TokenPrivileges();
    p.Count = 1; p.Attributes = 2;
    if (!Native.LookupPrivilegeValueW(null, "SeDebugPrivilege", out p.Luid)) return;
    Native.AdjustTokenPrivileges(token, false, ref p, 0, IntPtr.Zero, IntPtr.Zero);
  }

  public void Load() {
    int length = 1 << 18;
    for (int attempt = 0; attempt < 5; attempt++) {
      IntPtr buffer = Marshal.AllocHGlobal(length);
      try {
        int needed;
        int status = Native.NtQuerySystemInformation(11, buffer, length, out needed);
        if (status == unchecked((int)0xC0000004)) { length = needed + 65536; continue; }
        if (status < 0) return;
        int n = Marshal.ReadInt32(buffer);
        List<ulong> s = new List<ulong>();
        List<ulong> e = new List<ulong>();
        List<string> m = new List<string>();
        for (int i = 0; i < n; i++) {
          IntPtr entry = IntPtr.Add(buffer, 8 + i * 296);
          ulong start = (ulong)Marshal.ReadInt64(entry, 16);
          uint size = (uint)Marshal.ReadInt32(entry, 24);
          int nameOffset = (ushort)Marshal.ReadInt16(entry, 38);
          if (start == 0 || size == 0 || nameOffset >= 256) continue;
          s.Add(start); e.Add(start + size); m.Add(Marshal.PtrToStringAnsi(IntPtr.Add(entry, 40 + nameOffset)));
        }
        ulong[] sa = s.ToArray();
        int[] order = new int[sa.Length];
        for (int i = 0; i < order.Length; i++) order[i] = i;
        Array.Sort(sa, order);
        ulong[] ea = new ulong[sa.Length];
        string[] ma = new string[sa.Length];
        for (int i = 0; i < sa.Length; i++) { ea[i] = e[order[i]]; ma[i] = m[order[i]]; }
        starts = sa; ends = ea; names = ma;
        return;
      } finally { Marshal.FreeHGlobal(buffer); }
    }
  }

  public string Resolve(ulong address) {
    int i = Array.BinarySearch(starts, address);
    if (i < 0) i = ~i - 1;
    if (i < 0 || address >= ends[i]) return null;
    return names[i];
  }
}

class DriverTotals { public int Dpcs; public int Isrs; public double TotalUs; public double MaxDpcUs; public double MaxIsrUs; }
class Spike { public double Us; public string Kind; public string Driver; public int Cpu; }
class Peak { public int Count; public double MaxUs; public string Driver = ""; public int Cpu = -1; public int Over; public int[] Histogram = new int[8]; }

class KernelTrace {
  const int PropertiesSize = 120 + 2048;
  static readonly double[] Edges = { 50, 100, 250, 500, 1000, 2000, 4000 };
  readonly object gate = new object();
  readonly Modules modules = new Modules();
  readonly string session;
  readonly int spikeDpcUs;
  readonly int spikeIsrUs;
  readonly double usPerTick = 1000000.0 / Stopwatch.Frequency;
  Dictionary<string, DriverTotals> drivers = new Dictionary<string, DriverTotals>(StringComparer.OrdinalIgnoreCase);
  List<Spike> spikes = new List<Spike>();
  Peak dpc = new Peak();
  Peak isr = new Peak();
  Native.EventCallback callback;
  Thread consumer;
  IntPtr properties = IntPtr.Zero;
  ulong control;
  ulong reader;
  volatile bool running;
  volatile bool stopping;
  volatile bool unresolved;
  string reason = "failed";
  uint code;
  long perfInfoLow;
  long perfInfoHigh;
  DateTime lastModuleLoad = DateTime.UtcNow;

  public KernelTrace(string sessionName, int dpcThreshold, int isrThreshold) {
    session = sessionName; spikeDpcUs = dpcThreshold; spikeIsrUs = isrThreshold;
    byte[] g = new Guid("ce1dbfb4-137e-4da6-87b0-3f59aa102cbc").ToByteArray();
    perfInfoLow = BitConverter.ToInt64(g, 0); perfInfoHigh = BitConverter.ToInt64(g, 8);
  }

  public void Start() {
    try {
      if (IntPtr.Size != 8) { reason = "unsupported"; return; }
      Modules.EnableDebugPrivilege();
      modules.Load();
      properties = Marshal.AllocHGlobal(PropertiesSize);
      for (int i = 0; i < PropertiesSize; i += 4) Marshal.WriteInt32(properties, i, 0);
      Marshal.WriteInt32(properties, 0, PropertiesSize);
      Marshal.Copy(Guid.NewGuid().ToByteArray(), 0, IntPtr.Add(properties, 24), 16);
      Marshal.WriteInt32(properties, 40, 1);                       // clock: QueryPerformanceCounter
      Marshal.WriteInt32(properties, 44, 0x00020000);              // WNODE_FLAG_TRACED_GUID
      Marshal.WriteInt32(properties, 48, 64);                      // buffer size, KB
      Marshal.WriteInt32(properties, 52, 32);
      Marshal.WriteInt32(properties, 56, 128);
      Marshal.WriteInt32(properties, 64, 0x00000100 | 0x02000000); // real time + system logger
      Marshal.WriteInt32(properties, 68, 1);                       // flush every second
      Marshal.WriteInt32(properties, 72, 0x00000020 | 0x00000040); // EVENT_TRACE_FLAG_DPC | INTERRUPT
      Marshal.WriteInt32(properties, 116, 120);                    // logger name offset
      code = Native.StartTraceW(out control, session, properties);
      if (code != 0) { reason = code == 5 ? "not-admin" : (code == 1450 ? "limit" : "failed"); return; }

      IntPtr logfile = Marshal.AllocHGlobal(448);
      for (int i = 0; i < 448; i += 4) Marshal.WriteInt32(logfile, i, 0);
      callback = new Native.EventCallback(OnEvent);
      Marshal.WriteIntPtr(logfile, 8, Marshal.StringToHGlobalUni(session));
      Marshal.WriteInt32(logfile, 28, 0x10000000 | 0x00000100 | 0x00001000);   // event records, real time, raw timestamps
      Marshal.WriteIntPtr(logfile, 424, Marshal.GetFunctionPointerForDelegate(callback));
      reader = Native.OpenTraceW(logfile);
      if (reader == ulong.MaxValue || reader == 0x00000000FFFFFFFF) { code = (uint)Marshal.GetLastWin32Error(); reason = "failed"; StopSession(); return; }
      running = true;
      consumer = new Thread(delegate() {
        uint result = Native.ProcessTrace(new ulong[] { reader }, 1, IntPtr.Zero, IntPtr.Zero);
        if (!stopping) { running = false; code = result; reason = "stopped"; }
      });
      consumer.IsBackground = true;
      consumer.Start();
    } catch (Exception) { reason = "failed"; running = false; StopSession(); }
  }

  void OnEvent(IntPtr record) {
    try {
      byte opcode = Marshal.ReadByte(record, 45);
      bool isDpc = opcode == 66 || opcode == 68 || opcode == 69;
      bool isIsr = opcode == 67 || opcode == 50;
      if (!isDpc && !isIsr) return;
      if (Marshal.ReadInt64(record, 24) != perfInfoLow || Marshal.ReadInt64(record, 32) != perfInfoHigh) return;
      if ((ushort)Marshal.ReadInt16(record, 86) < 16) return;
      IntPtr data = Marshal.ReadIntPtr(record, 96);
      long end = Marshal.ReadInt64(record, 16);
      long start = Marshal.ReadInt64(data, 0);
      double us = (end - start) * usPerTick;
      if (us < 0 || us > 10000000) return;
      string name = modules.Resolve((ulong)Marshal.ReadInt64(data, 8));
      if (name == null) { name = ""; unresolved = true; }
      int flags = (ushort)Marshal.ReadInt16(record, 4);
      int cpu = (flags & 0x0200) != 0 ? (ushort)Marshal.ReadInt16(record, 80) : Marshal.ReadByte(record, 80);
      lock (gate) {
        DriverTotals t;
        if (!drivers.TryGetValue(name, out t)) { t = new DriverTotals(); drivers[name] = t; }
        t.TotalUs += us;
        Peak p = isDpc ? dpc : isr;
        if (isDpc) { t.Dpcs++; if (us > t.MaxDpcUs) t.MaxDpcUs = us; }
        else { t.Isrs++; if (us > t.MaxIsrUs) t.MaxIsrUs = us; }
        p.Count++;
        int bucket = 0;
        while (bucket < Edges.Length && us >= Edges[bucket]) bucket++;
        p.Histogram[bucket]++;
        if (us > p.MaxUs) { p.MaxUs = us; p.Driver = name; p.Cpu = cpu; }
        if (us >= (isDpc ? spikeDpcUs : spikeIsrUs)) {
          p.Over++;
          if (spikes.Count < 400) { Spike s = new Spike(); s.Us = us; s.Kind = isDpc ? "d" : "i"; s.Driver = name; s.Cpu = cpu; spikes.Add(s); }
        }
      }
    } catch (Exception) { }
  }

  public void Write(StringBuilder sb) {
    if (!running) { sb.Append("{\"ok\":false,\"reason\":\"").Append(reason).Append("\",\"code\":").Append(code).Append('}'); return; }
    if (unresolved && (DateTime.UtcNow - lastModuleLoad).TotalSeconds > 10) { unresolved = false; lastModuleLoad = DateTime.UtcNow; modules.Load(); }
    Dictionary<string, DriverTotals> d; List<Spike> s; Peak pd; Peak pi;
    lock (gate) {
      d = drivers; s = spikes; pd = dpc; pi = isr;
      drivers = new Dictionary<string, DriverTotals>(StringComparer.OrdinalIgnoreCase); spikes = new List<Spike>(); dpc = new Peak(); isr = new Peak();
    }
    uint lost = 0;
    if (Native.ControlTraceW(control, null, properties, 0) == 0) lost = (uint)Marshal.ReadInt32(properties, 88) + (uint)Marshal.ReadInt32(properties, 100);
    sb.Append("{\"ok\":true,\"lost\":").Append(lost).Append(",\"mods\":").Append(modules.Count).Append(",\"d\":");
    WritePeak(sb, pd); sb.Append(",\"i\":"); WritePeak(sb, pi);
    List<KeyValuePair<string, DriverTotals>> list = new List<KeyValuePair<string, DriverTotals>>(d);
    list.Sort(delegate(KeyValuePair<string, DriverTotals> a, KeyValuePair<string, DriverTotals> b) {
      int c = Math.Max(b.Value.MaxDpcUs, b.Value.MaxIsrUs).CompareTo(Math.Max(a.Value.MaxDpcUs, a.Value.MaxIsrUs));
      return c != 0 ? c : b.Value.TotalUs.CompareTo(a.Value.TotalUs);
    });
    sb.Append(",\"drv\":[");
    for (int i = 0; i < list.Count && i < 32; i++) {
      DriverTotals t = list[i].Value;
      if (i > 0) sb.Append(',');
      sb.Append('['); Json.Text(sb, list[i].Key); sb.Append(',').Append(t.Dpcs).Append(',').Append(t.Isrs).Append(',');
      Json.Number(sb, t.TotalUs); sb.Append(','); Json.Number(sb, t.MaxDpcUs); sb.Append(','); Json.Number(sb, t.MaxIsrUs); sb.Append(']');
    }
    s.Sort(delegate(Spike a, Spike b) { return b.Us.CompareTo(a.Us); });
    sb.Append("],\"sp\":[");
    for (int i = 0; i < s.Count && i < 20; i++) {
      if (i > 0) sb.Append(',');
      sb.Append('['); Json.Number(sb, s[i].Us); sb.Append(",\"").Append(s[i].Kind).Append("\","); Json.Text(sb, s[i].Driver); sb.Append(',').Append(s[i].Cpu).Append(']');
    }
    sb.Append("]}");
  }

  static void WritePeak(StringBuilder sb, Peak p) {
    sb.Append('[').Append(p.Count).Append(','); Json.Number(sb, p.MaxUs); sb.Append(','); Json.Text(sb, p.Driver); sb.Append(',').Append(p.Cpu).Append(',').Append(p.Over).Append(",[");
    for (int i = 0; i < p.Histogram.Length; i++) { if (i > 0) sb.Append(','); sb.Append(p.Histogram[i]); }
    sb.Append("]]");
  }

  void StopSession() { if (control != 0 && properties != IntPtr.Zero) { Native.ControlTraceW(control, null, properties, 1); control = 0; } }

  public void Stop() {
    stopping = true; running = false;
    StopSession();
    if (consumer != null) consumer.Join(2000);
    if (reader != 0 && reader != ulong.MaxValue) { Native.CloseTrace(reader); reader = 0; }
  }
}

static class Json {
  public static void Number(StringBuilder sb, double v) {
    if (double.IsNaN(v) || double.IsInfinity(v)) v = 0;
    sb.Append(Math.Round(v, 1).ToString(CultureInfo.InvariantCulture));
  }
  public static void Text(StringBuilder sb, string s) {
    sb.Append('"');
    foreach (char c in s ?? "") { if (c == '"' || c == '\\') sb.Append('\\'); if (c >= ' ') sb.Append(c); }
    sb.Append('"');
  }
}

class Counters {
  static readonly string[] Names = { "% DPC Time", "% Interrupt Time", "DPCs Queued/sec", "Interrupts/sec" };
  PerformanceCounterCategory category;
  InstanceDataCollectionCollection previous;

  public Counters() {
    foreach (string name in new string[] { "Processor Information", "Processor" }) {
      try { category = new PerformanceCounterCategory(name); previous = category.ReadCategory(); return; }
      catch (Exception) { category = null; }
    }
  }

  public void Write(StringBuilder sb) {
    if (category == null) { sb.Append("null"); return; }
    try {
      InstanceDataCollectionCollection current = category.ReadCategory();
      StringBuilder rows = new StringBuilder(2048);
      foreach (DictionaryEntry entry in current[Names[0]]) {
        string instance = ((InstanceData)entry.Value).InstanceName;
        if (instance.EndsWith(",_Total", StringComparison.OrdinalIgnoreCase)) continue;
        StringBuilder row = new StringBuilder();
        row.Append('['); Json.Text(row, instance);
        bool complete = true;
        foreach (string name in Names) {
          InstanceData before = previous[name] == null ? null : previous[name][instance];
          InstanceData after = current[name] == null ? null : current[name][instance];
          if (before == null || after == null) { complete = false; break; }
          row.Append(','); Json.Number(row, CounterSample.Calculate(before.Sample, after.Sample));
        }
        if (!complete) continue;
        if (rows.Length > 0) rows.Append(',');
        rows.Append(row.ToString()).Append(']');
      }
      previous = current;
      sb.Append('[').Append(rows.ToString()).Append(']');
    } catch (Exception) { sb.Append("null"); }
  }
}

public static class Latency {
  public static void Run(int parentId, string session, int spikeDpcUs, int spikeIsrUs) {
    ManualResetEvent quit = new ManualResetEvent(false);
    Thread input = new Thread(delegate() {
      try { string line; while ((line = Console.In.ReadLine()) != null) { if (line.Trim() == "stop") break; } } catch (Exception) { }
      quit.Set();
    });
    input.IsBackground = true;
    input.Start();
    Process parent = null;
    if (parentId > 0) { try { parent = Process.GetProcessById(parentId); } catch (ArgumentException) { return; } catch (Exception) { } }
    Counters counters = new Counters();
    KernelTrace trace = new KernelTrace(session, spikeDpcUs, spikeIsrUs);
    trace.Start();
    try {
      Stopwatch clock = Stopwatch.StartNew();
      Process self = Process.GetCurrentProcess();
      double usedBefore = self.TotalProcessorTime.TotalMilliseconds;
      long ranBefore = 0;
      long next = 1000;
      while (!quit.WaitOne((int)Math.Max(50, next - clock.ElapsedMilliseconds))) {
        next += 1000;
        if (next < clock.ElapsedMilliseconds) next = clock.ElapsedMilliseconds + 1000;
        try { if (parent != null && parent.HasExited) break; } catch (Exception) { }
        StringBuilder sb = new StringBuilder(8192);
        sb.Append("JJLAT:{\"t\":").Append(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()).Append(",\"timer\":");
        uint coarsest, finest, current;
        if (Native.NtQueryTimerResolution(out coarsest, out finest, out current) == 0) sb.Append('[').Append(coarsest).Append(',').Append(finest).Append(',').Append(current).Append(']');
        else sb.Append("null");
        sb.Append(",\"cpu\":"); counters.Write(sb);
        sb.Append(",\"tr\":"); trace.Write(sb);
        // what this recorder itself costs, as a share of all processors
        self.Refresh();
        double used = self.TotalProcessorTime.TotalMilliseconds;
        long ran = clock.ElapsedMilliseconds;
        if (ran > ranBefore) { sb.Append(",\"own\":"); Json.Number(sb, (used - usedBefore) * 100.0 / ((ran - ranBefore) * (double)Environment.ProcessorCount)); }
        usedBefore = used; ranBefore = ran;
        sb.Append('}');
        Console.Out.WriteLine(sb.ToString());
        Console.Out.Flush();
      }
    } catch (System.IO.IOException) { }
    finally { trace.Stop(); }
  }
}
}
`

module.exports = { SOURCE }
