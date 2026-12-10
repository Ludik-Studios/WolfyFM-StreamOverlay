using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Windows.Forms;
using Windows.Media.Control;

namespace StreamMediaBridge;

internal static class Program
{
    private static string _priority = "spotify";
    private static string _lastTrackKey = "";
    private static string _cachedArtist = "";
    private static string _cachedCoverBase64 = "";
    private static readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(4) };

    private static GlobalSystemMediaTransportControlsSessionManager? _sessionManager;
    private static HttpListener? _listener;
    private static NotifyIcon? _trayIcon;
    private static ContextMenuStrip? _trayMenu;
    private static ToolStripMenuItem? _priorityMenuItem;

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    private static extern int GetWindowTextLength(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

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
            ClearCache();
            UpdateTrayLabels();
        });

        var refreshItem = new ToolStripMenuItem("Refrescar caché", null, (_, _) => ClearCache());
        var openOverlayItem = new ToolStripMenuItem("Abrir overlay en navegador", null, (_, _) => OpenOverlayInBrowser());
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

        _trayIcon.DoubleClick += (_, _) => OpenOverlayInBrowser();
    }

    private static void OpenOverlayInBrowser()
    {
        string htmlPath = Path.Combine(AppContext.BaseDirectory, "overlay", "index.html");
        if (!File.Exists(htmlPath))
            htmlPath = @"C:\Users\Wolfy\Streams\StreamMediaBridge\overlay\index.html";

        if (File.Exists(htmlPath))
            Process.Start(new ProcessStartInfo(htmlPath) { UseShellExecute = true });
    }

    private static void ClearCache()
    {
        _lastTrackKey = "";
        _cachedArtist = "";
        _cachedCoverBase64 = "";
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
                ClearCache();
            }
            else if (path == "/priority")
            {
                string? requested = context.Request.QueryString["source"]?.ToLowerInvariant();
                if (requested == "spotify" || requested == "youtube")
                    _priority = requested;
                else
                    _priority = (_priority == "spotify") ? "youtube" : "spotify";

                ClearCache();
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

    private static string GetSpotifyWindowArtists(string songTitle)
    {
        if (string.IsNullOrWhiteSpace(songTitle)) return "";

        var spotifyPids = new HashSet<uint>();
        foreach (var proc in Process.GetProcessesByName("Spotify"))
        {
            using (proc)
            {
                spotifyPids.Add((uint)proc.Id);
            }
        }

        if (spotifyPids.Count == 0) return "";

        string foundArtists = "";
        string[] separators = [" - ", " – ", " — "];

        EnumWindows((hWnd, _) =>
        {
            GetWindowThreadProcessId(hWnd, out uint pid);
            if (!spotifyPids.Contains(pid)) return true;

            int len = GetWindowTextLength(hWnd);
            if (len == 0) return true;

            var sb = new StringBuilder(len + 1);
            GetWindowText(hWnd, sb, sb.Capacity);
            string winTitle = sb.ToString().Trim();

            foreach (string sep in separators)
            {
                string suffix = sep + songTitle;
                if (winTitle.EndsWith(suffix, StringComparison.OrdinalIgnoreCase))
                {
                    string candidate = winTitle[..^suffix.Length].Trim();
                    if (!string.IsNullOrEmpty(candidate) && !candidate.Equals("Spotify", StringComparison.OrdinalIgnoreCase))
                    {
                        foundArtists = candidate;
                        return false;
                    }
                }

                string prefix = songTitle + sep;
                if (winTitle.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                {
                    string candidate = winTitle[prefix.Length..].Trim();
                    if (!string.IsNullOrEmpty(candidate) && !candidate.Equals("Spotify", StringComparison.OrdinalIgnoreCase))
                    {
                        foundArtists = candidate;
                        return false;
                    }
                }
            }

            return true;
        }, IntPtr.Zero);

        return foundArtists;
    }

    private static async Task<(string artists, string coverBase64)> FetchCleanSpotifyMetadataAsync(string title, string baseArtist)
    {
        string resolvedArtists = "";
        string cleanCoverBase64 = "";

        // 1. Intentar obtener colaboradores y portada limpia desde Deezer
        try
        {
            string query = Uri.EscapeDataString($"{title} {baseArtist}");
            string jsonStr = await _http.GetStringAsync($"https://api.deezer.com/search?q={query}&limit=3");
            using var doc = JsonDocument.Parse(jsonStr);

            if (doc.RootElement.TryGetProperty("data", out var dataArr) && dataArr.GetArrayLength() > 0)
            {
                foreach (var item in dataArr.EnumerateArray())
                {
                    string itemTitle = item.TryGetProperty("title", out var tProp) ? tProp.GetString() ?? "" : "";
                    if (!itemTitle.Contains(title, StringComparison.OrdinalIgnoreCase) &&
                        !title.Contains(itemTitle, StringComparison.OrdinalIgnoreCase))
                        continue;

                    if (item.TryGetProperty("contributors", out var contribArr) && contribArr.GetArrayLength() > 0)
                    {
                        var names = new List<string>();
                        foreach (var c in contribArr.EnumerateArray())
                        {
                            string? n = c.TryGetProperty("name", out var nProp) ? nProp.GetString() : null;
                            if (!string.IsNullOrWhiteSpace(n) && !names.Contains(n, StringComparer.OrdinalIgnoreCase))
                                names.Add(n);
                        }
                        if (names.Count > 0)
                            resolvedArtists = string.Join(", ", names);
                    }

                    if (item.TryGetProperty("album", out var albumObj))
                    {
                        string? coverUrl = albumObj.TryGetProperty("cover_big", out var cb) ? cb.GetString()
                                         : albumObj.TryGetProperty("cover_medium", out var cm) ? cm.GetString()
                                         : null;

                        if (!string.IsNullOrWhiteSpace(coverUrl))
                        {
                            byte[] imgBytes = await _http.GetByteArrayAsync(coverUrl);
                            cleanCoverBase64 = $"data:image/jpeg;base64,{Convert.ToBase64String(imgBytes)}";
                        }
                    }
                    break;
                }
            }
        }
        catch { }

        // 2. Respaldo con iTunes Search API si falta portada limpia o artistas
        if (string.IsNullOrEmpty(cleanCoverBase64) || string.IsNullOrEmpty(resolvedArtists))
        {
            try
            {
                string query = Uri.EscapeDataString($"{title} {baseArtist}");
                string jsonStr = await _http.GetStringAsync($"https://itunes.apple.com/search?term={query}&media=music&entity=song&limit=3");
                using var doc = JsonDocument.Parse(jsonStr);

                if (doc.RootElement.TryGetProperty("results", out var resArr) && resArr.GetArrayLength() > 0)
                {
                    foreach (var item in resArr.EnumerateArray())
                    {
                        string itemTitle = item.TryGetProperty("trackName", out var tProp) ? tProp.GetString() ?? "" : "";
                        if (!itemTitle.Contains(title, StringComparison.OrdinalIgnoreCase) &&
                            !title.Contains(itemTitle, StringComparison.OrdinalIgnoreCase))
                            continue;

                        if (string.IsNullOrEmpty(resolvedArtists) && item.TryGetProperty("artistName", out var aProp))
                        {
                            string rawArtists = aProp.GetString() ?? "";
                            if (!string.IsNullOrWhiteSpace(rawArtists))
                                resolvedArtists = rawArtists.Replace(" & ", ", ");
                        }

                        if (string.IsNullOrEmpty(cleanCoverBase64) && item.TryGetProperty("artworkUrl100", out var artProp))
                        {
                            string artUrl = (artProp.GetString() ?? "").Replace("100x100bb", "500x500bb");
                            if (!string.IsNullOrWhiteSpace(artUrl))
                            {
                                byte[] imgBytes = await _http.GetByteArrayAsync(artUrl);
                                cleanCoverBase64 = $"data:image/jpeg;base64,{Convert.ToBase64String(imgBytes)}";
                            }
                        }
                        break;
                    }
                }
            }
            catch { }
        }

        return (resolvedArtists, cleanCoverBase64);
    }

    private static string CropSpotifyWatermark(byte[] imageBytes, string contentType)
    {
        try
        {
            using var inputMs = new MemoryStream(imageBytes);
            using var bmp = new Bitmap(inputMs);

            int w = bmp.Width;
            int h = bmp.Height;

            // Verificar si tiene el marco negro inferior de Spotify Desktop
            Color bottomLeft = bmp.GetPixel(10, h - 10);
            Color bottomRight = bmp.GetPixel(w - 10, h - 10);
            bool hasBlackFrame = bottomLeft.R < 18 && bottomLeft.G < 18 && bottomLeft.B < 18 &&
                                 bottomRight.R < 18 && bottomRight.G < 18 && bottomRight.B < 18;

            if (hasBlackFrame && w >= 150 && h >= 150)
            {
                int cropX = (int)(w * 0.12);
                int cropY = (int)(h * 0.04);
                int cropSize = (int)(w * 0.76);

                var cropRect = new Rectangle(cropX, cropY, cropSize, cropSize);
                using var cropped = bmp.Clone(cropRect, bmp.PixelFormat);
                using var outMs = new MemoryStream();
                cropped.Save(outMs, ImageFormat.Png);
                return $"data:image/png;base64,{Convert.ToBase64String(outMs.ToArray())}";
            }
        }
        catch { }

        return $"data:{contentType};base64,{Convert.ToBase64String(imageBytes)}";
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
        string rawArtist = string.IsNullOrWhiteSpace(props.Artist) ? "Artista desconocido" : props.Artist;
        string appId = (session.SourceAppUserModelId ?? "").ToLowerInvariant();
        bool isSpotify = appId.Contains("spotify");

        string rawTrackKey = $"{appId}|{title}|{rawArtist}";

        if (rawTrackKey != _lastTrackKey)
        {
            _lastTrackKey = rawTrackKey;
            _cachedArtist = rawArtist;
            _cachedCoverBase64 = "";

            if (isSpotify)
            {
                string winArtists = GetSpotifyWindowArtists(title);
                if (!string.IsNullOrEmpty(winArtists))
                    _cachedArtist = winArtists;

                var (apiArtists, cleanCover) = await FetchCleanSpotifyMetadataAsync(title, rawArtist);
                if (string.IsNullOrEmpty(winArtists) && !string.IsNullOrEmpty(apiArtists))
                    _cachedArtist = apiArtists;

                if (!string.IsNullOrEmpty(cleanCover))
                    _cachedCoverBase64 = cleanCover;
            }

            if (string.IsNullOrEmpty(_cachedCoverBase64) && props.Thumbnail != null)
            {
                try
                {
                    using var stream = await props.Thumbnail.OpenReadAsync();
                    using var netStream = stream.AsStreamForRead();
                    using var ms = new MemoryStream();
                    await netStream.CopyToAsync(ms);
                    byte[] bytes = ms.ToArray();

                    _cachedCoverBase64 = isSpotify
                        ? CropSpotifyWatermark(bytes, stream.ContentType)
                        : $"data:{stream.ContentType};base64,{Convert.ToBase64String(bytes)}";
                }
                catch
                {
                    _cachedCoverBase64 = "";
                }
            }
        }
        else if (isSpotify && _cachedArtist == rawArtist)
        {
            // Reintentar lectura de ventana si Spotify actualizó el título ligeramente después del SMTC
            string winArtists = GetSpotifyWindowArtists(title);
            if (!string.IsNullOrEmpty(winArtists))
                _cachedArtist = winArtists;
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
            artist = _cachedArtist,
            positionSeconds = Math.Max(0, (int)realPosition.TotalSeconds),
            durationSeconds = Math.Max(0, (int)timeline.EndTime.TotalSeconds),
            cover = _cachedCoverBase64
        };
    }
}