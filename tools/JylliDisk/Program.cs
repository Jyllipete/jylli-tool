// JylliDisk.exe: the Cleanup tab's drive reader (docs/CLEANUP_EVIDENCE.md). It reads folder names, sizes and dates with many threads,
// keeps the tree in memory and answers questions about it. It never writes, moves or deletes anything: it has no code that could.
// Links (junctions, symbolic links) are never followed; files that only live in the cloud are never opened, so nothing gets downloaded.
// C# 5 (the compiler that ships with Windows).
//
//   stdin: one JSON request per line { id, cmd, ... }     stdout: one JSON reply per line { id, ok, ... } and { t:"tick" } while scanning
//   scan {roots}  size {paths}  children {path,max}  dirs {names,under,max}  largest {under,min,max,olderDays,ext}
//   search {text,under,max}  dupes {under,min,max}  refresh {paths}  drop  abort  quit (closing stdin does the same)
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32.SafeHandles;

namespace JylliDisk
{
    static class Native
    {
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct FindData
        {
            public uint Attr;
            public uint CreateLow, CreateHigh, AccessLow, AccessHigh, WriteLow, WriteHigh;
            public uint SizeHigh, SizeLow, Tag, Reserved;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Name;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 14)] public string Short;
        }
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern IntPtr FindFirstFileExW(string path, int level, out FindData data, int search, IntPtr filter, int flags);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool FindNextFileW(IntPtr find, out FindData data);
        [DllImport("kernel32.dll")] public static extern bool FindClose(IntPtr find);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern SafeFileHandle CreateFileW(string path, uint access, uint share, IntPtr security, uint creation, uint flags, IntPtr template);
        public static readonly IntPtr Invalid = new IntPtr(-1);
        public const uint Directory = 0x10, Reparse = 0x400, Offline = 0x1000, RecallOnOpen = 0x40000, RecallOnData = 0x400000;
        public const uint NameSurrogate = 0x20000000;   // junctions and symbolic links: they point somewhere else
    }

    struct FileItem { public string Name; public long Size; public long Time; public bool Cloud; }

    class Node
    {
        public string Name; public Node Parent;
        public List<Node> Dirs; public List<FileItem> Files;
        public long Bytes, Count, Newest, Time; public int Unreadable;
        public string FullPath()
        {
            var parts = new List<string>();
            for (var n = this; n != null; n = n.Parent) parts.Add(n.Name);
            parts.Reverse();
            var s = string.Join("\\", parts.ToArray());
            return s.Length == 2 && s[1] == ':' ? s + "\\" : s;
        }
        public Node Child(string name)
        {
            if (Dirs != null) foreach (var d in Dirs) if (string.Equals(d.Name, name, StringComparison.OrdinalIgnoreCase)) return d;
            return null;
        }
    }

    static class Program
    {
        static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        static readonly object Out = new object();
        static readonly Dictionary<string, Node> Roots = new Dictionary<string, Node>(StringComparer.OrdinalIgnoreCase);
        static volatile bool abort;
        static long liveFiles, liveBytes, liveDirs;
        static string liveDir = "";

        static void Send(object o) { var s = Json.Serialize(o); lock (Out) { Console.Out.WriteLine(s); Console.Out.Flush(); } }

        static long UnixMs(uint low, uint high) { long ft = ((long)high << 32) | low; return ft <= 0 ? 0 : (ft - 116444736000000000L) / 10000; }
        static string Long(string p) { return p.StartsWith("\\\\?\\") ? p : "\\\\?\\" + p; }
        static string Trim(string p) { return (p ?? "").Replace('/', '\\').TrimEnd('\\'); }

        /// <summary>Reads one folder into its node; subfolders are returned for the workers to read.</summary>
        static void Read(Node node, string path, Action<Node, string> push)
        {
            Native.FindData d;
            IntPtr h = Native.FindFirstFileExW(Long(path) + "\\*", 1, out d, 0, IntPtr.Zero, 2);
            if (h == Native.Invalid)
            {
                int error = Marshal.GetLastWin32Error();
                if (error != 2 && error != 3 && error != 18) node.Unreadable = 1;
                return;
            }
            try
            {
                do
                {
                    if ((d.Attr & Native.Reparse) != 0 && (d.Tag & Native.NameSurrogate) != 0) continue;
                    if ((d.Attr & Native.Directory) != 0)
                    {
                        if (d.Name == "." || d.Name == "..") continue;
                        var child = new Node { Name = d.Name, Parent = node, Time = UnixMs(d.WriteLow, d.WriteHigh) };
                        if (node.Dirs == null) node.Dirs = new List<Node>();
                        node.Dirs.Add(child);
                        Interlocked.Increment(ref liveDirs);
                        push(child, path + "\\" + d.Name);
                    }
                    else
                    {
                        bool cloud = (d.Attr & (Native.Offline | Native.RecallOnOpen | Native.RecallOnData)) != 0;
                        var f = new FileItem { Name = d.Name, Size = ((long)d.SizeHigh << 32) | d.SizeLow, Time = UnixMs(d.WriteLow, d.WriteHigh), Cloud = cloud };
                        if (node.Files == null) node.Files = new List<FileItem>();
                        node.Files.Add(f);
                        Interlocked.Increment(ref liveFiles);
                        if (!cloud) Interlocked.Add(ref liveBytes, f.Size);
                    }
                } while (!abort && Native.FindNextFileW(h, out d));
            }
            finally { Native.FindClose(h); }
        }

        static void Walk(Node top, string path)
        {
            var queue = new ConcurrentStack<Tuple<Node, string>>();
            int pending = 1;
            queue.Push(Tuple.Create(top, path));
            var threads = new List<Thread>();
            int n = Math.Max(2, Math.Min(8, Environment.ProcessorCount));
            for (int i = 0; i < n; i++)
            {
                var t = new Thread(() =>
                {
                    var spin = new SpinWait();
                    while (Volatile.Read(ref pending) > 0 && !abort)
                    {
                        Tuple<Node, string> item;
                        if (!queue.TryPop(out item)) { spin.SpinOnce(); continue; }
                        liveDir = item.Item2;
                        try { Read(item.Item1, item.Item2, (c, p) => { Interlocked.Increment(ref pending); queue.Push(Tuple.Create(c, p)); }); }
                        catch (Exception) { item.Item1.Unreadable = 1; }
                        Interlocked.Decrement(ref pending);
                    }
                });
                t.IsBackground = true; t.Priority = ThreadPriority.BelowNormal; t.Start(); threads.Add(t);
            }
            foreach (var t in threads) t.Join();
            Total(top);
        }

        static void Total(Node root)
        {
            // Children before parents, without recursion (very deep folders exist).
            var order = new List<Node> { root };
            for (int i = 0; i < order.Count; i++) if (order[i].Dirs != null) order.AddRange(order[i].Dirs);
            for (int i = order.Count - 1; i >= 0; i--)
            {
                var node = order[i];
                long bytes = 0, count = 0, newest = 0; int bad = node.Unreadable > 0 ? 1 : 0;
                if (node.Files != null) foreach (var f in node.Files) { if (!f.Cloud) bytes += f.Size; count++; if (f.Time > newest) newest = f.Time; }
                if (node.Dirs != null) foreach (var c in node.Dirs) { bytes += c.Bytes; count += c.Count; if (c.Newest > newest) newest = c.Newest; bad += c.Unreadable; }
                node.Bytes = bytes; node.Count = count; node.Newest = newest; node.Unreadable = bad;
            }
        }

        static Node Find(string path)
        {
            var p = Trim(path);
            foreach (var pair in Roots)
            {
                if (string.Equals(p, pair.Key, StringComparison.OrdinalIgnoreCase)) return pair.Value;
                if (!p.StartsWith(pair.Key + "\\", StringComparison.OrdinalIgnoreCase)) continue;
                var node = pair.Value;
                foreach (var part in p.Substring(pair.Key.Length + 1).Split('\\')) { node = node.Child(part); if (node == null) break; }
                if (node != null) return node;
            }
            return null;
        }

        static IEnumerable<Node> Tree(Node top)
        {
            var stack = new Stack<Node>(); stack.Push(top);
            while (stack.Count > 0 && !abort)
            {
                var n = stack.Pop(); yield return n;
                if (n.Dirs != null) foreach (var c in n.Dirs) stack.Push(c);
            }
        }
        static IEnumerable<Node> Starts(Dictionary<string, object> q)
        {
            var under = Str(q, "under");
            if (under == null) { foreach (var r in Roots.Values) yield return r; }
            else { var n = Find(under); if (n != null) yield return n; }
        }

        static string Str(Dictionary<string, object> q, string k) { object v; return q.TryGetValue(k, out v) ? v as string : null; }
        static long Num(Dictionary<string, object> q, string k, long fallback) { object v; if (!q.TryGetValue(k, out v) || v == null) return fallback; try { return Convert.ToInt64(v); } catch (Exception) { return fallback; } }
        static List<string> List(Dictionary<string, object> q, string k)
        {
            var list = new List<string>(); object v;
            if (q.TryGetValue(k, out v) && v is System.Collections.IEnumerable && !(v is string)) foreach (var x in (System.Collections.IEnumerable)v) if (x is string) list.Add((string)x);
            return list;
        }

        static Dictionary<string, object> Info(Node n, string path)
        {
            return new Dictionary<string, object> { { "path", path }, { "name", n.Name }, { "dir", true }, { "bytes", n.Bytes }, { "files", n.Count }, { "newest", n.Newest }, { "time", n.Time }, { "unreadable", n.Unreadable } };
        }
        static Dictionary<string, object> Info(FileItem f, string path)
        {
            return new Dictionary<string, object> { { "path", path }, { "name", f.Name }, { "dir", false }, { "bytes", f.Cloud ? 0 : f.Size }, { "files", 1 }, { "newest", f.Time }, { "time", f.Time }, { "cloud", f.Cloud } };
        }
        static string Join(string a, string b) { return a.EndsWith("\\") ? a + b : a + "\\" + b; }

        static void Take(List<Dictionary<string, object>> list, int max)
        {
            list.Sort((a, b) => ((long)b["bytes"]).CompareTo((long)a["bytes"]));
            if (list.Count > max) list.RemoveRange(max, list.Count - max);
        }

        static object Scan(Dictionary<string, object> q)
        {
            var sw = Stopwatch.StartNew();
            liveFiles = 0; liveBytes = 0; liveDirs = 0;
            long id = Num(q, "id", 0);
            using (var tick = new Timer(_ => Send(new { t = "tick", id = id, files = Interlocked.Read(ref liveFiles), bytes = Interlocked.Read(ref liveBytes), dir = liveDir }), null, 120, 120))
            {
                foreach (var raw in List(q, "roots"))
                {
                    var path = Trim(raw);
                    if (path.Length < 2 || abort) continue;
                    if (!System.IO.Directory.Exists(path + "\\")) continue;
                    var node = new Node { Name = path };
                    Walk(node, path);
                    if (!abort) Roots[path] = node;
                }
            }
            long bytes = 0, files = 0; int denied = 0;
            foreach (var r in Roots.Values) { bytes += r.Bytes; files += r.Count; denied += r.Unreadable; }
            return new { files = files, dirs = Interlocked.Read(ref liveDirs), bytes = bytes, denied = denied, ms = sw.ElapsedMilliseconds, aborted = abort };
        }

        static object Refresh(Dictionary<string, object> q)
        {
            foreach (var raw in List(q, "paths"))
            {
                var path = Trim(raw);
                var node = Find(path);
                if (node == null) continue;
                var fresh = new Node { Name = node.Name, Parent = node.Parent, Time = node.Time };
                bool there = System.IO.Directory.Exists(path + "\\");
                if (there) Walk(fresh, path);
                Node parent = node.Parent;
                if (parent == null) { Roots[path] = fresh; continue; }
                parent.Dirs.Remove(node);
                if (there) parent.Dirs.Add(fresh);
                for (var up = parent; up != null; up = up.Parent) { up.Bytes += fresh.Bytes - node.Bytes; up.Count += fresh.Count - node.Count; up.Unreadable += fresh.Unreadable - node.Unreadable; }
            }
            return new { };
        }

        static object Size(Dictionary<string, object> q)
        {
            var items = new List<object>();
            foreach (var p in List(q, "paths"))
            {
                var n = Find(p);
                if (n != null) { items.Add(Info(n, p)); continue; }
                // a single file
                var t = Trim(p); int cut = t.LastIndexOf('\\');
                var parent = cut > 0 ? Find(t.Substring(0, cut)) : null;
                var name = cut > 0 ? t.Substring(cut + 1) : t;
                Dictionary<string, object> hit = null;
                if (parent != null && parent.Files != null) foreach (var f in parent.Files) if (string.Equals(f.Name, name, StringComparison.OrdinalIgnoreCase)) { hit = Info(f, p); break; }
                items.Add(hit);
            }
            return new { items = items };
        }

        static object Children(Dictionary<string, object> q)
        {
            var node = Find(Str(q, "path"));
            if (node == null) return new { found = false, items = new object[0] };
            var path = node.FullPath();
            var items = new List<Dictionary<string, object>>();
            if (node.Dirs != null) foreach (var c in node.Dirs) items.Add(Info(c, Join(path, c.Name)));
            if (node.Files != null) foreach (var f in node.Files) items.Add(Info(f, Join(path, f.Name)));
            Take(items, (int)Num(q, "max", 500));
            return new { found = true, bytes = node.Bytes, files = node.Count, unreadable = node.Unreadable, items = items };
        }

        static object Dirs(Dictionary<string, object> q)
        {
            var names = new HashSet<string>(List(q, "names"), StringComparer.OrdinalIgnoreCase);
            var items = new List<Dictionary<string, object>>();
            foreach (var start in Starts(q)) foreach (var n in Tree(start)) if (n.Parent != null && names.Contains(n.Name)) items.Add(Info(n, n.FullPath()));
            Take(items, (int)Num(q, "max", 2000));
            return new { items = items };
        }

        static object Largest(Dictionary<string, object> q)
        {
            long min = Num(q, "min", 1L << 27), older = Num(q, "olderDays", 0);
            long cutoff = older > 0 ? (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds - older * 86400000L : long.MaxValue;
            var ext = new HashSet<string>(List(q, "ext"), StringComparer.OrdinalIgnoreCase);
            var items = new List<Dictionary<string, object>>();
            foreach (var start in Starts(q)) foreach (var n in Tree(start))
            {
                if (n.Files == null || n.Bytes < min) continue;
                string path = null;
                foreach (var f in n.Files)
                {
                    if (f.Cloud || f.Size < min || f.Time > cutoff) continue;
                    if (ext.Count > 0 && !ext.Contains(System.IO.Path.GetExtension(f.Name))) continue;
                    if (path == null) path = n.FullPath();
                    items.Add(Info(f, Join(path, f.Name)));
                }
            }
            Take(items, (int)Num(q, "max", 200));
            return new { items = items };
        }

        static object Search(Dictionary<string, object> q)
        {
            var text = Str(q, "text") ?? "";
            var items = new List<Dictionary<string, object>>();
            if (text.Length >= 2) foreach (var start in Starts(q)) foreach (var n in Tree(start))
            {
                string path = null;
                if (n.Parent != null && n.Name.IndexOf(text, StringComparison.OrdinalIgnoreCase) >= 0) items.Add(Info(n, path = n.FullPath()));
                if (n.Files != null) foreach (var f in n.Files) if (f.Name.IndexOf(text, StringComparison.OrdinalIgnoreCase) >= 0) items.Add(Info(f, Join(path ?? (path = n.FullPath()), f.Name)));
                if (items.Count > 20000) Take(items, 2000);
            }
            Take(items, (int)Num(q, "max", 200));
            return new { items = items };
        }

        static string Hash(string path, long limit)
        {
            using (var sha = SHA256.Create())
            // CreateFileW, because this .NET refuses long-path names in FileStream. Read only; shares everything.
            using (var handle = Native.CreateFileW(Long(path), 0x80000000, 7, IntPtr.Zero, 3, 0x08000000, IntPtr.Zero))
            using (var stream = new FileStream(handle, FileAccess.Read))
            {
                var buffer = new byte[1 << 16]; long left = limit; int read;
                while (left > 0 && !abort && (read = stream.Read(buffer, 0, (int)Math.Min(buffer.Length, left))) > 0) { sha.TransformBlock(buffer, 0, read, null, 0); left -= read; }
                sha.TransformFinalBlock(buffer, 0, 0);
                return BitConverter.ToString(sha.Hash);
            }
        }

        /// <summary>Byte-identical files: same size, then same first 64 KB, then the same whole content.</summary>
        static object Dupes(Dictionary<string, object> q)
        {
            long min = Math.Max(1, Num(q, "min", 1 << 20));
            var skip = new HashSet<string>(List(q, "skip"), StringComparer.OrdinalIgnoreCase);
            var bySize = new Dictionary<long, List<string>>();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var under = List(q, "under");
            foreach (var top in under)
            {
                var start = Find(top);
                if (start == null) continue;
                foreach (var n in Tree(start))
                {
                    if (n.Files == null || skip.Contains(n.Name)) continue;
                    var path = n.FullPath();
                    if (InSkipped(n, skip)) continue;
                    foreach (var f in n.Files)
                    {
                        if (f.Cloud || f.Size < min) continue;
                        var full = Join(path, f.Name);
                        if (!seen.Add(full)) continue;
                        List<string> list; if (!bySize.TryGetValue(f.Size, out list)) bySize[f.Size] = list = new List<string>();
                        list.Add(full);
                    }
                }
            }
            var sizes = new List<long>(bySize.Keys);
            sizes.Sort((a, b) => b.CompareTo(a));
            int max = (int)Num(q, "max", 100);
            var groups = new List<object>();
            var sw = Stopwatch.StartNew(); long budget = Num(q, "budgetMs", 120000); bool partial = false;
            long id = Num(q, "id", 0), done = 0;
            foreach (var size in sizes)
            {
                if (abort || groups.Count >= max || sw.ElapsedMilliseconds > budget) { partial = true; break; }
                done++;
                if (bySize[size].Count < 2) continue;
                foreach (var head in Group(bySize[size], 1 << 16))
                    foreach (var same in size <= (1 << 16) ? new List<List<string>> { head } : Group(head, long.MaxValue))
                        if (same.Count > 1) groups.Add(new { bytes = size, paths = same });
                Send(new { t = "tick", id = id, done = done, total = sizes.Count });
            }
            return new { groups = groups, partial = partial };
        }
        static bool InSkipped(Node n, HashSet<string> skip) { for (var p = n; p != null; p = p.Parent) if (skip.Contains(p.Name)) return true; return false; }
        static IEnumerable<List<string>> Group(List<string> paths, long limit)
        {
            var by = new Dictionary<string, List<string>>();
            foreach (var p in paths)
            {
                string h; try { h = Hash(p, limit); } catch (Exception) { continue; }
                List<string> list; if (!by.TryGetValue(h, out list)) by[h] = list = new List<string>();
                list.Add(p);
            }
            foreach (var g in by.Values) if (g.Count > 1) yield return g;
        }

        static int Main()
        {
            Console.OutputEncoding = new UTF8Encoding(false);
            var requests = new BlockingCollection<Dictionary<string, object>>();
            var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
            var reader = new Thread(() =>
            {
                string line;
                while ((line = input.ReadLine()) != null)
                {
                    Dictionary<string, object> q;
                    try { q = Json.Deserialize<Dictionary<string, object>>(line); } catch (Exception) { continue; }
                    if (q == null) continue;
                    var cmd = Str(q, "cmd");
                    if (cmd == "abort") { abort = true; continue; }
                    if (cmd == "quit") break;
                    requests.Add(q);
                }
                abort = true; requests.CompleteAdding();
            });
            reader.IsBackground = true; reader.Start();

            foreach (var q in requests.GetConsumingEnumerable())
            {
                if (requests.IsAddingCompleted) break;
                long id = Num(q, "id", 0);
                abort = false;
                try
                {
                    object result;
                    switch (Str(q, "cmd"))
                    {
                        case "scan": result = Scan(q); break;
                        case "size": result = Size(q); break;
                        case "children": result = Children(q); break;
                        case "dirs": result = Dirs(q); break;
                        case "largest": result = Largest(q); break;
                        case "search": result = Search(q); break;
                        case "dupes": result = Dupes(q); break;
                        case "refresh": result = Refresh(q); break;
                        case "drop": Roots.Clear(); GC.Collect(); result = new { }; break;
                        default: Send(new { id = id, ok = false, error = "unknown-command" }); continue;
                    }
                    Send(new { id = id, ok = true, result = result });
                }
                catch (Exception e) { Send(new { id = id, ok = false, error = e.GetType().Name }); }
            }
            return 0;
        }
    }
}
