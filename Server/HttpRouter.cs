using System.Diagnostics;
using System.Net;
using System.Text;
using System.Text.Json;

namespace StreamMediaBridge.Server;

internal sealed class BridgeRouteContext
{
    private Dictionary<string, string>? _query;

    public HttpListenerContext RawContext { get; }
    public HttpListenerRequest Request => RawContext.Request;
    public HttpListenerResponse Response => RawContext.Response;
    public string Method { get; }
    public string Path { get; }
    public bool IsGet => Method == "GET";
    public bool IsPost => Method == "POST";
    public bool IsDetached { get; private set; }
    public bool HasResponded { get; private set; }

    public BridgeRouteContext(HttpListenerContext rawContext)
    {
        RawContext = rawContext;
        Method = (rawContext.Request.HttpMethod ?? "GET").ToUpperInvariant();
        Path = (rawContext.Request.Url?.AbsolutePath ?? "/").ToLowerInvariant();
    }

    public Dictionary<string, string> Query => _query ??= ParseQuery(Request.Url?.Query);

    public string GetQuery(string key, string fallback = "") =>
        Query.TryGetValue(key, out var val) ? val : fallback;

    public void MarkDetached() => IsDetached = true;

    public async Task<string> ReadBodyTextAsync()
    {
        using var reader = new StreamReader(Request.InputStream, Encoding.UTF8);
        return await reader.ReadToEndAsync();
    }

    public async Task<byte[]> ReadBodyBytesAsync()
    {
        using var ms = new MemoryStream();
        await Request.InputStream.CopyToAsync(ms);
        return ms.ToArray();
    }

    public async Task<JsonDocument?> ReadJsonBodyAsync()
    {
        string raw = await ReadBodyTextAsync();
        if (string.IsNullOrWhiteSpace(raw)) return null;
        try
        {
            return JsonDocument.Parse(raw);
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
            return null;
        }
    }

    public async Task WriteJsonAsync(object payload, int statusCode = 200)
    {
        if (HasResponded || IsDetached) return;
        HasResponded = true;

        string json = JsonSerializer.Serialize(payload);
        byte[] buffer = Encoding.UTF8.GetBytes(json);
        Response.StatusCode = statusCode;
        Response.ContentType = "application/json; charset=utf-8";
        Response.ContentLength64 = buffer.Length;
        await Response.OutputStream.WriteAsync(buffer, 0, buffer.Length);
        Response.Close();
    }

    public async Task WriteBytesAsync(byte[] data, string contentType, int statusCode = 200, string? cacheControl = null)
    {
        if (HasResponded || IsDetached) return;
        HasResponded = true;

        if (!string.IsNullOrWhiteSpace(cacheControl))
            Response.Headers["Cache-Control"] = cacheControl;

        Response.StatusCode = statusCode;
        Response.ContentType = contentType;
        Response.ContentLength64 = data.Length;
        await Response.OutputStream.WriteAsync(data, 0, data.Length);
        Response.Close();
    }

    public async Task WriteHtmlStatusAsync(string title, string message, bool ok)
    {
        if (HasResponded || IsDetached) return;
        HasResponded = true;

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
        Response.ContentType = "text/html; charset=utf-8";
        Response.ContentLength64 = bytes.Length;
        await Response.OutputStream.WriteAsync(bytes, 0, bytes.Length);
        Response.Close();
    }

    public void WriteStatus(int statusCode)
    {
        if (HasResponded || IsDetached) return;
        HasResponded = true;
        Response.StatusCode = statusCode;
        Response.Close();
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
}

internal sealed class HttpRouter
{
    private readonly string _prefix;
    private readonly HttpListener _listener = new();
    private readonly Dictionary<(string Method, string Path), Func<BridgeRouteContext, Task>> _routes = new();
    private readonly List<(string Method, string Prefix, Func<BridgeRouteContext, Task> Handler)> _prefixRoutes = new();

    public bool IsListening => _listener.IsListening;

    public HttpRouter(string prefix = "http://localhost:5123/")
    {
        _prefix = prefix;
        _listener.Prefixes.Add(_prefix);
    }

    public void MapGet(string path, Func<BridgeRouteContext, Task> handler) =>
        _routes[("GET", path.ToLowerInvariant())] = handler;

    public void MapPost(string path, Func<BridgeRouteContext, Task> handler) =>
        _routes[("POST", path.ToLowerInvariant())] = handler;

    public void MapAny(string path, Func<BridgeRouteContext, Task> handler) =>
        _routes[("ANY", path.ToLowerInvariant())] = handler;

    public void MapPrefix(string method, string prefix, Func<BridgeRouteContext, Task> handler) =>
        _prefixRoutes.Add((method.ToUpperInvariant(), prefix.ToLowerInvariant(), handler));

    public void MapStaticFolder(string urlPrefix, IReadOnlyList<string> physicalRoots, string cacheControl = "no-cache")
    {
        string cleanPrefix = urlPrefix.ToLowerInvariant();
        if (!cleanPrefix.EndsWith('/')) cleanPrefix += "/";

        MapPrefix("GET", cleanPrefix, async ctx =>
        {
            string rawRel = ctx.Path[cleanPrefix.Length..];
            string decodedRel = WebUtility.UrlDecode(rawRel).Replace('\\', '/').TrimStart('/');
            if (string.IsNullOrWhiteSpace(decodedRel) || decodedRel.Contains("..") || decodedRel.Contains(':'))
            {
                ctx.WriteStatus(400);
                return;
            }

            foreach (string root in physicalRoots)
            {
                if (!Directory.Exists(root)) continue;

                string fullRoot = Path.GetFullPath(root);
                if (!fullRoot.EndsWith(Path.DirectorySeparatorChar))
                    fullRoot += Path.DirectorySeparatorChar;

                string candidate = Path.GetFullPath(Path.Combine(fullRoot, decodedRel.Replace('/', Path.DirectorySeparatorChar)));
                if (!candidate.StartsWith(fullRoot, StringComparison.OrdinalIgnoreCase)) continue;
                if (!File.Exists(candidate)) continue;

                byte[] bytes = await File.ReadAllBytesAsync(candidate);
                await ctx.WriteBytesAsync(bytes, GuessMimeFromPath(candidate), 200, cacheControl);
                return;
            }

            ctx.WriteStatus(404);
        });
    }

    public bool TryStart()
    {
        try
        {
            _listener.Start();
            return true;
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
            return false;
        }
    }

    public void Stop()
    {
        try { _listener.Stop(); }
        catch (Exception ex) { Debug.WriteLine(ex); }
    }

    public async Task RunAsync()
    {
        while (_listener.IsListening)
        {
            HttpListenerContext context;
            try
            {
                context = await _listener.GetContextAsync();
            }
            catch (Exception ex)
            {
                Debug.WriteLine(ex);
                break;
            }

            _ = Task.Run(() => HandleContextAsync(context));
        }
    }

    private async Task HandleContextAsync(HttpListenerContext context)
    {
        var routeCtx = new BridgeRouteContext(context);
        try
        {
            var response = context.Response;
            response.Headers["Access-Control-Allow-Origin"] = "*";
            response.Headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
            response.Headers["Access-Control-Allow-Headers"] = "Content-Type";
            response.Headers["Cache-Control"] = "no-store, no-cache, must-revalidate";

            if (routeCtx.Method == "OPTIONS")
            {
                routeCtx.WriteStatus(204);
                return;
            }

            if (TryResolveHandler(routeCtx.Method, routeCtx.Path, out var handler))
            {
                await handler(routeCtx);
                if (!routeCtx.IsDetached && !routeCtx.HasResponded)
                    routeCtx.WriteStatus(204);
            }
            else
            {
                await routeCtx.WriteJsonAsync(new { ok = false, error = "Ruta no encontrada" }, 404);
            }
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
            if (!routeCtx.IsDetached && !routeCtx.HasResponded)
            {
                try { context.Response.Close(); }
                catch (Exception closeEx) { Debug.WriteLine(closeEx); }
            }
        }
    }

    private bool TryResolveHandler(string method, string path, out Func<BridgeRouteContext, Task> handler)
    {
        if (_routes.TryGetValue((method, path), out handler!))
            return true;

        if (_routes.TryGetValue(("ANY", path), out handler!))
            return true;

        foreach (var (pMethod, prefix, pHandler) in _prefixRoutes)
        {
            if ((pMethod == "ANY" || pMethod == method) && path.StartsWith(prefix, StringComparison.Ordinal))
            {
                handler = pHandler;
                return true;
            }
        }

        handler = null!;
        return false;
    }

    private static string GuessMimeFromPath(string filePath) =>
        Path.GetExtension(filePath).ToLowerInvariant() switch
        {
            ".html" or ".htm" => "text/html; charset=utf-8",
            ".css" => "text/css; charset=utf-8",
            ".js" or ".mjs" => "application/javascript; charset=utf-8",
            ".json" => "application/json; charset=utf-8",
            ".png" => "image/png",
            ".jpg" or ".jpeg" => "image/jpeg",
            ".gif" => "image/gif",
            ".webp" => "image/webp",
            ".svg" => "image/svg+xml",
            ".ico" => "image/x-icon",
            ".mp3" => "audio/mpeg",
            ".wav" => "audio/wav",
            ".ogg" => "audio/ogg",
            ".woff" => "font/woff",
            ".woff2" => "font/woff2",
            ".ttf" => "font/ttf",
            ".txt" => "text/plain; charset=utf-8",
            _ => "application/octet-stream"
        };
}