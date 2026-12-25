using System.Diagnostics;
using System.Net;
using System.Text;
using System.Text.Json;

namespace StreamMediaBridge.Services;

internal sealed class SseHub
{
    private sealed class SseClient
    {
        public string ProfileId { get; init; } = "";
        public required HttpListenerResponse Response { get; init; }
        public SemaphoreSlim WriteLock { get; } = new(1, 1);
        public CancellationTokenSource Cts { get; } = new();
    }

    private readonly object _sseLock = new();
    private readonly List<SseClient> _clients = new();

    public bool HasSubscribers(string? profileId = null)
    {
        lock (_sseLock)
        {
            if (string.IsNullOrWhiteSpace(profileId)) return _clients.Count > 0;
            return _clients.Any(c => string.Equals(c.ProfileId, profileId, StringComparison.Ordinal));
        }
    }

    public void BroadcastEvent(string eventName, object payload, string? profileId = null)
    {
        List<SseClient> targets;
        lock (_sseLock)
        {
            if (_clients.Count == 0) return;
            targets = string.IsNullOrWhiteSpace(profileId)
                ? _clients.ToList()
                : _clients.Where(c => string.Equals(c.ProfileId, profileId, StringComparison.Ordinal)).ToList();
        }
        if (targets.Count == 0) return;

        string json = JsonSerializer.Serialize(payload);
        foreach (var client in targets)
        {
            _ = Task.Run(() => SendFrameAsync(client, eventName, json));
        }
    }

    public Task HandleProfileStreamAsync(
        HttpListenerContext context,
        string profileId,
        object? initialProfileDto,
        object initialStatePayload,
        Func<bool> isServerListening)
    {
        var initPayload = new
        {
            type = "init",
            senderId = "",
            profile = initialProfileDto,
            state = initialStatePayload
        };
        return HandleStreamCoreAsync(context, profileId, "profile", initPayload, isServerListening);
    }

    public Task HandleAlertStreamAsync(
        HttpListenerContext context,
        object initialConfigPayload,
        object initialStatePayload,
        Func<bool> isServerListening)
    {
        var initPayload = new
        {
            type = "init",
            config = initialConfigPayload,
            state = initialStatePayload
        };
        return HandleStreamCoreAsync(context, AlertsService.SseChannelId, "alertsInit", initPayload, isServerListening);
    }

    private async Task HandleStreamCoreAsync(
        HttpListenerContext context,
        string channelId,
        string initEventName,
        object initPayload,
        Func<bool> isServerListening)
    {
        var response = context.Response;
        response.Headers["Access-Control-Allow-Origin"] = "*";
        response.Headers["Cache-Control"] = "no-cache";
        response.Headers["Connection"] = "keep-alive";
        response.ContentType = "text/event-stream; charset=utf-8";
        response.SendChunked = true;

        var client = new SseClient { ProfileId = channelId, Response = response };
        lock (_sseLock) { _clients.Add(client); }

        string initJson = JsonSerializer.Serialize(initPayload);
        await SendFrameAsync(client, initEventName, initJson);

        try
        {
            while (!client.Cts.IsCancellationRequested && isServerListening())
            {
                await Task.Delay(20000, client.Cts.Token);
                byte[] ping = Encoding.UTF8.GetBytes(": ping\n\n");
                await client.WriteLock.WaitAsync(client.Cts.Token);
                try
                {
                    await response.OutputStream.WriteAsync(ping, 0, ping.Length, client.Cts.Token);
                    await response.OutputStream.FlushAsync(client.Cts.Token);
                }
                finally
                {
                    client.WriteLock.Release();
                }
            }
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
        }
        finally
        {
            RemoveClient(client);
        }
    }

    public void CloseAll()
    {
        List<SseClient> toClose;
        lock (_sseLock)
        {
            toClose = _clients.ToList();
            _clients.Clear();
        }

        foreach (var client in toClose)
        {
            try { client.Cts.Cancel(); } catch (Exception ex) { Debug.WriteLine(ex); }
            try { client.Response.Close(); } catch (Exception ex) { Debug.WriteLine(ex); }
        }
    }

    private void RemoveClient(SseClient client)
    {
        lock (_sseLock)
        {
            _clients.Remove(client);
        }
        try { client.Cts.Cancel(); } catch (Exception ex) { Debug.WriteLine(ex); }
        try { client.Response.Close(); } catch (Exception ex) { Debug.WriteLine(ex); }
    }

    private async Task SendFrameAsync(SseClient client, string eventName, string jsonData)
    {
        byte[] payloadBytes = Encoding.UTF8.GetBytes($"event: {eventName}\ndata: {jsonData}\n\n");
        bool remove = false;

        await client.WriteLock.WaitAsync();
        try
        {
            if (client.Cts.IsCancellationRequested)
            {
                remove = true;
            }
            else
            {
                await client.Response.OutputStream.WriteAsync(payloadBytes, 0, payloadBytes.Length);
                await client.Response.OutputStream.FlushAsync();
            }
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
            remove = true;
        }
        finally
        {
            client.WriteLock.Release();
        }

        if (remove) RemoveClient(client);
    }
}