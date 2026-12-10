using System.Diagnostics;
using System.Drawing;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Windows.Forms;
using Windows.Media.Control;

namespace StreamMediaBridge;

internal static class Program
{
    private static string _priority = "spotify";
    private static string _lastTrackKey = "";
    private static string _cachedCoverBase64 = "";
    private static GlobalSystemMediaTransportControlsSessionManager? _sessionManager;
    private static HttpListener? _listener;
    private static NotifyIcon? _trayIcon;
    private static ContextMenuStrip? _trayMenu;
    private static ToolStripMenuItem? _priorityMenuItem;

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        _listener = new HttpListener();
        _listener.Prefixes.Add("http://localhost:5123/");

        try
        {
            _listener.Start();
        }
        catch
        {
            MessageBox.Show(
                "Wolfy FM Bridge ya se está ejecutando en la bandeja del sistema.",
                "Wolfy FM Bridge",
                MessageBoxButtons.OK,
                MessageBoxIcon.Information
            );
            return;
        }

        SetupTrayIcon();
        _ = Task.Run(RunServerAsync);

        Application.Run();
    }

    private static void SetupTrayIcon()
    {
        _trayMenu = new ContextMenuStrip();

        var headerItem = new ToolStripMenuItem("Wolfy FM Bridge (Activo)") { Enabled = false };
        _priorityMenuItem = new ToolStripMenuItem("Prioridad: Spotify (Cambiar)", null, (_, _) =>
        {
            _priority = (_priority == "spotify") ? "youtube" : "spotify";
            _lastTrackKey = "";
            _cachedCoverBase64 = "";
            UpdateTrayLabels();
        });

        var refreshItem = new ToolStripMenuItem("Refrescar caché", null, (_, _) =>
        {
            _lastTrackKey = "";
            _cachedCoverBase64 = "";
        });

        var openOverlayItem = new ToolStripMenuItem("Abrir overlay en navegador", null, (_, _) =>
        {
            string htmlPath = Path.Combine(AppContext.BaseDirectory, "overlay", "index.html");
            if (!File.Exists(htmlPath))
                htmlPath = @"C:\Users\Wolfy\Streams\StreamMediaBridge\overlay\index.html";

            if (File.Exists(htmlPath))
                Process.Start(new ProcessStartInfo(htmlPath) { UseShellExecute = true });
        });

        var exitItem = new ToolStripMenuItem("Salir", null, (_, _) => ExitApplication());

        _trayMenu.Items.Add(headerItem);
        _trayMenu.Items.Add(new ToolStripSeparator());
        _trayMenu.Items.Add(_priorityMenuItem);
        _trayMenu.Items.Add(refreshItem);
        _trayMenu.Items.Add(openOverlayItem);
        _trayMenu.Items.Add(new ToolStripSeparator());
        _trayMenu.Items.Add(exitItem);

        _trayIcon = new NotifyIcon
        {
            Icon = LoadOrCreateRetroIcon(),
            Text = "Wolfy FM Bridge • Prioridad: Spotify",
            ContextMenuStrip = _trayMenu,
            Visible = true
        };

        _trayIcon.DoubleClick += (_, _) =>
        {
            _priority = (_priority == "spotify") ? "youtube" : "spotify";
            _lastTrackKey = "";
            _cachedCoverBase64 = "";
            UpdateTrayLabels();
        };
    }

    private static void UpdateTrayLabels()
    {
        if (_trayMenu == null || _priorityMenuItem == null || _trayIcon == null) return;

        void Apply()
        {
            string label = _priority == "youtube" ? "YouTube" : "Spotify";
            _priorityMenuItem.Text = $"Prioridad: {label} (Cambiar)";
            _trayIcon.Text = $"Wolfy FM Bridge • Prioridad: {label}";
        }

        if (_trayMenu.InvokeRequired)
            _trayMenu.Invoke(Apply);
        else
            Apply();
    }

    private static Icon LoadOrCreateRetroIcon()
    {
        string customIco = Path.Combine(AppContext.BaseDirectory, "icon.ico");
        if (File.Exists(customIco))
        {
            try { return new Icon(customIco); } catch { }
        }

        using var bmp = new Bitmap(16, 16);
        using (var g = Graphics.FromImage(bmp))
        {
            g.Clear(Color.Transparent);
            g.FillRectangle(new SolidBrush(Color.FromArgb(192, 192, 192)), 1, 2, 14, 12);
            g.DrawRectangle(Pens.Black, 1, 2, 13, 11);
            g.FillRectangle(new SolidBrush(Color.FromArgb(0, 0, 128)), 3, 4, 10, 6);
            g.FillRectangle(Brushes.Cyan, 5, 6, 2, 2);
            g.FillRectangle(Brushes.HotPink, 9, 6, 2, 2);
            g.FillRectangle(Brushes.DimGray, 4, 11, 8, 2);
        }

        return Icon.FromHandle(bmp.GetHicon());
    }

    private static void ExitApplication()
    {
        if (_trayIcon != null)
        {
            _trayIcon.Visible = false;
            _trayIcon.Dispose();
        }

        try { _listener?.Stop(); } catch { }
        Application.Exit();
    }

    private static async Task RunServerAsync()
    {
        _sessionManager = await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();

        while (_listener != null && _listener.IsListening)
        {
            HttpListenerContext context;
            try
            {
                context = await _listener.GetContextAsync();
            }
            catch
            {
                break;
            }

            var response = context.Response;
            response.Headers.Add("Access-Control-Allow-Origin", "*");
            response.Headers.Add("Cache-Control", "no-store, no-cache, must-revalidate");
            response.ContentType = "application/json; charset=utf-8";

            string path = context.Request.Url?.AbsolutePath.ToLowerInvariant() ?? "/";

            if (path == "/refresh")
            {
                _lastTrackKey = "";
                _cachedCoverBase64 = "";
            }
            else if (path == "/priority")
            {
                string? requested = context.Request.QueryString["source"]?.ToLowerInvariant();
                if (requested == "spotify" || requested == "youtube")
                    _priority = requested;
                else
                    _priority = (_priority == "spotify") ? "youtube" : "spotify";

                _lastTrackKey = "";
                _cachedCoverBase64 = "";
                UpdateTrayLabels();
            }

            var activeSession = GetBestSession();

            if (activeSession != null)
            {
                try
                {
                    if (path == "/toggle")
                        await activeSession.TryTogglePlayPauseAsync();
                    else if (path == "/next")
                        await activeSession.TrySkipNextAsync();
                    else if (path == "/prev")
                        await activeSession.TrySkipPreviousAsync();
                    else if (path == "/seek")
                    {
                        string? posParam = context.Request.QueryString["pos"];
                        if (double.TryParse(posParam, out double targetSeconds))
                        {
                            await activeSession.TryChangePlaybackPositionAsync(TimeSpan.FromSeconds(targetSeconds).Ticks);
                        }
                    }
                }
                catch { }
            }

            var payload = await GetCurrentMediaAsync(activeSession);
            string json = JsonSerializer.Serialize(payload);
            byte[] buffer = Encoding.UTF8.GetBytes(json);

            response.ContentLength64 = buffer.Length;
            await response.OutputStream.WriteAsync(buffer, 0, buffer.Length);
            response.Close();
        }
    }

    private static bool IsPlaying(GlobalSystemMediaTransportControlsSession s) =>
        s.GetPlaybackInfo().PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;

    private static bool MatchesSource(GlobalSystemMediaTransportControlsSession s, string target)
    {
        string appId = (s.SourceAppUserModelId ?? "").ToLowerInvariant();
        bool isSpotify = appId.Contains("spotify");

        if (target == "spotify") return isSpotify;
        if (target == "youtube") return !isSpotify;
        return false;
    }

    private static GlobalSystemMediaTransportControlsSession? GetBestSession()
    {
        if (_sessionManager == null) return null;
        var sessions = _sessionManager.GetSessions();

        var prioritizedPlaying = sessions.FirstOrDefault(s => IsPlaying(s) && MatchesSource(s, _priority));
        if (prioritizedPlaying != null) return prioritizedPlaying;

        var prioritizedAny = sessions.FirstOrDefault(s => MatchesSource(s, _priority));
        if (prioritizedAny != null) return prioritizedAny;

        var anyPlaying = sessions.FirstOrDefault(IsPlaying);
        if (anyPlaying != null) return anyPlaying;

        return _sessionManager.GetCurrentSession();
    }

    private static async Task<object> GetCurrentMediaAsync(GlobalSystemMediaTransportControlsSession? session)
    {
        if (session == null)
        {
            return new { active = false, priority = _priority };
        }

        var props = await session.TryGetMediaPropertiesAsync();
        var playback = session.GetPlaybackInfo();
        var timeline = session.GetTimelineProperties();

        string title = string.IsNullOrWhiteSpace(props.Title) ? "Sin título" : props.Title;
        string artist = string.IsNullOrWhiteSpace(props.Artist) ? "Artista desconocido" : props.Artist;

        // Spotify Desktop solo envía el primer artista por SMTC; extraer todos desde el título de ventana
        string appId = (session.SourceAppUserModelId ?? "").ToLowerInvariant();
        if (appId.Contains("spotify") && !string.IsNullOrWhiteSpace(props.Title))
        {
            string suffix = $" - {props.Title}";
            foreach (var proc in Process.GetProcessesByName("Spotify"))
            {
                using (proc)
                {
                    try
                    {
                        string winTitle = proc.MainWindowTitle;
                        if (!string.IsNullOrEmpty(winTitle) && winTitle.EndsWith(suffix, StringComparison.OrdinalIgnoreCase))
                        {
                            string allArtists = winTitle[..^suffix.Length].Trim();
                            if (!string.IsNullOrEmpty(allArtists))
                            {
                                artist = allArtists;
                            }
                            break;
                        }
                    }
                    catch { }
                }
            }
        }

        string trackKey = $"{session.SourceAppUserModelId}|{title}|{artist}";

        if (trackKey != _lastTrackKey)
        {
            _lastTrackKey = trackKey;
            _cachedCoverBase64 = "";

            if (props.Thumbnail != null)
            {
                try
                {
                    using var stream = await props.Thumbnail.OpenReadAsync();
                    using var netStream = stream.AsStreamForRead();
                    using var ms = new MemoryStream();
                    await netStream.CopyToAsync(ms);
                    string base64 = Convert.ToBase64String(ms.ToArray());
                    _cachedCoverBase64 = $"data:{stream.ContentType};base64,{base64}";
                }
                catch
                {
                    _cachedCoverBase64 = "";
                }
            }
        }

        bool isPlaying = playback.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;

        TimeSpan realPosition = timeline.Position;
        if (isPlaying && timeline.LastUpdatedTime != DateTimeOffset.MinValue)
        {
            TimeSpan elapsed = DateTimeOffset.Now - timeline.LastUpdatedTime;
            if (elapsed.TotalSeconds > 0)
            {
                realPosition += elapsed;
            }
        }

        if (timeline.EndTime > TimeSpan.Zero && realPosition > timeline.EndTime)
        {
            realPosition = timeline.EndTime;
        }

        return new
        {
            active = true,
            isPlaying,
            priority = _priority,
            title,
            artist,
            positionSeconds = Math.Max(0, (int)realPosition.TotalSeconds),
            durationSeconds = Math.Max(0, (int)timeline.EndTime.TotalSeconds),
            cover = _cachedCoverBase64
        };
    }
}