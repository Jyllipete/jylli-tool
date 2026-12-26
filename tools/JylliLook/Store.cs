// Files the helper owns (%LOCALAPPDATA%\JylliTool\Look) and small JSON helpers. Every write goes through a temp file.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;

namespace JylliLook
{
    static class J
    {
        public static readonly JavaScriptSerializer Serializer = New();
        static JavaScriptSerializer New() { JavaScriptSerializer s = new JavaScriptSerializer(); s.MaxJsonLength = 1 << 22; s.RecursionLimit = 24; return s; }

        public static Dictionary<string, object> Obj(params object[] pairs)
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            for (int i = 0; i + 1 < pairs.Length; i += 2) d[(string)pairs[i]] = pairs[i + 1];
            return d;
        }
        public static string Text(object o) { return Serializer.Serialize(o); }
        public static Dictionary<string, object> Parse(string s)
        {
            try { return Serializer.DeserializeObject(s) as Dictionary<string, object>; }
            catch (Exception) { return null; }
        }
        public static Dictionary<string, object> Map(Dictionary<string, object> d, string k)
        {
            object v;
            return d != null && d.TryGetValue(k, out v) ? v as Dictionary<string, object> : null;
        }
        public static List<object> List(Dictionary<string, object> d, string k)
        {
            List<object> r = new List<object>();
            object v;
            if (d != null && d.TryGetValue(k, out v) && v is IEnumerable && !(v is string) && !(v is IDictionary))
                foreach (object x in (IEnumerable)v) r.Add(x);
            return r;
        }
        public static string Str(Dictionary<string, object> d, string k)
        {
            object v;
            return d != null && d.TryGetValue(k, out v) ? v as string : null;
        }
        public static bool? Bool(Dictionary<string, object> d, string k)
        {
            object v;
            return d != null && d.TryGetValue(k, out v) && v is bool ? (bool?)(bool)v : null;
        }
        public static int Int(Dictionary<string, object> d, string k, int fallback, int min, int max)
        {
            object v;
            if (d == null || !d.TryGetValue(k, out v) || v == null || v is string || v is bool) return fallback;
            try { return Math.Max(min, Math.Min(max, Convert.ToInt32(v, CultureInfo.InvariantCulture))); }
            catch (Exception) { return fallback; }
        }
    }

    static class Store
    {
        public static string Dir;

        public static void Init()
        {
            string over = Environment.GetEnvironmentVariable("JYLLI_LOOK_DIR");
            Dir = !string.IsNullOrEmpty(over) ? over
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "JylliTool", "Look");
            Directory.CreateDirectory(Dir);
        }

        public static string PathOf(string name) { return Path.Combine(Dir, name); }

        public static Dictionary<string, object> Read(string name)
        {
            try
            {
                string p = PathOf(name);
                return File.Exists(p) ? J.Parse(File.ReadAllText(p, Encoding.UTF8)) : null;
            }
            catch (Exception e) { Log.Write("read " + name + ": " + e.Message); return null; }
        }

        /// Throws when the file cannot be written and read back: a change must never go ahead without its backup.
        public static void Write(string name, object value)
        {
            string p = PathOf(name), tmp = p + ".tmp", text = J.Text(value);
            File.WriteAllText(tmp, text, new UTF8Encoding(false));
            if (File.Exists(p)) File.Replace(tmp, p, null); else File.Move(tmp, p);
            if (File.ReadAllText(p, Encoding.UTF8) != text) throw new IOException("read back differs: " + name);
        }

        public static void Delete(string name)
        {
            try { File.Delete(PathOf(name)); } catch (Exception e) { Log.Write("delete " + name + ": " + e.Message); }
        }
    }

    static class Log
    {
        static readonly object Gate = new object();
        public static void Write(string line)
        {
            lock (Gate)
            {
                try
                {
                    string p = Store.PathOf("log.txt");
                    FileInfo f = new FileInfo(p);
                    if (f.Exists && f.Length > 256 * 1024) { File.Delete(p + ".old"); File.Move(p, p + ".old"); }
                    File.AppendAllText(p, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ", CultureInfo.InvariantCulture) + line + "\r\n");
                }
                catch (Exception) { }
            }
        }
    }

    /// One effect failing must not stop the others. Five failures in a row switch that effect off until the next start.
    static class Guard
    {
        static readonly Dictionary<string, int> Fails = new Dictionary<string, int>();
        public static readonly Dictionary<string, string> Off = new Dictionary<string, string>();

        public static bool Run(string effect, Action action)
        {
            if (Off.ContainsKey(effect)) return false;
            try { action(); Fails[effect] = 0; return true; }
            catch (Exception e)
            {
                int n;
                Fails.TryGetValue(effect, out n);
                Fails[effect] = ++n;
                Log.Write(effect + ": " + e.Message);
                if (n >= 5) { Off[effect] = e.Message; Log.Write(effect + " switched off after " + n + " failures"); }
                return false;
            }
        }
        public static void Reset() { Fails.Clear(); Off.Clear(); }
    }
}
