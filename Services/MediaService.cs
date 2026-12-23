using System.Diagnostics;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using Windows.Media.Control;

namespace StreamMediaBridge.Services;

internal sealed class MediaService
{
    private readonly StateStore _store;
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(4) };
    private readonly object _cacheLock = new();

    private GlobalSystemMediaTransportControlsSessionManager? _sessionManager;
    private string _lastTrackKey = "";
    private string _cachedArtist = "";
    private string _cachedCoverBase64 = "";

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    private static extern int GetWindowTextLength(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    public MediaService(StateStore store)
    {
        _store = store;
    }

    public async Task InitializeAsync()
    {
        try
        {
            _sessionManager = await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
        }
    }

    public void ClearCache()
    {
        lock (_cacheLock)
        {
            _lastTrackKey = "";
            _cachedArtist = "";
            _cachedCoverBase64 = "";
        }
    }

    public async Task<object> ExecuteCommandAndGetCurrentAsync(string path, string? posParam)
    {
        var activeSession = GetBestSession();

        if (activeSession != null)
        {
            try
            {
                if (path == "/toggle")
                    await activeSession.TryTogglePlayPauseAsync();
                else if (path == "/next")
                    await activeSession.TrySkipNextAsync();
                else if (path == "/prev")
                    await activeSession.TrySkipPreviousAsync();
                else if (path == "/seek" && double.TryParse(posParam, out double targetSeconds))
                    await activeSession.TryChangePlaybackPositionAsync(TimeSpan.FromSeconds(targetSeconds).Ticks);
            }
            catch (Exception ex)
            {
                Debug.WriteLine(ex);
            }
        }

        return await GetCurrentMediaAsync(activeSession);
    }

    private static bool IsPlaying(GlobalSystemMediaTransportControlsSession s) =>
        s.GetPlaybackInfo().PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;

    private static bool MatchesSource(GlobalSystemMediaTransportControlsSession s, string target)
    {
        string appId = (s.SourceAppUserModelId ?? "").ToLowerInvariant();
        bool isSpotify = appId.Contains("spotify");

        if (target == "spotify") return isSpotify;
        if (target == "youtube") return !isSpotify;
        return false;
    }

    private GlobalSystemMediaTransportControlsSession? GetBestSession()
    {
        if (_sessionManager == null) return null;
        string priority = _store.Priority;
        var sessions = _sessionManager.GetSessions();

        var prioritizedPlaying = sessions.FirstOrDefault(s => IsPlaying(s) && MatchesSource(s, priority));
        if (prioritizedPlaying != null) return prioritizedPlaying;

        var prioritizedAny = sessions.FirstOrDefault(s => MatchesSource(s, priority));
        if (prioritizedAny != null) return prioritizedAny;

        var anyPlaying = sessions.FirstOrDefault(IsPlaying);
        if (anyPlaying != null) return anyPlaying;

        return _sessionManager.GetCurrentSession();
    }

    private static string GetSpotifyWindowArtists(string songTitle)
    {
        if (string.IsNullOrWhiteSpace(songTitle)) return "";

        var spotifyPids = new HashSet<uint>();
        foreach (var proc in Process.GetProcessesByName("Spotify"))
        {
            using (proc) { spotifyPids.Add((uint)proc.Id); }
        }

        if (spotifyPids.Count == 0) return "";

        string foundArtists = "";
        string[] separators = [" - ", " – ", " — "];

        EnumWindows((hWnd, _) =>
        {
            GetWindowThreadProcessId(hWnd, out uint pid);
            if (!spotifyPids.Contains(pid)) return true;

            int len = GetWindowTextLength(hWnd);
            if (len == 0) return true;

            var sb = new StringBuilder(len + 1);
            GetWindowText(hWnd, sb, sb.Capacity);
            string winTitle = sb.ToString().Trim();

            foreach (string sep in separators)
            {
                string suffix = sep + songTitle;
                if (winTitle.EndsWith(suffix, StringComparison.OrdinalIgnoreCase))
                {
                    string candidate = winTitle[..^suffix.Length].Trim();
                    if (!string.IsNullOrEmpty(candidate) && !candidate.Equals("Spotify", StringComparison.OrdinalIgnoreCase))
                    {
                        foundArtists = candidate;
                        return false;
                    }
                }

                string prefix = songTitle + sep;
                if (winTitle.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                {
                    string candidate = winTitle[prefix.Length..].Trim();
                    if (!string.IsNullOrEmpty(candidate) && !candidate.Equals("Spotify", StringComparison.OrdinalIgnoreCase))
                    {
                        foundArtists = candidate;
                        return false;
                    }
                }
            }

            return true;
        }, IntPtr.Zero);

        return foundArtists;
    }

    private async Task<(string Artists, string CoverBase64)> FetchCleanSpotifyMetadataAsync(string title, string baseArtist)
    {
        string resolvedArtists = "";
        string cleanCoverBase64 = "";

        try
        {
            string query = Uri.EscapeDataString($"{title} {baseArtist}");
            string jsonStr = await _http.GetStringAsync($"https://api.deezer.com/search?q={query}&limit=3");
            using var doc = JsonDocument.Parse(jsonStr);

            if (doc.RootElement.TryGetProperty("data", out var dataArr) && dataArr.GetArrayLength() > 0)
            {
                foreach (var item in dataArr.EnumerateArray())
                {
                    string itemTitle = item.TryGetProperty("title", out var tProp) ? tProp.GetString() ?? "" : "";
                    if (!itemTitle.Contains(title, StringComparison.OrdinalIgnoreCase) &&
                        !title.Contains(itemTitle, StringComparison.OrdinalIgnoreCase))
                        continue;

                    if (item.TryGetProperty("contributors", out var contribArr) && contribArr.GetArrayLength() > 0)
                    {
                        var names = new List<string>();
                        foreach (var c in contribArr.EnumerateArray())
                        {
                            string? n = c.TryGetProperty("name", out var nProp) ? nProp.GetString() : null;
                            if (!string.IsNullOrWhiteSpace(n) && !names.Contains(n, StringComparer.OrdinalIgnoreCase))
                                names.Add(n);
                        }
                        if (names.Count > 0) resolvedArtists = string.Join(", ", names);
                    }

                    if (item.TryGetProperty("album", out var albumObj))
                    {
                        string? coverUrl = albumObj.TryGetProperty("cover_big", out var cb) ? cb.GetString()
                                         : albumObj.TryGetProperty("cover_medium", out var cm) ? cm.GetString()
                                         : null;

                        if (!string.IsNullOrWhiteSpace(coverUrl))
                        {
                            byte[] imgBytes = await _http.GetByteArrayAsync(coverUrl);
                            cleanCoverBase64 = $"data:image/jpeg;base64,{Convert.ToBase64String(imgBytes)}";
                        }
                    }
                    break;
                }
            }
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
        }

        if (string.IsNullOrEmpty(cleanCoverBase64) || string.IsNullOrEmpty(resolvedArtists))
        {
            try
            {
                string query = Uri.EscapeDataString($"{title} {baseArtist}");
                string jsonStr = await _http.GetStringAsync($"https://itunes.apple.com/search?term={query}&media=music&entity=song&limit=3");
                using var doc = JsonDocument.Parse(jsonStr);

                if (doc.RootElement.TryGetProperty("results", out var resArr) && resArr.GetArrayLength() > 0)
                {
                    foreach (var item in resArr.EnumerateArray())
                    {
                        string itemTitle = item.TryGetProperty("trackName", out var tProp) ? tProp.GetString() ?? "" : "";
                        if (!itemTitle.Contains(title, StringComparison.OrdinalIgnoreCase) &&
                            !title.Contains(itemTitle, StringComparison.OrdinalIgnoreCase))
                            continue;

                        if (string.IsNullOrEmpty(resolvedArtists) && item.TryGetProperty("artistName", out var aProp))
                        {
                            string rawArtists = aProp.GetString() ?? "";
                            if (!string.IsNullOrWhiteSpace(rawArtists))
                                resolvedArtists = rawArtists.Replace(" & ", ", ");
                        }

                        if (string.IsNullOrEmpty(cleanCoverBase64) && item.TryGetProperty("artworkUrl100", out var artProp))
                        {
                            string artUrl = (artProp.GetString() ?? "").Replace("100x100bb", "500x500bb");
                            if (!string.IsNullOrWhiteSpace(artUrl))
                            {
                                byte[] imgBytes = await _http.GetByteArrayAsync(artUrl);
                                cleanCoverBase64 = $"data:image/jpeg;base64,{Convert.ToBase64String(imgBytes)}";
                            }
                        }
                        break;
                    }
                }
            }
            catch (Exception ex)
            {
                Debug.WriteLine(ex);
            }
        }

        return (resolvedArtists, cleanCoverBase64);
    }

    private static string CropSpotifyWatermark(byte[] imageBytes, string contentType)
    {
        try
        {
            using var inputMs = new MemoryStream(imageBytes);
            using var bmp = new Bitmap(inputMs);

            int w = bmp.Width;
            int h = bmp.Height;

            Color bottomLeft = bmp.GetPixel(10, h - 10);
            Color bottomRight = bmp.GetPixel(w - 10, h - 10);
            bool hasBlackFrame = bottomLeft.R < 18 && bottomLeft.G < 18 && bottomLeft.B < 18 &&
                                 bottomRight.R < 18 && bottomRight.G < 18 && bottomRight.B < 18;

            if (hasBlackFrame && w >= 150 && h >= 150)
            {
                int cropX = (int)(w * 0.12);
                int cropY = (int)(h * 0.04);
                int cropSize = (int)(w * 0.76);

                var cropRect = new Rectangle(cropX, cropY, cropSize, cropSize);
                using var cropped = bmp.Clone(cropRect, bmp.PixelFormat);
                using var outMs = new MemoryStream();
                cropped.Save(outMs, ImageFormat.Png);
                return $"data:image/png;base64,{Convert.ToBase64String(outMs.ToArray())}";
            }
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
        }

        return $"data:{contentType};base64,{Convert.ToBase64String(imageBytes)}";
    }

    private async Task<object> GetCurrentMediaAsync(GlobalSystemMediaTransportControlsSession? session)
    {
        var (priority, currentSkin, currentTitleMarquee, currentArtistMarquee, currentTitleDir, currentArtistDir) = _store.GetPlayerMediaSettings();

        if (session == null)
        {
            return new
            {
                active = false,
                priority,
                skin = currentSkin,
                titleMarqueeMode = currentTitleMarquee,
                artistMarqueeMode = currentArtistMarquee,
                titleMarqueeDir = currentTitleDir,
                artistMarqueeDir = currentArtistDir
            };
        }

        var props = await session.TryGetMediaPropertiesAsync();
        var playback = session.GetPlaybackInfo();
        var timeline = session.GetTimelineProperties();

        string title = string.IsNullOrWhiteSpace(props.Title) ? "Sin título" : props.Title;
        string rawArtist = string.IsNullOrWhiteSpace(props.Artist) ? "Artista desconocido" : props.Artist;
        string appId = (session.SourceAppUserModelId ?? "").ToLowerInvariant();
        bool isSpotify = appId.Contains("spotify");

        string rawTrackKey = $"{appId}|{title}|{rawArtist}";

        string prevKey;
        string artist;
        string cover;
        lock (_cacheLock)
        {
            prevKey = _lastTrackKey;
            artist = _cachedArtist;
            cover = _cachedCoverBase64;
        }

        if (rawTrackKey != prevKey)
        {
            artist = rawArtist;
            cover = "";

            if (isSpotify)
            {
                string winArtists = GetSpotifyWindowArtists(title);
                if (!string.IsNullOrEmpty(winArtists))
                    artist = winArtists;

                var (apiArtists, cleanCover) = await FetchCleanSpotifyMetadataAsync(title, rawArtist);
                if (string.IsNullOrEmpty(winArtists) && !string.IsNullOrEmpty(apiArtists))
                    artist = apiArtists;

                if (!string.IsNullOrEmpty(cleanCover))
                    cover = cleanCover;
            }

            if (string.IsNullOrEmpty(cover) && props.Thumbnail != null)
            {
                try
                {
                    using var stream = await props.Thumbnail.OpenReadAsync();
                    using var netStream = stream.AsStreamForRead();
                    using var ms = new MemoryStream();
                    await netStream.CopyToAsync(ms);
                    byte[] bytes = ms.ToArray();

                    cover = isSpotify
                        ? CropSpotifyWatermark(bytes, stream.ContentType)
                        : $"data:{stream.ContentType};base64,{Convert.ToBase64String(bytes)}";
                }
                catch (Exception ex)
                {
                    Debug.WriteLine(ex);
                    cover = "";
                }
            }

            lock (_cacheLock)
            {
                _lastTrackKey = rawTrackKey;
                _cachedArtist = artist;
                _cachedCoverBase64 = cover;
            }
        }
        else if (isSpotify && artist == rawArtist)
        {
            string winArtists = GetSpotifyWindowArtists(title);
            if (!string.IsNullOrEmpty(winArtists))
            {
                artist = winArtists;
                lock (_cacheLock)
                {
                    if (_lastTrackKey == rawTrackKey)
                        _cachedArtist = winArtists;
                }
            }
        }

        bool isPlaying = playback.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;

        TimeSpan realPosition = timeline.Position;
        if (isPlaying && timeline.LastUpdatedTime != DateTimeOffset.MinValue)
        {
            TimeSpan elapsed = DateTimeOffset.Now - timeline.LastUpdatedTime;
            if (elapsed.TotalSeconds > 0)
                realPosition += elapsed;
        }

        if (timeline.EndTime > TimeSpan.Zero && realPosition > timeline.EndTime)
            realPosition = timeline.EndTime;

        return new
        {
            active = true,
            isPlaying,
            priority,
            skin = currentSkin,
            titleMarqueeMode = currentTitleMarquee,
            artistMarqueeMode = currentArtistMarquee,
            titleMarqueeDir = currentTitleDir,
            artistMarqueeDir = currentArtistDir,
            title,
            artist,
            positionSeconds = Math.Max(0, (int)realPosition.TotalSeconds),
            durationSeconds = Math.Max(0, (int)timeline.EndTime.TotalSeconds),
            cover
        };
    }
}