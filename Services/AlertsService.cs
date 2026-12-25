using System.Diagnostics;
using System.Text.Json;
using StreamMediaBridge.Models;

namespace StreamMediaBridge.Services;

internal sealed class AlertsService
{
    public const string SseChannelId = "__alerts__";

    private static readonly string[] CanonicalTypes =
    [
        "follow",
        "subscription",
        "gift",
        "donation",
        "bits",
        "raid"
    ];

    private readonly object _lock = new();
    private readonly SseHub _sse;
    private readonly string _configPath;
    private readonly string _mediaDir;
    private AlertsConfig _config = new();

    public AlertsService(SseHub sse, string? baseDirectory = null)
    {
        _sse = sse;
        string dir = string.IsNullOrWhiteSpace(baseDirectory) ? AppContext.BaseDirectory : baseDirectory;
        _configPath = Path.Combine(dir, "wolfy_alerts.json");
        _mediaDir = Path.Combine(dir, "wolfy_alerts_media");
    }

    public void Load()
    {
        AlertsConfig? loaded = null;
        try
        {
            if (File.Exists(_configPath))
            {
                string json = File.ReadAllText(_configPath);
                loaded = JsonSerializer.Deserialize<AlertsConfig>(json, new JsonSerializerOptions
                {
                    PropertyNameCaseInsensitive = true
                });
            }
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
        }

        lock (_lock)
        {
            _config = loaded ?? new AlertsConfig();
            EnsureDefaultsLocked();
        }
    }

    private void SaveLocked()
    {
        try
        {
            string json = JsonSerializer.Serialize(_config, new JsonSerializerOptions { WriteIndented = true });
            File.WriteAllText(_configPath, json);
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
        }
    }

    private void EnsureDefaultsLocked()
    {
        _config.EnterAnim = NormalizeEnterAnim(_config.EnterAnim);
        _config.ExitAnim = NormalizeExitAnim(_config.ExitAnim);
        _config.Types ??= new Dictionary<string, AlertTypeConfig>(StringComparer.OrdinalIgnoreCase);

        var normalized = new Dictionary<string, AlertTypeConfig>(StringComparer.OrdinalIgnoreCase);
        foreach (string key in CanonicalTypes)
        {
            if (_config.Types.TryGetValue(key, out var existing) && existing != null)
            {
                existing.DurationMs = Math.Clamp(existing.DurationMs, 1500, 20000);
                existing.Volume = Math.Clamp(existing.Volume, 0, 100);
                existing.TextStyle = NormalizeTextStyle(existing.TextStyle);
                var (normFont, impliedBold) = NormalizeTextFont(existing.TextFont);
                existing.TextFont = normFont;
                if (impliedBold) existing.TextBold = true;
                existing.TextAnim = NormalizeTextAnim(existing.TextAnim);
                if (string.IsNullOrWhiteSpace(existing.WindowTitle))
                    existing.WindowTitle = CreateDefaultTypeConfig(key).WindowTitle;
                if (string.IsNullOrWhiteSpace(existing.MessageTemplate))
                    existing.MessageTemplate = CreateDefaultTypeConfig(key).MessageTemplate;
                normalized[key] = existing;
            }
            else
            {
                normalized[key] = CreateDefaultTypeConfig(key);
            }
        }
        _config.Types = normalized;
    }

    private static AlertTypeConfig CreateDefaultTypeConfig(string type) =>
        type switch
        {
            "follow" => new AlertTypeConfig
            {
                WindowTitle = "¡Nuevo Seguidor!",
                MessageTemplate = "¡{nombre} ahora te sigue!",
                ShowUserMessage = false,
                DurationMs = 4500
            },
            "subscription" => new AlertTypeConfig
            {
                WindowTitle = "¡Nueva Suscripción!",
                MessageTemplate = "¡{nombre} se ha suscrito!",
                ShowUserMessage = true,
                DurationMs = 6000
            },
            "gift" => new AlertTypeConfig
            {
                WindowTitle = "¡Subs Regaladas!",
                MessageTemplate = "¡{nombre} regaló {cantidad} subs!",
                ShowUserMessage = false,
                DurationMs = 6000
            },
            "donation" => new AlertTypeConfig
            {
                WindowTitle = "¡Nueva Donación!",
                MessageTemplate = "¡{nombre} donó {cantidad}!",
                ShowUserMessage = true,
                DurationMs = 6500
            },
            "bits" => new AlertTypeConfig
            {
                WindowTitle = "¡Bits Recibidos!",
                MessageTemplate = "¡{nombre} envió {cantidad} bits!",
                ShowUserMessage = true,
                DurationMs = 5500
            },
            "raid" => new AlertTypeConfig
            {
                WindowTitle = "¡Raid Entrante!",
                MessageTemplate = "¡{nombre} llegó con un raid de {cantidad} viewers!",
                ShowUserMessage = false,
                DurationMs = 6500
            },
            _ => new AlertTypeConfig()
        };

    public static string NormalizeAlertType(string? raw) =>
        (raw ?? "").Trim().ToLowerInvariant() switch
        {
            "follow" or "follows" => "follow",
            "subscription" or "sub" or "resub" => "subscription",
            "gift" or "subgift" or "gift_sub" or "community_gift" => "gift",
            "donation" or "tip" => "donation",
            "bits" or "cheer" => "bits",
            "raid" or "host" => "raid",
            _ => ""
        };

    private static string NormalizeEnterAnim(string? raw) =>
        (raw ?? "").Trim().ToLowerInvariant() switch
        {
            "slide" => "slide",
            "zoom" => "zoom",
            "fade" => "fade",
            _ => "pop"
        };

    private static string NormalizeExitAnim(string? raw) =>
        (raw ?? "").Trim().ToLowerInvariant() switch
        {
            "fade" => "fade",
            _ => "minimize"
        };

    private static string NormalizeTextStyle(string? raw)
    {
        string clean = (raw ?? "").Trim().ToLowerInvariant();
        return clean switch
        {
            "wordart_rainbow" or "wordart_3d" or "wordart_chrome" or "wordart_wave" => clean,
            _ => "classic"
        };
    }

    private static (string Font, bool ImpliedBold) NormalizeTextFont(string? raw) =>
        (raw ?? "").Trim().ToLowerInvariant() switch
        {
            "vaporwave" => ("vaporwave", false),
            "vaporwave_tight" => ("vaporwave_tight", false),
            "floral_shoppe" => ("floral_shoppe", false),
            "pixel_paint" => ("pixel_paint", false),
            "gothic" => ("gothic", false),
            "gothic_bold" => ("gothic", true),
            "script" => ("script", false),
            "script_bold" => ("script", true),
            "double_struck" => ("double_struck", false),
            "uppercase" => ("uppercase", false),
            "serif" => ("serif", false),
            "serif_bold" => ("serif", true),
            "sans_italic" => ("sans_italic", false),
            "sans_bold_italic" => ("sans_italic", true),
            "monospace" => ("monospace", false),
            "circled" => ("circled", false),
            _ => ("default", false)
        };
    private static string NormalizeTextAnim(string? raw)
    {
        string clean = (raw ?? "").Trim().ToLowerInvariant();
        return clean switch
        {
            "wave" or "float" or "bounce" or "pulse" or "shake" or "shine" => clean,
            _ => "none"
        };
    }

    private string GetMediaFilePath(string type, string kind) =>
        Path.Combine(_mediaDir, $"alert_{type}_{kind}.bin");

    public object BuildConfigPayload()
    {
        lock (_lock)
        {
            EnsureDefaultsLocked();
            var typesDto = new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase);

            foreach (string key in CanonicalTypes)
            {
                var t = _config.Types[key];
                bool hasImg = File.Exists(GetMediaFilePath(key, "image"));
                bool hasSnd = File.Exists(GetMediaFilePath(key, "sound"));

                typesDto[key] = new
                {
                    enabled = t.Enabled,
                    windowTitle = t.WindowTitle,
                    messageTemplate = t.MessageTemplate,
                    showUserMessage = t.ShowUserMessage,
                    durationMs = t.DurationMs,
                    volume = t.Volume,
                    textStyle = t.TextStyle,
                    textFont = t.TextFont,
                    textBold = t.TextBold,
                    textAnim = t.TextAnim,
                    hasImage = hasImg,
                    imageFileName = hasImg ? t.ImageFileName : "",
                    imageVersion = hasImg ? t.ImageVersion : 0,
                    hasSound = hasSnd,
                    soundFileName = hasSnd ? t.SoundFileName : "",
                    soundVersion = hasSnd ? t.SoundVersion : 0
                };
            }

            return new
            {
                enabled = _config.Enabled,
                muteAll = _config.MuteAll,
                enterAnim = _config.EnterAnim,
                exitAnim = _config.ExitAnim,
                types = typesDto
            };
        }
    }

    public bool UpdateConfigFromJson(JsonElement root)
    {
        bool changed = false;

        lock (_lock)
        {
            EnsureDefaultsLocked();

            if (root.TryGetProperty("enabled", out var enProp) && (enProp.ValueKind == JsonValueKind.True || enProp.ValueKind == JsonValueKind.False))
            {
                _config.Enabled = enProp.GetBoolean();
                changed = true;
            }
            if (root.TryGetProperty("muteAll", out var mProp) && (mProp.ValueKind == JsonValueKind.True || mProp.ValueKind == JsonValueKind.False))
            {
                _config.MuteAll = mProp.GetBoolean();
                changed = true;
            }
            if (root.TryGetProperty("enterAnim", out var eaProp))
            {
                _config.EnterAnim = NormalizeEnterAnim(eaProp.GetString());
                changed = true;
            }
            if (root.TryGetProperty("exitAnim", out var exProp))
            {
                _config.ExitAnim = NormalizeExitAnim(exProp.GetString());
                changed = true;
            }

            if (root.TryGetProperty("types", out var typesProp) && typesProp.ValueKind == JsonValueKind.Object)
            {
                foreach (var prop in typesProp.EnumerateObject())
                {
                    string key = NormalizeAlertType(prop.Name);
                    if (string.IsNullOrEmpty(key) || prop.Value.ValueKind != JsonValueKind.Object) continue;
                    if (ApplyTypePatchLocked(_config.Types[key], prop.Value)) changed = true;
                }
            }
            else if (root.TryGetProperty("type", out var singleTypeProp))
            {
                string key = NormalizeAlertType(singleTypeProp.GetString());
                if (!string.IsNullOrEmpty(key))
                {
                    var patchObj = root.TryGetProperty("settings", out var sProp) && sProp.ValueKind == JsonValueKind.Object
                        ? sProp
                        : root;
                    if (ApplyTypePatchLocked(_config.Types[key], patchObj)) changed = true;
                }
            }

            if (changed) SaveLocked();
        }

        if (changed) BroadcastConfig();
        return changed;
    }

    private static bool ApplyTypePatchLocked(AlertTypeConfig target, JsonElement el)
    {
        bool changed = false;
        if (el.TryGetProperty("enabled", out var en) && (en.ValueKind == JsonValueKind.True || en.ValueKind == JsonValueKind.False))
        {
            target.Enabled = en.GetBoolean();
            changed = true;
        }
        if (el.TryGetProperty("windowTitle", out var wt))
        {
            string val = (wt.GetString() ?? "").Trim();
            if (!string.IsNullOrEmpty(val)) { target.WindowTitle = val; changed = true; }
        }
        if (el.TryGetProperty("messageTemplate", out var mt))
        {
            string val = (mt.GetString() ?? "").Trim();
            if (!string.IsNullOrEmpty(val)) { target.MessageTemplate = val; changed = true; }
        }
        if (el.TryGetProperty("showUserMessage", out var sm) && (sm.ValueKind == JsonValueKind.True || sm.ValueKind == JsonValueKind.False))
        {
            target.ShowUserMessage = sm.GetBoolean();
            changed = true;
        }
        if (el.TryGetProperty("durationMs", out var dur) && dur.TryGetInt32(out int dVal))
        {
            target.DurationMs = Math.Clamp(dVal, 1500, 20000);
            changed = true;
        }
        if (el.TryGetProperty("volume", out var vol) && vol.TryGetInt32(out int vVal))
        {
            target.Volume = Math.Clamp(vVal, 0, 100);
            changed = true;
        }
        if (el.TryGetProperty("textStyle", out var ts))
        {
            target.TextStyle = NormalizeTextStyle(ts.GetString());
            changed = true;
        }
        if (el.TryGetProperty("textFont", out var tf))
        {
            var (normFont, impliedBold) = NormalizeTextFont(tf.GetString());
            target.TextFont = normFont;
            if (impliedBold) target.TextBold = true;
            changed = true;
        }
        if (el.TryGetProperty("textBold", out var tb) && (tb.ValueKind == JsonValueKind.True || tb.ValueKind == JsonValueKind.False))
        {
            target.TextBold = tb.GetBoolean();
            changed = true;
        }
        if (el.TryGetProperty("textAnim", out var ta))
        {
            target.TextAnim = NormalizeTextAnim(ta.GetString());
            changed = true;
        }
        return changed;
    }

    public async Task<(bool Ok, string Error)> SaveMediaAsync(string rawType, string rawKind, byte[] data, string fileName, string mime)
    {
        string type = NormalizeAlertType(rawType);
        string kind = (rawKind ?? "").Trim().ToLowerInvariant() == "sound" ? "sound" : "image";
        if (string.IsNullOrEmpty(type)) return (false, "Tipo de alerta inválido.");

        int maxBytes = kind == "image" ? 12 * 1024 * 1024 : 8 * 1024 * 1024;
        if (data.Length == 0 || data.Length > maxBytes)
            return (false, kind == "image" ? "La imagen/GIF está vacía o supera 12 MB." : "El sonido está vacío o supera 8 MB.");

        Directory.CreateDirectory(_mediaDir);
        string filePath = GetMediaFilePath(type, kind);
        await File.WriteAllBytesAsync(filePath, data);

        long ver = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        string safeName = string.IsNullOrWhiteSpace(fileName) ? $"{type}_{kind}" : Path.GetFileName(fileName);
        string safeMime = string.IsNullOrWhiteSpace(mime)
            ? (kind == "image" ? "image/gif" : "audio/mpeg")
            : mime.Split(';')[0].Trim();

        lock (_lock)
        {
            EnsureDefaultsLocked();
            var cfg = _config.Types[type];
            if (kind == "image")
            {
                cfg.ImageFileName = safeName;
                cfg.ImageMimeType = safeMime;
                cfg.ImageVersion = ver;
            }
            else
            {
                cfg.SoundFileName = safeName;
                cfg.SoundMimeType = safeMime;
                cfg.SoundVersion = ver;
            }
            SaveLocked();
        }

        BroadcastConfig();
        return (true, "");
    }

    public bool ResetMedia(string rawType, string rawKind)
    {
        string type = NormalizeAlertType(rawType);
        string kind = (rawKind ?? "").Trim().ToLowerInvariant() == "sound" ? "sound" : "image";
        if (string.IsNullOrEmpty(type)) return false;

        string filePath = GetMediaFilePath(type, kind);
        try { if (File.Exists(filePath)) File.Delete(filePath); }
        catch (Exception ex) { Debug.WriteLine(ex); }

        lock (_lock)
        {
            EnsureDefaultsLocked();
            var cfg = _config.Types[type];
            if (kind == "image")
            {
                cfg.ImageFileName = "";
                cfg.ImageMimeType = "";
                cfg.ImageVersion = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            }
            else
            {
                cfg.SoundFileName = "";
                cfg.SoundMimeType = "";
                cfg.SoundVersion = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            }
            SaveLocked();
        }

        BroadcastConfig();
        return true;
    }

    public async Task<(bool Found, byte[] Bytes, string Mime)> TryReadMediaAsync(string rawType, string rawKind)
    {
        string type = NormalizeAlertType(rawType);
        string kind = (rawKind ?? "").Trim().ToLowerInvariant() == "sound" ? "sound" : "image";
        if (string.IsNullOrEmpty(type)) return (false, Array.Empty<byte>(), "application/octet-stream");

        string filePath = GetMediaFilePath(type, kind);
        if (!File.Exists(filePath)) return (false, Array.Empty<byte>(), "application/octet-stream");

        string mime;
        lock (_lock)
        {
            EnsureDefaultsLocked();
            var cfg = _config.Types[type];
            mime = kind == "image"
                ? (string.IsNullOrWhiteSpace(cfg.ImageMimeType) ? "image/gif" : cfg.ImageMimeType)
                : (string.IsNullOrWhiteSpace(cfg.SoundMimeType) ? "audio/mpeg" : cfg.SoundMimeType);
        }

        byte[] bytes = await File.ReadAllBytesAsync(filePath);
        return (true, bytes, mime);
    }

    public AlertEventPayload? EmitLiveAlert(
        string rawType,
        string userName,
        string amountText = "",
        string userMessage = "",
        bool isTest = false)
    {
        string type = NormalizeAlertType(rawType);
        if (string.IsNullOrEmpty(type)) return null;

        AlertEventPayload payload;
        lock (_lock)
        {
            EnsureDefaultsLocked();
            var cfg = _config.Types[type];
            if (!isTest && (!_config.Enabled || !cfg.Enabled)) return null;

            string safeUser = string.IsNullOrWhiteSpace(userName) ? "Alguien" : userName.Trim();
            string safeAmount = (amountText ?? "").Trim();
            string formatted = (cfg.MessageTemplate ?? "{nombre}")
                .Replace("{nombre}", safeUser, StringComparison.OrdinalIgnoreCase)
                .Replace("{user}", safeUser, StringComparison.OrdinalIgnoreCase)
                .Replace("{cantidad}", safeAmount, StringComparison.OrdinalIgnoreCase)
                .Replace("{amount}", safeAmount, StringComparison.OrdinalIgnoreCase);

            bool hasImg = File.Exists(GetMediaFilePath(type, "image"));
            bool hasSnd = File.Exists(GetMediaFilePath(type, "sound"));

            payload = new AlertEventPayload
            {
                Id = $"al_{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}_{Random.Shared.Next(1000, 9999)}",
                Type = type,
                WindowTitle = cfg.WindowTitle,
                UserName = safeUser,
                AmountText = safeAmount,
                FormattedText = formatted,
                UserMessage = (userMessage ?? "").Trim(),
                ShowUserMessage = cfg.ShowUserMessage,
                DurationMs = cfg.DurationMs,
                Volume = cfg.Volume,
                Muted = _config.MuteAll,
                TextStyle = cfg.TextStyle,
                TextFont = cfg.TextFont,
                TextBold = cfg.TextBold,
                TextAnim = cfg.TextAnim,
                EnterAnim = _config.EnterAnim,
                ExitAnim = _config.ExitAnim,
                HasImage = hasImg,
                ImageVersion = hasImg ? cfg.ImageVersion : 0,
                HasSound = hasSnd,
                SoundVersion = hasSnd ? cfg.SoundVersion : 0,
                IsTest = isTest,
                TimestampMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
            };
        }

        _sse.BroadcastEvent("alert", payload, SseChannelId);
        return payload;
    }

    public AlertEventPayload? EmitTestAlert(string rawType, string? userName = null, string? amountText = null, string? userMessage = null)
    {
        string type = NormalizeAlertType(rawType);
        if (string.IsNullOrEmpty(type)) type = "follow";

        var (defUser, defAmt, defMsg) = type switch
        {
            "subscription" => ("WolfySub", "3 meses", "¡Aguante el stream retro!"),
            "gift" => ("WolfyGeneroso", "5", ""),
            "donation" => ("Donador98", "$5.00 USD", "¡Para un café y más ventanas Win98!"),
            "bits" => ("CheererXP", "500", "¡Toma unos bits!"),
            "raid" => ("StreamerAmigo", "42", ""),
            _ => ("WolfyViewer", "", "")
        };

        return EmitLiveAlert(
            type,
            string.IsNullOrWhiteSpace(userName) ? defUser : userName,
            string.IsNullOrWhiteSpace(amountText) ? defAmt : amountText,
            string.IsNullOrWhiteSpace(userMessage) ? defMsg : userMessage,
            isTest: true);
    }

    public void ClearQueue()
    {
        _sse.BroadcastEvent("alertsClear", new { type = "alertsClear", timestampMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() }, SseChannelId);
    }

    private void BroadcastConfig()
    {
        _sse.BroadcastEvent("alertsConfig", new { type = "alertsConfig", config = BuildConfigPayload() }, SseChannelId);
    }
}