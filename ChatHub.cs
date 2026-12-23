using System.Net.WebSockets;
using System.Text;
using System.Text.Json;

namespace StreamMediaBridge;

internal sealed class ChatMessage
{
    public long Id { get; set; }
    public string Platform { get; set; } = "system";
    public string Author { get; set; } = "";
    public string Color { get; set; } = "#003399";
    public string Text { get; set; } = "";
    public string Badge { get; set; } = "";
    public string Emotes { get; set; } = "";
    public bool IsNudge { get; set; } = false;
    public string Time { get; set; } = "";
}

internal sealed class ChatHub
{
    private const int MaxStoredMessages = 120;
    private const int ChatNudgeCooldownSeconds = 8;

    private readonly object _lock = new();
    private readonly List<ChatMessage> _messages = new();
    private long _nextId = 1;
    private DateTime _lastChatNudgeUtc = DateTime.MinValue;

    private readonly object _emotesLock = new();
    private Dictionary<string, string> _thirdPartyEmotes = new(StringComparer.Ordinal);
    private long _emotesVersion = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    private bool _globalEmotesLoaded = false;
    private string _loadedChannelRoomId = "";

    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(8) };

    private CancellationTokenSource? _twitchCts;
    private CancellationTokenSource? _kickCts;

    private string _twitchChannel = "";
    private string _twitchRoomId = "";
    private string _kickChannel = "";

    public bool TwitchConnected { get; private set; }
    public string TwitchError { get; private set; } = "";

    public bool KickConnected { get; private set; }
    public string KickError { get; private set; } = "";

    public string ChannelAvatarUrl { get; private set; } = "";

    public int EmotesCount
    {
        get { lock (_emotesLock) return _thirdPartyEmotes.Count; }
    }

    public long EmotesVersion => Interlocked.Read(ref _emotesVersion);

    public ChatHub()
    {
        _ = ReloadEmotesAsync(force: false);
    }

    public void Configure(string twitchChannel, string kickChannel, string? knownTwitchRoomId = null)
    {
        string cleanTw = (twitchChannel ?? "").Trim().TrimStart('#', '@').ToLowerInvariant();
        string cleanKick = (kickChannel ?? "").Trim().TrimStart('@').ToLowerInvariant();
        string hintId = (knownTwitchRoomId ?? "").Trim();

        bool anyChannelChanged = false;

        if (!string.Equals(_twitchChannel, cleanTw, StringComparison.Ordinal))
        {
            _twitchChannel = cleanTw;
            _twitchRoomId = string.IsNullOrEmpty(cleanTw) ? "" : hintId;
            _loadedChannelRoomId = "";
            anyChannelChanged = true;
            RestartTwitch();
            _ = ReloadEmotesAsync(force: true);
        }
        else if (!string.IsNullOrEmpty(hintId) && string.IsNullOrEmpty(_twitchRoomId))
        {
            _twitchRoomId = hintId;
            _ = ReloadEmotesAsync(force: false);
        }

        if (!string.Equals(_kickChannel, cleanKick, StringComparison.Ordinal))
        {
            _kickChannel = cleanKick;
            anyChannelChanged = true;
            RestartKick();
        }

        if (anyChannelChanged || string.IsNullOrEmpty(ChannelAvatarUrl))
        {
            _ = RefreshChannelAvatarAsync();
        }
    }

    public void Stop()
    {
        try { _twitchCts?.Cancel(); } catch { }
        try { _kickCts?.Cancel(); } catch { }
        TwitchConnected = false;
        KickConnected = false;
    }

    public async Task RefreshChannelAvatarAsync()
    {
        string tw = _twitchChannel;
        string kk = _kickChannel;

        if (!string.IsNullOrWhiteSpace(tw))
        {
            string twAvatar = await FetchTwitchAvatarUrlAsync(tw);
            if (!string.IsNullOrWhiteSpace(twAvatar))
            {
                ChannelAvatarUrl = twAvatar;
                return;
            }
        }

        if (!string.IsNullOrWhiteSpace(kk))
        {
            string kkAvatar = await FetchKickAvatarUrlAsync(kk);
            if (!string.IsNullOrWhiteSpace(kkAvatar))
            {
                ChannelAvatarUrl = kkAvatar;
                return;
            }
        }

        if (string.IsNullOrWhiteSpace(tw) && string.IsNullOrWhiteSpace(kk))
        {
            ChannelAvatarUrl = "";
        }
    }

    private async Task<string> FetchTwitchAvatarUrlAsync(string channelLogin)
    {
        try
        {
            string url = (await _http.GetStringAsync($"https://decapi.me/twitch/avatar/{Uri.EscapeDataString(channelLogin)}")).Trim();
            if (url.StartsWith("http", StringComparison.OrdinalIgnoreCase))
                return url;
        }
        catch { }

        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, "https://gql.twitch.tv/gql");
            req.Headers.TryAddWithoutValidation("Client-Id", "kimne78kx3ncx6brgo4mv6wki5h1ko");
            string queryJson = JsonSerializer.Serialize(new
            {
                query = $"query {{ user(login: \"{channelLogin}\") {{ profileImageURL(width: 300) }} }}"
            });
            req.Content = new StringContent(queryJson, Encoding.UTF8, "application/json");
            using var res = await _http.SendAsync(req);
            if (res.IsSuccessStatusCode)
            {
                string body = await res.Content.ReadAsStringAsync();
                using var doc = JsonDocument.Parse(body);
                if (doc.RootElement.TryGetProperty("data", out var data) &&
                    data.TryGetProperty("user", out var user) &&
                    user.ValueKind == JsonValueKind.Object &&
                    user.TryGetProperty("profileImageURL", out var imgProp))
                {
                    string? avatar = imgProp.GetString();
                    if (!string.IsNullOrWhiteSpace(avatar)) return avatar;
                }
            }
        }
        catch { }

        return "";
    }

    private async Task<string> FetchKickAvatarUrlAsync(string channelSlug)
    {
        if (long.TryParse(channelSlug, out _)) return "";

        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, $"https://kick.com/api/v2/channels/{Uri.EscapeDataString(channelSlug)}");
            req.Headers.TryAddWithoutValidation("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)");
            req.Headers.TryAddWithoutValidation("Accept", "application/json");

            using var res = await _http.SendAsync(req);
            if (!res.IsSuccessStatusCode) return "";

            string json = await res.Content.ReadAsStringAsync();
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.TryGetProperty("user", out var user) &&
                user.TryGetProperty("profile_pic", out var picProp))
            {
                string? pic = picProp.GetString();
                if (!string.IsNullOrWhiteSpace(pic)) return pic;
            }
        }
        catch { }

        return "";
    }

    public Dictionary<string, string> GetEmotesSnapshot()
    {
        lock (_emotesLock)
        {
            return new Dictionary<string, string>(_thirdPartyEmotes, StringComparer.Ordinal);
        }
    }

    public async Task ReloadEmotesAsync(bool force = true)
    {
        string roomId = _twitchRoomId;
        if (!force && _globalEmotesLoaded && _loadedChannelRoomId == roomId)
            return;

        var merged = new Dictionary<string, string>(StringComparer.Ordinal);

        await FetchBttvGlobalAsync(merged);
        await FetchSevenTvGlobalAsync(merged);

        if (!string.IsNullOrWhiteSpace(roomId))
        {
            await FetchBttvChannelAsync(roomId, merged);
            await FetchSevenTvChannelAsync(roomId, merged);
        }

        lock (_emotesLock)
        {
            _thirdPartyEmotes = merged;
            _globalEmotesLoaded = true;
            _loadedChannelRoomId = roomId;
        }

        Interlocked.Exchange(ref _emotesVersion, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
    }

    private async Task FetchSevenTvGlobalAsync(Dictionary<string, string> target)
    {
        try
        {
            string json = await _http.GetStringAsync("https://7tv.io/v3/emote-sets/global");
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.TryGetProperty("emotes", out var emotesArr) && emotesArr.ValueKind == JsonValueKind.Array)
            {
                foreach (var em in emotesArr.EnumerateArray())
                {
                    string id = em.TryGetProperty("id", out var idProp) ? (idProp.GetString() ?? "") : "";
                    string name = em.TryGetProperty("name", out var nameProp) ? (nameProp.GetString() ?? "") : "";
                    if (!string.IsNullOrWhiteSpace(id) && !string.IsNullOrWhiteSpace(name))
                    {
                        target[name] = $"https://cdn.7tv.app/emote/{id}/2x.webp";
                    }
                }
            }
        }
        catch { }
    }

    private async Task FetchSevenTvChannelAsync(string twitchRoomId, Dictionary<string, string> target)
    {
        try
        {
            string json = await _http.GetStringAsync($"https://7tv.io/v3/users/twitch/{Uri.EscapeDataString(twitchRoomId)}");
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.TryGetProperty("emote_set", out var emoteSet) &&
                emoteSet.ValueKind == JsonValueKind.Object &&
                emoteSet.TryGetProperty("emotes", out var emotesArr) &&
                emotesArr.ValueKind == JsonValueKind.Array)
            {
                foreach (var em in emotesArr.EnumerateArray())
                {
                    string id = em.TryGetProperty("id", out var idProp) ? (idProp.GetString() ?? "") : "";
                    string name = em.TryGetProperty("name", out var nameProp) ? (nameProp.GetString() ?? "") : "";
                    if (!string.IsNullOrWhiteSpace(id) && !string.IsNullOrWhiteSpace(name))
                    {
                        target[name] = $"https://cdn.7tv.app/emote/{id}/2x.webp";
                    }
                }
            }
        }
        catch { }
    }

    private async Task FetchBttvGlobalAsync(Dictionary<string, string> target)
    {
        try
        {
            string json = await _http.GetStringAsync("https://api.betterttv.net/3/cached/emotes/global");
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.ValueKind == JsonValueKind.Array)
            {
                foreach (var em in doc.RootElement.EnumerateArray())
                {
                    string id = em.TryGetProperty("id", out var idProp) ? (idProp.GetString() ?? "") : "";
                    string code = em.TryGetProperty("code", out var codeProp) ? (codeProp.GetString() ?? "") : "";
                    if (!string.IsNullOrWhiteSpace(id) && !string.IsNullOrWhiteSpace(code))
                    {
                        target[code] = $"https://cdn.betterttv.net/emote/{id}/2x";
                    }
                }
            }
        }
        catch { }
    }

    private async Task FetchBttvChannelAsync(string twitchRoomId, Dictionary<string, string> target)
    {
        try
        {
            string json = await _http.GetStringAsync($"https://api.betterttv.net/3/cached/users/twitch/{Uri.EscapeDataString(twitchRoomId)}");
            using var doc = JsonDocument.Parse(json);

            void ReadArray(string propName)
            {
                if (!doc.RootElement.TryGetProperty(propName, out var arr) || arr.ValueKind != JsonValueKind.Array)
                    return;

                foreach (var em in arr.EnumerateArray())
                {
                    string id = em.TryGetProperty("id", out var idProp) ? (idProp.GetString() ?? "") : "";
                    string code = em.TryGetProperty("code", out var codeProp) ? (codeProp.GetString() ?? "") : "";
                    if (!string.IsNullOrWhiteSpace(id) && !string.IsNullOrWhiteSpace(code))
                    {
                        target[code] = $"https://cdn.betterttv.net/emote/{id}/2x";
                    }
                }
            }

            ReadArray("channelEmotes");
            ReadArray("sharedEmotes");
        }
        catch { }
    }

    public ChatMessage PushMessage(
        string platform,
        string author,
        string text,
        string? color = null,
        string? badge = null,
        string? emotes = null,
        bool isNudge = false)
    {
        var msg = new ChatMessage
        {
            Id = Interlocked.Increment(ref _nextId),
            Platform = string.IsNullOrWhiteSpace(platform) ? "custom" : platform.Trim().ToLowerInvariant(),
            Author = string.IsNullOrWhiteSpace(author) ? "Anónimo" : author.Trim(),
            Color = string.IsNullOrWhiteSpace(color) ? PickRetroColor(author) : color.Trim(),
            Text = (text ?? "").Trim(),
            Badge = (badge ?? "").Trim(),
            Emotes = (emotes ?? "").Trim(),
            IsNudge = isNudge,
            Time = DateTime.Now.ToString("HH:mm")
        };

        if (string.IsNullOrEmpty(msg.Text) && !msg.IsNudge) return msg;

        lock (_lock)
        {
            _messages.Add(msg);
            if (_messages.Count > MaxStoredMessages)
            {
                _messages.RemoveRange(0, _messages.Count - MaxStoredMessages);
            }
        }

        return msg;
    }

    public ChatMessage PushNudge(string platform, string author, string? color = null, string? badge = null)
    {
        string who = string.IsNullOrWhiteSpace(author) ? "Alguien" : author.Trim();
        return PushMessage(
            platform,
            who,
            $"{who} acaba de enviar un zumbido.",
            color,
            badge,
            null,
            isNudge: true);
    }

    private static bool IsNudgeCommand(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return false;
        string lower = text.Trim().ToLowerInvariant();
        return lower == "!zumbido" || lower.StartsWith("!zumbido ") ||
               lower == "!nudge" || lower.StartsWith("!nudge ");
    }

    private bool TryConsumeChatNudgeCooldown()
    {
        lock (_lock)
        {
            var now = DateTime.UtcNow;
            if ((now - _lastChatNudgeUtc).TotalSeconds < ChatNudgeCooldownSeconds)
                return false;

            _lastChatNudgeUtc = now;
            return true;
        }
    }

    public void ClearMessages()
    {
        lock (_lock)
        {
            _messages.Clear();
        }
    }

    public List<ChatMessage> GetMessagesSince(long sinceId, int limit = 50)
    {
        lock (_lock)
        {
            var filtered = sinceId > 0
                ? _messages.Where(m => m.Id > sinceId).ToList()
                : _messages.TakeLast(Math.Clamp(limit, 5, MaxStoredMessages)).ToList();
            return filtered;
        }
    }

    public long GetLastId()
    {
        lock (_lock)
        {
            return _messages.Count > 0 ? _messages[^1].Id : 0;
        }
    }

    private static string PickRetroColor(string seed)
    {
        string[] palette = ["#003399", "#8b0000", "#006400", "#6a1b9a", "#b84a00", "#005f73", "#9b2226", "#2b4570"];
        int hash = 0;
        foreach (char c in seed ?? "") hash = (hash * 31 + c) & 0x7fffffff;
        return palette[hash % palette.Length];
    }

    // ---------------- TWITCH IRC (WebSocket anónimo de lectura) ----------------
    private void RestartTwitch()
    {
        try { _twitchCts?.Cancel(); } catch { }
        TwitchConnected = false;
        TwitchError = "";

        if (string.IsNullOrWhiteSpace(_twitchChannel)) return;

        var cts = new CancellationTokenSource();
        _twitchCts = cts;
        string channel = _twitchChannel;

        _ = Task.Run(() => RunTwitchLoopAsync(channel, cts.Token), cts.Token);
    }

    private async Task RunTwitchLoopAsync(string channel, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            using var ws = new ClientWebSocket();
            try
            {
                TwitchError = "";
                await ws.ConnectAsync(new Uri("wss://irc-ws.chat.twitch.tv:443"), ct);

                string anonNick = $"justinfan{Random.Shared.Next(10000, 99999)}";
                await SendWsTextAsync(ws, "CAP REQ :twitch.tv/tags twitch.tv/commands", ct);
                await SendWsTextAsync(ws, "PASS SCHMOOPIIE", ct);
                await SendWsTextAsync(ws, $"NICK {anonNick}", ct);
                await SendWsTextAsync(ws, $"JOIN #{channel}", ct);

                TwitchConnected = true;

                var buffer = new byte[8192];
                var sb = new StringBuilder();

                while (ws.State == WebSocketState.Open && !ct.IsCancellationRequested)
                {
                    var result = await ws.ReceiveAsync(buffer, ct);
                    if (result.MessageType == WebSocketMessageType.Close) break;

                    sb.Append(Encoding.UTF8.GetString(buffer, 0, result.Count));
                    if (!result.EndOfMessage) continue;

                    string packet = sb.ToString();
                    sb.Clear();

                    foreach (string rawLine in packet.Split("\r\n", StringSplitOptions.RemoveEmptyEntries))
                    {
                        if (rawLine.StartsWith("PING", StringComparison.Ordinal))
                        {
                            await SendWsTextAsync(ws, rawLine.Replace("PING", "PONG"), ct);
                            continue;
                        }

                        ParseTwitchLine(rawLine);
                    }
                }
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch (Exception ex)
            {
                TwitchError = $"Reintentando Twitch ({ex.Message})";
            }
            finally
            {
                TwitchConnected = false;
            }

            try { await Task.Delay(3000, ct); } catch { break; }
        }
    }

    private void ParseTwitchLine(string line)
    {
        bool isRoomState = line.Contains(" ROOMSTATE #", StringComparison.Ordinal);
        int privIdx = isRoomState ? -1 : line.IndexOf(" PRIVMSG #", StringComparison.Ordinal);
        if (!isRoomState && privIdx < 0) return;

        string author = "";
        string color = "";
        string badge = "";
        string emotes = "";
        string roomId = "";

        if (line.StartsWith('@'))
        {
            int tagEnd = line.IndexOf(' ');
            if (tagEnd > 1)
            {
                string tagSection = line[1..tagEnd];
                foreach (string pair in tagSection.Split(';', StringSplitOptions.RemoveEmptyEntries))
                {
                    int eq = pair.IndexOf('=');
                    if (eq <= 0) continue;
                    string k = pair[..eq];
                    string v = pair[(eq + 1)..];

                    if (k == "room-id" && !string.IsNullOrWhiteSpace(v)) roomId = v.Trim();
                    else if (k == "display-name" && !string.IsNullOrWhiteSpace(v)) author = v;
                    else if (k == "color" && !string.IsNullOrWhiteSpace(v)) color = v;
                    else if (k == "emotes" && !string.IsNullOrWhiteSpace(v)) emotes = v;
                    else if (k == "badges" && !string.IsNullOrWhiteSpace(v))
                    {
                        if (v.Contains("broadcaster/")) badge = "STREAMER";
                        else if (v.Contains("moderator/")) badge = "MOD";
                        else if (v.Contains("vip/")) badge = "VIP";
                        else if (v.Contains("subscriber/")) badge = "SUB";
                    }
                }
            }
        }

        if (!string.IsNullOrEmpty(roomId) && !string.Equals(_twitchRoomId, roomId, StringComparison.Ordinal))
        {
            _twitchRoomId = roomId;
            _ = ReloadEmotesAsync(force: false);
        }

        if (isRoomState) return;

        int msgSep = line.IndexOf(" :", privIdx + 10, StringComparison.Ordinal);
        if (msgSep < 0) return;

        string text = line[(msgSep + 2)..].Trim();
        if (text.StartsWith("\u0001ACTION ", StringComparison.Ordinal) && text.EndsWith('\u0001'))
        {
            text = text[8..^1].Trim();
        }
        if (string.IsNullOrWhiteSpace(text)) return;

        if (string.IsNullOrWhiteSpace(author))
        {
            int bang = line.IndexOf('!');
            int colon = bang > 0 ? line.LastIndexOf(':', bang) : -1;
            if (colon >= 0 && bang > colon) author = line[(colon + 1)..bang];
        }

        if (IsNudgeCommand(text) && TryConsumeChatNudgeCooldown())
        {
            PushNudge("twitch", author, color, badge);
            return;
        }

        PushMessage("twitch", author, text, color, badge, emotes);
    }

    // ---------------- KICK (Pusher WebSocket) ----------------
    private void RestartKick()
    {
        try { _kickCts?.Cancel(); } catch { }
        KickConnected = false;
        KickError = "";

        if (string.IsNullOrWhiteSpace(_kickChannel)) return;

        var cts = new CancellationTokenSource();
        _kickCts = cts;
        string target = _kickChannel;

        _ = Task.Run(() => RunKickLoopAsync(target, cts.Token), cts.Token);
    }

    private async Task<string> ResolveKickChatroomIdAsync(string input, CancellationToken ct)
    {
        if (long.TryParse(input, out _)) return input;

        using var req = new HttpRequestMessage(HttpMethod.Get, $"https://kick.com/api/v2/channels/{Uri.EscapeDataString(input)}");
        req.Headers.TryAddWithoutValidation("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)");
        req.Headers.TryAddWithoutValidation("Accept", "application/json");

        using var res = await _http.SendAsync(req, ct);
        if (!res.IsSuccessStatusCode)
            throw new Exception("No se pudo resolver canal Kick (usa el ID numérico de chatroom si bloquea)");

        string json = await res.Content.ReadAsStringAsync(ct);
        using var doc = JsonDocument.Parse(json);
        if (doc.RootElement.TryGetProperty("chatroom", out var room) &&
            room.TryGetProperty("id", out var idProp))
        {
            return idProp.GetRawText().Trim('"');
        }

        throw new Exception("Chatroom ID de Kick no encontrado");
    }

    private async Task RunKickLoopAsync(string target, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            using var ws = new ClientWebSocket();
            try
            {
                KickError = "";
                string chatroomId = await ResolveKickChatroomIdAsync(target, ct);

                var uri = new Uri("wss://ws-us2.pusher.com/app/32cbd69e4b950bf97679?protocol=7&client=js&version=8.4.0-rc2&flash=false");
                await ws.ConnectAsync(uri, ct);

                string subPayload = JsonSerializer.Serialize(new
                {
                    @event = "pusher:subscribe",
                    data = new { auth = "", channel = $"chatrooms.{chatroomId}.v2" }
                });
                await SendWsTextAsync(ws, subPayload, ct);

                KickConnected = true;

                var buffer = new byte[8192];
                var sb = new StringBuilder();

                while (ws.State == WebSocketState.Open && !ct.IsCancellationRequested)
                {
                    var result = await ws.ReceiveAsync(buffer, ct);
                    if (result.MessageType == WebSocketMessageType.Close) break;

                    sb.Append(Encoding.UTF8.GetString(buffer, 0, result.Count));
                    if (!result.EndOfMessage) continue;

                    string raw = sb.ToString();
                    sb.Clear();

                    ParseKickPacket(raw);
                }
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch (Exception ex)
            {
                KickError = ex.Message;
            }
            finally
            {
                KickConnected = false;
            }

            try { await Task.Delay(5000, ct); } catch { break; }
        }
    }

    private void ParseKickPacket(string raw)
    {
        try
        {
            using var outer = JsonDocument.Parse(raw);
            if (!outer.RootElement.TryGetProperty("event", out var evProp)) return;
            string ev = evProp.GetString() ?? "";
            if (!ev.Contains("ChatMessageEvent", StringComparison.OrdinalIgnoreCase)) return;

            if (!outer.RootElement.TryGetProperty("data", out var dataProp)) return;
            string innerJson = dataProp.ValueKind == JsonValueKind.String
                ? (dataProp.GetString() ?? "")
                : dataProp.GetRawText();

            if (string.IsNullOrWhiteSpace(innerJson)) return;
            using var inner = JsonDocument.Parse(innerJson);

            string content = inner.RootElement.TryGetProperty("content", out var cProp) ? (cProp.GetString() ?? "") : "";
            if (string.IsNullOrWhiteSpace(content)) return;

            string author = "KickUser";
            string color = "#1f8b4c";
            string badge = "";

            if (inner.RootElement.TryGetProperty("sender", out var sender))
            {
                if (sender.TryGetProperty("username", out var uProp)) author = uProp.GetString() ?? author;
                if (sender.TryGetProperty("identity", out var ident))
                {
                    if (ident.TryGetProperty("color", out var colProp) && !string.IsNullOrWhiteSpace(colProp.GetString()))
                        color = colProp.GetString()!;
                    if (ident.TryGetProperty("badges", out var badgesArr) && badgesArr.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var b in badgesArr.EnumerateArray())
                        {
                            string bType = b.TryGetProperty("type", out var bt) ? (bt.GetString() ?? "") : "";
                            if (bType == "broadcaster") { badge = "STREAMER"; break; }
                            if (bType == "moderator") { badge = "MOD"; break; }
                            if (bType == "vip") { badge = "VIP"; }
                            else if (bType == "subscriber" && string.IsNullOrEmpty(badge)) badge = "SUB";
                        }
                    }
                }
            }

            if (IsNudgeCommand(content) && TryConsumeChatNudgeCooldown())
            {
                PushNudge("kick", author, color, badge);
                return;
            }

            PushMessage("kick", author, content, color, badge);
        }
        catch { }
    }

    private static async Task SendWsTextAsync(ClientWebSocket ws, string text, CancellationToken ct)
    {
        byte[] bytes = Encoding.UTF8.GetBytes(text);
        await ws.SendAsync(bytes, WebSocketMessageType.Text, true, ct);
    }
}