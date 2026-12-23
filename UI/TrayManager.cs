using System.Diagnostics;

namespace StreamMediaBridge.UI;

internal sealed class TrayManager : IDisposable
{
    private readonly Func<string> _getPriority;
    private readonly ContextMenuStrip _trayMenu;
    private readonly ToolStripMenuItem _priorityMenuItem;
    private readonly NotifyIcon _trayIcon;
    private bool _disposed;

    public TrayManager(
        Func<string> getPriority,
        Action onTogglePriority,
        Action onRefreshCache,
        Action onSyncTwitch,
        Action onExit)
    {
        _getPriority = getPriority;
        _trayMenu = new ContextMenuStrip();

        var headerItem = new ToolStripMenuItem("Wolfy FM Bridge (Activo)") { Enabled = false };
        var openPanelItem = new ToolStripMenuItem("Abrir panel de control", null, (_, _) => OpenHtmlInBrowser("index.html"))
        {
            Font = new Font(_trayMenu.Font, FontStyle.Bold)
        };
        _priorityMenuItem = new ToolStripMenuItem("Prioridad: Spotify (Cambiar)", null, (_, _) => onTogglePriority());

        var refreshItem = new ToolStripMenuItem("Refrescar caché", null, (_, _) => onRefreshCache());
        var openOverlayItem = new ToolStripMenuItem("Abrir reproductor en navegador", null, (_, _) => OpenHtmlInBrowser("player.html"));
        var openCounterItem = new ToolStripMenuItem("Abrir contador en navegador", null, (_, _) => OpenHtmlInBrowser("counter.html"));
        var openFrameItem = new ToolStripMenuItem("Abrir marco de juego en navegador", null, (_, _) => OpenHtmlInBrowser("frame.html"));
        var openChatItem = new ToolStripMenuItem("Abrir chat MSN en navegador", null, (_, _) => OpenHtmlInBrowser("chat.html"));
        var syncTwitchItem = new ToolStripMenuItem("Sincronizar metas de Twitch ahora", null, (_, _) => onSyncTwitch());
        var exitItem = new ToolStripMenuItem("Salir", null, (_, _) => onExit());

        _trayMenu.Items.Add(headerItem);
        _trayMenu.Items.Add(new ToolStripSeparator());
        _trayMenu.Items.Add(openPanelItem);
        _trayMenu.Items.Add(_priorityMenuItem);
        _trayMenu.Items.Add(refreshItem);
        _trayMenu.Items.Add(openOverlayItem);
        _trayMenu.Items.Add(openCounterItem);
        _trayMenu.Items.Add(openFrameItem);
        _trayMenu.Items.Add(openChatItem);
        _trayMenu.Items.Add(syncTwitchItem);
        _trayMenu.Items.Add(new ToolStripSeparator());
        _trayMenu.Items.Add(exitItem);

        _trayIcon = new NotifyIcon
        {
            Icon = LoadOrCreateRetroIcon(),
            Text = "Wolfy FM Bridge • Doble clic: Panel de control",
            ContextMenuStrip = _trayMenu,
            Visible = true
        };

        _trayIcon.DoubleClick += (_, _) => OpenHtmlInBrowser("index.html");
    }

    public void UpdateLabels()
    {
        if (_disposed) return;

        void Apply()
        {
            string label = _getPriority() == "youtube" ? "YouTube" : "Spotify";
            _priorityMenuItem.Text = $"Prioridad: {label} (Cambiar)";
            _trayIcon.Text = $"Wolfy FM Bridge • Prioridad: {label}";
        }

        if (_trayMenu.InvokeRequired)
            _trayMenu.Invoke(Apply);
        else
            Apply();
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        _trayIcon.Visible = false;
        _trayIcon.Dispose();
        _trayMenu.Dispose();
    }

    private static void OpenHtmlInBrowser(string fileName)
    {
        string htmlPath = Path.Combine(AppContext.BaseDirectory, "overlay", fileName);
        if (!File.Exists(htmlPath))
            htmlPath = Path.Combine(@"C:\Users\Wolfy\Streams\StreamMediaBridge\overlay", fileName);

        if (File.Exists(htmlPath))
            Process.Start(new ProcessStartInfo(htmlPath) { UseShellExecute = true });
    }

    private static Icon LoadOrCreateRetroIcon()
    {
        string customIco = Path.Combine(AppContext.BaseDirectory, "icon.ico");
        if (File.Exists(customIco))
        {
            try { return new Icon(customIco); }
            catch (Exception ex) { Debug.WriteLine(ex); }
        }

        using var bmp = new Bitmap(16, 16);
        using (var g = Graphics.FromImage(bmp))
        {
            g.Clear(Color.Transparent);
            g.FillRectangle(new SolidBrush(Color.FromArgb(192, 192, 192)), 1, 2, 14, 12);
            g.DrawRectangle(Pens.Black, 1, 2, 13, 11);
            g.FillRectangle(new SolidBrush(Color.FromArgb(0, 0, 128)), 3, 4, 10, 6);
            g.FillRectangle(Brushes.Cyan, 5, 6, 2, 2);
            g.FillRectangle(Brushes.HotPink, 9, 6, 2, 2);
            g.FillRectangle(Brushes.DimGray, 4, 11, 8, 2);
        }

        return Icon.FromHandle(bmp.GetHicon());
    }
}