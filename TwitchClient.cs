using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;

namespace StreamMediaBridge;

internal sealed class TwitchSyncResult
{
    public int? Followers { get; set; }
    public bool HasFollowerGoal { get; set; }
    public int? FollowersGoal { get; set; }
    public string LastFollower { get; set; } = "";

    public int? Subs { get; set; }
    public bool HasSubGoal { get; set; }
    public int? SubsGoal { get; set; }
}

internal sealed class TwitchClient
{
    private const string RedirectUri = "http://localhost:5123/twitch/callback";
    private const string Scopes = "moderator:read:followers channel:read:goals channel:read:subscriptions";
    private const int PollIntervalMs = 45000;

    private readonly Action<TwitchSyncResult> _onSync;
    private readonly Action<string, string, string, string> _onAuthUpdated;
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(10) };
    private readonly SemaphoreSlim _syncLock = new(1, 1);

    private CancellationTokenSource? _loopCts;
    private CancellationTokenSource? _soonCts;

    private string _clientId = "";
    private string _clientSecret = "";
    private string _accessToken = "";
    private string _refreshToken = "";
    private string _broadcasterId = "";
    private string _broadcasterName = "";

    public bool IsConnected { get; private set; }
    public string LastError { get; private set; } = "";

    public TwitchClient(Action<TwitchSyncResult> onSync, Action<string, string, string, string> onAuthUpdated)
    {
        _onSync = onSync;
        _onAuthUpdated = onAuthUpdated;
    }

    public void Configure(
        string? clientId,
        string? clientSecret,
        string? accessToken,
        string? refreshToken,
        string? broadcasterId,
        string? broadcasterName)
    {
        _clientId = (clientId ?? "").Trim();
        _clientSecret = (clientSecret ?? "").Trim();
        _accessToken = (accessToken ?? "").Trim();
        _refreshToken = (refreshToken ?? "").Trim();
        _broadcasterId = (broadcasterId ?? "").Trim();
        _broadcasterName = (broadcasterName ?? "").Trim();
    }

    public void Start()
    {
        Stop();
        _loopCts = new CancellationTokenSource();
        var ct = _loopCts.Token;

        _ = Task.Run(async () =>
        {
            while (!ct.IsCancellationRequested)
            {
                if (!string.IsNullOrWhiteSpace(_clientId) && !string.IsNullOrWhiteSpace(_accessToken))
                {
                    await SyncNowAsync(ct);
                }

                try { await Task.Delay(PollIntervalMs, ct); }
                catch (OperationCanceledException) { break; }
            }
        }, ct);
    }

    public void Stop()
    {
        try { _soonCts?.Cancel(); } catch { }
        try { _loopCts?.Cancel(); } catch { }
        IsConnected = false;
    }

    public void TriggerSyncSoon(int delayMs)
    {
        try { _soonCts?.Cancel(); } catch { }
        var cts = new CancellationTokenSource();
        _soonCts = cts;
        int wait = Math.Max(50, delayMs);

        _ = Task.Run(async () =>
        {
            try
            {
                await Task.Delay(wait, cts.Token);
                await SyncNowAsync(cts.Token);
            }
            catch { }
        }, cts.Token);
    }

    public string GetAuthorizeUrl()
    {
        if (string.IsNullOrWhiteSpace(_clientId)) return "";
        return "https://id.twitch.tv/oauth2/authorize" +
               $"?client_id={Uri.EscapeDataString(_clientId)}" +
               $"&redirect_uri={Uri.EscapeDataString(RedirectUri)}" +
               "&response_type=code" +
               $"&scope={Uri.EscapeDataString(Scopes)}";
    }

    public async Task<(bool ok, string message)> ExchangeCodeAsync(string code)
    {
        if (string.IsNullOrWhiteSpace(_clientId) || string.IsNullOrWhiteSpace(_clientSecret))
            return (false, "Falta configurar Client ID y Client Secret en Wolfy Control Panel.");

        try
        {
            using var content = new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["client_id"] = _clientId,
                ["client_secret"] = _clientSecret,
                ["code"] = code,
                ["grant_type"] = "authorization_code",
                ["redirect_uri"] = RedirectUri
            });

            using var res = await _http.PostAsync("https://id.twitch.tv/oauth2/token", content);
            string body = await res.Content.ReadAsStringAsync();

            if (!res.IsSuccessStatusCode)
            {
                LastError = $"Error OAuth ({(int)res.StatusCode})";
                return (false, $"Twitch rechazó el intercambio de código: {body}");
            }

            using var doc = JsonDocument.Parse(body);
            string newAccess = doc.RootElement.TryGetProperty("access_token", out var at) ? (at.GetString() ?? "") : "";
            string newRefresh = doc.RootElement.TryGetProperty("refresh_token", out var rt) ? (rt.GetString() ?? "") : "";

            if (string.IsNullOrWhiteSpace(newAccess))
                return (false, "Twitch no devolvió un access_token válido.");

            _accessToken = newAccess;
            _refreshToken = newRefresh;

            await ResolveBroadcasterAsync(CancellationToken.None);
            _onAuthUpdated(_accessToken, _refreshToken, _broadcasterId, _broadcasterName);

            await SyncNowAsync(CancellationToken.None);
            return (true, $"Cuenta conectada correctamente ({_broadcasterName}).");
        }
        catch (Exception ex)
        {
            LastError = ex.Message;
            return (false, $"Error al conectar con Twitch: {ex.Message}");
        }
    }

    private async Task<bool> RefreshTokenAsync(CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(_clientId) ||
            string.IsNullOrWhiteSpace(_clientSecret) ||
            string.IsNullOrWhiteSpace(_refreshToken))
        {
            return false;
        }

        try
        {
            using var content = new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["client_id"] = _clientId,
                ["client_secret"] = _clientSecret,
                ["grant_type"] = "refresh_token",
                ["refresh_token"] = _refreshToken
            });

            using var res = await _http.PostAsync("https://id.twitch.tv/oauth2/token", content, ct);
            if (!res.IsSuccessStatusCode) return false;

            string body = await res.Content.ReadAsStringAsync(ct);
            using var doc = JsonDocument.Parse(body);
            string newAccess = doc.RootElement.TryGetProperty("access_token", out var at) ? (at.GetString() ?? "") : "";
            string newRefresh = doc.RootElement.TryGetProperty("refresh_token", out var rt) ? (rt.GetString() ?? _refreshToken) : _refreshToken;

            if (string.IsNullOrWhiteSpace(newAccess)) return false;

            _accessToken = newAccess;
            _refreshToken = newRefresh;
            _onAuthUpdated(_accessToken, _refreshToken, _broadcasterId, _broadcasterName);
            return true;
        }
        catch
        {
            return false;
        }
    }

    private async Task<(HttpStatusCode status, string body)> SendHelixGetAsync(string url, CancellationToken ct)
    {
        for (int attempt = 0; attempt < 2; attempt++)
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, url);
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _accessToken);
            req.Headers.TryAddWithoutValidation("Client-Id", _clientId);

            using var res = await _http.SendAsync(req, ct);
            string body = await res.Content.ReadAsStringAsync(ct);

            if (res.StatusCode == HttpStatusCode.Unauthorized && attempt == 0 && await RefreshTokenAsync(ct))
                continue;

            return (res.StatusCode, body);
        }

        return (HttpStatusCode.Unauthorized, "");
    }

    private async Task ResolveBroadcasterAsync(CancellationToken ct)
    {
        var (status, body) = await SendHelixGetAsync("https://api.twitch.tv/helix/users", ct);
        if (status != HttpStatusCode.OK || string.IsNullOrWhiteSpace(body)) return;

        using var doc = JsonDocument.Parse(body);
        if (doc.RootElement.TryGetProperty("data", out var arr) && arr.GetArrayLength() > 0)
        {
            var user = arr[0];
            string id = user.TryGetProperty("id", out var idProp) ? (idProp.GetString() ?? "") : "";
            string name = user.TryGetProperty("display_name", out var dnProp) ? (dnProp.GetString() ?? "") : "";
            if (string.IsNullOrWhiteSpace(name) && user.TryGetProperty("login", out var lProp))
                name = lProp.GetString() ?? "";

            if (!string.IsNullOrWhiteSpace(id))
            {
                _broadcasterId = id;
                _broadcasterName = name;
            }
        }
    }

    public async Task SyncNowAsync(CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(_clientId) || string.IsNullOrWhiteSpace(_accessToken))
        {
            IsConnected = false;
            return;
        }

        await _syncLock.WaitAsync(ct);
        try
        {
            if (string.IsNullOrWhiteSpace(_broadcasterId))
            {
                await ResolveBroadcasterAsync(ct);
                if (!string.IsNullOrWhiteSpace(_broadcasterId))
                    _onAuthUpdated(_accessToken, _refreshToken, _broadcasterId, _broadcasterName);
            }

            if (string.IsNullOrWhiteSpace(_broadcasterId))
            {
                IsConnected = false;
                LastError = "Token expirado (vuelve a autorizar)";
                return;
            }

            var result = new TwitchSyncResult();

            // 1. Seguidores reales y último seguidor
            var (fStatus, fBody) = await SendHelixGetAsync(
                $"https://api.twitch.tv/helix/channels/followers?broadcaster_id={Uri.EscapeDataString(_broadcasterId)}&first=1",
                ct);

            if (fStatus == HttpStatusCode.Unauthorized)
            {
                IsConnected = false;
                LastError = "Autorización vencida (vuelve a autorizar)";
                return;
            }

            if (fStatus == HttpStatusCode.OK && !string.IsNullOrWhiteSpace(fBody))
            {
                using var doc = JsonDocument.Parse(fBody);
                if (doc.RootElement.TryGetProperty("total", out var totProp) && totProp.TryGetInt32(out int totalFollowers))
                    result.Followers = totalFollowers;

                if (doc.RootElement.TryGetProperty("data", out var arr) && arr.GetArrayLength() > 0)
                {
                    var latest = arr[0];
                    if (latest.TryGetProperty("user_name", out var uProp))
                        result.LastFollower = uProp.GetString() ?? "";
                }
            }

            // 2. Metas oficiales de Twitch (seguidores y suscriptores)
            var (gStatus, gBody) = await SendHelixGetAsync(
                $"https://api.twitch.tv/helix/goals?broadcaster_id={Uri.EscapeDataString(_broadcasterId)}",
                ct);

            if (gStatus == HttpStatusCode.OK && !string.IsNullOrWhiteSpace(gBody))
            {
                using var doc = JsonDocument.Parse(gBody);
                if (doc.RootElement.TryGetProperty("data", out var arr) && arr.ValueKind == JsonValueKind.Array)
                {
                    foreach (var goal in arr.EnumerateArray())
                    {
                        string type = goal.TryGetProperty("type", out var tProp) ? (tProp.GetString() ?? "").ToLowerInvariant() : "";
                        int targetAmount = 0;
                        int currentAmount = 0;
                        bool hasTarget = goal.TryGetProperty("target_amount", out var tarProp) && tarProp.TryGetInt32(out targetAmount);
                        bool hasCurrent = goal.TryGetProperty("current_amount", out var curProp) && curProp.TryGetInt32(out currentAmount);

                        if (type == "follower" && hasTarget)
                        {
                            result.HasFollowerGoal = true;
                            result.FollowersGoal = targetAmount;
                            if (!result.Followers.HasValue && hasCurrent)
                                result.Followers = currentAmount;
                        }
                        else if ((type == "subscription" ||
                                  type == "subscription_count" ||
                                  type == "new_subscription" ||
                                  type == "new_subscription_count") && hasTarget)
                        {
                            result.HasSubGoal = true;
                            result.SubsGoal = targetAmount;
                            if (hasCurrent)
                                result.Subs = currentAmount;
                        }
                    }
                }
            }

            // 3. Total de suscriptores reales (si no hay meta oficial que ya defina el progreso)
            if (!result.Subs.HasValue)
            {
                var (sStatus, sBody) = await SendHelixGetAsync(
                    $"https://api.twitch.tv/helix/subscriptions?broadcaster_id={Uri.EscapeDataString(_broadcasterId)}&first=1",
                    ct);

                if (sStatus == HttpStatusCode.OK && !string.IsNullOrWhiteSpace(sBody))
                {
                    using var doc = JsonDocument.Parse(sBody);
                    if (doc.RootElement.TryGetProperty("total", out var totProp) && totProp.TryGetInt32(out int totalSubs))
                        result.Subs = totalSubs;
                }
            }

            IsConnected = true;
            LastError = "";
            _onSync(result);
        }
        catch (OperationCanceledException)
        {
            // Cancelación normal al cerrar o reprogramar
        }
        catch (Exception ex)
        {
            IsConnected = false;
            LastError = $"Error de red Twitch ({ex.Message})";
        }
        finally
        {
            _syncLock.Release();
        }
    }
}