namespace StreamMediaBridge.Models;

public sealed class PluginSkinDefinition
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Swatch { get; set; } = "#c0c0c0";
}

public sealed class PluginWidgetDefinition
{
    public string Type { get; set; } = "";
    public string Label { get; set; } = "";
    public string ShortLabel { get; set; } = "";
    public string AddLabel { get; set; } = "";
    public string Entry { get; set; } = "";
    public int MinW { get; set; } = 220;
    public int MinH { get; set; } = 160;
    public int DefW { get; set; } = 360;
    public int DefH { get; set; } = 240;
    public bool DefaultVisible { get; set; } = true;
}

public sealed class PluginManifest
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Version { get; set; } = "1.0.0";
    public string Author { get; set; } = "";
    public string Description { get; set; } = "";
    public bool Enabled { get; set; } = true;
    public string SkinsCss { get; set; } = "";
    public List<PluginSkinDefinition> Skins { get; set; } = new();
    
    public string WindowStylesCss { get; set; } = "";
    public List<PluginSkinDefinition> WindowStyles { get; set; } = new();
    public List<PluginWidgetDefinition> Widgets { get; set; } = new();
    public List<string> RuntimeScripts { get; set; } = new();
    public List<string> PanelScripts { get; set; } = new();
}