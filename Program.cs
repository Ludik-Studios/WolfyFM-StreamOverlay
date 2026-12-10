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

    private static readonly object _stateLock = new();
    private static readonly string _stateFilePath = Path.Combine(AppContext.BaseDirectory, "wolfy_state.json");
    private static BridgeState _state = new();

    private static readonly object _secretsLock = new();
    private static readonly string _secretsFilePath = Path.Combine(AppContext.BaseDirectory, "wolfy_secrets.json");
    private static BridgeSecrets _secrets = new();

    private static StreamlabsClient? _streamlabsClient;
    private static TwitchClient? _twitchClient;
    private static bool _twitchControlsFollowerGoal = false;
    private static bool _twitchControlsSubGoal = false;
    private static string _lastKnownTwitchFollower = "";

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

    private sealed class BridgeState
    {
        public string Skin { get; set; } = "classic_gray";
        public int Followers { get; set; } = 0;
        public int FollowersGoal { get; set; } = 100;
        public int FollowersStep { get; set; } = 10;
        public int Subs { get; set; } = 0;
        public int SubsGoal { get; set; } = 10;
        public int SubsStep { get; set; } = 0;
        public string LastSupporter { get; set; } = "Nadie todavía";
        public string TickerText { get; set; } = "Último follow/sub:";
        public string PlayerTitleMarquee { get; set; } = "auto";
        public string PlayerArtistMarquee { get; set; } = "auto";
        public string CounterMarquee { get; set; } = "auto";
        public string PlayerTitleDir { get; set; } = "left";
        public string PlayerArtistDir { get; set; } = "left";
        public string CounterDir { get; set; } = "left";
    }

    private sealed class BridgeSecrets
    {
        public string StreamlabsToken { get; set; } = "";
        public string TwitchClientId { get; set; } = "";
        public string TwitchClientSecret { get; set; } = "";
        public string TwitchAccessToken { get; set; } = "";
        public string TwitchRefreshToken { get; set; } = "";
        public string TwitchBroadcasterId { get; set; } = "";
        public string TwitchBroadcasterName { get; set; } = "";
    }

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        LoadState();
        LoadSecrets();

        _streamlabsClient = new StreamlabsClient(HandleStreamlabsEvent);
        _streamlabsClient.Start(_secrets.StreamlabsToken);

        _twitchClient = new TwitchClient(HandleTwitchSync, HandleTwitchAuthUpdated);
        _twitchClient.Configure(
            _secrets.TwitchClientId,
            _secrets.TwitchClientSecret,
            _secrets.TwitchAccessToken,
            _secrets.TwitchRefreshToken,
            _secrets.TwitchBroadcasterId,
            _secrets.TwitchBroadcasterName);
        _twitchClient.Start();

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

    private static void LoadState()
    {
        try
        {
            if (File.Exists(_stateFilePath))
            {
                string json = File.ReadAllText(_stateFilePath);
                var loaded = JsonSerializer.Deserialize<BridgeState>(json, new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
                if (loaded != null) _state = loaded;
            }
        }
        catch { }
    }

    private static void SaveState()
    {
        try
        {
            string json;
            lock (_stateLock)
            {
                json = JsonSerializer.Serialize(_state, new JsonSerializerOptions { WriteIndented = true });
            }
            File.WriteAllText(_stateFilePath, json);
        }
        catch { }
    }

    private static void LoadSecrets()
    {
        try
        {
            if (File.Exists(_secretsFilePath))
            {
                string json = File.ReadAllText(_secretsFilePath);
                var loaded = JsonSerializer.Deserialize<BridgeSecrets>(json, new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
                if (loaded != null) _secrets = loaded;
            }
        }
        catch { }
    }

    private static void SaveSecrets()
    {
        try
        {
            string json;
            lock (_secretsLock)
            {
                json = JsonSerializer.Serialize(_secrets, new JsonSerializerOptions
                {
                    WriteIndented = true,
                    PropertyNamingPolicy = JsonNamingPolicy.CamelCase
                });
            }
            File.WriteAllText(_secretsFilePath, json);
        }
        catch { }
    }

    private static string NormalizeMarqueeMode(string? mode) =>
        (mode ?? "").Trim().ToLowerInvariant() switch
        {
            "always" => "always",
            "off" => "off",
            _ => "auto"
        };

    private static string NormalizeMarqueeDir(string? dir) =>
        (dir ?? "").Trim().ToLowerInvariant() switch
        {
            "right" => "right",
            "loop" => "loop",
            _ => "left"
        };

    private static void HandleTwitchAuthUpdated(string accessToken, string refreshToken, string broadcasterId, string broadcasterName)
    {
        lock (_secretsLock)
        {
            _secrets.TwitchAccessToken = accessToken;
            _secrets.TwitchRefreshToken = refreshToken;
            _secrets.TwitchBroadcasterId = broadcasterId;
            _secrets.TwitchBroadcasterName = broadcasterName;
        }
        SaveSecrets();
    }

    private static void HandleTwitchSync(TwitchSyncResult sync)
    {
        bool changed = false;

        lock (_stateLock)
        {
            _twitchControlsFollowerGoal = sync.HasFollowerGoal;
            _twitchControlsSubGoal = false;

            if (sync.Followers.HasValue && _state.Followers != sync.Followers.Value)
            {
                _state.Followers = Math.Max(0, sync.Followers.Value);
                changed = true;
            }

            if (sync.HasFollowerGoal && sync.FollowersGoal.HasValue && _state.FollowersGoal != sync.FollowersGoal.Value)
            {
                _state.FollowersGoal = Math.Max(0, sync.FollowersGoal.Value);
                changed = true;
            }

            if (!string.IsNullOrWhiteSpace(sync.LastFollower))
            {
                bool isNewTwitchFollower = !string.Equals(_lastKnownTwitchFollower, sync.LastFollower, StringComparison.OrdinalIgnoreCase);
                bool hasPlaceholder = string.IsNullOrWhiteSpace(_state.LastSupporter) ||
                                      _state.LastSupporter.Equals("Nadie todavía", StringComparison.OrdinalIgnoreCase) ||
                                      _state.LastSupporter.Equals("Prueba", StringComparison.OrdinalIgnoreCase);

                if ((isNewTwitchFollower && !string.IsNullOrEmpty(_lastKnownTwitchFollower)) || hasPlaceholder)
                {
                    if (_state.LastSupporter != sync.LastFollower)
                    {
                        _state.LastSupporter = sync.LastFollower;
                        changed = true;
                    }
                }

                _lastKnownTwitchFollower = sync.LastFollower;
            }

            if (changed) CheckAndAdvanceGoals();
        }

        if (changed) SaveState();
    }

    private static void CheckAndAdvanceGoals()
    {
        if (!_twitchControlsFollowerGoal && _state.FollowersStep > 0)
        {
            if (_state.FollowersGoal <= 0)
                _state.FollowersGoal = _state.FollowersStep;

            while (_state.Followers >= _state.FollowersGoal)
                _state.FollowersGoal += _state.FollowersStep;
        }

        if (!_twitchControlsSubGoal && _state.SubsStep > 0)
        {
            if (_state.SubsGoal <= 0)
                _state.SubsGoal = _state.SubsStep;

            while (_state.Subs >= _state.SubsGoal)
                _state.SubsGoal += _state.SubsStep;
        }
    }

    private static void HandleStreamlabsEvent(string eventType, string userName)
    {
        lock (_stateLock)
        {
            if (eventType == "follow")
            {
                _state.Followers++;
                _state.LastSupporter = userName;
            }
            else if (eventType == "subscription")
            {
                _state.Subs++;
                _state.LastSupporter = userName;
            }
            CheckAndAdvanceGoals();
        }
        SaveState();
        _twitchClient?.TriggerSyncSoon(2500);
    }

    private static object BuildStatePayload()
    {
        bool hasSlToken, hasTwCreds, hasTwAuth;
        string twName;

        lock (_secretsLock)
        {
            hasSlToken = !string.IsNullOrWhiteSpace(_secrets.StreamlabsToken);
            hasTwCreds = !string.IsNullOrWhiteSpace(_secrets.TwitchClientId) && !string.IsNullOrWhiteSpace(_secrets.TwitchClientSecret);
            hasTwAuth = hasTwCreds && !string.IsNullOrWhiteSpace(_secrets.TwitchAccessToken);
            twName = _secrets.TwitchBroadcasterName;
        }

        lock (_stateLock)
        {
            return new
            {
                skin = _state.Skin,
                priority = _priority,
                playerTitleMarquee = _state.PlayerTitleMarquee,
                playerArtistMarquee = _state.PlayerArtistMarquee,
                counterMarquee = _state.CounterMarquee,
                playerTitleDir = _state.PlayerTitleDir,
                playerArtistDir = _state.PlayerArtistDir,
                counterDir = _state.CounterDir,
                followers = _state.Followers,
                followersGoal = _state.FollowersGoal,
                followersStep = _state.FollowersStep,
                subs = _state.Subs,
                subsGoal = _state.SubsGoal,
                subsStep = _state.SubsStep,
                lastSupporter = _state.LastSupporter,
                tickerText = _state.TickerText,
                streamlabsConnected = _streamlabsClient?.IsConnected ?? false,
                hasStreamlabsToken = hasSlToken,
                streamlabsError = _streamlabsClient?.LastError ?? "",
                twitchConnected = _twitchClient?.IsConnected ?? false,
                hasTwitchCredentials = hasTwCreds,
                hasTwitchAuth = hasTwAuth,
                twitchBroadcaster = twName,
                twitchFollowerGoalActive = _twitchControlsFollowerGoal,
                twitchError = _twitchClient?.LastError ?? ""
            };
        }
    }

    private static Dictionary<string, string> ParseQuery(string? rawQuery)
    {
        var result = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (string.IsNullOrEmpty(rawQuery)) return result;

        foreach (string pair in rawQuery.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            int eq = pair.IndexOf('=');
            if (eq < 0) continue;
            string key = WebUtility.UrlDecode(pair[..eq]);
            string val = WebUtility.UrlDecode(pair[(eq + 1)..]);
            result[key] = val;
        }
        return result;
    }

    private static void SetupTrayIcon()
    {
        _trayMenu = new ContextMenuStrip();

        var headerItem = new ToolStripMenuItem("Wolfy FM Bridge (Activo)") { Enabled = false };
        var openPanelItem = new ToolStripMenuItem("Abrir panel de control", null, (_, _) => OpenHtmlInBrowser("panel.html"))
        {
            Font = new Font(_trayMenu.Font, FontStyle.Bold)
        };
        _priorityMenuItem = new ToolStripMenuItem("Prioridad: Spotify (Cambiar)", null, (_, _) =>
        {
            _priority = (_priority == "spotify") ? "youtube" : "spotify";
            ClearCache();
            UpdateTrayLabels();
        });

        var refreshItem = new ToolStripMenuItem("Refrescar caché", null, (_, _) => ClearCache());
        var openOverlayItem = new ToolStripMenuItem("Abrir reproductor en navegador", null, (_, _) => OpenHtmlInBrowser("index.html"));
        var openCounterItem = new ToolStripMenuItem("Abrir contador en navegador", null, (_, _) => OpenHtmlInBrowser("counter.html"));
        var syncTwitchItem = new ToolStripMenuItem("Sincronizar metas de Twitch ahora", null, (_, _) => _twitchClient?.TriggerSyncSoon(100));
        var exitItem = new ToolStripMenuItem("Salir", null, (_, _) => ExitApplication());

        _trayMenu.Items.Add(headerItem);
        _trayMenu.Items.Add(new ToolStripSeparator());
        _trayMenu.Items.Add(openPanelItem);
        _trayMenu.Items.Add(_priorityMenuItem);
        _trayMenu.Items.Add(refreshItem);
        _trayMenu.Items.Add(openOverlayItem);
        _trayMenu.Items.Add(openCounterItem);
        _trayMenu.Items.Add(syncTwitchItem);
        _trayMenu.Items.Add(new ToolStripSeparator());
        _trayMenu.Items.Add(exitItem);

        _trayIcon = new NotifyIcon
        {
            Icon = LoadOrCreateRetroIcon(),
            Text = "Wolfy FM Bridge • Doble clic: Panel de control",
            ContextMenuStrip = _trayMenu,
            Visible = true
        };

        _trayIcon.DoubleClick += (_, _) => OpenHtmlInBrowser("panel.html");
    }

    private static void OpenHtmlInBrowser(string fileName)
    {
        string htmlPath = Path.Combine(AppContext.BaseDirectory, "overlay", fileName);
        if (!File.Exists(htmlPath))
            htmlPath = Path.Combine(@"C:\Users\Wolfy\Streams\StreamMediaBridge\overlay", fileName);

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

        _streamlabsClient?.Stop();
        _twitchClient?.Stop();
        try { _listener?.Stop(); } catch { }
        Application.Exit();
    }

    private static async Task SendHtmlResponseAsync(HttpListenerResponse response, string title, string message, bool ok)
    {
        response.ContentType = "text/html; charset=utf-8";
        string color = ok ? "#1f8b4c" : "#c1121f";
        string html = $"""
            <!DOCTYPE html>
            <html lang="es">
            <head><meta charset="UTF-8"><title>{WebUtility.HtmlEncode(title)}</title></head>
            <body style="font-family:Segoe UI,Tahoma,sans-serif;background:#18181b;color:#f4f4f5;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
              <div style="background:#27272a;border:2px solid {color};padding:24px 32px;border-radius:8px;max-width:440px;text-align:center;">
                <h2 style="margin:0 0 10px;color:{color};">{WebUtility.HtmlEncode(title)}</h2>
                <p style="margin:0 0 14px;line-height:1.45;">{WebUtility.HtmlEncode(message)}</p>
                <small style="color:#a1a1aa;">Ya puedes cerrar esta pestaña y volver a Wolfy Control Panel.</small>
              </div>
            </body>
            </html>
            """;
        byte[] bytes = Encoding.UTF8.GetBytes(html);
        response.ContentLength64 = bytes.Length;
        await response.OutputStream.WriteAsync(bytes, 0, bytes.Length);
        response.Close();
    }

    private static async Task RunServerAsync()
    {
        try
        {
            _sessionManager = await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
        }
        catch { }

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

            try
            {
                var response = context.Response;
                response.Headers.Add("Access-Control-Allow-Origin", "*");
                response.Headers.Add("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
                response.Headers.Add("Access-Control-Allow-Headers", "Content-Type");
                response.Headers.Add("Cache-Control", "no-store, no-cache, must-revalidate");

                if (context.Request.HttpMethod.Equals("OPTIONS", StringComparison.OrdinalIgnoreCase))
                {
                    response.StatusCode = 204;
                    response.Close();
                    continue;
                }

                string path = context.Request.Url?.AbsolutePath.ToLowerInvariant() ?? "/";
                var qs = context.Request.QueryString;

                if (path == "/twitch/callback")
                {
                    var q = ParseQuery(context.Request.Url?.Query);
                    if (q.TryGetValue("error_description", out var errDesc))
                    {
                        await SendHtmlResponseAsync(response, "Autorización cancelada", errDesc, false);
                        continue;
                    }

                    if (!q.TryGetValue("code", out var code) || string.IsNullOrWhiteSpace(code))
                    {
                        await SendHtmlResponseAsync(response, "Código faltante", "Twitch no devolvió un código de autorización válido.", false);
                        continue;
                    }

                    var (ok, msg) = _twitchClient != null
                        ? await _twitchClient.ExchangeCodeAsync(code)
                        : (false, "Cliente de Twitch no inicializado.");

                    await SendHtmlResponseAsync(response, ok ? "¡Twitch conectado!" : "Error al conectar", msg, ok);
                    continue;
                }

                response.ContentType = "application/json; charset=utf-8";
                object payload;

                if (path == "/state")
                {
                    payload = BuildStatePayload();
                }
                else if (path == "/skin")
                {
                    string? newSkin = qs["id"]?.Trim();
                    if (!string.IsNullOrWhiteSpace(newSkin))
                    {
                        lock (_stateLock) { _state.Skin = newSkin; }
                        SaveState();
                    }
                    payload = BuildStatePayload();
                }
                else if (path == "/marquee")
                {
                    var q = ParseQuery(context.Request.Url?.Query);
                    bool changed = false;
                    lock (_stateLock)
                    {
                        if (q.TryGetValue("playerTitle", out var ptm))
                        {
                            _state.PlayerTitleMarquee = NormalizeMarqueeMode(ptm);
                            changed = true;
                        }
                        if (q.TryGetValue("playerArtist", out var pam))
                        {
                            _state.PlayerArtistMarquee = NormalizeMarqueeMode(pam);
                            changed = true;
                        }
                        if (q.TryGetValue("counter", out var cm))
                        {
                            _state.CounterMarquee = NormalizeMarqueeMode(cm);
                            changed = true;
                        }
                        if (q.TryGetValue("playerTitleDir", out var ptd))
                        {
                            _state.PlayerTitleDir = NormalizeMarqueeDir(ptd);
                            changed = true;
                        }
                        if (q.TryGetValue("playerArtistDir", out var pad))
                        {
                            _state.PlayerArtistDir = NormalizeMarqueeDir(pad);
                            changed = true;
                        }
                        if (q.TryGetValue("counterDir", out var cd))
                        {
                            _state.CounterDir = NormalizeMarqueeDir(cd);
                            changed = true;
                        }
                    }
                    if (changed) SaveState();
                    payload = BuildStatePayload();
                }
                else if (path == "/counter")
                {
                    var q = ParseQuery(context.Request.Url?.Query);
                    bool changed = false;
                    lock (_stateLock)
                    {
                        if (q.TryGetValue("followers", out var fStr) && int.TryParse(fStr, out int f)) { _state.Followers = Math.Max(0, f); changed = true; }
                        if (q.TryGetValue("followersGoal", out var fgStr) && int.TryParse(fgStr, out int fg)) { _state.FollowersGoal = Math.Max(0, fg); changed = true; }
                        if (q.TryGetValue("followersStep", out var fsStr) && int.TryParse(fsStr, out int fs)) { _state.FollowersStep = Math.Max(0, fs); changed = true; }
                        if (q.TryGetValue("subs", out var sStr) && int.TryParse(sStr, out int s)) { _state.Subs = Math.Max(0, s); changed = true; }
                        if (q.TryGetValue("subsGoal", out var sgStr) && int.TryParse(sgStr, out int sg)) { _state.SubsGoal = Math.Max(0, sg); changed = true; }
                        if (q.TryGetValue("subsStep", out var ssStr) && int.TryParse(ssStr, out int ss)) { _state.SubsStep = Math.Max(0, ss); changed = true; }
                        if (q.TryGetValue("addFollowers", out var dfStr) && int.TryParse(dfStr, out int df)) { _state.Followers = Math.Max(0, _state.Followers + df); changed = true; }
                        if (q.TryGetValue("addSubs", out var dsStr) && int.TryParse(dsStr, out int ds)) { _state.Subs = Math.Max(0, _state.Subs + ds); changed = true; }
                        if (q.TryGetValue("lastSupporter", out var ls)) { _state.LastSupporter = ls.Trim(); changed = true; }
                        if (q.TryGetValue("user", out var u) && !string.IsNullOrWhiteSpace(u)) { _state.LastSupporter = u.Trim(); changed = true; }
                        if (q.TryGetValue("tickerText", out var tt)) { _state.TickerText = tt.Trim(); changed = true; }

                        if (changed) CheckAndAdvanceGoals();
                    }
                    if (changed) SaveState();
                    payload = BuildStatePayload();
                }
                else if (path == "/streamlabs")
                {
                    string newTok = "";
                    if (context.Request.HttpMethod.Equals("POST", StringComparison.OrdinalIgnoreCase))
                    {
                        using var reader = new StreamReader(context.Request.InputStream, Encoding.UTF8);
                        newTok = (await reader.ReadToEndAsync()).Trim();
                    }
                    else
                    {
                        var q = ParseQuery(context.Request.Url?.Query);
                        if (q.TryGetValue("token", out var qTok)) newTok = qTok.Trim();
                    }

                    if (!string.IsNullOrWhiteSpace(newTok))
                    {
                        lock (_secretsLock) { _secrets.StreamlabsToken = newTok; }
                        SaveSecrets();
                        _streamlabsClient?.Start(newTok);
                    }
                    payload = BuildStatePayload();
                }
                else if (path == "/twitch/config")
                {
                    if (context.Request.HttpMethod.Equals("POST", StringComparison.OrdinalIgnoreCase))
                    {
                        using var reader = new StreamReader(context.Request.InputStream, Encoding.UTF8);
                        string raw = await reader.ReadToEndAsync();
                        try
                        {
                            using var doc = JsonDocument.Parse(raw);
                            string cid = doc.RootElement.TryGetProperty("clientId", out var cProp) ? (cProp.GetString() ?? "").Trim() : "";
                            string csec = doc.RootElement.TryGetProperty("clientSecret", out var sProp) ? (sProp.GetString() ?? "").Trim() : "";

                            lock (_secretsLock)
                            {
                                if (!string.IsNullOrWhiteSpace(cid)) _secrets.TwitchClientId = cid;
                                if (!string.IsNullOrWhiteSpace(csec)) _secrets.TwitchClientSecret = csec;
                            }
                            SaveSecrets();

                            _twitchClient?.Configure(
                                _secrets.TwitchClientId,
                                _secrets.TwitchClientSecret,
                                _secrets.TwitchAccessToken,
                                _secrets.TwitchRefreshToken,
                                _secrets.TwitchBroadcasterId,
                                _secrets.TwitchBroadcasterName);
                        }
                        catch { }
                    }
                    payload = BuildStatePayload();
                }
                else if (path == "/twitch/open-auth")
                {
                    string authUrl = _twitchClient?.GetAuthorizeUrl() ?? "";
                    if (!string.IsNullOrWhiteSpace(authUrl))
                    {
                        Process.Start(new ProcessStartInfo(authUrl) { UseShellExecute = true });
                    }
                    payload = BuildStatePayload();
                }
                else if (path == "/twitch/sync")
                {
                    if (_twitchClient != null)
                        await _twitchClient.SyncNowAsync(CancellationToken.None);
                    payload = BuildStatePayload();
                }
                else
                {
                    if (path == "/refresh")
                    {
                        ClearCache();
                    }
                    else if (path == "/priority")
                    {
                        string? requested = qs["source"]?.ToLowerInvariant();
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
                                string? posParam = qs["pos"];
                                if (double.TryParse(posParam, out double targetSeconds))
                                {
                                    await activeSession.TryChangePlaybackPositionAsync(TimeSpan.FromSeconds(targetSeconds).Ticks);
                                }
                            }
                        }
                        catch { }
                    }

                    payload = await GetCurrentMediaAsync(activeSession);
                }

                string json = JsonSerializer.Serialize(payload);
                byte[] buffer = Encoding.UTF8.GetBytes(json);

                response.ContentLength64 = buffer.Length;
                await response.OutputStream.WriteAsync(buffer, 0, buffer.Length);
                response.Close();
            }
            catch
            {
                try { context.Response.Close(); } catch { }
            }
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
            using (proc) { spotifyPids.Add((uint)proc.Id); }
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
                        if (names.Count > 0) resolvedArtists = string.Join(", ", names);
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
        string currentSkin, currentTitleMarquee, currentArtistMarquee, currentTitleDir, currentArtistDir;
        lock (_stateLock)
        {
            currentSkin = _state.Skin;
            currentTitleMarquee = _state.PlayerTitleMarquee;
            currentArtistMarquee = _state.PlayerArtistMarquee;
            currentTitleDir = _state.PlayerTitleDir;
            currentArtistDir = _state.PlayerArtistDir;
        }

        if (session == null)
        {
            return new
            {
                active = false,
                priority = _priority,
                skin = currentSkin,
                titleMarqueeMode = currentTitleMarquee,
                artistMarqueeMode = currentArtistMarquee,
                titleMarqueeDir = currentTitleDir,
                artistMarqueeDir = currentArtistDir
            };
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
            skin = currentSkin,
            titleMarqueeMode = currentTitleMarquee,
            artistMarqueeMode = currentArtistMarquee,
            titleMarqueeDir = currentTitleDir,
            artistMarqueeDir = currentArtistDir,
            title,
            artist = _cachedArtist,
            positionSeconds = Math.Max(0, (int)realPosition.TotalSeconds),
            durationSeconds = Math.Max(0, (int)timeline.EndTime.TotalSeconds),
            cover = _cachedCoverBase64
        };
    }
}