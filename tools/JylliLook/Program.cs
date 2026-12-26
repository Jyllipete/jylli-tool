// Entry point: the single running helper and its pipe (one JSON line per request, one per reply).
// JylliLook.exe [--serve | --signin]   run      JylliLook.exe --restore   put everything back and exit (uninstaller)
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Pipes;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace JylliLook
{
    static class Program
    {
        static string PipeName()
        {
            string over = Environment.GetEnvironmentVariable("JYLLI_LOOK_PIPE");
            if (!string.IsNullOrEmpty(over)) return over;
            StringBuilder s = new StringBuilder("JylliLook-");
            foreach (char c in Environment.UserName) s.Append(char.IsLetterOrDigit(c) ? c : '_');
            return s.ToString();
        }

        static NamedPipeServerStream NewPipe()
        {
            PipeSecurity sec = new PipeSecurity();
            sec.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid, null), PipeAccessRights.FullControl, AccessControlType.Deny));
            sec.AddAccessRule(new PipeAccessRule(WindowsIdentity.GetCurrent().User, PipeAccessRights.FullControl, AccessControlType.Allow));
            sec.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null), PipeAccessRights.ReadWrite, AccessControlType.Allow));
            return new NamedPipeServerStream(PipeName(), PipeDirection.InOut, 4, PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 0, 0, sec);
        }

        static void Listen(Agent agent)
        {
            while (true)
            {
                try
                {
                    NamedPipeServerStream pipe = NewPipe();
                    pipe.WaitForConnection();
                    Thread t = new Thread(delegate() { Serve(agent, pipe); });
                    t.IsBackground = true;
                    t.Start();
                }
                catch (Exception e) { Log.Write("pipe: " + e.Message); Thread.Sleep(1000); }
            }
        }

        /// A request line is capped: a client that never sends a newline cannot fill memory.
        static string ReadLine(StreamReader r)
        {
            StringBuilder s = new StringBuilder();
            int c;
            while ((c = r.Read()) >= 0)
            {
                if (c == '\n') return s.ToString();
                if (s.Length > 1 << 20) return null;
                s.Append((char)c);
            }
            return null;
        }

        static void Serve(Agent agent, NamedPipeServerStream pipe)
        {
            try
            {
                using (pipe)
                {
                    StreamReader r = new StreamReader(pipe, new UTF8Encoding(false));
                    StreamWriter w = new StreamWriter(pipe, new UTF8Encoding(false));
                    string line;
                    while ((line = ReadLine(r)) != null)
                    {
                        Dictionary<string, object> q = J.Parse(line), reply = null;
                        if (q == null) break;
                        agent.Invoke((Action)delegate
                        {
                            try { reply = agent.Handle_(q); }
                            catch (Exception e) { Log.Write("command: " + e); reply = J.Obj("ok", false, "error", e.Message); }
                        });
                        object id;
                        if (q.TryGetValue("id", out id)) reply["id"] = id;
                        w.Write(J.Text(reply) + "\n");
                        w.Flush();
                    }
                }
            }
            catch (IOException) { }
            catch (Exception e) { Log.Write("client: " + e.Message); }
        }

        /// Sends a command to the running helper. False when none is running.
        static bool Tell(string json)
        {
            try
            {
                using (NamedPipeClientStream c = new NamedPipeClientStream(".", PipeName(), PipeDirection.InOut))
                {
                    c.Connect(1500);
                    StreamWriter w = new StreamWriter(c, new UTF8Encoding(false));
                    w.Write(json + "\n");
                    w.Flush();
                    return ReadLine(new StreamReader(c)) != null;
                }
            }
            catch (Exception) { return false; }
        }

        [STAThread]
        static int Main(string[] args)
        {
            Native.SetProcessDpiAwarenessContext((IntPtr)(-4));
            Store.Init();
            bool restore = args.Length > 0 && args[0] == "--restore";
            if (restore && Tell("{\"cmd\":\"reset\",\"what\":[\"all\"],\"force\":true}"))
            {
                Tell("{\"cmd\":\"engine\",\"action\":\"remove\"}");
                Tell("{\"cmd\":\"quit\"}");
                return 0;
            }
            bool first;
            using (Mutex one = new Mutex(true, "Local\\" + PipeName(), out first))
            {
                if (!first) return restore ? 1 : 0;
                Application.EnableVisualStyles();
                try
                {
                    Agent agent = new Agent();
                    agent.Start();
                    if (restore)
                    {
                        agent.Handle_(J.Obj("cmd", "reset", "what", new object[] { "all" }, "force", true));
                        agent.Quit(true);
                        return Guard.Off.Count == 0 && Engine.Remove() ? 0 : 1;
                    }
                    Thread listener = new Thread(delegate() { Listen(agent); });
                    listener.IsBackground = true;
                    listener.Start();
                    Application.Run();
                    return 0;
                }
                catch (Exception e) { Log.Write("fatal: " + e); return 2; }
            }
        }
    }
}
