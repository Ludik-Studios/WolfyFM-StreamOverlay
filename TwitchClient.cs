using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;

namespace StreamMediaBridge;

internal sealed class TwitchSyncResult
{
    public int? Followers { get; set; }
    public int? FollowersGoal { get; set; }
    public bool HasFollowerGoal { get; set; }
    public int? Subs { get; set; }
    public int? SubsGoal { get; set; }
    public bool HasSubGoal { get; set; }
    public string? LastFollower { get; set; }
}

internal sealed class TwitchClient
{
    private const string RedirectUri = "http://localhost:5123/twitch/callback";
    private const string Scopes = "channel:read:goals moderator:read:followers channel:read:subscriptions";

    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(8) };
    private readonly Action<TwitchSyncResult> _onSynced;
    private readonly Action<string, string, string, string> _onAuthUpdated;
    private readonly object _sync = new();

    private string _clientId = "";
    private string _clientSecret = "";
    private string _accessToken = "";
    private string _refreshToken = "";
    private string _broadcasterId = "";
    private string _broadcasterName = "";

    private CancellationTokenSource? _cts;
    public bool IsConnected { get; private set; }
    public bool HasCredentials => !string.IsNullOrWhiteSpace(_clientId) && !string.IsNullOrWhiteSpace(_clientSecret);
    public bool HasAuth => HasCredentials && !string.IsNullOrWhiteSpace(_accessToken);
    public string BroadcasterName => _broadcasterName;
    public string LastError { get; private set; } = "";

    public TwitchClient(
        Action<TwitchSyncResult> onSynced,
        Action<string, string, string, string> onAuthUpdated)
    {
        _onSynced = onSynced;
        _onAuthUpdated = onAuthUpdated;
    }

    public void Configure(
        string clientId,
        string clientSecret,
        string accessToken,
        string refreshToken,
        string broadcasterId,
        string broadcasterName)
    {
        lock (_sync)
        {
            _clientId = (clientId ?? "").Trim();
            _clientSecret = (clientSecret ?? "").Trim();
            _accessToken = (accessToken ?? "").Trim();
            _refreshToken = (refreshToken ?? "").Trim();
            _broadcasterId = (broadcasterId ?? "").Trim();
            _broadcasterName = (broadcasterName ?? "").Trim();
        }
    }

    public string GetAuthorizeUrl()
    {
        string cid;
        lock (_sync) { cid = _clientId; }
        if (string.IsNullOrWhiteSpace(cid)) return "";

        return "https://id.twitch.tv/oauth2/authorize" +
               $"?response_type=code" +
               $"&client_id={Uri.EscapeDataString(cid)}" +
               $"&redirect_uri={Uri.EscapeDataString(RedirectUri)}" +
               $"&scope={Uri.EscapeDataString(Scopes)}";
    }

    public void Start()
    {
        Stop();
        if (!HasAuth) return;

        var cts = new CancellationTokenSource();
        lock (_sync) { _cts = cts; }
        _ = Task.Run(() => PollLoopAsync(cts.Token));
    }

    public void Stop()
    {
        lock (_sync)
        {
            try { _cts?.Cancel(); } catch { }
            try { _cts?.Dispose(); } catch { }
            _cts = null;
        }
        IsConnected = false;
    }

    public void TriggerSyncSoon(int delayMs = 2000)
    {
        if (!HasAuth) return;
        _ = Task.Run(async () =>
        {
            try
            {
                await Task.Delay(delayMs);
                await SyncNowAsync(CancellationToken.None);
            }
            catch { }
        });
    }

    public async Task<(bool ok, string message)> ExchangeCodeAsync(string code)
    {
        string cid, secret;
        lock (_sync)
        {
            cid = _clientId;
            secret = _clientSecret;
        }

        if (string.IsNullOrWhiteSpace(cid) || string.IsNullOrWhiteSpace(secret))
            return (false, "Falta guardar el Client ID y Client Secret.");

        try
        {
            using var content = new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["client_id"] = cid,
                ["client_secret"] = secret,
                ["code"] = code.Trim(),
                ["grant_type"] = "authorization_code",
                ["redirect_uri"] = RedirectUri
            });

            using var resp = await _http.PostAsync("https://id.twitch.tv/oauth2/token", content);
            string body = await resp.Content.ReadAsStringAsync();

            if (!resp.IsSuccessStatusCode)
            {
                LastError = "Error al autorizar";
                return (false, $"Twitch rechazó el código ({(int)resp.StatusCode}). Revisa tu Client Secret.");
            }

            using var doc = JsonDocument.Parse(body);
            string access = doc.RootElement.TryGetProperty("access_token", out var at) ? at.GetString() ?? "" : "";
            string refresh = doc.RootElement.TryGetProperty("refresh_token", out var rt) ? rt.GetString() ?? "" : "";

            if (string.IsNullOrWhiteSpace(access))
                return (false, "No se recibió access_token de Twitch.");

            lock (_sync)
            {
                _accessToken = access;
                _refreshToken = refresh;
            }

            var (userOk, userId, userName) = await FetchCurrentUserAsync(CancellationToken.None);
            if (!userOk)
                return (false, "Se obtuvo el token, pero falló leer tu usuario de Twitch.");

            lock (_sync)
            {
                _broadcasterId = userId;
                _broadcasterName = userName;
            }

            _onAuthUpdated(access, refresh, userId, userName);
            LastError = "";

            await SyncNowAsync(CancellationToken.None);
            Start();

            return (true, $"Conectado como {userName}");
        }
        catch (Exception ex)
        {
            LastError = "Error de conexión";
            return (false, $"Error conectando con Twitch: {ex.Message}");
        }
    }

    private async Task PollLoopAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                await SyncNowAsync(ct);
            }
            catch { }

            try
            {
                await Task.Delay(10000, ct);
            }
            catch (TaskCanceledException)
            {
                break;
            }
        }
    }

    public async Task SyncNowAsync(CancellationToken ct)
    {
        if (!HasAuth) return;

        string broadcasterId;
        lock (_sync) { broadcasterId = _broadcasterId; }

        if (string.IsNullOrWhiteSpace(broadcasterId))
        {
            var (ok, uid, uname) = await FetchCurrentUserAsync(ct);
            if (!ok) return;

            string at, rt;
            lock (_sync)
            {
                _broadcasterId = uid;
                _broadcasterName = uname;
                at = _accessToken;
                rt = _refreshToken;
            }
            broadcasterId = uid;
            _onAuthUpdated(at, rt, uid, uname);
        }

        var result = new TwitchSyncResult();
        bool anySuccess = false;

        // 1. Leer Metas activas de Twitch (Creator Goals)
        var goalsResp = await SendHelixGetAsync($"https://api.twitch.tv/helix/goals?broadcaster_id={broadcasterId}", ct);
        if (goalsResp.ok)
        {
            anySuccess = true;
            try
            {
                using var doc = JsonDocument.Parse(goalsResp.body);
                if (doc.RootElement.TryGetProperty("data", out var dataArr) && dataArr.ValueKind == JsonValueKind.Array)
                {
                    foreach (var goal in dataArr.EnumerateArray())
                    {
                        string type = goal.TryGetProperty("type", out var tp) ? (tp.GetString() ?? "").ToLowerInvariant() : "";
                        int current = goal.TryGetProperty("current_amount", out var ca) && ca.TryGetInt32(out int cVal) ? cVal : 0;
                        int target = goal.TryGetProperty("target_amount", out var ta) && ta.TryGetInt32(out int tVal) ? tVal : 0;

                        if (type == "follower")
                        {
                            result.Followers = current;
                            result.FollowersGoal = target;
                            result.HasFollowerGoal = true;
                        }
                        else if (type is "subscription" or "subscription_count" or "new_subscription" or "new_subscription_count")
                        {
                            result.Subs = current;
                            result.SubsGoal = target;
                            result.HasSubGoal = true;
                        }
                    }
                }
            }
            catch { }
        }

        // 2. Leer total exacto de seguidores y nombre del último seguidor
        var followersResp = await SendHelixGetAsync($"https://api.twitch.tv/helix/channels/followers?broadcaster_id={broadcasterId}&first=1", ct);
        if (followersResp.ok)
        {
            anySuccess = true;
            try
            {
                using var doc = JsonDocument.Parse(followersResp.body);
                if (!result.HasFollowerGoal && doc.RootElement.TryGetProperty("total", out var totProp) && totProp.TryGetInt32(out int total))
                {
                    result.Followers = total;
                }

                if (doc.RootElement.TryGetProperty("data", out var dataArr) &&
                    dataArr.ValueKind == JsonValueKind.Array &&
                    dataArr.GetArrayLength() > 0)
                {
                    var latest = dataArr[0];
                    if (latest.TryGetProperty("user_name", out var unProp) && !string.IsNullOrWhiteSpace(unProp.GetString()))
                        result.LastFollower = unProp.GetString()!.Trim();
                }
            }
            catch { }
        }

        // 3. Si no hay meta activa de subs, intentar leer total de subs (solo aplica a Afiliados/Partners)
        if (!result.HasSubGoal)
        {
            var subsResp = await SendHelixGetAsync($"https://api.twitch.tv/helix/subscriptions?broadcaster_id={broadcasterId}&first=1", ct);
            if (subsResp.ok)
            {
                anySuccess = true;
                try
                {
                    using var doc = JsonDocument.Parse(subsResp.body);
                    if (doc.RootElement.TryGetProperty("total", out var totProp) && totProp.TryGetInt32(out int total))
                    {
                        result.Subs = total;
                    }
                }
                catch { }
            }
        }

        if (anySuccess)
        {
            IsConnected = true;
            LastError = "";
            _onSynced(result);
        }
    }

    private async Task<(bool ok, string id, string name)> FetchCurrentUserAsync(CancellationToken ct)
    {
        var resp = await SendHelixGetAsync("https://api.twitch.tv/helix/users", ct);
        if (!resp.ok) return (false, "", "");

        try
        {
            using var doc = JsonDocument.Parse(resp.body);
            if (doc.RootElement.TryGetProperty("data", out var arr) && arr.GetArrayLength() > 0)
            {
                var u = arr[0];
                string id = u.TryGetProperty("id", out var idP) ? idP.GetString() ?? "" : "";
                string name = u.TryGetProperty("display_name", out var dnP) ? dnP.GetString() ?? "" : "";
                if (string.IsNullOrWhiteSpace(name) && u.TryGetProperty("login", out var lgP))
                    name = lgP.GetString() ?? "";

                if (!string.IsNullOrWhiteSpace(id))
                    return (true, id, name);
            }
        }
        catch { }

        return (false, "", "");
    }

    private async Task<(bool ok, string body, HttpStatusCode status)> SendHelixGetAsync(string url, CancellationToken ct, bool allowRefresh = true)
    {
        string cid, token;
        lock (_sync)
        {
            cid = _clientId;
            token = _accessToken;
        }

        if (string.IsNullOrWhiteSpace(cid) || string.IsNullOrWhiteSpace(token))
            return (false, "", HttpStatusCode.Unauthorized);

        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, url);
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            req.Headers.Add("Client-Id", cid);

            using var resp = await _http.SendAsync(req, ct);
            string body = await resp.Content.ReadAsStringAsync(ct);

            if (resp.StatusCode == HttpStatusCode.Unauthorized && allowRefresh)
            {
                bool refreshed = await RefreshTokenAsync(ct);
                if (refreshed)
                    return await SendHelixGetAsync(url, ct, allowRefresh: false);

                IsConnected = false;
                LastError = "Reautorizar Twitch";
                return (false, body, resp.StatusCode);
            }

            return (resp.IsSuccessStatusCode, body, resp.StatusCode);
        }
        catch
        {
            return (false, "", HttpStatusCode.ServiceUnavailable);
        }
    }

    private async Task<bool> RefreshTokenAsync(CancellationToken ct)
    {
        string cid, secret, refresh, uid, uname;
        lock (_sync)
        {
            cid = _clientId;
            secret = _clientSecret;
            refresh = _refreshToken;
            uid = _broadcasterId;
            uname = _broadcasterName;
        }

        if (string.IsNullOrWhiteSpace(cid) || string.IsNullOrWhiteSpace(secret) || string.IsNullOrWhiteSpace(refresh))
            return false;

        try
        {
            using var content = new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["client_id"] = cid,
                ["client_secret"] = secret,
                ["grant_type"] = "refresh_token",
                ["refresh_token"] = refresh
            });

            using var resp = await _http.PostAsync("https://id.twitch.tv/oauth2/token", content, ct);
            if (!resp.IsSuccessStatusCode) return false;

            string body = await resp.Content.ReadAsStringAsync(ct);
            using var doc = JsonDocument.Parse(body);

            string newAccess = doc.RootElement.TryGetProperty("access_token", out var at) ? at.GetString() ?? "" : "";
            string newRefresh = doc.RootElement.TryGetProperty("refresh_token", out var rt) ? rt.GetString() ?? refresh : refresh;

            if (string.IsNullOrWhiteSpace(newAccess)) return false;

            lock (_sync)
            {
                _accessToken = newAccess;
                _refreshToken = newRefresh;
            }

            _onAuthUpdated(newAccess, newRefresh, uid, uname);
            return true;
        }
        catch
        {
            return false;
        }
    }
}