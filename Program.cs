using StreamMediaBridge.Server;
using StreamMediaBridge.Services;
using StreamMediaBridge.UI;

namespace StreamMediaBridge;

internal static class Program
{
    private static readonly StateStore Store = new();
    private static readonly ProfileStore Profiles = new();
    private static readonly SseHub Sse = new();
    private static readonly MediaService Media = new(Store);
    private static readonly ExpositorService Expositors = new(Profiles, pid => BroadcastProfileUpdate(pid));
    private static readonly HttpRouter Router = new("http://localhost:5123/");
    private static readonly PluginManager Plugins = new();
    private static readonly AlertsService Alerts = new(Sse);

    private static StreamlabsClient? _streamlabsClient;
    private static TwitchClient? _twitchClient;
    private static ChatHub? _chatHub;
    private static TrayManager? _tray;

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        Store.Load();
        Profiles.Load();
        Plugins.Load();
        Alerts.Load();

        var secrets = Store.GetSecretsSnapshot();
        var (chatTwitchCh, chatKickCh) = Store.GetChatChannels();

        _streamlabsClient = new StreamlabsClient(HandleStreamlabsEvent);
        _streamlabsClient.Start(secrets.StreamlabsToken);

        _twitchClient = new TwitchClient(HandleTwitchSync, HandleTwitchAuthUpdated);
        _twitchClient.Configure(
            secrets.TwitchClientId,
            secrets.TwitchClientSecret,
            secrets.TwitchAccessToken,
            secrets.TwitchRefreshToken,
            secrets.TwitchBroadcasterId,
            secrets.TwitchBroadcasterName);
        _twitchClient.Start();

        _chatHub = new ChatHub();
        _chatHub.Configure(chatTwitchCh, chatKickCh, Store.GetKnownRoomIdForChannel(chatTwitchCh));

        BridgeEndpoints.RegisterCoreRoutes(
            Router,
            Store,
            Profiles,
            Sse,
            Media,
            Expositors,
            Plugins,
            Alerts,
            () => _streamlabsClient,
            () => _twitchClient,
            () => _chatHub,
            BuildStatePayload,
            BroadcastProfileUpdate,
            BroadcastStateToAllProfiles,
            () => _tray?.UpdateLabels());

        if (!Router.TryStart())
        {
            MessageBox.Show(
                "Wolfy FM Bridge ya se está ejecutando en la bandeja del sistema.",
                "Wolfy FM Bridge",
                MessageBoxButtons.OK,
                MessageBoxIcon.Information);
            return;
        }

        _tray = new TrayManager(
            () => Store.Priority,
            onTogglePriority: () =>
            {
                Store.SetOrTogglePriority();
                Media.ClearCache();
                _tray?.UpdateLabels();
                BroadcastStateToAllProfiles();
            },
            onRefreshCache: () => Media.ClearCache(),
            onSyncTwitch: () => _twitchClient?.TriggerSyncSoon(100),
            onExit: ExitApplication);

        _ = Task.Run(async () =>
        {
            await Media.InitializeAsync();
            await Router.RunAsync();
        });

        Application.Run();
    }

    private static object BuildStatePayload() =>
        Store.BuildStatePayload(_streamlabsClient, _twitchClient, _chatHub);

    private static void BroadcastProfileUpdate(string profileId, string senderId = "", bool isLive = false)
    {
        if (string.IsNullOrWhiteSpace(profileId) || !Sse.HasSubscribers(profileId)) return;
        object? profileDto = Profiles.GetProfileDto(profileId);
        if (profileDto == null) return;

        Sse.BroadcastEvent("profile", new
        {
            type = isLive ? "live" : "profile",
            senderId,
            profile = profileDto,
            state = isLive ? null : BuildStatePayload()
        }, profileId);
    }

    private static void BroadcastStateToAllProfiles()
    {
        if (!Sse.HasSubscribers()) return;

        Sse.BroadcastEvent("state", new
        {
            type = "state",
            senderId = "",
            state = BuildStatePayload()
        });
    }

    private static void HandleTwitchAuthUpdated(string accessToken, string refreshToken, string broadcasterId, string broadcasterName)
    {
        var (twitchCh, kickCh, knownRoomId) = Store.HandleTwitchAuthUpdated(accessToken, refreshToken, broadcasterId, broadcasterName);
        _chatHub?.Configure(twitchCh, kickCh, knownRoomId);
    }

    private static void HandleTwitchSync(TwitchSyncResult sync) =>
        Store.HandleTwitchSync(sync);

    private static void HandleStreamlabsEvent(string eventType, string userName, string amountText, string userMessage)
    {
        if (Store.HandleStreamlabsEvent(eventType, userName))
            _twitchClient?.TriggerSyncSoon(2500);

        Alerts.EmitLiveAlert(eventType, userName, amountText, userMessage);
    }

    private static void ExitApplication()
    {
        _tray?.Dispose();
        _streamlabsClient?.Stop();
        _twitchClient?.Stop();
        _chatHub?.Stop();
        Sse.CloseAll();
        Router.Stop();
        Application.Exit();
    }
}