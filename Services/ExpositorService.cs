using System.Diagnostics;
using System.Drawing.Imaging;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using StreamMediaBridge.Models;

namespace StreamMediaBridge.Services;

internal sealed class ExpositorService
{
    private const int MaxImageBytes = 20 * 1024 * 1024;

    private readonly ProfileStore _profiles;
    private readonly Action<string> _onProfileUpdated;
    private readonly string _expositorsDir;
    private readonly HttpClient _mediaHttp;

    public ExpositorService(ProfileStore profiles, Action<string> onProfileUpdated, string? baseDirectory = null)
    {
        _profiles = profiles;
        _onProfileUpdated = onProfileUpdated;
        string dir = string.IsNullOrWhiteSpace(baseDirectory) ? AppContext.BaseDirectory : baseDirectory;
        _expositorsDir = Path.Combine(dir, "expositors");
        _mediaHttp = CreateMediaHttpClient();
    }

    public async Task<(bool Found, byte[] Bytes, string Mime)> TryReadImageAsync(string rawUid)
    {
        string safeUid = SanitizeUid(rawUid);
        string binPath = Path.Combine(_expositorsDir, $"{safeUid}.bin");
        string metaPath = Path.Combine(_expositorsDir, $"{safeUid}.meta");

        if (!File.Exists(binPath))
            return (false, Array.Empty<byte>(), "image/png");

        string mime = File.Exists(metaPath) ? File.ReadAllText(metaPath).Trim() : "image/png";
        if (string.IsNullOrWhiteSpace(mime)) mime = "image/png";

        byte[] imgBytes = await File.ReadAllBytesAsync(binPath);
        return (true, imgBytes, mime);
    }

    public async Task<object> UploadAsync(string rawUid, string? rawName, string? contentType, Stream inputStream)
    {
        string fileName = !string.IsNullOrWhiteSpace(rawName)
            ? Path.GetFileName(rawName.Trim())
            : "imagen.png";
        string mime = string.IsNullOrWhiteSpace(contentType)
            ? GuessImageMimeFromExt(fileName)
            : contentType.Split(';')[0].Trim();

        using var ms = new MemoryStream();
        await inputStream.CopyToAsync(ms);
        byte[] imgData = ms.ToArray();

        if (imgData.Length > 0)
            mime = DetectImageMimeFromBytes(imgData, mime);

        var (ok, version, iw, ih) = await SaveImageBytesAsync(rawUid, imgData, mime, fileName);
        return new { ok, uid = rawUid, title = fileName, version, width = iw, height = ih };
    }

    public async Task<object> LoadFromClipboardAsync(string rawUid)
    {
        var clip = ReadClipboardOnStaThread();
        byte[]? bytes = clip.Bytes;
        string mime = clip.MimeType;
        string fileName = clip.FileName;
        string error = clip.Error;

        if (!string.IsNullOrWhiteSpace(clip.HtmlImageUrl) &&
            (bytes == null || clip.HtmlImageUrl.Contains(".gif", StringComparison.OrdinalIgnoreCase)))
        {
            var dlHtml = await DownloadImageFromUrlAsync(clip.HtmlImageUrl);
            if (dlHtml.Ok && dlHtml.Bytes != null)
            {
                bytes = dlHtml.Bytes;
                mime = dlHtml.Mime;
                fileName = dlHtml.FileName;
                error = "";
            }
        }

        if (bytes == null && !string.IsNullOrWhiteSpace(clip.Url))
        {
            var dl = await DownloadImageFromUrlAsync(clip.Url);
            if (dl.Ok && dl.Bytes != null)
            {
                bytes = dl.Bytes;
                mime = dl.Mime;
                fileName = dl.FileName;
                error = "";
            }
            else
            {
                error = dl.Error;
            }
        }

        if (bytes != null && bytes.Length > 0 && !string.IsNullOrWhiteSpace(rawUid))
        {
            var (ok, version, iw, ih) = await SaveImageBytesAsync(rawUid, bytes, mime, fileName);
            return new { ok, uid = rawUid, title = fileName, version, width = iw, height = ih, error = "" };
        }

        return new
        {
            ok = false,
            uid = rawUid,
            title = "",
            version = 0L,
            width = 0,
            height = 0,
            error = string.IsNullOrWhiteSpace(error) ? "No hay imagen ni enlace en el portapapeles." : error
        };
    }

    public async Task<object> LoadFromUrlAsync(string rawUid, string targetUrl)
    {
        var dl = await DownloadImageFromUrlAsync(targetUrl);
        if (dl.Ok && dl.Bytes != null && !string.IsNullOrWhiteSpace(rawUid))
        {
            var (ok, version, iw, ih) = await SaveImageBytesAsync(rawUid, dl.Bytes, dl.Mime, dl.FileName);
            return new { ok, uid = rawUid, title = dl.FileName, version, width = iw, height = ih, error = "" };
        }

        return new { ok = false, uid = rawUid, title = "", version = 0L, width = 0, height = 0, error = dl.Error };
    }

    public object Clear(string rawUid)
    {
        string safeUid = SanitizeUid(rawUid);

        try
        {
            string binPath = Path.Combine(_expositorsDir, $"{safeUid}.bin");
            string metaPath = Path.Combine(_expositorsDir, $"{safeUid}.meta");
            if (File.Exists(binPath)) File.Delete(binPath);
            if (File.Exists(metaPath)) File.Delete(metaPath);
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
        }

        foreach (string pid in _profiles.ClearExpositorImageMetadata(rawUid))
            _onProfileUpdated(pid);

        return new { ok = true };
    }

    private static HttpClient CreateMediaHttpClient()
    {
        var client = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
        client.DefaultRequestHeaders.UserAgent.ParseAdd("Mozilla/5.0 (Windows NT 10.0; Win64; x64) WolfyBridge/1.0");
        return client;
    }

    private static string SanitizeUid(string? rawUid)
    {
        var sb = new StringBuilder();
        foreach (char c in (rawUid ?? "").Trim())
        {
            if (char.IsLetterOrDigit(c) || c == '_' || c == '-')
                sb.Append(c);
        }
        return sb.Length > 0 ? sb.ToString() : "default";
    }

    private static string GuessImageMimeFromExt(string? pathOrName) =>
        Path.GetExtension(pathOrName ?? "").ToLowerInvariant() switch
        {
            ".jpg" or ".jpeg" => "image/jpeg",
            ".gif" => "image/gif",
            ".webp" => "image/webp",
            ".bmp" => "image/bmp",
            ".svg" => "image/svg+xml",
            _ => "image/png"
        };

    private static string DetectImageMimeFromBytes(byte[] data, string fallback = "image/png")
    {
        if (data.Length >= 8 && data[0] == 0x89 && data[1] == 0x50 && data[2] == 0x4E && data[3] == 0x47) return "image/png";
        if (data.Length >= 3 && data[0] == 0xFF && data[1] == 0xD8 && data[2] == 0xFF) return "image/jpeg";
        if (data.Length >= 6 && data[0] == 0x47 && data[1] == 0x49 && data[2] == 0x46 && data[3] == 0x38) return "image/gif";
        if (data.Length >= 12 && data[0] == 0x52 && data[1] == 0x49 && data[2] == 0x46 && data[3] == 0x46 &&
            data[8] == 0x57 && data[9] == 0x45 && data[10] == 0x42 && data[11] == 0x50) return "image/webp";
        if (data.Length >= 2 && data[0] == 0x42 && data[1] == 0x4D) return "image/bmp";
        return fallback;
    }

    private static bool LooksLikeImageBytes(byte[] data, string? contentType)
    {
        if (data.Length < 12) return false;
        if (!string.IsNullOrWhiteSpace(contentType) && contentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase))
            return true;
        return !string.IsNullOrEmpty(DetectImageMimeFromBytes(data, ""));
    }

    private static (int Width, int Height) TryReadImageDimensions(byte[] data)
    {
        try
        {
            using var ms = new MemoryStream(data);
            using var img = Image.FromStream(ms, useEmbeddedColorManagement: false, validateImageData: false);
            return (img.Width, img.Height);
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
            return (0, 0);
        }
    }

    private static string ExtractHtmlImgSrc(string html)
    {
        if (string.IsNullOrWhiteSpace(html)) return "";
        var m = Regex.Match(html, "<img[^>]+src\\s*=\\s*[\"'](https?://[^\"']+)[\"']", RegexOptions.IgnoreCase);
        return m.Success ? WebUtility.HtmlDecode(m.Groups[1].Value.Trim()) : "";
    }

    private static string ExtractMetaImageUrl(string html)
    {
        if (string.IsNullOrWhiteSpace(html)) return "";
        string[] patterns =
        [
            "<meta[^>]+(?:property|name)\\s*=\\s*[\"'](?:og:image|twitter:image)[\"'][^>]+content\\s*=\\s*[\"'](https?://[^\"']+)[\"']",
            "<meta[^>]+content\\s*=\\s*[\"'](https?://[^\"']+)[\"'][^>]+(?:property|name)\\s*=\\s*[\"'](?:og:image|twitter:image)[\"']"
        ];

        foreach (string pattern in patterns)
        {
            var m = Regex.Match(html, pattern, RegexOptions.IgnoreCase);
            if (m.Success)
                return WebUtility.HtmlDecode(m.Groups[1].Value.Trim());
        }
        return "";
    }

    private static ClipboardImageResult ReadClipboardOnStaThread()
    {
        var result = new ClipboardImageResult();
        var t = new Thread(() =>
        {
            try
            {
                if (Clipboard.ContainsFileDropList())
                {
                    var files = Clipboard.GetFileDropList();
                    foreach (string? f in files)
                    {
                        if (string.IsNullOrWhiteSpace(f) || !File.Exists(f)) continue;
                        string ext = Path.GetExtension(f).ToLowerInvariant();
                        if (ext is ".png" or ".jpg" or ".jpeg" or ".gif" or ".webp" or ".bmp" or ".svg")
                        {
                            var fi = new FileInfo(f);
                            if (fi.Length > 0 && fi.Length <= MaxImageBytes)
                            {
                                result.Bytes = File.ReadAllBytes(f);
                                result.FileName = Path.GetFileName(f);
                                result.MimeType = DetectImageMimeFromBytes(result.Bytes, GuessImageMimeFromExt(f));
                                return;
                            }
                        }
                    }
                }

                if (Clipboard.ContainsText(TextDataFormat.Html))
                {
                    result.HtmlImageUrl = ExtractHtmlImgSrc(Clipboard.GetText(TextDataFormat.Html));
                }

                if (Clipboard.ContainsData("PNG"))
                {
                    if (Clipboard.GetData("PNG") is MemoryStream pngMs)
                    {
                        byte[] rawPng = pngMs.ToArray();
                        if (rawPng.Length > 0 && rawPng.Length <= MaxImageBytes)
                        {
                            result.Bytes = rawPng;
                            result.MimeType = "image/png";
                            result.FileName = "portapapeles.png";
                            return;
                        }
                    }
                }

                if (Clipboard.ContainsImage())
                {
                    using var img = Clipboard.GetImage();
                    if (img != null)
                    {
                        using var ms = new MemoryStream();
                        img.Save(ms, ImageFormat.Png);
                        result.Bytes = ms.ToArray();
                        result.MimeType = "image/png";
                        result.FileName = "portapapeles.png";
                        return;
                    }
                }

                if (!string.IsNullOrWhiteSpace(result.HtmlImageUrl))
                    return;

                if (Clipboard.ContainsText())
                {
                    string txt = Clipboard.GetText().Trim().Trim('"');
                    if (Uri.TryCreate(txt, UriKind.Absolute, out var clipUri) &&
                        (clipUri.Scheme == Uri.UriSchemeHttp || clipUri.Scheme == Uri.UriSchemeHttps))
                    {
                        result.Url = txt;
                        return;
                    }

                    if (txt.StartsWith("data:image/", StringComparison.OrdinalIgnoreCase))
                    {
                        int comma = txt.IndexOf(',');
                        if (comma > 0)
                        {
                            string header = txt[5..comma];
                            string mime = header.Split(';')[0].Trim();
                            byte[] raw = Convert.FromBase64String(txt[(comma + 1)..]);
                            if (raw.Length > 0 && raw.Length <= MaxImageBytes)
                            {
                                result.Bytes = raw;
                                result.MimeType = string.IsNullOrWhiteSpace(mime) ? "image/png" : mime;
                                result.FileName = "portapapeles.png";
                                return;
                            }
                        }
                    }

                    if (File.Exists(txt))
                    {
                        var fi = new FileInfo(txt);
                        if (fi.Length > 0 && fi.Length <= MaxImageBytes)
                        {
                            byte[] raw = File.ReadAllBytes(txt);
                            if (LooksLikeImageBytes(raw, GuessImageMimeFromExt(txt)))
                            {
                                result.Bytes = raw;
                                result.FileName = Path.GetFileName(txt);
                                result.MimeType = DetectImageMimeFromBytes(raw, GuessImageMimeFromExt(txt));
                                return;
                            }
                        }
                    }
                }

                result.Error = "No hay imagen ni enlace válido en el portapapeles.";
            }
            catch (Exception ex)
            {
                Debug.WriteLine(ex);
                result.Error = "No se pudo leer el portapapeles de Windows.";
            }
        });
        t.SetApartmentState(ApartmentState.STA);
        t.Start();
        t.Join(4000);
        return result;
    }

    private async Task<(bool Ok, byte[]? Bytes, string Mime, string FileName, string Error)> DownloadImageFromUrlAsync(string url, int depth = 0)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
        {
            return (false, null, "image/png", "", "El enlace no es una URL válida.");
        }

        try
        {
            using var res = await _mediaHttp.GetAsync(uri);
            if (!res.IsSuccessStatusCode)
                return (false, null, "image/png", "", $"Error HTTP {(int)res.StatusCode} al descargar.");

            byte[] data = await res.Content.ReadAsByteArrayAsync();
            if (data.Length == 0 || data.Length > MaxImageBytes)
                return (false, null, "image/png", "", "La imagen está vacía o supera los 20 MB.");

            string? ct = res.Content.Headers.ContentType?.MediaType;
            if (!LooksLikeImageBytes(data, ct))
            {
                if (depth == 0 && ct?.Contains("html", StringComparison.OrdinalIgnoreCase) == true)
                {
                    int sampleLen = Math.Min(data.Length, 131072);
                    string html = Encoding.UTF8.GetString(data, 0, sampleLen);
                    string metaImg = ExtractMetaImageUrl(html);
                    if (!string.IsNullOrWhiteSpace(metaImg))
                        return await DownloadImageFromUrlAsync(metaImg, depth: 1);
                }
                return (false, null, "image/png", "", "El enlace no apunta a una imagen o GIF válido.");
            }

            string mime = DetectImageMimeFromBytes(data, string.IsNullOrWhiteSpace(ct) ? "image/png" : ct);
            string rawName = "";
            try { rawName = Path.GetFileName(Uri.UnescapeDataString(uri.AbsolutePath)); }
            catch (Exception ex) { Debug.WriteLine(ex); }

            if (string.IsNullOrWhiteSpace(rawName) || rawName.Length > 80 || !rawName.Contains('.'))
            {
                string ext = mime switch
                {
                    "image/jpeg" => ".jpg",
                    "image/gif" => ".gif",
                    "image/webp" => ".webp",
                    "image/bmp" => ".bmp",
                    _ => ".png"
                };
                rawName = $"imagen_web{ext}";
            }

            return (true, data, mime, rawName, "");
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
            return (false, null, "image/png", "", "No se pudo descargar la imagen del enlace.");
        }
    }

    private async Task<(bool Ok, long Version, int Width, int Height)> SaveImageBytesAsync(string rawUid, byte[] imgData, string mime, string fileName)
    {
        if (string.IsNullOrWhiteSpace(rawUid) || imgData.Length == 0 || imgData.Length > MaxImageBytes)
            return (false, 0, 0, 0);

        string safeUid = SanitizeUid(rawUid);
        Directory.CreateDirectory(_expositorsDir);
        await File.WriteAllBytesAsync(Path.Combine(_expositorsDir, $"{safeUid}.bin"), imgData);
        await File.WriteAllTextAsync(Path.Combine(_expositorsDir, $"{safeUid}.meta"), mime);

        long version = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var (iw, ih) = TryReadImageDimensions(imgData);

        var affectedProfiles = _profiles.UpdateExpositorImageMetadata(rawUid, fileName, version, iw, ih);
        foreach (string pid in affectedProfiles)
            _onProfileUpdated(pid);

        return (true, version, iw, ih);
    }
}