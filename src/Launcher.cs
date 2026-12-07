using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
#if BITFUX_MACOS
using System.Text.Json;
#else
using System.Drawing;
using System.Web.Script.Serialization;
using System.Windows.Forms;
#endif

[assembly: AssemblyTitle(Launcher.AppName)]
[assembly: AssemblyProduct(Launcher.AppName)]
[assembly: AssemblyDescription("Lokale Auswertung von Statistikexporten")]
[assembly: AssemblyVersion(Launcher.Version + ".0")]
[assembly: AssemblyFileVersion(Launcher.Version + ".0")]
[assembly: AssemblyInformationalVersion(Launcher.Version)]

internal static partial class Launcher
{
    internal const string AppName = "Bitfux CSV-Statistikviewer";
    internal const string Version = "1.0.2";
#if !BITFUX_MACOS
    private const string AppKey = @"Local\LoxoneStatistik-42BCA5F1";

    [STAThread]
    private static void Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        if (args.Length == 5 && args[0] == "--test" && args[1] == "--state-path" && args[3] == "--test-url")
        {
            using (var ui = new WindowsFormsSynchronizationContext())
            using (var server = new LocalServer(Path.GetFullPath(args[2]),
                delegate { ui.Post(delegate { Application.ExitThread(); }, null); }))
            {
                File.WriteAllText(Path.GetFullPath(args[4]), server.Origin);
                Application.Run();
            }
            return;
        }

        try
        {
            RunApplication();
        }
        catch (Exception error)
        {
            MessageBox.Show("Die Anwendung konnte nicht gestartet werden.\n\n" + error.Message,
                AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private static void RunApplication()
    {
        bool firstInstance;
        using (var activate = new EventWaitHandle(false, EventResetMode.AutoReset, AppKey + "-Open"))
        using (var instance = new Mutex(true, AppKey, out firstInstance))
        {
            if (!firstInstance)
            {
                activate.Set();
                return;
            }

            var statePath = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Loxone-Statistik", "state.json");

            using (var ui = new WindowsFormsSynchronizationContext())
            using (var server = new LocalServer(statePath,
                delegate { ui.Post(delegate { Application.ExitThread(); }, null); }))
            using (var menu = new ContextMenuStrip())
            using (var appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath))
            using (var tray = new NotifyIcon())
            {
                Action open = delegate
                {
                    server.AllowTabToOpen();
                    OpenBrowser(server.Origin + "/");
                };
                menu.Items.Add("Im Browser öffnen", null, delegate { open(); });
                menu.Items.Add("Beenden", null, delegate { Application.ExitThread(); });

                tray.Icon = appIcon ?? SystemIcons.Application;
                tray.Text = AppName;
                tray.ContextMenuStrip = menu;
                tray.DoubleClick += delegate { open(); };
                tray.Visible = true;

                var reopen = ThreadPool.RegisterWaitForSingleObject(
                    activate, delegate { open(); }, null, Timeout.Infinite, false);
                try
                {
                    open();
                    Application.Run();
                }
                finally
                {
                    reopen.Unregister(null);
                    tray.Visible = false;
                }
            }
        }
    }

    private static void OpenBrowser(string url)
    {
        try
        {
            using (Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }))
            {
            }
        }
        catch (Exception error)
        {
            MessageBox.Show("Der Standardbrowser konnte nicht automatisch geöffnet werden.\n\n" +
                "Öffne diese Adresse im Browser:\n" + url + "\n\n" + error.Message,
                AppName, MessageBoxButtons.OK, MessageBoxIcon.Information);
        }
    }
#endif
}

internal sealed class LocalServer : IDisposable
{
    private const int MaxHeaderBytes = 16 * 1024;
    private const int MaxStateBytes = 64 * 1024 * 1024;
    private const int MaxConnections = 32;
    private const int TabCloseGraceMs = 5000;
    private const int TabOpenGraceMs = 20000;
    private static readonly UTF8Encoding Utf8 = new UTF8Encoding(false, true);

    private readonly TcpListener listener;
    private readonly string host;
    private readonly string stateDirectory;
    private readonly string stateBaseName;
    private readonly Dictionary<int, ViewFiles> views = new Dictionary<int, ViewFiles>();
    private readonly Dictionary<int, int> connectedViews = new Dictionary<int, int>();
    private readonly Dictionary<int, long> reservedViews = new Dictionary<int, long>();
    private readonly Action shutdown;
    private readonly object stateLock = new object();
    private readonly object lifetimeLock = new object();
    private readonly Stopwatch lifetimeClock = Stopwatch.StartNew();
    private readonly System.Threading.Timer idleTimer;
    private readonly Dictionary<string, Asset> assets = new Dictionary<string, Asset>(StringComparer.Ordinal)
    {
        { "/", new Asset("index.html", "text/html; charset=utf-8") },
        { "/index.html", new Asset("index.html", "text/html; charset=utf-8") },
        { "/vergleich", new Asset("index.html", "text/html; charset=utf-8") },
        { "/style.css", new Asset("style.css", "text/css; charset=utf-8") },
        { "/parser.js", new Asset("parser.js", "text/javascript; charset=utf-8") },
        { "/chart.js", new Asset("chart.js", "text/javascript; charset=utf-8") },
        { "/app.js", new Asset("app.js", "text/javascript; charset=utf-8") },
        { "/LICENSE", new Asset("LICENSE", "text/plain; charset=utf-8") },
        { "/LICENSE.de", new Asset("LICENSE.de", "text/plain; charset=utf-8") },
        { "/LOGO-LICENSE.md", new Asset("LOGO-LICENSE.md", "text/plain; charset=utf-8") },
        { "/bitfux-logo.png", new Asset("bitfux_logo.png", "image/png") },
        { "/favicon-16.png", new Asset("Favicon_16x16.png", "image/png") },
        { "/favicon-32.png", new Asset("Favicon_32x32.png", "image/png") }
    };
    private int connections;
    private int shutdownRequested;
    private int activeWrites;
    private long idleDeadline;
    private bool disposed;

    public LocalServer(string statePath, Action shutdown)
    {
        stateDirectory = Path.GetDirectoryName(statePath);
        stateBaseName = Path.GetFileNameWithoutExtension(statePath);
        views.Add(1, new ViewFiles(statePath, Path.Combine(stateDirectory, stateBaseName + "-achsen.json")));
        this.shutdown = shutdown;
        listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start(MaxConnections);
        idleTimer = new System.Threading.Timer(ExitWhenIdle, null, Timeout.Infinite, Timeout.Infinite);
        host = "127.0.0.1:" + ((IPEndPoint)listener.LocalEndpoint).Port.ToString(CultureInfo.InvariantCulture);
        Origin = "http://" + host;
        var thread = new Thread(Listen) { IsBackground = true, Name = Launcher.AppName + " HTTP" };
        thread.Start();
    }

    public string Origin { get; private set; }

    public void Dispose()
    {
        lock (lifetimeLock)
        {
            disposed = true;
            idleTimer.Dispose();
        }
        listener.Stop();
    }

    public void AllowTabToOpen()
    {
        lock (lifetimeLock)
        {
            if (!disposed && idleDeadline != 0)
                StartIdleGrace();
        }
    }

    private void StartIdleGrace()
    {
        idleDeadline = lifetimeClock.ElapsedMilliseconds + TabCloseGraceMs;
        idleTimer.Change(TabCloseGraceMs, Timeout.Infinite);
    }

    private void ExitWhenIdle(object unused)
    {
        lock (lifetimeLock)
        {
            if (disposed || connectedViews.Count != 0 || idleDeadline == 0)
                return;
            long now = lifetimeClock.ElapsedMilliseconds;
            long remaining = idleDeadline - now;
            foreach (long deadline in reservedViews.Values)
                remaining = Math.Max(remaining, deadline - now);
            if (remaining > 0 || activeWrites != 0)
                idleTimer.Change(remaining > 0 ? (int)remaining : 1000, Timeout.Infinite);
            else
                RequestShutdown();
        }
    }

    private void RequestShutdown()
    {
        if (Interlocked.Exchange(ref shutdownRequested, 1) == 0)
            shutdown();
    }

    private void Listen()
    {
        while (true)
        {
            TcpClient client;
            try
            {
                client = listener.AcceptTcpClient();
            }
            catch (SocketException)
            {
                return;
            }
            catch (ObjectDisposedException)
            {
                return;
            }

            if (Interlocked.Increment(ref connections) > MaxConnections)
            {
                client.Close();
                Interlocked.Decrement(ref connections);
                continue;
            }

            ThreadPool.QueueUserWorkItem(async delegate { await Serve(client); });
        }
    }

    private async Task Serve(TcpClient client)
    {
        bool counted = true;
        using (client)
        {
            client.ReceiveTimeout = 5000;
            client.SendTimeout = 5000;
            using (var network = client.GetStream())
            using (var input = new BufferedStream(network))
            {
                try
                {
                    var request = ReadRequest(input);
                    if (request == null)
                        return;
                    if (request.Header("Host") != host || request.Header("Sec-Fetch-Site") == "cross-site")
                        throw new HttpError("403 Forbidden");
                    int number;
                    if (TryViewNumber(request.Path, "/tab/", out number))
                    {
                        string handshake = TabHandshake(request);
                        Interlocked.Decrement(ref connections);
                        counted = false;
                        await FollowTab(network, number, handshake);
                    }
                    else
                        Respond(request, input, network);
                }
                catch (HttpError error)
                {
                    TryError(network, error.Status);
                }
                catch (IOException)
                {
                    TryError(network, "500 Internal Server Error");
                }
                catch (UnauthorizedAccessException)
                {
                    TryError(network, "500 Internal Server Error");
                }
                finally
                {
                    if (counted)
                        Interlocked.Decrement(ref connections);
                }
            }
        }
    }

    private static Request ReadRequest(Stream input)
    {
        var header = new List<byte>();
        while (header.Count < MaxHeaderBytes)
        {
            int next = input.ReadByte();
            if (next == -1)
                return null;

            header.Add((byte)next);
            int count = header.Count;
            if (count >= 4 && header[count - 4] == 13 && header[count - 3] == 10 &&
                header[count - 2] == 13 && header[count - 1] == 10)
            {
                var lines = Encoding.ASCII.GetString(header.ToArray())
                    .Split(new[] { "\r\n" }, StringSplitOptions.RemoveEmptyEntries);
                if (lines.Length == 0)
                    throw new HttpError("400 Bad Request");

                var parts = lines[0].Split(' ');
                if (parts.Length != 3 || (parts[2] != "HTTP/1.1" && parts[2] != "HTTP/1.0"))
                    throw new HttpError("400 Bad Request");

                var request = new Request { Method = parts[0], Path = parts[1] };
                for (int i = 1; i < lines.Length; i++)
                {
                    int separator = lines[i].IndexOf(':');
                    if (separator <= 0)
                        throw new HttpError("400 Bad Request");
                    string name = lines[i].Substring(0, separator);
                    string value = lines[i].Substring(separator + 1).Trim();
                    if (request.Headers.ContainsKey(name))
                        throw new HttpError("400 Bad Request");
                    request.Headers.Add(name, value);
                }
                return request;
            }
        }
        throw new HttpError("431 Request Header Fields Too Large");
    }

    private void Respond(Request request, Stream input, Stream output)
    {
        if (request.Path == "/open-storage")
        {
            if (request.Method != "POST")
                throw new HttpError("405 Method Not Allowed");
            if (request.Header("Origin") != Origin || request.Header("Sec-Fetch-Site") != "same-origin")
                throw new HttpError("403 Forbidden");
            OpenStorageFolder();
            Send(output, "204 No Content", "text/plain", new byte[0]);
            return;
        }

        if (request.Path == "/shutdown")
        {
            if (request.Method != "POST")
                throw new HttpError("405 Method Not Allowed");
            if (request.Header("Origin") != Origin || request.Header("Sec-Fetch-Site") != "same-origin")
                throw new HttpError("403 Forbidden");
            Send(output, "204 No Content", "text/plain", new byte[0]);
            output.Flush();
            RequestShutdown();
            return;
        }

        int source;
        if (TryViewNumber(request.Path, "/views/", out source))
        {
            if (request.Method != "POST")
                throw new HttpError("405 Method Not Allowed");
            if (request.Header("Origin") != Origin || request.Header("Sec-Fetch-Site") != "same-origin")
                throw new HttpError("403 Forbidden");
            int number = OpenView(source);
            string path = number == 2 ? "/vergleich" : "/ansicht/" + number.ToString(CultureInfo.InvariantCulture);
            Send(output, "201 Created", "text/plain; charset=utf-8", Utf8.GetBytes(path));
            return;
        }

        int numberForState;
        bool dataRoute = TryStateRoute(request.Path, "/state", out numberForState);
        if (dataRoute || TryStateRoute(request.Path, "/axes", out numberForState))
        {
            SavedView view;
            lock (stateLock)
            {
                var files = GetView(numberForState);
                if (numberForState == 2 && request.Method == "GET")
                    InitializeView(files, GetView(1));
                view = dataRoute ? files.Data : files.Axes;
            }
            if (request.Method == "GET")
            {
                byte[] state;
                string tag;
                lock (stateLock)
                {
                    state = ReadState(view);
                    tag = view.Tag;
                }
                Send(output, "200 OK", "application/json; charset=utf-8", state, etag: tag);
                return;
            }
            if (request.Method == "PUT")
            {
                lock (lifetimeLock)
                    activeWrites++;
                try
                {
                    SaveState(request, input, output, view);
                }
                finally
                {
                    lock (lifetimeLock)
                        activeWrites--;
                }
                return;
            }
            throw new HttpError("405 Method Not Allowed");
        }

        if (request.Method != "GET" && request.Method != "HEAD")
            throw new HttpError("405 Method Not Allowed");

        Asset asset;
        int numberedPage;
        if (TryViewNumber(request.Path, "/ansicht/", out numberedPage) && numberedPage >= 3)
            asset = assets["/"];
        else if (!assets.TryGetValue(request.Path, out asset))
            throw new HttpError("404 Not Found");

        Send(output, "200 OK", asset.ContentType, asset.Data, request.Method == "HEAD");
    }

    private void OpenStorageFolder()
    {
        Directory.CreateDirectory(stateDirectory);
#if BITFUX_MACOS
        Launcher.OpenInMac(stateDirectory);
#else
        string explorer = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe");
        try
        {
            using (Process.Start(new ProcessStartInfo(explorer, "\"" + stateDirectory + "\"") { UseShellExecute = false }))
            {
            }
        }
        catch (System.ComponentModel.Win32Exception)
        {
            throw new HttpError("500 Internal Server Error");
        }
#endif
    }

    private static bool TryViewNumber(string path, string prefix, out int number)
    {
        number = 0;
        return path.StartsWith(prefix, StringComparison.Ordinal) &&
            int.TryParse(path.Substring(prefix.Length), NumberStyles.None, CultureInfo.InvariantCulture, out number) &&
            number > 0;
    }

    private static bool TryStateRoute(string path, string route, out int number)
    {
        if (path == route)
        {
            number = 1;
            return true;
        }
        if (path == route + "/vergleich")
        {
            number = 2;
            return true;
        }
        return TryViewNumber(path, route + "/", out number) && number >= 3;
    }

    private ViewFiles GetView(int number)
    {
        ViewFiles files;
        if (!views.TryGetValue(number, out files))
        {
            string key = number == 2 ? "-vergleich" : "-ansicht-" + number.ToString(CultureInfo.InvariantCulture);
            files = new ViewFiles(Path.Combine(stateDirectory, stateBaseName + key + ".json"),
                Path.Combine(stateDirectory, stateBaseName + key + "-achsen.json"));
            views.Add(number, files);
        }
        return files;
    }

    private int OpenView(int source)
    {
        int number = 2;
        lock (lifetimeLock)
        {
            long now = lifetimeClock.ElapsedMilliseconds;
            long reservedUntil;
            while (connectedViews.ContainsKey(number) ||
                (reservedViews.TryGetValue(number, out reservedUntil) && reservedUntil > now))
                number++;
            reservedViews[number] = now + TabOpenGraceMs;
            activeWrites++;
        }
        try
        {
            lock (stateLock)
                InitializeView(GetView(number), GetView(source));
            return number;
        }
        catch
        {
            lock (lifetimeLock)
                reservedViews.Remove(number);
            throw;
        }
        finally
        {
            lock (lifetimeLock)
                activeWrites--;
        }
    }

    private static void InitializeView(ViewFiles target, ViewFiles source)
    {
        if (File.Exists(target.Data.FilePath))
            return;
        byte[] data = ReadState(source.Data);
        if (!File.Exists(target.Axes.FilePath) && File.Exists(source.Axes.FilePath))
            WriteState(target.Axes, ReadState(source.Axes));
        WriteState(target.Data, data);
    }

    private string TabHandshake(Request request)
    {
        if (request.Method != "GET")
            throw new HttpError("405 Method Not Allowed");
        if (request.Header("Origin") != Origin)
            throw new HttpError("403 Forbidden");
        byte[] key;
        try
        {
            key = Convert.FromBase64String(request.Header("Sec-WebSocket-Key"));
        }
        catch (FormatException)
        {
            throw new HttpError("400 Bad Request");
        }
        if (key.Length != 16 || request.Header("Sec-WebSocket-Version") != "13" ||
            !request.Header("Upgrade").Equals("websocket", StringComparison.OrdinalIgnoreCase) ||
            !Array.Exists(request.Header("Connection").Split(','), value =>
                value.Trim().Equals("upgrade", StringComparison.OrdinalIgnoreCase)))
            throw new HttpError("400 Bad Request");
        using (var sha = SHA1.Create())
        {
            string hashInput = request.Header("Sec-WebSocket-Key") + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
            return "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n" +
                "Sec-WebSocket-Accept: " + Convert.ToBase64String(sha.ComputeHash(Encoding.ASCII.GetBytes(hashInput))) +
                "\r\n\r\n";
        }
    }

    private async Task FollowTab(Stream stream, int number, string handshake)
    {
        lock (lifetimeLock)
        {
            if (disposed)
                return;
            int count;
            connectedViews.TryGetValue(number, out count);
            connectedViews[number] = count + 1;
            reservedViews.Remove(number);
            idleDeadline = 0;
            idleTimer.Change(Timeout.Infinite, Timeout.Infinite);
        }
        try
        {
            byte[] response = Encoding.ASCII.GetBytes(handshake);
            await stream.WriteAsync(response, 0, response.Length);
            await ReadTabFrames(stream);
        }
        catch (IOException)
        {
        }
        finally
        {
            lock (lifetimeLock)
            {
                int count = connectedViews[number] - 1;
                if (count == 0)
                {
                    connectedViews.Remove(number);
                    reservedViews[number] = lifetimeClock.ElapsedMilliseconds + TabCloseGraceMs;
                }
                else
                    connectedViews[number] = count;
                if (!disposed && connectedViews.Count == 0)
                    StartIdleGrace();
            }
        }
    }

    private static async Task ReadTabFrames(Stream stream)
    {
        // The tab channel only needs WebSocket control frames, with at most 125 bytes of payload.
        var buffer = new byte[129];
        var reply = new byte[127];
        while (await ReadBytes(stream, buffer, 2))
        {
            int opcode = buffer[0] & 15;
            int length = buffer[1] & 127;
            if ((buffer[0] & 240) != 128 || (buffer[1] & 128) == 0 || length > 125 ||
                (opcode != 8 && opcode != 9 && opcode != 10))
                return;
            if (!await ReadBytes(stream, buffer, length + 4))
                return;
            if (opcode != 10)
            {
                reply[0] = opcode == 8 ? (byte)136 : (byte)138;
                reply[1] = (byte)length;
                for (int i = 0; i < length; i++)
                    reply[i + 2] = (byte)(buffer[i + 4] ^ buffer[i % 4]);
                await stream.WriteAsync(reply, 0, length + 2);
            }
            if (opcode == 8)
                return;
        }
    }

    private static async Task<bool> ReadBytes(Stream stream, byte[] buffer, int count)
    {
        int offset = 0;
        while (offset < count)
        {
            int read = await stream.ReadAsync(buffer, offset, count - offset);
            if (read == 0)
                return false;
            offset += read;
        }
        return true;
    }

    private static byte[] ReadState(SavedView view)
    {
        var file = new FileInfo(view.FilePath);
        if (!file.Exists)
            return Utf8.GetBytes("{}");
        if (file.Length > MaxStateBytes)
            throw new HttpError("500 Internal Server Error");
        return File.ReadAllBytes(view.FilePath);
    }

    private static void WriteState(SavedView view, byte[] data)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(view.FilePath));
        string staging = view.FilePath + ".tmp";
        try
        {
            File.WriteAllBytes(staging, data);
            if (File.Exists(view.FilePath))
                File.Replace(staging, view.FilePath, null);
            else
                File.Move(staging, view.FilePath);
        }
        finally
        {
            File.Delete(staging);
        }
    }

    private void SaveState(Request request, Stream input, Stream output, SavedView view)
    {
        if (request.Header("Origin") != Origin)
            throw new HttpError("403 Forbidden");

        string mediaType = request.Header("Content-Type").Split(';')[0].Trim();
        if (!mediaType.Equals("application/json", StringComparison.OrdinalIgnoreCase))
            throw new HttpError("415 Unsupported Media Type");
        if (request.Headers.ContainsKey("Transfer-Encoding"))
            throw new HttpError("400 Bad Request");

        long length;
        if (!long.TryParse(request.Header("Content-Length"), NumberStyles.None,
            CultureInfo.InvariantCulture, out length) || length < 2)
            throw new HttpError("400 Bad Request");
        if (length > MaxStateBytes)
            throw new HttpError("413 Payload Too Large");

        if (request.Header("Expect").Equals("100-continue", StringComparison.OrdinalIgnoreCase))
        {
            byte[] interim = Encoding.ASCII.GetBytes("HTTP/1.1 100 Continue\r\n\r\n");
            output.Write(interim, 0, interim.Length);
        }

        var data = new byte[(int)length];
        int offset = 0;
        while (offset < data.Length)
        {
            int read = input.Read(data, offset, data.Length - offset);
            if (read == 0)
                throw new HttpError("400 Bad Request");
            offset += read;
        }

        ValidateJsonObject(data);
        string tag;
        lock (stateLock)
        {
            if (request.Header("If-Match") != view.Tag)
                throw new HttpError("412 Precondition Failed");
            WriteState(view, data);
            view.Revision++;
            tag = view.Tag;
        }

        Send(output, "204 No Content", "application/json; charset=utf-8", new byte[0], etag: tag);
    }

    private static void ValidateJsonObject(byte[] data)
    {
#if BITFUX_MACOS
        try
        {
            using (var document = JsonDocument.Parse(data, new JsonDocumentOptions { MaxDepth = 32 }))
            {
                if (document.RootElement.ValueKind != JsonValueKind.Object)
                    throw new HttpError("400 Bad Request");
            }
        }
        catch (JsonException)
        {
            throw new HttpError("400 Bad Request");
        }
#else
        try
        {
            var serializer = new JavaScriptSerializer { MaxJsonLength = MaxStateBytes, RecursionLimit = 32 };
            if (!(serializer.DeserializeObject(Utf8.GetString(data)) is Dictionary<string, object>))
                throw new HttpError("400 Bad Request");
        }
        catch (ArgumentException)
        {
            throw new HttpError("400 Bad Request");
        }
        catch (InvalidOperationException)
        {
            throw new HttpError("400 Bad Request");
        }
#endif
    }

    private void TryError(Stream output, string status)
    {
        try
        {
            Send(output, status, "text/plain; charset=utf-8", Utf8.GetBytes(status));
        }
        catch (IOException)
        {
        }
    }

    private void Send(Stream output, string status, string contentType, byte[] body, bool head = false,
        string etag = null)
    {
        string lengthHeader = status == "204 No Content"
            ? ""
            : "Content-Length: " + body.Length.ToString(CultureInfo.InvariantCulture) + "\r\n";
        string headers = "HTTP/1.1 " + status + "\r\n" +
            "Content-Type: " + contentType + "\r\n" + lengthHeader +
            (etag != null ? "ETag: " + etag + "\r\n" : "") +
            "Connection: close\r\n" +
            "Cache-Control: no-store\r\n" +
            "X-Content-Type-Options: nosniff\r\n" +
            "Referrer-Policy: no-referrer\r\n" +
            "Cross-Origin-Resource-Policy: same-origin\r\n" +
            "Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; " +
            "connect-src 'self' ws://" + host + "; font-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'\r\n\r\n";

        byte[] preamble = Encoding.ASCII.GetBytes(headers);
        output.Write(preamble, 0, preamble.Length);
        if (!head && body.Length > 0)
            output.Write(body, 0, body.Length);
    }

    private sealed class ViewFiles
    {
        public readonly SavedView Data;
        public readonly SavedView Axes;

        public ViewFiles(string dataPath, string axesPath)
        {
            Data = new SavedView(dataPath);
            Axes = new SavedView(axesPath);
        }
    }

    private sealed class SavedView
    {
        public readonly string FilePath;
        public long Revision;

        public SavedView(string filePath)
        {
            FilePath = filePath;
        }

        public string Tag
        {
            get { return "\"" + Revision.ToString(CultureInfo.InvariantCulture) + "\""; }
        }
    }

    private sealed class Request
    {
        public string Method;
        public string Path;
        public readonly Dictionary<string, string> Headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        public string Header(string key)
        {
            string value;
            return Headers.TryGetValue(key, out value) ? value : "";
        }
    }

    private sealed class Asset
    {
        public readonly byte[] Data;
        public readonly string ContentType;

        public Asset(string resourceName, string contentType)
        {
            ContentType = contentType;
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(resourceName))
            using (var data = new MemoryStream())
            {
                if (stream == null)
                    throw new InvalidOperationException("Fehlende Programmdatei: " + resourceName);
                stream.CopyTo(data);
                Data = data.ToArray();
            }
        }
    }

    private sealed class HttpError : Exception
    {
        public readonly string Status;

        public HttpError(string status)
        {
            Status = status;
        }
    }
}
