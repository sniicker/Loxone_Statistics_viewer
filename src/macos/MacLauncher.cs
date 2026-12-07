using System;
using System.Diagnostics;
using System.IO;
using System.Threading;

internal static partial class Launcher
{
    private static int Main(string[] args)
    {
        try
        {
            if (args.Length == 5 && args[0] == "--test" && args[1] == "--state-path" && args[3] == "--test-url")
            {
                using (var stop = new ManualResetEvent(false))
                using (var server = new LocalServer(Path.GetFullPath(args[2]), delegate { stop.Set(); }))
                {
                    File.WriteAllText(Path.GetFullPath(args[4]), server.Origin);
                    stop.WaitOne();
                }
                return 0;
            }

            var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            var directory = Path.Combine(home, "Library", "Application Support", AppName);
            Directory.CreateDirectory(directory);
            RunMacApplication(directory);
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(AppName + ": " + error.Message);
            return 1;
        }
    }

    private static void RunMacApplication(string directory)
    {
        string originPath = Path.Combine(directory, "session.url");
        FileStream instance;
        try
        {
            instance = File.Open(Path.Combine(directory, "instance.lock"), FileMode.OpenOrCreate,
                FileAccess.ReadWrite, FileShare.None);
        }
        catch (IOException)
        {
            ReopenBrowser(originPath);
            return;
        }

        using (instance)
        {
            File.Delete(originPath);
            try
            {
                using (var stop = new ManualResetEvent(false))
                using (var server = new LocalServer(Path.Combine(directory, "state.json"), delegate { stop.Set(); }))
                {
                    File.WriteAllText(originPath, server.Origin);
                    OpenInMac(server.Origin + "/");
                    stop.WaitOne();
                }
            }
            finally
            {
                File.Delete(originPath);
            }
        }
    }

    private static void ReopenBrowser(string originPath)
    {
        for (int attempt = 0; attempt < 20; attempt++)
        {
            if (File.Exists(originPath) &&
                Uri.TryCreate(File.ReadAllText(originPath), UriKind.Absolute, out Uri origin) &&
                origin.Scheme == "http" && origin.Host == "127.0.0.1" &&
                origin.UserInfo.Length == 0 && origin.PathAndQuery == "/" && origin.Fragment.Length == 0)
            {
                OpenInMac(origin.AbsoluteUri);
                return;
            }
            Thread.Sleep(100);
        }
        throw new IOException("Die laufende App konnte nicht im Browser geöffnet werden.");
    }

    internal static void OpenInMac(string target)
    {
        var startInfo = new ProcessStartInfo("/usr/bin/open") { UseShellExecute = false };
        startInfo.ArgumentList.Add(target);
        try
        {
            using (var process = Process.Start(startInfo))
            {
                process.WaitForExit();
                if (process.ExitCode != 0)
                    throw new IOException("macOS konnte das Ziel nicht öffnen.");
            }
        }
        catch (System.ComponentModel.Win32Exception error)
        {
            throw new IOException("macOS konnte das Ziel nicht öffnen.", error);
        }
    }
}
