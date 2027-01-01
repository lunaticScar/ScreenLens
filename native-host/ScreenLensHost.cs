using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Pipes;
using System.Text.RegularExpressions;
using System.Threading;

namespace ScreenLensHost
{
    /// <summary>
    /// Standalone, zero-console Windows Native Messaging Host relay.
    /// Bridges Chromium stdio (4-byte LE uint32 length-prefixed JSON) to
    /// Electron's user-scoped Windows Named Pipe without flashing cmd.exe.
    /// </summary>
    internal static class Program
    {
        private const int MaxFrameBytes = 1024 * 1024;
        private const int MaxQueuedMessages = 20;
        private const int ReconnectDelayMs = 1500;

        private static readonly object PipeLock = new object();
        private static readonly object StdoutLock = new object();
        private static readonly Queue<byte[]> PendingFromBrowser = new Queue<byte[]>();

        private static NamedPipeClientStream _pipe;
        private static volatile bool _shuttingDown;
        private static Stream _stdin;
        private static Stream _stdout;

        private static string GetPipeName()
        {
            string rawUser = Environment.UserName ?? "user";
            string safeUser = Regex.Replace(rawUser, "[^a-zA-Z0-9_-]", "_");
            if (safeUser.Length > 32)
            {
                safeUser = safeUser.Substring(0, 32);
            }
            return "screenlens-ipc-" + safeUser;
        }

        private static void LogErr(string msg)
        {
            try
            {
                Console.Error.WriteLine("[screenlens-host] " + msg);
            }
            catch { }
        }

        private static bool ReadExactAsync(Stream stream, byte[] buffer, int count)
        {
            int offset = 0;
            while (offset < count)
            {
                try
                {
                    IAsyncResult ar = stream.BeginRead(buffer, offset, count - offset, null, null);
                    int read = stream.EndRead(ar);
                    if (read <= 0)
                    {
                        return false;
                    }
                    offset += read;
                }
                catch
                {
                    return false;
                }
            }
            return true;
        }

        private static bool ReadExactSync(Stream stream, byte[] buffer, int count)
        {
            int offset = 0;
            while (offset < count)
            {
                try
                {
                    int read = stream.Read(buffer, offset, count - offset);
                    if (read <= 0)
                    {
                        return false;
                    }
                    offset += read;
                }
                catch
                {
                    return false;
                }
            }
            return true;
        }

        private static byte[] ReadFrame(Stream stream, bool useAsync)
        {
            byte[] header = new byte[4];
            bool ok = useAsync ? ReadExactAsync(stream, header, 4) : ReadExactSync(stream, header, 4);
            if (!ok) return null;

            int length = BitConverter.ToInt32(header, 0);
            if (length <= 0 || length > MaxFrameBytes) return null;

            byte[] payload = new byte[length];
            ok = useAsync ? ReadExactAsync(stream, payload, length) : ReadExactSync(stream, payload, length);
            return ok ? payload : null;
        }

        private static bool WriteFramePipe(NamedPipeClientStream pipe, byte[] payload)
        {
            try
            {
                byte[] packet = new byte[4 + payload.Length];
                Buffer.BlockCopy(BitConverter.GetBytes(payload.Length), 0, packet, 0, 4);
                Buffer.BlockCopy(payload, 0, packet, 4, payload.Length);
                IAsyncResult ar = pipe.BeginWrite(packet, 0, packet.Length, null, null);
                pipe.EndWrite(ar);
                return true;
            }
            catch (Exception ex)
            {
                LogErr("Pipe write error: " + ex.Message);
                return false;
            }
        }

        private static bool WriteFrameStdout(Stream stream, byte[] payload)
        {
            try
            {
                byte[] header = BitConverter.GetBytes(payload.Length);
                stream.Write(header, 0, 4);
                stream.Write(payload, 0, payload.Length);
                stream.Flush();
                return true;
            }
            catch
            {
                return false;
            }
        }

        private static void SendToBrowser(byte[] payload)
        {
            lock (StdoutLock)
            {
                if (!WriteFrameStdout(_stdout, payload))
                {
                    _shuttingDown = true;
                }
            }
        }

        private static void SendToPipeOrQueue(byte[] payload)
        {
            lock (PipeLock)
            {
                if (_pipe != null && _pipe.IsConnected)
                {
                    if (WriteFramePipe(_pipe, payload))
                    {
                        return;
                    }
                    CloseCurrentPipeLocked();
                }

                if (PendingFromBrowser.Count < MaxQueuedMessages)
                {
                    PendingFromBrowser.Enqueue(payload);
                }
            }
        }

        private static void CloseCurrentPipeLocked()
        {
            if (_pipe != null)
            {
                try { _pipe.Dispose(); } catch { }
                _pipe = null;
            }
        }

        private static void PipeWorker()
        {
            string pipeName = GetPipeName();
            while (!_shuttingDown)
            {
                NamedPipeClientStream client = null;
                try
                {
                    client = new NamedPipeClientStream(".", pipeName, PipeDirection.InOut, PipeOptions.Asynchronous);
                    client.Connect(2000);

                    lock (PipeLock)
                    {
                        _pipe = client;
                        while (PendingFromBrowser.Count > 0)
                        {
                            byte[] queued = PendingFromBrowser.Peek();
                            if (!WriteFramePipe(_pipe, queued))
                            {
                                break;
                            }
                            PendingFromBrowser.Dequeue();
                        }
                    }

                    while (!_shuttingDown && client.IsConnected)
                    {
                        byte[] payload = ReadFrame(client, true);
                        if (payload == null)
                        {
                            break;
                        }
                        SendToBrowser(payload);
                    }
                }
                catch (Exception ex)
                {
                    LogErr("Pipe connect error: " + ex.Message);
                }
                finally
                {
                    lock (PipeLock)
                    {
                        if (_pipe == client)
                        {
                            _pipe = null;
                        }
                    }
                    if (client != null)
                    {
                        try { client.Dispose(); } catch { }
                    }
                }

                if (!_shuttingDown)
                {
                    Thread.Sleep(ReconnectDelayMs);
                }
            }
        }

        [STAThread]
        private static int Main()
        {
            _stdin = Console.OpenStandardInput();
            _stdout = Console.OpenStandardOutput();

            Thread pipeThread = new Thread(PipeWorker);
            pipeThread.IsBackground = true;
            pipeThread.Start();

            while (!_shuttingDown)
            {
                byte[] payload = ReadFrame(_stdin, false);
                if (payload == null)
                {
                    break;
                }
                SendToPipeOrQueue(payload);
            }

            _shuttingDown = true;
            lock (PipeLock)
            {
                CloseCurrentPipeLocked();
            }
            return 0;
        }
    }
}
