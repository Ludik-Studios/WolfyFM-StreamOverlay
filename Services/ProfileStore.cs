using System.Diagnostics;
using System.Net;
using System.Text;
using System.Text.Json;
using StreamMediaBridge.Models;

namespace StreamMediaBridge.Services;

internal sealed class ProfileStore
{
    private static readonly JsonSerializerOptions ReadJsonOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    private static readonly JsonSerializerOptions WriteJsonOptions = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    private readonly object _profilesLock = new();
    private readonly string _baseDirectory;
    private readonly string _profilesFilePath;
    private List<LayoutProfile> _profiles = new();
    private string _lastLoadedProfileId = "";

    public ProfileStore(string? baseDirectory = null)
    {
        _baseDirectory = string.IsNullOrWhiteSpace(baseDirectory) ? AppContext.BaseDirectory : baseDirectory;
        _profilesFilePath = Path.Combine(_baseDirectory, "wolfy_profiles.json");
    }

    public string GetPrimaryProfilesDir() => GetProfilesDirectories()[0];

    public void MarkLastLoaded(string? profileId)
    {
        if (string.IsNullOrWhiteSpace(profileId)) return;
        lock (_profilesLock)
        {
            if (_profiles.Any(p => string.Equals(p.Id, profileId, StringComparison.Ordinal)))
            {
                _lastLoadedProfileId = profileId.Trim();
            }
        }
    }

    public string GetLastLoadedProfileId()
    {
        lock (_profilesLock)
        {
            if (!string.IsNullOrWhiteSpace(_lastLoadedProfileId) &&
                _profiles.Any(p => string.Equals(p.Id, _lastLoadedProfileId, StringComparison.Ordinal)))
            {
                return _lastLoadedProfileId;
            }
            return "";
        }
    }

    public void Load()
    {
        try
        {
            if (File.Exists(_profilesFilePath))
            {
                string json = File.ReadAllText(_profilesFilePath);
                var loaded = JsonSerializer.Deserialize<List<LayoutProfile>>(json, ReadJsonOptions);
                if (loaded != null)
                {
                    lock (_profilesLock) { _profiles = loaded; }
                }
            }
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
        }

        lock (_profilesLock)
        {
            foreach (var p in _profiles)
            {
                WriteProfileHtmlFile(p);
            }
        }
    }

    public List<object> BuildProfilesListPayload()
    {
        lock (_profilesLock)
        {
            return _profiles.Select(SerializeProfileDto).ToList();
        }
    }

    public object? GetProfileDto(string id)
    {
        if (string.IsNullOrWhiteSpace(id)) return null;
        lock (_profilesLock)
        {
            var found = _profiles.FirstOrDefault(p => string.Equals(p.Id, id, StringComparison.Ordinal));
            return found != null ? SerializeProfileDto(found) : null;
        }
    }

    public object CreateNewProfile()
    {
        object dto;
        lock (_profilesLock)
        {
            int n = 1;
            while (_profiles.Any(p => string.Equals(p.Name, $"perfil{n}", StringComparison.OrdinalIgnoreCase)))
                n++;

            string name = $"perfil{n}";
            string id = $"p_{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}_{Random.Shared.Next(100, 999)}";
            string fileName = BuildUniqueFileNameLocked(name, id);

            var created = new LayoutProfile
            {
                Id = id,
                Name = name,
                FileName = fileName,
                Width = 1920,
                Height = 1080,
                ChromeSize = 0,
                Widgets = new List<ProfileWidgetItem>()
            };

            _profiles.Add(created);
            WriteProfileHtmlFile(created);
            dto = SerializeProfileDto(created);
        }

        Save();
        return dto;
    }

    public object? DuplicateProfile(string id)
    {
        if (string.IsNullOrWhiteSpace(id)) return null;

        object? dto = null;
        lock (_profilesLock)
        {
            var source = _profiles.FirstOrDefault(p => string.Equals(p.Id, id, StringComparison.Ordinal));
            if (source == null) return null;

            string rawJson = JsonSerializer.Serialize(source, WriteJsonOptions);
            var clone = JsonSerializer.Deserialize<LayoutProfile>(rawJson, ReadJsonOptions);
            if (clone == null) return null;

            long ts = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            string copyName = BuildUniqueCopyNameLocked(source.Name);
            string newId = $"p_{ts}_{Random.Shared.Next(100, 999)}";

            clone.Id = newId;
            clone.Name = copyName;
            clone.FileName = BuildUniqueFileNameLocked(copyName, newId);

            if (clone.Widgets != null)
            {
                for (int i = 0; i < clone.Widgets.Count; i++)
                {
                    var w = clone.Widgets[i];
                    w.Uid = $"w_{ts}_{i}_{Random.Shared.Next(1000, 9999)}";
                    if (string.Equals(w.Type, "expositor", StringComparison.OrdinalIgnoreCase))
                    {
                        w.ExpositorVersion = 0;
                        w.ExpositorTitle = "";
                        w.ExpositorImgW = 0;
                        w.ExpositorImgH = 0;
                        w.ExpositorVisible = false;
                    }
                }
            }

            int srcIndex = _profiles.IndexOf(source);
            if (srcIndex >= 0 && srcIndex + 1 <= _profiles.Count)
                _profiles.Insert(srcIndex + 1, clone);
            else
                _profiles.Add(clone);

            WriteProfileHtmlFile(clone);
            dto = SerializeProfileDto(clone);
        }

        Save();
        return dto;
    }

    public bool ReorderProfiles(IReadOnlyList<string>? orderedIds)
    {
        if (orderedIds == null || orderedIds.Count == 0) return false;

        lock (_profilesLock)
        {
            var byId = _profiles.ToDictionary(p => p.Id, StringComparer.Ordinal);
            var reordered = new List<LayoutProfile>(_profiles.Count);
            var placed = new HashSet<string>(StringComparer.Ordinal);

            foreach (string id in orderedIds)
            {
                if (string.IsNullOrWhiteSpace(id)) continue;
                if (byId.TryGetValue(id, out var prof) && placed.Add(prof.Id))
                {
                    reordered.Add(prof);
                }
            }

            foreach (var prof in _profiles)
            {
                if (placed.Add(prof.Id)) reordered.Add(prof);
            }

            _profiles = reordered;
        }

        Save();
        return true;
    }

    public (int ImportedCount, List<object> ImportedDtos) ImportProfilesFromJson(JsonElement root)
    {
        var rawItems = new List<JsonElement>();

        if (root.ValueKind == JsonValueKind.Array)
        {
            foreach (var el in root.EnumerateArray())
            {
                if (el.ValueKind == JsonValueKind.Object) rawItems.Add(el);
            }
        }
        else if (root.ValueKind == JsonValueKind.Object)
        {
            if (root.TryGetProperty("profiles", out var arrProp) && arrProp.ValueKind == JsonValueKind.Array)
            {
                foreach (var el in arrProp.EnumerateArray())
                {
                    if (el.ValueKind == JsonValueKind.Object) rawItems.Add(el);
                }
            }
            else if (root.TryGetProperty("widgets", out _) || root.TryGetProperty("name", out _))
            {
                rawItems.Add(root);
            }
        }

        if (rawItems.Count == 0)
            return (0, new List<object>());

        var importedDtos = new List<object>();

        lock (_profilesLock)
        {
            long baseTs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

            for (int idx = 0; idx < rawItems.Count; idx++)
            {
                LayoutProfile? parsed;
                try
                {
                    parsed = JsonSerializer.Deserialize<LayoutProfile>(rawItems[idx].GetRawText(), ReadJsonOptions);
                }
                catch (Exception ex)
                {
                    Debug.WriteLine(ex);
                    continue;
                }

                if (parsed == null) continue;

                string newId = $"p_{baseTs + idx}_{Random.Shared.Next(100, 999)}";
                string finalName = BuildUniqueImportNameLocked(parsed.Name);

                parsed.Id = newId;
                parsed.Name = finalName;
                parsed.FileName = BuildUniqueFileNameLocked(finalName, newId);
                parsed.Width = Math.Clamp(parsed.Width > 0 ? parsed.Width : 1920, 320, 3840);
                parsed.Height = Math.Clamp(parsed.Height > 0 ? parsed.Height : 1080, 240, 2160);
                parsed.ChromeSize = Math.Clamp(parsed.ChromeSize, -4, 10);
                parsed.Widgets ??= new List<ProfileWidgetItem>();

                for (int wIdx = 0; wIdx < parsed.Widgets.Count; wIdx++)
                {
                    var w = parsed.Widgets[wIdx];
                    w.Uid = $"w_{baseTs + idx}_{wIdx}_{Random.Shared.Next(1000, 9999)}";
                    w.X = Math.Max(0, w.X);
                    w.Y = Math.Max(0, w.Y);
                    w.Width = Math.Clamp(w.Width > 0 ? w.Width : 360, 120, 3840);
                    w.Height = Math.Clamp(w.Height > 0 ? w.Height : 200, 80, 2160);
                    w.ZIndex = Math.Max(1, w.ZIndex);

                    if (string.Equals(w.Type, "expositor", StringComparison.OrdinalIgnoreCase))
                    {
                        w.ExpositorVersion = 0;
                        w.ExpositorTitle = "";
                        w.ExpositorImgW = 0;
                        w.ExpositorImgH = 0;
                        w.ExpositorVisible = false;
                    }
                }

                _profiles.Add(parsed);
                WriteProfileHtmlFile(parsed);
                importedDtos.Add(SerializeProfileDto(parsed));
            }
        }

        if (importedDtos.Count > 0) Save();
        return (importedDtos.Count, importedDtos);
    }

    private string BuildUniqueImportNameLocked(string? rawName)
    {
        string clean = string.IsNullOrWhiteSpace(rawName) ? "perfil_importado" : rawName.Trim();
        if (!_profiles.Any(p => string.Equals(p.Name, clean, StringComparison.OrdinalIgnoreCase)))
            return clean;

        string candidate = $"{clean} (importado)";
        int n = 2;
        while (_profiles.Any(p => string.Equals(p.Name, candidate, StringComparison.OrdinalIgnoreCase)))
        {
            candidate = $"{clean} (importado {n})";
            n++;
        }
        return candidate;
    }

    public (bool Ok, string ProfileId, object? ProfileDto) RenameProfile(string id, string newName)
    {
        if (string.IsNullOrWhiteSpace(id) || string.IsNullOrWhiteSpace(newName))
            return (false, "", null);

        string oldFile = "";
        string newFile = "";
        object? dto = null;

        lock (_profilesLock)
        {
            var found = _profiles.FirstOrDefault(p => string.Equals(p.Id, id, StringComparison.Ordinal));
            if (found != null)
            {
                oldFile = found.FileName;
                found.Name = newName;
                newFile = BuildUniqueFileNameLocked(newName, found.Id);
                found.FileName = newFile;
                WriteProfileHtmlFile(found);
                dto = SerializeProfileDto(found);
            }
        }

        if (dto == null) return (false, "", null);

        if (!string.Equals(oldFile, newFile, StringComparison.OrdinalIgnoreCase))
            DeleteProfileHtmlFile(oldFile);
        Save();
        return (true, id, dto);
    }

    public bool DeleteProfile(string id)
    {
        if (string.IsNullOrWhiteSpace(id)) return false;

        string fileToDelete = "";
        bool removed = false;

        lock (_profilesLock)
        {
            var found = _profiles.FirstOrDefault(p => string.Equals(p.Id, id, StringComparison.Ordinal));
            if (found != null)
            {
                fileToDelete = found.FileName;
                _profiles.Remove(found);
                if (string.Equals(_lastLoadedProfileId, id, StringComparison.Ordinal))
                    _lastLoadedProfileId = "";
                removed = true;
            }
        }

        if (removed)
        {
            DeleteProfileHtmlFile(fileToDelete);
            Save();
        }

        return removed;
    }

    public (bool Updated, string ProfileId, string SenderId) UpdateLiveWidget(JsonElement root)
    {
        string id = root.TryGetProperty("id", out var idProp) ? (idProp.GetString() ?? "").Trim() : "";
        string senderId = root.TryGetProperty("senderId", out var sProp) ? (sProp.GetString() ?? "").Trim() : "";
        string uid = root.TryGetProperty("uid", out var uProp) ? (uProp.GetString() ?? "").Trim() : "";
        bool updated = false;

        lock (_profilesLock)
        {
            var found = _profiles.FirstOrDefault(p => string.Equals(p.Id, id, StringComparison.Ordinal));
            var w = found?.Widgets.FirstOrDefault(x => string.Equals(x.Uid, uid, StringComparison.Ordinal));
            if (w != null)
            {
                if (root.TryGetProperty("x", out var xProp) && xProp.TryGetDouble(out double xv)) w.X = Math.Max(0, xv);
                if (root.TryGetProperty("y", out var yProp) && yProp.TryGetDouble(out double yv)) w.Y = Math.Max(0, yv);
                if (root.TryGetProperty("width", out var wwProp) && wwProp.TryGetDouble(out double wwv)) w.Width = Math.Clamp(wwv, 120, 3840);
                if (root.TryGetProperty("height", out var hhProp) && hhProp.TryGetDouble(out double hhv)) w.Height = Math.Clamp(hhv, 80, 2160);
                if (root.TryGetProperty("zIndex", out var zProp) && zProp.TryGetInt32(out int zv)) w.ZIndex = Math.Max(1, zv);
                updated = true;
            }
        }

        return (updated, id, senderId);
    }

    public (bool Ok, string ProfileId, string SenderId, object? ProfileDto) SaveProfileFromJson(JsonElement r)
    {
        string id = r.TryGetProperty("id", out var idProp) ? (idProp.GetString() ?? "").Trim() : "";
        string senderId = r.TryGetProperty("senderId", out var sProp) ? (sProp.GetString() ?? "").Trim() : "";
        object? savedDto = null;

        lock (_profilesLock)
        {
            var found = _profiles.FirstOrDefault(p => string.Equals(p.Id, id, StringComparison.Ordinal));
            if (found != null)
            {
                bool resChanged = false;
                if (r.TryGetProperty("width", out var wProp) && wProp.TryGetInt32(out int w))
                {
                    int clampedW = Math.Clamp(w, 320, 3840);
                    if (found.Width != clampedW) { found.Width = clampedW; resChanged = true; }
                }
                if (r.TryGetProperty("height", out var hProp) && hProp.TryGetInt32(out int h))
                {
                    int clampedH = Math.Clamp(h, 240, 2160);
                    if (found.Height != clampedH) { found.Height = clampedH; resChanged = true; }
                }
                if (r.TryGetProperty("chromeSize", out var csProp) && csProp.TryGetInt32(out int cs))
                {
                    found.ChromeSize = Math.Clamp(cs, -4, 10);
                }

                if (r.TryGetProperty("pluginData", out var pDataProp) && pDataProp.ValueKind == JsonValueKind.Object)
                {
                    found.PluginData = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(pDataProp.GetRawText());
                }

                if (r.TryGetProperty("widgets", out var wArr) && wArr.ValueKind == JsonValueKind.Array)
                {
                    var nextList = new List<ProfileWidgetItem>();
                    foreach (var item in wArr.EnumerateArray())
                    {
                        string uid = item.TryGetProperty("uid", out var uProp) ? (uProp.GetString() ?? "") : "";
                        string type = item.TryGetProperty("type", out var tProp) ? (tProp.GetString() ?? "player") : "player";
                        double x = item.TryGetProperty("x", out var xProp) && xProp.TryGetDouble(out double xv) ? xv : 20;
                        double y = item.TryGetProperty("y", out var yProp) && yProp.TryGetDouble(out double yv) ? yv : 20;
                        double ww = item.TryGetProperty("width", out var wwProp) && wwProp.TryGetDouble(out double wwv) ? wwv : 360;
                        double hh = item.TryGetProperty("height", out var hhProp) && hhProp.TryGetDouble(out double hhv) ? hhv : 200;
                        int z = item.TryGetProperty("zIndex", out var zProp) && zProp.TryGetInt32(out int zv) ? zv : 1;
                        int? wChrome = item.TryGetProperty("chromeSize", out var wcsProp) && wcsProp.ValueKind == JsonValueKind.Number && wcsProp.TryGetInt32(out int wcs)
                            ? Math.Clamp(wcs, -4, 10)
                            : null;
                        int? wFontScale = item.TryGetProperty("fontScale", out var wfsProp) && wfsProp.ValueKind == JsonValueKind.Number && wfsProp.TryGetInt32(out int wfs)
                            ? Math.Clamp(wfs, 75, 150)
                            : null;
                        int? wBorderTrans = item.TryGetProperty("borderTransparency", out var wbtProp) && wbtProp.ValueKind == JsonValueKind.Number && wbtProp.TryGetInt32(out int wbt)
                            ? Math.Clamp(wbt, 0, 100)
                            : null;
                        bool freeResize = item.TryGetProperty("freeResize", out var frProp) && frProp.ValueKind == JsonValueKind.True;
                        bool autoPrioH = !item.TryGetProperty("autoPriorityHeight", out var aphProp) || aphProp.ValueKind != JsonValueKind.False;
                        bool pinned = item.TryGetProperty("pinned", out var pinProp) && pinProp.ValueKind == JsonValueKind.True;
                        string expTitle = item.TryGetProperty("expositorTitle", out var etProp) ? (etProp.GetString() ?? "") : "";
                        long expVer = item.TryGetProperty("expositorVersion", out var evProp) && evProp.TryGetInt64(out long evv) ? evv : 0;
                        bool expAutoSize = !item.TryGetProperty("expositorAutoSize", out var easProp) || easProp.ValueKind != JsonValueKind.False;
                        bool expLimit = !item.TryGetProperty("expositorLimitEnabled", out var eleProp) || eleProp.ValueKind != JsonValueKind.False;
                        int expMaxW = item.TryGetProperty("expositorMaxW", out var emwProp) && emwProp.TryGetInt32(out int emwv) ? Math.Clamp(emwv, 160, 3840) : 600;
                        int expMaxH = item.TryGetProperty("expositorMaxH", out var emhProp) && emhProp.TryGetInt32(out int emhv) ? Math.Clamp(emhv, 140, 2160) : 500;
                        int expImgW = item.TryGetProperty("expositorImgW", out var eiwProp) && eiwProp.TryGetInt32(out int eiwv) ? Math.Max(0, eiwv) : 0;
                        int expImgH = item.TryGetProperty("expositorImgH", out var eihProp) && eihProp.TryGetInt32(out int eihv) ? Math.Max(0, eihv) : 0;
                        bool isExpositor = string.Equals(type, "expositor", StringComparison.OrdinalIgnoreCase);
                        bool expVisible = item.TryGetProperty("expositorVisible", out var evisProp)
                            ? evisProp.ValueKind == JsonValueKind.True
                            : !isExpositor;
                        if (isExpositor && expVer <= 0) expVisible = false;
                        string expTitleMode = BridgeNormalizers.NormalizeExpositorTitleMode(item.TryGetProperty("expositorTitleMode", out var etmProp) ? etmProp.GetString() : "file");
                        string expCustomTitle = item.TryGetProperty("expositorCustomTitle", out var ectProp) ? (ectProp.GetString() ?? "") : "";
                        int expIndex = item.TryGetProperty("expositorIndex", out var eixProp) && eixProp.TryGetInt32(out int eixv) ? Math.Max(0, eixv) : 0;
                        string expBgMode = BridgeNormalizers.NormalizeExpositorBgMode(item.TryGetProperty("expositorBgMode", out var ebmProp) ? ebmProp.GetString() : "theme");
                        string expBgColor = BridgeNormalizers.NormalizeHexColor(item.TryGetProperty("expositorBgColor", out var ebcProp) ? ebcProp.GetString() : "#ffffff");
                        Dictionary<string, JsonElement>? wPluginData = item.TryGetProperty("pluginData", out var wpdProp) && wpdProp.ValueKind == JsonValueKind.Object
                            ? JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(wpdProp.GetRawText())
                            : null;

                        if (string.IsNullOrWhiteSpace(uid))
                            uid = $"w_{Guid.NewGuid():N}";

                        nextList.Add(new ProfileWidgetItem
                        {
                            Uid = uid,
                            Type = type,
                            X = Math.Max(0, x),
                            Y = Math.Max(0, y),
                            Width = Math.Clamp(ww, 120, 3840),
                            Height = Math.Clamp(hh, 80, 2160),
                            ZIndex = Math.Max(1, z),
                            ChromeSize = wChrome,
                            FontScale = wFontScale,
                            BorderTransparency = wBorderTrans,
                            FreeResize = freeResize,
                            AutoPriorityHeight = autoPrioH,
                            Pinned = pinned,
                            ExpositorTitle = expTitle,
                            ExpositorVersion = expVer,
                            ExpositorAutoSize = expAutoSize,
                            ExpositorLimitEnabled = expLimit,
                            ExpositorMaxW = expMaxW,
                            ExpositorMaxH = expMaxH,
                            ExpositorImgW = expImgW,
                            ExpositorImgH = expImgH,
                            ExpositorVisible = expVisible,
                            ExpositorTitleMode = expTitleMode,
                            ExpositorCustomTitle = expCustomTitle,
                            ExpositorIndex = expIndex,
                            ExpositorBgMode = expBgMode,
                            ExpositorBgColor = expBgColor,
                            PluginData = wPluginData
                        });
                    }
                    found.Widgets = nextList;
                }

                if (resChanged) WriteProfileHtmlFile(found);
                savedDto = SerializeProfileDto(found);
            }
        }

        if (savedDto != null) Save();
        return (savedDto != null, id, senderId, savedDto);
    }

    public List<string> UpdateExpositorImageMetadata(string rawUid, string fileName, long version, int width, int height)
    {
        var affectedProfileIds = new List<string>();
        if (string.IsNullOrWhiteSpace(rawUid)) return affectedProfileIds;

        lock (_profilesLock)
        {
            foreach (var p in _profiles)
            {
                var w = p.Widgets.FirstOrDefault(x => string.Equals(x.Uid, rawUid, StringComparison.Ordinal));
                if (w != null)
                {
                    w.ExpositorTitle = fileName;
                    w.ExpositorVersion = version;
                    w.ExpositorVisible = true;
                    if (width > 0 && height > 0)
                    {
                        w.ExpositorImgW = width;
                        w.ExpositorImgH = height;
                    }
                    affectedProfileIds.Add(p.Id);
                }
            }
        }

        if (affectedProfileIds.Count > 0) Save();
        return affectedProfileIds;
    }

    public List<string> ClearExpositorImageMetadata(string rawUid)
    {
        var affectedProfileIds = new List<string>();
        if (string.IsNullOrWhiteSpace(rawUid)) return affectedProfileIds;

        lock (_profilesLock)
        {
            foreach (var p in _profiles)
            {
                var w = p.Widgets.FirstOrDefault(x => string.Equals(x.Uid, rawUid, StringComparison.Ordinal));
                if (w != null)
                {
                    w.ExpositorTitle = "";
                    w.ExpositorVersion = 0;
                    w.ExpositorImgW = 0;
                    w.ExpositorImgH = 0;
                    w.ExpositorVisible = false;
                    affectedProfileIds.Add(p.Id);
                }
            }
        }

        if (affectedProfileIds.Count > 0) Save();
        return affectedProfileIds;
    }

    private void Save()
    {
        try
        {
            string json;
            lock (_profilesLock)
            {
                json = JsonSerializer.Serialize(_profiles, WriteJsonOptions);
            }
            File.WriteAllText(_profilesFilePath, json);
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
        }
    }

    private List<string> GetProfilesDirectories()
    {
        var dirs = new List<string>();
        string appOverlay = Path.Combine(_baseDirectory, "overlay");
        if (Directory.Exists(appOverlay))
            dirs.Add(Path.Combine(appOverlay, "profiles"));

        const string devOverlay = @"C:\Users\Wolfy\Streams\StreamMediaBridge\overlay";
        if (Directory.Exists(devOverlay) &&
            !string.Equals(Path.GetFullPath(appOverlay), Path.GetFullPath(devOverlay), StringComparison.OrdinalIgnoreCase))
        {
            dirs.Add(Path.Combine(devOverlay, "profiles"));
        }

        if (dirs.Count == 0)
            dirs.Add(Path.Combine(appOverlay, "profiles"));

        return dirs;
    }

    private static string SanitizeProfileFileBase(string? rawName)
    {
        string clean = (rawName ?? "").Trim();
        if (string.IsNullOrWhiteSpace(clean)) clean = "perfil";

        var invalid = Path.GetInvalidFileNameChars();
        var sb = new StringBuilder(clean.Length);
        foreach (char c in clean)
        {
            if (Array.IndexOf(invalid, c) >= 0 || c == '/' || c == '\\' || c == '?' || c == '#' || c == '%')
                sb.Append('_');
            else if (char.IsWhiteSpace(c))
                sb.Append('_');
            else
                sb.Append(c);
        }

        string result = sb.ToString().Trim('.', '_');
        return string.IsNullOrWhiteSpace(result) ? "perfil" : result;
    }

    private string BuildUniqueCopyNameLocked(string? sourceName)
    {
        string clean = string.IsNullOrWhiteSpace(sourceName) ? "perfil" : sourceName.Trim();
        string candidate = $"{clean} (copia)";
        int n = 2;
        while (_profiles.Any(p => string.Equals(p.Name, candidate, StringComparison.OrdinalIgnoreCase)))
        {
            candidate = $"{clean} (copia {n})";
            n++;
        }
        return candidate;
    }

    private string BuildUniqueFileNameLocked(string name, string excludeId)
    {
        string baseName = SanitizeProfileFileBase(name);
        string candidate = $"{baseName}.html";
        int suffix = 2;

        while (_profiles.Any(p =>
            !string.Equals(p.Id, excludeId, StringComparison.Ordinal) &&
            string.Equals(p.FileName, candidate, StringComparison.OrdinalIgnoreCase)))
        {
            candidate = $"{baseName}_{suffix}.html";
            suffix++;
        }

        return candidate;
    }

    private static string BuildProfileHtmlContent(LayoutProfile profile)
    {
        string safeTitle = WebUtility.HtmlEncode($"Wolfy Perfil - {profile.Name}");
        string safeLabel = WebUtility.HtmlEncode($"{profile.Name} • {profile.Width} × {profile.Height}");
        string jsId = JsonSerializer.Serialize(profile.Id);
        string jsName = JsonSerializer.Serialize(profile.Name);

        return $$"""
            <!DOCTYPE html>
            <html lang="es" data-skin="default" data-os="win98">
            <head>
              <meta charset="UTF-8" />
              <meta name="viewport" content="width=device-width, initial-scale=1.0" />
              <title>{{safeTitle}}</title>
              <link rel="stylesheet" href="../styles.css" />
              <link rel="stylesheet" href="../skins.css" />
              <link rel="stylesheet" href="../os-themes.css" />
              <link rel="stylesheet" href="../profile-runtime.css" />
            </head>
            <body class="profile-page">
              <div class="profile-stage" id="profile-stage">
                <div class="profile-bounds-label" id="profile-bounds-label">{{safeLabel}}</div>
                <div class="profile-widgets-layer" id="profile-widgets-layer"></div>
              </div>

              <div class="profile-context-menu win98-window" id="profile-context-menu"></div>
              <div class="profile-res-modal win98-window" id="profile-res-modal"></div>

              <script>
                window.WOLFY_PROFILE_ID = {{jsId}};
                window.WOLFY_PROFILE_NAME = {{jsName}};
              </script>
            <script src="../os-themes.js"></script>
            <script src="../skins.js"></script>
            <script src="../runtime/widget-registry.js"></script>
            <script src="../runtime/dock-host.js"></script>
            <script src="../runtime/profile-sync.js"></script>
            <script src="../runtime/drag-resize.js"></script>
            <script src="../runtime/expositor-controller.js"></script>
            <script src="../runtime/layers-dock.js"></script>
            <script src="../runtime/context-menus.js"></script>
            <script src="../plugin-loader.js"></script>
            <script src="../profile-runtime.js"></script>
            </body>
            </html>
            """;
    }

    private void WriteProfileHtmlFile(LayoutProfile profile)
    {
        string html = BuildProfileHtmlContent(profile);
        foreach (string dir in GetProfilesDirectories())
        {
            try
            {
                Directory.CreateDirectory(dir);
                File.WriteAllText(Path.Combine(dir, profile.FileName), html, Encoding.UTF8);
            }
            catch (Exception ex)
            {
                Debug.WriteLine(ex);
            }
        }
    }

    private void DeleteProfileHtmlFile(string fileName)
    {
        if (string.IsNullOrWhiteSpace(fileName)) return;
        foreach (string dir in GetProfilesDirectories())
        {
            try
            {
                string full = Path.Combine(dir, fileName);
                if (File.Exists(full)) File.Delete(full);
            }
            catch (Exception ex)
            {
                Debug.WriteLine(ex);
            }
        }
    }

    private object SerializeProfileDto(LayoutProfile p)
    {
        string primaryPath = Path.Combine(GetPrimaryProfilesDir(), p.FileName);
        return new
        {
            id = p.Id,
            name = p.Name,
            fileName = p.FileName,
            filePath = primaryPath,
            width = p.Width,
            height = p.Height,
            chromeSize = p.ChromeSize,
            widgets = p.Widgets.Select(w => new
            {
                uid = w.Uid,
                type = w.Type,
                x = w.X,
                y = w.Y,
                width = w.Width,
                height = w.Height,
                zIndex = w.ZIndex,
                chromeSize = w.ChromeSize,
                fontScale = w.FontScale,
                borderTransparency = w.BorderTransparency,
                freeResize = w.FreeResize,
                autoPriorityHeight = w.AutoPriorityHeight,
                pinned = w.Pinned,
                expositorTitle = w.ExpositorTitle,
                expositorVersion = w.ExpositorVersion,
                expositorAutoSize = w.ExpositorAutoSize,
                expositorLimitEnabled = w.ExpositorLimitEnabled,
                expositorMaxW = w.ExpositorMaxW,
                expositorMaxH = w.ExpositorMaxH,
                expositorImgW = w.ExpositorImgW,
                expositorImgH = w.ExpositorImgH,
                expositorVisible = string.Equals(w.Type, "expositor", StringComparison.OrdinalIgnoreCase)
                    ? (w.ExpositorVersion > 0 && w.ExpositorVisible)
                    : w.ExpositorVisible,
                expositorTitleMode = BridgeNormalizers.NormalizeExpositorTitleMode(w.ExpositorTitleMode),
                expositorCustomTitle = w.ExpositorCustomTitle,
                expositorIndex = w.ExpositorIndex,
                expositorBgMode = BridgeNormalizers.NormalizeExpositorBgMode(w.ExpositorBgMode),
                expositorBgColor = BridgeNormalizers.NormalizeHexColor(w.ExpositorBgColor),
                pluginData = w.PluginData
            }).ToList(),
            pluginData = p.PluginData
        };
    }
}