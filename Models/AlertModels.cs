namespace StreamMediaBridge.Models;

public sealed class AlertTypeConfig
{
    public bool Enabled { get; set; } = true;
    public string WindowTitle { get; set; } = "¡Nueva Alerta!";
    public string MessageTemplate { get; set; } = "{nombre}";
    public bool ShowUserMessage { get; set; } = true;
    public int DurationMs { get; set; } = 5000;
    public int Volume { get; set; } = 80;
    public string TextStyle { get; set; } = "classic";
    public string TextFont { get; set; } = "default";
    public bool TextBold { get; set; }
    public string TextAnim { get; set; } = "none";

    public string ImageFileName { get; set; } = "";
    public string ImageMimeType { get; set; } = "";
    public long ImageVersion { get; set; }

    public string SoundFileName { get; set; } = "";
    public string SoundMimeType { get; set; } = "";
    public long SoundVersion { get; set; }
}

public sealed class AlertsConfig
{
    public bool Enabled { get; set; } = true;
    public bool MuteAll { get; set; }
    public string EnterAnim { get; set; } = "pop";
    public string ExitAnim { get; set; } = "minimize";
    public Dictionary<string, AlertTypeConfig> Types { get; set; } = new(StringComparer.OrdinalIgnoreCase);
}

public sealed class AlertEventPayload
{
    public string Id { get; set; } = "";
    public string Type { get; set; } = "follow";
    public string WindowTitle { get; set; } = "";
    public string UserName { get; set; } = "";
    public string AmountText { get; set; } = "";
    public string FormattedText { get; set; } = "";
    public string UserMessage { get; set; } = "";
    public bool ShowUserMessage { get; set; } = true;
    public int DurationMs { get; set; } = 5000;
    public int Volume { get; set; } = 80;
    public bool Muted { get; set; }
    public string TextStyle { get; set; } = "classic";
    public string TextFont { get; set; } = "default";
    public bool TextBold { get; set; }
    public string TextAnim { get; set; } = "none";
    public string EnterAnim { get; set; } = "pop";
    public string ExitAnim { get; set; } = "minimize";
    public bool HasImage { get; set; }
    public long ImageVersion { get; set; }
    public bool HasSound { get; set; }
    public long SoundVersion { get; set; }
    public bool IsTest { get; set; }
    public long TimestampMs { get; set; }
}