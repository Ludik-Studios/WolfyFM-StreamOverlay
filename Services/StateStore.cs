using System.Diagnostics;
using System.Text.Json;
using StreamMediaBridge.Models;

namespace StreamMediaBridge.Services;

internal sealed class StateStore
{
    private readonly object _stateLock = new();
    private readonly object _secretsLock = new();

    private readonly string _stateFilePath;
    private readonly string _secretsFilePath;

    private BridgeState _state = new();
    private BridgeSecrets _secrets = new();
    private string _priority = "spotify";

    private bool _twitchControlsFollowerGoal;
    private bool _twitchControlsSubGoal;
    private string _lastKnownTwitchFollower = "";

    public string ChatSoundPath { get; }
    public string ChatAvatarPath { get; }

    public StateStore(string? baseDirectory = null)
    {
        string dir = string.IsNullOrWhiteSpace(baseDirectory) ? AppContext.BaseDirectory : baseDirectory;
        _stateFilePath = Path.Combine(dir, "wolfy_state.json");
        _secretsFilePath = Path.Combine(dir, "wolfy_secrets.json");
        ChatSoundPath = Path.Combine(dir, "wolfy_chat_sound.bin");
        ChatAvatarPath = Path.Combine(dir, "wolfy_chat_avatar.bin");
    }

    public string Priority
    {
        get
        {
            lock (_stateLock) return _priority;
        }
    }

    public string SetOrTogglePriority(string? requested = null)
    {
        string? clean = requested?.Trim().ToLowerInvariant();
        lock (_stateLock)
        {
            if (clean == "spotify" || clean == "youtube")
                _priority = clean;
            else
                _priority = _priority == "spotify" ? "youtube" : "spotify";
            return _priority;
        }
    }

    public void Load()
    {
        LoadState();
        LoadSecrets();
    }

    private void LoadState()
    {
        BridgeState? loaded = null;
        try
        {
            if (File.Exists(_stateFilePath))
            {
                string json = File.ReadAllText(_stateFilePath);
                loaded = JsonSerializer.Deserialize<BridgeState>(json, new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
            }
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
        }

        lock (_stateLock)
        {
            if (loaded != null) _state = loaded;
            _state.FrameBgMode = BridgeNormalizers.NormalizeFrameBgMode(_state.FrameBgMode, _state.FrameStandby);
            _state.FrameStandby = _state.FrameBgMode == "standby";
            _state.FrameChromaColor = BridgeNormalizers.NormalizeHexColor(_state.FrameChromaColor, "#00b140");
        }
    }

    private void SaveState()
    {
        try
        {
            string json;
            lock (_stateLock)
            {
                json = JsonSerializer.Serialize(_state, new JsonSerializerOptions { WriteIndented = true });
            }
            File.WriteAllText(_stateFilePath, json);
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
        }
    }

    private void LoadSecrets()
    {
        try
        {
            if (File.Exists(_secretsFilePath))
            {
                string json = File.ReadAllText(_secretsFilePath);
                var loaded = JsonSerializer.Deserialize<BridgeSecrets>(json, new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
                if (loaded != null)
                {
                    lock (_secretsLock) { _secrets = loaded; }
                }
            }
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
        }
    }

    private void SaveSecrets()
    {
        try
        {
            string json;
            lock (_secretsLock)
            {
                json = JsonSerializer.Serialize(_secrets, new JsonSerializerOptions
                {
                    WriteIndented = true,
                    PropertyNamingPolicy = JsonNamingPolicy.CamelCase
                });
            }
            File.WriteAllText(_secretsFilePath, json);
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
        }
    }

    public BridgeSecrets GetSecretsSnapshot()
    {
        lock (_secretsLock)
        {
            return new BridgeSecrets
            {
                StreamlabsToken = _secrets.StreamlabsToken,
                TwitchClientId = _secrets.TwitchClientId,
                TwitchClientSecret = _secrets.TwitchClientSecret,
                TwitchAccessToken = _secrets.TwitchAccessToken,
                TwitchRefreshToken = _secrets.TwitchRefreshToken,
                TwitchBroadcasterId = _secrets.TwitchBroadcasterId,
                TwitchBroadcasterName = _secrets.TwitchBroadcasterName
            };
        }
    }

    public (string TwitchChannel, string KickChannel) GetChatChannels()
    {
        lock (_stateLock)
        {
            return (_state.ChatTwitchChannel, _state.ChatKickChannel);
        }
    }

    public (string Priority, string Skin, string TitleMarquee, string ArtistMarquee, string TitleDir, string ArtistDir) GetPlayerMediaSettings()
    {
        lock (_stateLock)
        {
            return (
                _priority,
                _state.Skin,
                _state.PlayerTitleMarquee,
                _state.PlayerArtistMarquee,
                _state.PlayerTitleDir,
                _state.PlayerArtistDir
            );
        }
    }

    public string GetChatSoundMime()
    {
        lock (_stateLock)
        {
            return string.IsNullOrWhiteSpace(_state.ChatSoundMimeType) ? "audio/mpeg" : _state.ChatSoundMimeType;
        }
    }

    public string GetChatAvatarMime()
    {
        lock (_stateLock)
        {
            return string.IsNullOrWhiteSpace(_state.ChatAvatarMimeType) ? "image/png" : _state.ChatAvatarMimeType;
        }
    }

    public string GetKnownRoomIdForChannel(string? channel)
    {
        string clean = (channel ?? "").Trim().TrimStart('#', '@');
        if (string.IsNullOrEmpty(clean)) return "";

        lock (_secretsLock)
        {
            if (!string.IsNullOrWhiteSpace(_secrets.TwitchBroadcasterId) &&
                string.Equals(clean, _secrets.TwitchBroadcasterName, StringComparison.OrdinalIgnoreCase))
            {
                return _secrets.TwitchBroadcasterId;
            }
        }
        return "";
    }

    public bool UpdateSkin(string? newSkin)
    {
        string clean = (newSkin ?? "").Trim();
        if (string.IsNullOrWhiteSpace(clean)) return false;

        lock (_stateLock) { _state.Skin = clean; }
        SaveState();
        return true;
    }

    public bool UpdateWindowStyle(string? newStyle)
    {
        string clean = (newStyle ?? "").Trim();
        if (string.IsNullOrWhiteSpace(clean)) return false;

        lock (_stateLock) { _state.WindowStyle = BridgeNormalizers.NormalizeWindowStyle(clean); }
        SaveState();
        return true;
    }

    public bool UpdatePreferences(IReadOnlyDictionary<string, string> query)
    {
        bool changed = false;
        lock (_stateLock)
        {
            if (query.TryGetValue("fontScale", out var fsRaw) && int.TryParse(fsRaw, out int fs))
            {
                int clamped = Math.Clamp(fs, 75, 150);
                if (_state.UiFontScale != clamped)
                {
                    _state.UiFontScale = clamped;
                    changed = true;
                }
            }

            if (query.TryGetValue("borderTransparency", out var btRaw) && int.TryParse(btRaw, out int bt))
            {
                int clamped = Math.Clamp(bt, 0, 100);
                if (_state.WindowBorderTransparency != clamped)
                {
                    _state.WindowBorderTransparency = clamped;
                    changed = true;
                }
            }
        }

        if (changed) SaveState();
        return changed;
    }

    private static readonly HashSet<string> BaseSkins = new(StringComparer.OrdinalIgnoreCase)
    {
        "default", "classic_gray", "lavender", "pastel_pink", "slate_blue",
        "rusted", "rusted_metal", "holographic", "frutiger_aero",
        "vista_classic", "windows_7", "win7_aero"
    };

    private static readonly HashSet<string> BaseWindowStyles = new(StringComparer.OrdinalIgnoreCase)
    {
        "win98", "msn_gloss", "winxp", "vista_aero", "vista_basic",
        "win7", "win10", "win11", "macos9", "macosx_aqua", "win31"
    };

    public (bool SkinReset, bool WindowStyleReset) ResetThemeIfPluginRemoved(
        IReadOnlySet<string> removedSkins,
        IReadOnlySet<string> removedWindowStyles,
        IReadOnlySet<string> activePluginSkins,
        IReadOnlySet<string> activePluginWindowStyles)
    {
        bool skinReset = false;
        bool styleReset = false;

        lock (_stateLock)
        {
            string curSkin = (_state.Skin ?? "").Trim();
            if (removedSkins.Contains(curSkin) ||
                (!BaseSkins.Contains(curSkin) && !activePluginSkins.Contains(curSkin)))
            {
                _state.Skin = "default";
                skinReset = true;
            }

            string curStyle = BridgeNormalizers.NormalizeWindowStyle(_state.WindowStyle);
            if (removedWindowStyles.Contains(curStyle) ||
                (!BaseWindowStyles.Contains(curStyle) && !activePluginWindowStyles.Contains(curStyle)))
            {
                _state.WindowStyle = "win98";
                styleReset = true;
            }
        }

        if (skinReset || styleReset)
            SaveState();

        return (skinReset, styleReset);
    }

    public bool UpdateMarquee(Dictionary<string, string> q)
    {
        bool changed = false;
        lock (_stateLock)
        {
            if (q.TryGetValue("playerTitle", out var ptm))
            {
                _state.PlayerTitleMarquee = BridgeNormalizers.NormalizeMarqueeMode(ptm);
                changed = true;
            }
            if (q.TryGetValue("playerArtist", out var pam))
            {
                _state.PlayerArtistMarquee = BridgeNormalizers.NormalizeMarqueeMode(pam);
                changed = true;
            }
            if (q.TryGetValue("counter", out var cm))
            {
                _state.CounterMarquee = BridgeNormalizers.NormalizeMarqueeMode(cm);
                changed = true;
            }
            if (q.TryGetValue("playerTitleDir", out var ptd))
            {
                _state.PlayerTitleDir = BridgeNormalizers.NormalizeMarqueeDir(ptd);
                changed = true;
            }
            if (q.TryGetValue("playerArtistDir", out var pad))
            {
                _state.PlayerArtistDir = BridgeNormalizers.NormalizeMarqueeDir(pad);
                changed = true;
            }
            if (q.TryGetValue("counterDir", out var cd))
            {
                _state.CounterDir = BridgeNormalizers.NormalizeMarqueeDir(cd);
                changed = true;
            }
        }
        if (changed) SaveState();
        return changed;
    }

    public bool UpdateFrame(Dictionary<string, string> q)
    {
        bool changed = false;
        lock (_stateLock)
        {
            if (q.TryGetValue("width", out var wStr) && int.TryParse(wStr, out int w))
            {
                _state.FrameWidth = Math.Clamp(w, 160, 3840);
                changed = true;
            }
            if (q.TryGetValue("height", out var hStr) && int.TryParse(hStr, out int h))
            {
                _state.FrameHeight = Math.Clamp(h, 120, 2160);
                changed = true;
            }
            if (q.TryGetValue("title", out var ft))
            {
                _state.FrameTitle = string.IsNullOrWhiteSpace(ft) ? "Wolfy Game.exe" : ft.Trim();
                changed = true;
            }
            if (q.TryGetValue("bgMode", out var bgm))
            {
                _state.FrameBgMode = BridgeNormalizers.NormalizeFrameBgMode(bgm, _state.FrameStandby);
                _state.FrameStandby = _state.FrameBgMode == "standby";
                changed = true;
            }
            else if (q.TryGetValue("standby", out var sb))
            {
                bool isStandby = BridgeNormalizers.ParseBool(sb);
                _state.FrameStandby = isStandby;
                _state.FrameBgMode = isStandby ? "standby" : "tinted";
                changed = true;
            }
            if (q.TryGetValue("chromaColor", out var cc))
            {
                _state.FrameChromaColor = BridgeNormalizers.NormalizeHexColor(cc, "#00b140");
                changed = true;
            }
        }
        if (changed) SaveState();
        return changed;
    }

    public (bool Changed, bool ChannelsChanged, bool AvatarModeIsChannel, string TwitchChannel, string KickChannel) UpdateChatConfig(Dictionary<string, string> q)
    {
        bool changed = false;
        bool channelsChanged = false;
        bool avatarModeIsChannel = false;
        string twitchCh, kickCh;

        lock (_stateLock)
        {
            if (q.TryGetValue("width", out var wStr) && int.TryParse(wStr, out int w)) { _state.ChatWidth = Math.Clamp(w, 240, 1200); changed = true; }
            if (q.TryGetValue("height", out var hStr) && int.TryParse(hStr, out int h)) { _state.ChatHeight = Math.Clamp(h, 200, 1080); changed = true; }
            if (q.TryGetValue("fontSize", out var fStr) && int.TryParse(fStr, out int f)) { _state.ChatFontSize = Math.Clamp(f, 10, 28); changed = true; }
            if (q.TryGetValue("headerTitle", out var ht)) { _state.ChatHeaderTitle = string.IsNullOrWhiteSpace(ht) ? "Conversación - Stream Chat" : ht.Trim(); changed = true; }
            if (q.TryGetValue("twitchChannel", out var tc)) { _state.ChatTwitchChannel = tc.Trim().TrimStart('#', '@').ToLowerInvariant(); changed = true; channelsChanged = true; }
            if (q.TryGetValue("kickChannel", out var kc)) { _state.ChatKickChannel = kc.Trim().TrimStart('@').ToLowerInvariant(); changed = true; channelsChanged = true; }
            if (q.TryGetValue("soundEnabled", out var se)) { _state.ChatSoundEnabled = BridgeNormalizers.ParseBool(se); changed = true; }
            if (q.TryGetValue("soundVolume", out var sv) && int.TryParse(sv, out int v)) { _state.ChatSoundVolume = Math.Clamp(v, 0, 100); changed = true; }
            if (q.TryGetValue("soundCooldownMs", out var sc) && int.TryParse(sc, out int c)) { _state.ChatSoundCooldownMs = Math.Clamp(c, 0, 15000); changed = true; }
            if (q.TryGetValue("useGlobalSkin", out var ugs)) { _state.ChatUseGlobalSkin = BridgeNormalizers.ParseBool(ugs); changed = true; }

            if (q.TryGetValue("showMenuBar", out var smb)) { _state.ChatShowMenuBar = BridgeNormalizers.ParseBool(smb); changed = true; }
            if (q.TryGetValue("showToolBar", out var stb)) { _state.ChatShowToolBar = BridgeNormalizers.ParseBool(stb); changed = true; }
            if (q.TryGetValue("showContactBar", out var scb)) { _state.ChatShowContactBar = BridgeNormalizers.ParseBool(scb); changed = true; }
            if (q.TryGetValue("showNoticeBanner", out var snb)) { _state.ChatShowNoticeBanner = BridgeNormalizers.ParseBool(snb); changed = true; }
            if (q.TryGetValue("showCompose", out var showComposeVal)) { _state.ChatShowCompose = BridgeNormalizers.ParseBool(showComposeVal); changed = true; }
            if (q.TryGetValue("showAvatar", out var sav)) { _state.ChatShowAvatar = BridgeNormalizers.ParseBool(sav); changed = true; }
            if (q.TryGetValue("avatarMode", out var avm))
            {
                _state.ChatAvatarMode = BridgeNormalizers.NormalizeAvatarMode(avm);
                avatarModeIsChannel = _state.ChatAvatarMode == "channel";
                changed = true;
            }

            twitchCh = _state.ChatTwitchChannel;
            kickCh = _state.ChatKickChannel;
        }

        if (changed) SaveState();
        return (changed, channelsChanged, avatarModeIsChannel, twitchCh, kickCh);
    }

    public async Task<bool> SaveChatAvatarAsync(byte[] imgData, string fileName, string mime)
    {
        if (imgData.Length == 0 || imgData.Length > 5 * 1024 * 1024) return false;

        await File.WriteAllBytesAsync(ChatAvatarPath, imgData);
        lock (_stateLock)
        {
            _state.ChatAvatarFileName = fileName;
            _state.ChatAvatarMimeType = mime;
            _state.ChatAvatarVersion = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            _state.ChatAvatarMode = "custom";
            _state.ChatShowAvatar = true;
        }
        SaveState();
        return true;
    }

    public void ResetChatAvatar()
    {
        try { if (File.Exists(ChatAvatarPath)) File.Delete(ChatAvatarPath); }
        catch (Exception ex) { Debug.WriteLine(ex); }

        lock (_stateLock)
        {
            _state.ChatAvatarFileName = "";
            _state.ChatAvatarMimeType = "";
            _state.ChatAvatarVersion = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            if (_state.ChatAvatarMode == "custom") _state.ChatAvatarMode = "default";
        }
        SaveState();
    }

    public async Task<bool> SaveChatSoundAsync(byte[] audioData, string fileName, string mime)
    {
        if (audioData.Length == 0 || audioData.Length > 5 * 1024 * 1024) return false;

        await File.WriteAllBytesAsync(ChatSoundPath, audioData);
        lock (_stateLock)
        {
            _state.ChatSoundFileName = fileName;
            _state.ChatSoundMimeType = mime;
            _state.ChatSoundVersion = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        }
        SaveState();
        return true;
    }

    public void ResetChatSound()
    {
        try { if (File.Exists(ChatSoundPath)) File.Delete(ChatSoundPath); }
        catch (Exception ex) { Debug.WriteLine(ex); }

        lock (_stateLock)
        {
            _state.ChatSoundFileName = "";
            _state.ChatSoundMimeType = "";
            _state.ChatSoundVersion = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        }
        SaveState();
    }

    public bool UpdateCounter(Dictionary<string, string> q)
    {
        bool changed = false;
        bool shouldSyncNow = false;

        lock (_stateLock)
        {
            if (q.TryGetValue("linkFollowers", out var lfStr))
            {
                bool lf = BridgeNormalizers.ParseBool(lfStr);
                _state.LinkTwitchFollowers = lf;
                if (!lf) _twitchControlsFollowerGoal = false;
                else shouldSyncNow = true;
                changed = true;
            }
            if (q.TryGetValue("linkSubs", out var lsLinkStr))
            {
                bool lsLink = BridgeNormalizers.ParseBool(lsLinkStr);
                _state.LinkTwitchSubs = lsLink;
                if (!lsLink) _twitchControlsSubGoal = false;
                else shouldSyncNow = true;
                changed = true;
            }

            if (q.TryGetValue("followers", out var fStr) && int.TryParse(fStr, out int f)) { _state.Followers = Math.Max(0, f); changed = true; }
            if (q.TryGetValue("followersGoal", out var fgStr) && int.TryParse(fgStr, out int fg)) { _state.FollowersGoal = Math.Max(0, fg); changed = true; }
            if (q.TryGetValue("followersStep", out var fsStr) && int.TryParse(fsStr, out int fs)) { _state.FollowersStep = Math.Max(0, fs); changed = true; }
            if (q.TryGetValue("subs", out var sStr) && int.TryParse(sStr, out int s)) { _state.Subs = Math.Max(0, s); changed = true; }
            if (q.TryGetValue("subsGoal", out var sgStr) && int.TryParse(sgStr, out int sg)) { _state.SubsGoal = Math.Max(0, sg); changed = true; }
            if (q.TryGetValue("subsStep", out var ssStr) && int.TryParse(ssStr, out int ss)) { _state.SubsStep = Math.Max(0, ss); changed = true; }
            if (q.TryGetValue("addFollowers", out var dfStr) && int.TryParse(dfStr, out int df)) { _state.Followers = Math.Max(0, _state.Followers + df); changed = true; }
            if (q.TryGetValue("addSubs", out var dsStr) && int.TryParse(dsStr, out int ds)) { _state.Subs = Math.Max(0, _state.Subs + ds); changed = true; }
            if (q.TryGetValue("lastSupporter", out var ls)) { _state.LastSupporter = ls.Trim(); changed = true; }
            if (q.TryGetValue("user", out var u) && !string.IsNullOrWhiteSpace(u)) { _state.LastSupporter = u.Trim(); changed = true; }
            if (q.TryGetValue("tickerText", out var tt)) { _state.TickerText = tt.Trim(); changed = true; }

            if (changed) CheckAndAdvanceGoalsLocked();
        }

        if (changed) SaveState();
        return shouldSyncNow;
    }

    public void ResetCounterGoals()
    {
        lock (_stateLock)
        {
            _state.FollowersGoal = 100;
            _state.FollowersStep = 10;
            _state.SubsGoal = 10;
            _state.SubsStep = 0;
            _twitchControlsFollowerGoal = false;
            _twitchControlsSubGoal = false;
        }
        SaveState();
    }

    public bool UpdateStreamlabsToken(string? newToken)
    {
        string clean = (newToken ?? "").Trim();
        if (string.IsNullOrWhiteSpace(clean)) return false;

        lock (_secretsLock) { _secrets.StreamlabsToken = clean; }
        SaveSecrets();
        return true;
    }

    public BridgeSecrets UpdateTwitchConfig(string clientId, string clientSecret)
    {
        BridgeSecrets snapshot;
        lock (_secretsLock)
        {
            if (!string.IsNullOrWhiteSpace(clientId)) _secrets.TwitchClientId = clientId.Trim();
            if (!string.IsNullOrWhiteSpace(clientSecret)) _secrets.TwitchClientSecret = clientSecret.Trim();
            snapshot = new BridgeSecrets
            {
                StreamlabsToken = _secrets.StreamlabsToken,
                TwitchClientId = _secrets.TwitchClientId,
                TwitchClientSecret = _secrets.TwitchClientSecret,
                TwitchAccessToken = _secrets.TwitchAccessToken,
                TwitchRefreshToken = _secrets.TwitchRefreshToken,
                TwitchBroadcasterId = _secrets.TwitchBroadcasterId,
                TwitchBroadcasterName = _secrets.TwitchBroadcasterName
            };
        }
        SaveSecrets();
        return snapshot;
    }

    public (string TwitchChannel, string KickChannel, string KnownRoomId) HandleTwitchAuthUpdated(
        string accessToken,
        string refreshToken,
        string broadcasterId,
        string broadcasterName)
    {
        lock (_secretsLock)
        {
            _secrets.TwitchAccessToken = accessToken;
            _secrets.TwitchRefreshToken = refreshToken;
            _secrets.TwitchBroadcasterId = broadcasterId;
            _secrets.TwitchBroadcasterName = broadcasterName;
        }
        SaveSecrets();

        var (twitchCh, kickCh) = GetChatChannels();
        return (twitchCh, kickCh, GetKnownRoomIdForChannel(twitchCh));
    }

    public void HandleTwitchSync(TwitchSyncResult sync)
    {
        bool changed = false;

        lock (_stateLock)
        {
            _twitchControlsFollowerGoal = _state.LinkTwitchFollowers && sync.HasFollowerGoal;
            _twitchControlsSubGoal = _state.LinkTwitchSubs && sync.HasSubGoal;

            if (_state.LinkTwitchFollowers)
            {
                if (sync.Followers is int syncedFollowers && _state.Followers != syncedFollowers)
                {
                    _state.Followers = Math.Max(0, syncedFollowers);
                    changed = true;
                }

                if (sync.HasFollowerGoal && sync.FollowersGoal is int syncedFollowersGoal && _state.FollowersGoal != syncedFollowersGoal)
                {
                    _state.FollowersGoal = Math.Max(0, syncedFollowersGoal);
                    changed = true;
                }

                if (!string.IsNullOrWhiteSpace(sync.LastFollower))
                {
                    bool isNewTwitchFollower = !string.Equals(_lastKnownTwitchFollower, sync.LastFollower, StringComparison.OrdinalIgnoreCase);
                    bool hasPlaceholder = string.IsNullOrWhiteSpace(_state.LastSupporter) ||
                                          _state.LastSupporter.Equals("Nadie todavía", StringComparison.OrdinalIgnoreCase) ||
                                          _state.LastSupporter.Equals("Prueba", StringComparison.OrdinalIgnoreCase);

                    if ((isNewTwitchFollower && !string.IsNullOrEmpty(_lastKnownTwitchFollower)) || hasPlaceholder)
                    {
                        if (_state.LastSupporter != sync.LastFollower)
                        {
                            _state.LastSupporter = sync.LastFollower;
                            changed = true;
                        }
                    }

                    _lastKnownTwitchFollower = sync.LastFollower;
                }
            }

            if (_state.LinkTwitchSubs)
            {
                if (sync.Subs is int syncedSubs && _state.Subs != syncedSubs)
                {
                    _state.Subs = Math.Max(0, syncedSubs);
                    changed = true;
                }

                if (sync.HasSubGoal && sync.SubsGoal is int syncedSubsGoal && _state.SubsGoal != syncedSubsGoal)
                {
                    _state.SubsGoal = Math.Max(0, syncedSubsGoal);
                    changed = true;
                }
            }

            if (changed) CheckAndAdvanceGoalsLocked();
        }

        if (changed) SaveState();
    }

    public bool HandleStreamlabsEvent(string eventType, string userName)
    {
        bool shouldSyncTwitch = false;

        lock (_stateLock)
        {
            if (eventType == "follow")
            {
                _state.Followers++;
                _state.LastSupporter = userName;
                shouldSyncTwitch = _state.LinkTwitchFollowers;
            }
            else if (eventType == "subscription")
            {
                _state.Subs++;
                _state.LastSupporter = userName;
                shouldSyncTwitch = _state.LinkTwitchSubs;
            }
            CheckAndAdvanceGoalsLocked();
        }

        SaveState();
        return shouldSyncTwitch;
    }

    private void CheckAndAdvanceGoalsLocked()
    {
        if (!_twitchControlsFollowerGoal && _state.FollowersStep > 0)
        {
            if (_state.FollowersGoal <= 0)
                _state.FollowersGoal = _state.FollowersStep;

            while (_state.Followers >= _state.FollowersGoal)
                _state.FollowersGoal += _state.FollowersStep;
        }

        if (!_twitchControlsSubGoal && _state.SubsStep > 0)
        {
            if (_state.SubsGoal <= 0)
                _state.SubsGoal = _state.SubsStep;

            while (_state.Subs >= _state.SubsGoal)
                _state.SubsGoal += _state.SubsStep;
        }
    }

    public object BuildStatePayload(StreamlabsClient? streamlabsClient, TwitchClient? twitchClient, ChatHub? chatHub)
    {
        bool hasSlToken, hasTwitchCredentials, hasTwitchAuth;
        string twName;

        lock (_secretsLock)
        {
            hasSlToken = !string.IsNullOrWhiteSpace(_secrets.StreamlabsToken);
            hasTwitchCredentials = !string.IsNullOrWhiteSpace(_secrets.TwitchClientId) && !string.IsNullOrWhiteSpace(_secrets.TwitchClientSecret);
            hasTwitchAuth = hasTwitchCredentials && !string.IsNullOrWhiteSpace(_secrets.TwitchAccessToken);
            twName = _secrets.TwitchBroadcasterName;
        }

        lock (_stateLock)
        {
            string bgMode = BridgeNormalizers.NormalizeFrameBgMode(_state.FrameBgMode, _state.FrameStandby);
            return new
            {
                skin = _state.Skin,
                windowStyle = BridgeNormalizers.NormalizeWindowStyle(_state.WindowStyle),
                uiFontScale = _state.UiFontScale,
                windowBorderTransparency = _state.WindowBorderTransparency,
                priority = _priority,
                playerTitleMarquee = _state.PlayerTitleMarquee,
                playerArtistMarquee = _state.PlayerArtistMarquee,
                counterMarquee = _state.CounterMarquee,
                playerTitleDir = _state.PlayerTitleDir,
                playerArtistDir = _state.PlayerArtistDir,
                counterDir = _state.CounterDir,
                frameWidth = _state.FrameWidth,
                frameHeight = _state.FrameHeight,
                frameTitle = _state.FrameTitle,
                frameStandby = bgMode == "standby",
                frameBgMode = bgMode,
                frameChromaColor = BridgeNormalizers.NormalizeHexColor(_state.FrameChromaColor, "#00b140"),
                chatWidth = _state.ChatWidth,
                chatHeight = _state.ChatHeight,
                chatFontSize = _state.ChatFontSize,
                chatHeaderTitle = _state.ChatHeaderTitle,
                chatTwitchChannel = _state.ChatTwitchChannel,
                chatKickChannel = _state.ChatKickChannel,
                chatSoundEnabled = _state.ChatSoundEnabled,
                chatSoundVolume = _state.ChatSoundVolume,
                chatSoundCooldownMs = _state.ChatSoundCooldownMs,
                chatSoundFileName = File.Exists(ChatSoundPath) ? _state.ChatSoundFileName : "",
                chatSoundVersion = _state.ChatSoundVersion,
                chatUseGlobalSkin = _state.ChatUseGlobalSkin,
                chatShowMenuBar = _state.ChatShowMenuBar,
                chatShowToolBar = _state.ChatShowToolBar,
                chatShowContactBar = _state.ChatShowContactBar,
                chatShowNoticeBanner = _state.ChatShowNoticeBanner,
                chatShowCompose = _state.ChatShowCompose,
                chatShowAvatar = _state.ChatShowAvatar,
                chatAvatarMode = BridgeNormalizers.NormalizeAvatarMode(_state.ChatAvatarMode),
                chatAvatarFileName = File.Exists(ChatAvatarPath) ? _state.ChatAvatarFileName : "",
                chatAvatarVersion = _state.ChatAvatarVersion,
                chatChannelAvatarUrl = chatHub?.ChannelAvatarUrl ?? "",
                chatTwitchConnected = chatHub?.TwitchConnected ?? false,
                chatTwitchError = chatHub?.TwitchError ?? "",
                chatKickConnected = chatHub?.KickConnected ?? false,
                chatKickError = chatHub?.KickError ?? "",
                chatEmotesCount = chatHub?.EmotesCount ?? 0,
                chatEmotesVersion = chatHub?.EmotesVersion ?? 0,
                followers = _state.Followers,
                followersGoal = _state.FollowersGoal,
                followersStep = _state.FollowersStep,
                subs = _state.Subs,
                subsGoal = _state.SubsGoal,
                subsStep = _state.SubsStep,
                linkTwitchFollowers = _state.LinkTwitchFollowers,
                linkTwitchSubs = _state.LinkTwitchSubs,
                lastSupporter = _state.LastSupporter,
                tickerText = _state.TickerText,
                streamlabsConnected = streamlabsClient?.IsConnected ?? false,
                hasStreamlabsToken = hasSlToken,
                streamlabsError = streamlabsClient?.LastError ?? "",
                twitchConnected = twitchClient?.IsConnected ?? false,
                hasTwitchCredentials,
                hasTwitchAuth,
                twitchBroadcaster = twName,
                twitchFollowerGoalActive = _state.LinkTwitchFollowers && _twitchControlsFollowerGoal,
                twitchSubGoalActive = _state.LinkTwitchSubs && _twitchControlsSubGoal,
                twitchError = twitchClient?.LastError ?? ""
            };
        }
    }
}