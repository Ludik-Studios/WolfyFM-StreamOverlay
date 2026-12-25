using System.Net.WebSockets;
using System.Text;
using System.Text.Json;

namespace StreamMediaBridge;

internal sealed class StreamlabsClient
{
    private readonly Action<string, string, string, string> _onEvent;
    private readonly HashSet<string> _seenIds = new();
    private readonly object _sync = new();

    private CancellationTokenSource? _cts;
    public bool IsConnected { get; private set; }
    public string LastError { get; private set; } = "";

    public StreamlabsClient(Action<string, string, string, string> onEvent)
    {
        _onEvent = onEvent;
    }

    public void Start(string? token)
    {
        Stop();
        LastError = "";
        if (string.IsNullOrWhiteSpace(token)) return;

        var cts = new CancellationTokenSource();
        lock (_sync) { _cts = cts; }
        _ = Task.Run(() => RunLoopAsync(token.Trim(), cts.Token));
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

    private async Task RunLoopAsync(string token, CancellationToken ct)
    {
        string url = $"wss://sockets.streamlabs.com/socket.io/?token={Uri.EscapeDataString(token)}&transport=websocket";

        while (!ct.IsCancellationRequested)
        {
            using var ws = new ClientWebSocket();
            using var connCts = CancellationTokenSource.CreateLinkedTokenSource(ct);

            try
            {
                await ws.ConnectAsync(new Uri(url), connCts.Token);

                int pingIntervalMs = 25000;
                Task? pingTask = null;
                byte[] buffer = new byte[8192];

                while (ws.State == WebSocketState.Open && !connCts.IsCancellationRequested)
                {
                    using var ms = new MemoryStream();
                    WebSocketReceiveResult result;

                    do
                    {
                        result = await ws.ReceiveAsync(new ArraySegment<byte>(buffer), connCts.Token);
                        if (result.MessageType == WebSocketMessageType.Close)
                        {
                            await ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "Closed", CancellationToken.None);
                            break;
                        }
                        ms.Write(buffer, 0, result.Count);
                    }
                    while (!result.EndOfMessage);

                    if (result.MessageType == WebSocketMessageType.Close) break;
                    if (result.MessageType != WebSocketMessageType.Text) continue;

                    string frame = Encoding.UTF8.GetString(ms.ToArray());

                    if (frame.StartsWith("0{"))
                    {
                        try
                        {
                            using var doc = JsonDocument.Parse(frame[1..]);
                            if (doc.RootElement.TryGetProperty("pingInterval", out var pi) && pi.TryGetInt32(out int msVal))
                                pingIntervalMs = Math.Clamp(msVal, 5000, 60000);
                        }
                        catch { }

                        pingTask ??= Task.Run(() => PingLoopAsync(ws, pingIntervalMs, connCts.Token));
                    }
                    else if (frame == "40" || frame.StartsWith("40{"))
                    {
                        IsConnected = true;
                        LastError = "";
                    }
                    else if (frame.StartsWith("41") || frame.StartsWith("44"))
                    {
                        IsConnected = false;
                        LastError = "Token rechazado";
                        return;
                    }
                    else if (frame.StartsWith("42"))
                    {
                        HandleSocketEvent(frame[2..]);
                    }
                }
            }
            catch
            {
                if (!ct.IsCancellationRequested)
                    LastError = "Reintentando...";
            }
            finally
            {
                try { connCts.Cancel(); } catch { }
                IsConnected = false;
            }

            try
            {
                await Task.Delay(5000, ct);
            }
            catch (TaskCanceledException)
            {
                break;
            }
        }
    }

    private static async Task PingLoopAsync(ClientWebSocket ws, int intervalMs, CancellationToken ct)
    {
        byte[] pingPayload = Encoding.UTF8.GetBytes("2");
        while (!ct.IsCancellationRequested && ws.State == WebSocketState.Open)
        {
            try
            {
                await Task.Delay(intervalMs, ct);
                if (ws.State == WebSocketState.Open)
                {
                    await ws.SendAsync(new ArraySegment<byte>(pingPayload), WebSocketMessageType.Text, true, ct);
                }
            }
            catch
            {
                break;
            }
        }
    }

    private void HandleSocketEvent(string jsonArray)
    {
        try
        {
            using var doc = JsonDocument.Parse(jsonArray);
            if (doc.RootElement.ValueKind != JsonValueKind.Array || doc.RootElement.GetArrayLength() < 2) return;
            if (doc.RootElement[0].GetString() != "event") return;

            var eventObj = doc.RootElement[1];
            string type = eventObj.TryGetProperty("type", out var tProp) ? (tProp.GetString() ?? "").ToLowerInvariant() : "";

            string normalizedType = type switch
            {
                "follow" => "follow",
                "subscription" or "resub" => "subscription",
                "subgift" or "submysterygift" or "gift_sub" => "gift",
                "donation" or "tip" => "donation",
                "bits" or "cheer" => "bits",
                "raid" or "host" => "raid",
                _ => ""
            };
            if (string.IsNullOrEmpty(normalizedType)) return;

            if (!eventObj.TryGetProperty("message", out var msgProp)) return;

            if (msgProp.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in msgProp.EnumerateArray())
                    ProcessEventItem(normalizedType, item);
            }
            else if (msgProp.ValueKind == JsonValueKind.Object)
            {
                ProcessEventItem(normalizedType, msgProp);
            }
        }
        catch { }
    }

    private void ProcessEventItem(string normalizedType, JsonElement item)
    {
        bool isTest = item.TryGetProperty("isTest", out var testProp) && testProp.ValueKind == JsonValueKind.True;
        string? eventId = GetScalarProp(item, "_id") ?? GetScalarProp(item, "id");

        if (!isTest && !string.IsNullOrWhiteSpace(eventId))
        {
            lock (_sync)
            {
                if (!_seenIds.Add(eventId)) return;
                if (_seenIds.Count > 500) _seenIds.Clear();
            }
        }

        string finalType = normalizedType;
        string subType = (GetScalarProp(item, "sub_type") ?? "").ToLowerInvariant();
        if (finalType == "subscription" && (subType.Contains("gift") || IsTrue(item, "is_gift")))
        {
            finalType = "gift";
        }

        string name = (finalType == "gift"
            ? (GetScalarProp(item, "gifter_display_name") ?? GetScalarProp(item, "gifter") ?? GetScalarProp(item, "name"))
            : (GetScalarProp(item, "name") ?? GetScalarProp(item, "from") ?? GetScalarProp(item, "display_name")))
            ?? "Alguien";

        string amountText = finalType switch
        {
            "donation" => GetScalarProp(item, "formatted_amount")
                ?? FormatDonationAmount(GetScalarProp(item, "amount"), GetScalarProp(item, "currency")),
            "bits" => GetScalarProp(item, "amount") ?? "",
            "raid" => GetScalarProp(item, "raiders") ?? GetScalarProp(item, "viewers") ?? GetScalarProp(item, "amount") ?? "",
            "gift" => GetScalarProp(item, "mass_gift_count") ?? GetScalarProp(item, "amount") ?? "1",
            "subscription" => FormatSubMonths(GetScalarProp(item, "months")),
            _ => ""
        };

        string userMessage = GetScalarProp(item, "message") ?? "";

        _onEvent(finalType, name.Trim(), amountText.Trim(), userMessage.Trim());
    }

    private static string FormatDonationAmount(string? amount, string? currency)
    {
        if (string.IsNullOrWhiteSpace(amount)) return "";
        return string.IsNullOrWhiteSpace(currency) ? $"${amount}" : $"{amount} {currency}";
    }

    private static string FormatSubMonths(string? monthsRaw)
    {
        if (!int.TryParse(monthsRaw, out int m) || m <= 1) return "";
        return $"{m} meses";
    }

    private static bool IsTrue(JsonElement el, string propName) =>
        el.TryGetProperty(propName, out var p) && p.ValueKind == JsonValueKind.True;

    private static string? GetScalarProp(JsonElement el, string propName)
    {
        if (!el.TryGetProperty(propName, out var p)) return null;
        return p.ValueKind switch
        {
            JsonValueKind.String when !string.IsNullOrWhiteSpace(p.GetString()) => p.GetString(),
            JsonValueKind.Number => p.GetRawText(),
            _ => null
        };
    }
}