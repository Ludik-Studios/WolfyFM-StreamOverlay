using System.Text.Json;
using System.Text.Json.Serialization;

namespace StreamMediaBridge.Models;

public sealed class BridgeState
{
    public string Skin { get; set; } = "default";
    public string WindowStyle { get; set; } = "win98";

    public int UiFontScale { get; set; } = 100;               // 75% a 150%
    public int WindowBorderTransparency { get; set; } = 0;    // 0% (sólido) a 100% (invisible)
    public int Followers { get; set; }
    public int FollowersGoal { get; set; } = 100;
    public int FollowersStep { get; set; } = 10;
    public int Subs { get; set; }
    public int SubsGoal { get; set; } = 10;
    public int SubsStep { get; set; }
    public bool LinkTwitchFollowers { get; set; } = true;
    public bool LinkTwitchSubs { get; set; } = true;
    public string LastSupporter { get; set; } = "Nadie todavía";
    public string TickerText { get; set; } = "Último follow/sub:";
    public string PlayerTitleMarquee { get; set; } = "auto";
    public string PlayerArtistMarquee { get; set; } = "auto";
    public string CounterMarquee { get; set; } = "auto";
    public string PlayerTitleDir { get; set; } = "left";
    public string PlayerArtistDir { get; set; } = "left";
    public string CounterDir { get; set; } = "left";

    public int FrameWidth { get; set; } = 1280;
    public int FrameHeight { get; set; } = 720;
    public string FrameTitle { get; set; } = "Wolfy Game.exe";
    public bool FrameStandby { get; set; } = true;
    public string FrameBgMode { get; set; } = "standby";
    public string FrameChromaColor { get; set; } = "#00b140";

    public int ChatWidth { get; set; } = 360;
    public int ChatHeight { get; set; } = 440;
    public int ChatFontSize { get; set; } = 12;
    public string ChatHeaderTitle { get; set; } = "Conversación - Stream Chat";
    public string ChatTwitchChannel { get; set; } = "";
    public string ChatKickChannel { get; set; } = "";
    public bool ChatSoundEnabled { get; set; } = true;
    public int ChatSoundVolume { get; set; } = 75;
    public int ChatSoundCooldownMs { get; set; } = 1200;
    public string ChatSoundFileName { get; set; } = "";
    public string ChatSoundMimeType { get; set; } = "";
    public long ChatSoundVersion { get; set; }
    public bool ChatUseGlobalSkin { get; set; }

    public bool ChatShowMenuBar { get; set; } = true;
    public bool ChatShowToolBar { get; set; } = true;
    public bool ChatShowContactBar { get; set; } = true;
    public bool ChatShowNoticeBanner { get; set; } = true;
    public bool ChatShowCompose { get; set; } = true;
    public bool ChatShowAvatar { get; set; } = true;
    public string ChatAvatarMode { get; set; } = "default";
    public string ChatAvatarFileName { get; set; } = "";
    public string ChatAvatarMimeType { get; set; } = "";
    public long ChatAvatarVersion { get; set; }
}

public sealed class BridgeSecrets
{
    public string StreamlabsToken { get; set; } = "";
    public string TwitchClientId { get; set; } = "";
    public string TwitchClientSecret { get; set; } = "";
    public string TwitchAccessToken { get; set; } = "";
    public string TwitchRefreshToken { get; set; } = "";
    public string TwitchBroadcasterId { get; set; } = "";
    public string TwitchBroadcasterName { get; set; } = "";
}

public sealed class ProfileWidgetItem
{
    public string Uid { get; set; } = "";
    public string Type { get; set; } = "player";
    public double X { get; set; } = 20;
    public double Y { get; set; } = 20;
    public double Width { get; set; } = 452;
    public double Height { get; set; } = 204;
    public int ZIndex { get; set; } = 1;
    public int? ChromeSize { get; set; }
    public int? FontScale { get; set; }
    public int? BorderTransparency { get; set; }
    public bool FreeResize { get; set; }
    public bool AutoPriorityHeight { get; set; } = true;
    public bool Pinned { get; set; }
    public string ExpositorTitle { get; set; } = "";
    public long ExpositorVersion { get; set; }
    public bool ExpositorAutoSize { get; set; } = true;
    public bool ExpositorLimitEnabled { get; set; } = true;
    public int ExpositorMaxW { get; set; } = 600;
    public int ExpositorMaxH { get; set; } = 500;
    public int ExpositorImgW { get; set; }
    public int ExpositorImgH { get; set; }
    public bool ExpositorVisible { get; set; }
    public string ExpositorTitleMode { get; set; } = "file";
    public string ExpositorCustomTitle { get; set; } = "";
    public int ExpositorIndex { get; set; }
    public string ExpositorBgMode { get; set; } = "theme";
    public string ExpositorBgColor { get; set; } = "#ffffff";

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public Dictionary<string, JsonElement>? PluginData { get; set; }
}

public sealed class LayoutProfile
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "perfil1";
    public string FileName { get; set; } = "perfil1.html";
    public int Width { get; set; } = 1920;
    public int Height { get; set; } = 1080;
    public int ChromeSize { get; set; }
    public List<ProfileWidgetItem> Widgets { get; set; } = new();

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public Dictionary<string, JsonElement>? PluginData { get; set; }
}

public sealed class ClipboardImageResult
{
    public byte[]? Bytes { get; set; }
    public string MimeType { get; set; } = "image/png";
    public string FileName { get; set; } = "";
    public string Url { get; set; } = "";
    public string HtmlImageUrl { get; set; } = "";
    public string Error { get; set; } = "";
}

public static class BridgeNormalizers
{
    public static bool ParseBool(string? raw) =>
        raw != null && (raw.Equals("true", StringComparison.OrdinalIgnoreCase) || raw == "1");

    public static string NormalizeMarqueeMode(string? mode) =>
        (mode ?? "").Trim().ToLowerInvariant() switch
        {
            "always" => "always",
            "off" => "off",
            _ => "auto"
        };

    public static string NormalizeMarqueeDir(string? dir) =>
        (dir ?? "").Trim().ToLowerInvariant() switch
        {
            "right" => "right",
            "loop" => "loop",
            _ => "left"
        };

    public static string NormalizeAvatarMode(string? mode) =>
        (mode ?? "").Trim().ToLowerInvariant() switch
        {
            "custom" => "custom",
            "channel" => "channel",
            _ => "default"
        };

    public static string NormalizeWindowStyle(string? style)
    {
        string raw = (style ?? "").Trim().ToLowerInvariant();
        if (string.IsNullOrWhiteSpace(raw)) return "win98";

        var sb = new System.Text.StringBuilder(raw.Length);
        foreach (char c in raw)
        {
            if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_' || c == '-')
                sb.Append(c);
        }

        string clean = sb.ToString();
        return string.IsNullOrWhiteSpace(clean) ? "win98" : clean;
    }

    public static string NormalizeFrameBgMode(string? mode, bool fallbackStandby = true) =>
        (mode ?? "").Trim().ToLowerInvariant() switch
        {
            "empty" => "empty",
            "tinted" or "transparent" => "tinted",
            "chroma" => "chroma",
            "standby" => "standby",
            _ => fallbackStandby ? "standby" : "tinted"
        };

    public static string NormalizeExpositorTitleMode(string? mode) =>
        (mode ?? "").Trim().ToLowerInvariant() switch
        {
            "custom" => "custom",
            "none" => "none",
            "generic" => "generic",
            _ => "file"
        };

    public static string NormalizeExpositorBgMode(string? mode) =>
        (mode ?? "").Trim().ToLowerInvariant() == "flat" ? "flat" : "theme";

    public static string NormalizeHexColor(string? color, string fallback = "#ffffff")
    {
        string clean = (color ?? "").Trim();
        if (clean.Length == 7 && clean[0] == '#')
        {
            for (int i = 1; i < 7; i++)
            {
                char c = clean[i];
                bool isHex = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
                if (!isHex) return fallback;
            }
            return clean.ToLowerInvariant();
        }
        return fallback;
    }
}