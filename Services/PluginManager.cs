using System.Diagnostics;
using System.IO.Compression;
using System.Text;
using System.Text.Json;
using StreamMediaBridge.Models;
using SharpCompress.Archives;
using SharpCompress.Common;

namespace StreamMediaBridge.Services;

internal sealed class PluginInstallResult
{
    public bool Ok { get; init; }
    public bool Duplicate { get; init; }
    public string PluginId { get; init; } = "";
    public string PluginName { get; init; } = "";
    public string Error { get; init; } = "";
}

internal sealed class PluginUninstallResult
{
    public bool Ok { get; init; }
    public string PluginId { get; init; } = "";
    public string PluginName { get; init; } = "";
    public HashSet<string> RemovedSkins { get; init; } = new(StringComparer.OrdinalIgnoreCase);
    public HashSet<string> RemovedWindowStyles { get; init; } = new(StringComparer.OrdinalIgnoreCase);
    public HashSet<string> ActivePluginSkins { get; init; } = new(StringComparer.OrdinalIgnoreCase);
    public HashSet<string> ActivePluginWindowStyles { get; init; } = new(StringComparer.OrdinalIgnoreCase);
    public string Error { get; init; } = "";
}

internal sealed class PluginManager
{
    private const int MaxZipBytes = 25 * 1024 * 1024;
    private const long MaxExtractedBytes = 60 * 1024 * 1024;

    private static readonly JsonSerializerOptions ReadJsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true
    };

    private static readonly JsonSerializerOptions WriteJsonOptions = new()
    {
        WriteIndented = true
    };

    private readonly object _lock = new();
    private readonly string _baseDirectory;
    private readonly string _pluginDataDir;
    private readonly string _baseUrl;
    private List<PluginManifest> _manifests = new();

    public PluginManager(string? baseDirectory = null, string baseUrl = "http://localhost:5123")
    {
        _baseDirectory = string.IsNullOrWhiteSpace(baseDirectory) ? AppContext.BaseDirectory : baseDirectory;
        _pluginDataDir = Path.Combine(_baseDirectory, "plugins_data");
        _baseUrl = baseUrl.TrimEnd('/');
    }

    public void Load()
    {
        var loaded = new List<PluginManifest>();
        var seenIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (string root in GetPluginsDirectories())
        {
            if (!Directory.Exists(root)) continue;

            foreach (string dir in Directory.GetDirectories(root))
            {
                
                string folderName = Path.GetFileName(dir);
                if (folderName.StartsWith('.')) continue;
                string manifestPath = Path.Combine(dir, "plugin.json");
                if (!File.Exists(manifestPath)) continue;

                try
                {
                    string raw = File.ReadAllText(manifestPath, Encoding.UTF8);
                    var manifest = JsonSerializer.Deserialize<PluginManifest>(raw, ReadJsonOptions);
                    if (manifest == null) continue;

                    string cleanId = SanitizePluginId(string.IsNullOrWhiteSpace(manifest.Id) ? folderName : manifest.Id);
                    if (string.IsNullOrWhiteSpace(cleanId) || !seenIds.Add(cleanId)) continue;

                    manifest.Id = cleanId;
                    if (string.IsNullOrWhiteSpace(manifest.Name)) manifest.Name = cleanId;
                    loaded.Add(manifest);
                }
                catch (Exception ex)
                {
                    Debug.WriteLine($"Error cargando plugin en {manifestPath}: {ex}");
                }
            }
        }

        lock (_lock)
        {
            _manifests = loaded;
        }
    }

    public List<object> BuildPluginsListPayload()
    {
        lock (_lock)
        {
            return _manifests.Select(SerializeManifestDto).ToList();
        }
    }

public PluginInstallResult InstallFromArchive(byte[] archiveBytes, string? fileName)
    {
        if (archiveBytes == null || archiveBytes.Length == 0)
            return new PluginInstallResult { Ok = false, Error = "El archivo comprimido está vacío." };

        if (archiveBytes.Length > MaxZipBytes)
            return new PluginInstallResult { Ok = false, Error = "El archivo supera el máximo permitido de 25 MB." };

        string primaryRoot = GetPluginsDirectories()[0];
        Directory.CreateDirectory(primaryRoot);
        string tempDir = Path.Combine(primaryRoot, $".tmp_{Guid.NewGuid():N}");

        try
        {
            Directory.CreateDirectory(tempDir);
            string fullTempDir = Path.GetFullPath(tempDir);
            if (!fullTempDir.EndsWith(Path.DirectorySeparatorChar))
                fullTempDir += Path.DirectorySeparatorChar;

            long totalWritten = 0;

            using (var ms = new MemoryStream(archiveBytes, writable: false))
            using (var archive = ArchiveFactory.OpenArchive(ms))
            {
                if (archive.IsEncrypted)
                {
                    return new PluginInstallResult
                    {
                        Ok = false,
                        Error = "El archivo está protegido con contraseña. Comprímelo sin contraseña."
                    };
                }

                if (archive.IsSolid)
                {
                    using var reader = archive.ExtractAllEntries();
                    while (reader.MoveToNextEntry())
                    {
                        var entry = reader.Entry;
                        if (entry.IsDirectory) continue;
                        using var src = reader.OpenEntryStream();
                        ExtractEntryStream(entry.Key, src, fullTempDir, ref totalWritten);
                    }
                }
                else
                {
                    foreach (var entry in archive.Entries)
                    {
                        if (entry.IsDirectory) continue;
                        using var src = entry.OpenEntryStream();
                        ExtractEntryStream(entry.Key, src, fullTempDir, ref totalWritten);
                    }
                }
            }

            // Buscar plugin.json en la raíz o dentro de una sola subcarpeta superior
            string? sourcePluginDir = FindExtractedPluginRoot(tempDir);
            if (string.IsNullOrEmpty(sourcePluginDir))
            {
                return new PluginInstallResult
                {
                    Ok = false,
                    Error = "El archivo no contiene un plugin.json válido en la raíz o en una carpeta principal."
                };
            }

            string manifestPath = Path.Combine(sourcePluginDir, "plugin.json");
            string rawManifest = File.ReadAllText(manifestPath, Encoding.UTF8);
            var manifest = JsonSerializer.Deserialize<PluginManifest>(rawManifest, ReadJsonOptions);

            if (manifest == null)
                return new PluginInstallResult { Ok = false, Error = "No se pudo leer plugin.json (JSON inválido)." };

            string folderHint = string.Equals(
                Path.GetFullPath(sourcePluginDir),
                Path.GetFullPath(tempDir),
                StringComparison.OrdinalIgnoreCase)
                ? Path.GetFileNameWithoutExtension(fileName ?? "")
                : Path.GetFileName(sourcePluginDir);

            string cleanId = SanitizePluginId(string.IsNullOrWhiteSpace(manifest.Id) ? folderHint : manifest.Id);
            if (string.IsNullOrWhiteSpace(cleanId))
                return new PluginInstallResult { Ok = false, Error = "El plugin.json no tiene un 'id' válido." };

            string displayName = string.IsNullOrWhiteSpace(manifest.Name) ? cleanId : manifest.Name.Trim();

            lock (_lock)
            {
                bool alreadyExists = _manifests.Any(m => string.Equals(m.Id, cleanId, StringComparison.OrdinalIgnoreCase))
                                     || FindPluginFoldersOnDisk(cleanId).Count > 0;

                if (alreadyExists)
                {
                    return new PluginInstallResult
                    {
                        Ok = false,
                        Duplicate = true,
                        PluginId = cleanId,
                        PluginName = displayName,
                        Error = $"El plugin \"{displayName}\" ({cleanId}) ya está instalado. Desinstálalo primero si deseas reinstalarlo."
                    };
                }

                string targetDir = Path.Combine(primaryRoot, cleanId);
                Directory.Move(sourcePluginDir, targetDir);
            }

            Load();
            return new PluginInstallResult
            {
                Ok = true,
                PluginId = cleanId,
                PluginName = displayName
            };
        }
        catch (CryptographicException)
        {
            return new PluginInstallResult { Ok = false, Error = "El archivo está cifrado o requiere contraseña." };
        }
        catch (InvalidFormatException)
        {
            return new PluginInstallResult { Ok = false, Error = "El archivo no es un .zip, .rar o .7z válido." };
        }
        catch (InvalidOperationException ex) when (ex.Message.Contains("60 MB", StringComparison.Ordinal))
        {
            return new PluginInstallResult { Ok = false, Error = ex.Message };
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
            return new PluginInstallResult { Ok = false, Error = $"Error al instalar el plugin: {ex.Message}" };
        }
        finally
        {
            try { if (Directory.Exists(tempDir)) Directory.Delete(tempDir, recursive: true); }
            catch (Exception cleanEx) { Debug.WriteLine(cleanEx); }
        }
    }

    private static void ExtractEntryStream(string? rawKey, Stream srcStream, string fullRootDir, ref long totalWritten)
    {
        string norm = (rawKey ?? "").Replace('\\', '/').TrimStart('/');
        if (string.IsNullOrWhiteSpace(norm) || norm.StartsWith("__MACOSX/", StringComparison.OrdinalIgnoreCase))
            return;

        string relPath = norm.TrimEnd('/');
        if (string.IsNullOrWhiteSpace(relPath) || relPath.Contains("..") || relPath.Contains(':'))
            return;

        string destPath = Path.GetFullPath(Path.Combine(fullRootDir, relPath.Replace('/', Path.DirectorySeparatorChar)));
        if (!destPath.StartsWith(fullRootDir, StringComparison.OrdinalIgnoreCase))
            return;

        string? destParent = Path.GetDirectoryName(destPath);
        if (!string.IsNullOrEmpty(destParent))
            Directory.CreateDirectory(destParent);

        using var dstStream = File.Create(destPath);
        byte[] buffer = new byte[81920];
        int read;
        while ((read = srcStream.Read(buffer, 0, buffer.Length)) > 0)
        {
            totalWritten += read;
            if (totalWritten > MaxExtractedBytes)
                throw new InvalidOperationException("El contenido descomprimido supera el máximo permitido de 60 MB.");
            dstStream.Write(buffer, 0, read);
        }
    }

    private static string? FindExtractedPluginRoot(string tempDir)
    {
        if (File.Exists(Path.Combine(tempDir, "plugin.json")))
            return tempDir;

        var subDirs = Directory.GetDirectories(tempDir)
            .Where(d => !string.Equals(Path.GetFileName(d), "__MACOSX", StringComparison.OrdinalIgnoreCase))
            .ToArray();

        foreach (string sub in subDirs)
        {
            if (File.Exists(Path.Combine(sub, "plugin.json")))
                return sub;
        }

        return null;
    }
    public PluginUninstallResult Uninstall(string? rawPluginId)
    {
        string safeId = SanitizePluginId(rawPluginId);
        if (string.IsNullOrWhiteSpace(safeId))
            return new PluginUninstallResult { Ok = false, Error = "ID de plugin inválido." };

        var removedSkins = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var removedStyles = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        string pluginName = safeId;
        bool deletedAny = false;

        lock (_lock)
        {
            var existing = _manifests.FirstOrDefault(m => string.Equals(m.Id, safeId, StringComparison.OrdinalIgnoreCase));
            if (existing != null)
            {
                pluginName = existing.Name;
                foreach (var s in existing.Skins)
                {
                    if (!string.IsNullOrWhiteSpace(s.Id)) removedSkins.Add(s.Id.Trim());
                }
                foreach (var ws in existing.WindowStyles)
                {
                    if (!string.IsNullOrWhiteSpace(ws.Id)) removedStyles.Add(ws.Id.Trim());
                }
            }

            var folders = FindPluginFoldersOnDisk(safeId);
            foreach (string folder in folders)
            {
                try
                {
                    if (Directory.Exists(folder))
                    {
                        Directory.Delete(folder, recursive: true);
                        deletedAny = true;
                    }
                }
                catch (Exception ex)
                {
                    Debug.WriteLine(ex);
                    return new PluginUninstallResult
                    {
                        Ok = false,
                        PluginId = safeId,
                        PluginName = pluginName,
                        Error = $"No se pudo eliminar la carpeta del plugin: {ex.Message}"
                    };
                }
            }
        }

        Load();

        var activeSkins = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var activeStyles = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        lock (_lock)
        {
            foreach (var m in _manifests.Where(x => x.Enabled))
            {
                foreach (var s in m.Skins)
                    if (!string.IsNullOrWhiteSpace(s.Id)) activeSkins.Add(s.Id.Trim());
                foreach (var ws in m.WindowStyles)
                    if (!string.IsNullOrWhiteSpace(ws.Id)) activeStyles.Add(ws.Id.Trim());
            }
        }

        if (!deletedAny)
        {
            return new PluginUninstallResult
            {
                Ok = false,
                PluginId = safeId,
                PluginName = pluginName,
                Error = "No se encontró el plugin en disco."
            };
        }

        return new PluginUninstallResult
        {
            Ok = true,
            PluginId = safeId,
            PluginName = pluginName,
            RemovedSkins = removedSkins,
            RemovedWindowStyles = removedStyles,
            ActivePluginSkins = activeSkins,
            ActivePluginWindowStyles = activeStyles
        };
    }

    public JsonElement? ReadPluginData(string? rawPluginId)
    {
        string safeId = SanitizePluginId(rawPluginId);
        if (string.IsNullOrWhiteSpace(safeId)) return null;

        string path = Path.Combine(_pluginDataDir, $"{safeId}.json");
        lock (_lock)
        {
            if (!File.Exists(path)) return null;
            try
            {
                string raw = File.ReadAllText(path, Encoding.UTF8);
                using var doc = JsonDocument.Parse(raw);
                return doc.RootElement.Clone();
            }
            catch (Exception ex)
            {
                Debug.WriteLine(ex);
                return null;
            }
        }
    }

    public (bool Ok, string PluginId, JsonElement? Data) SavePluginData(string? rawPluginId, JsonElement data)
    {
        string safeId = SanitizePluginId(rawPluginId);
        if (string.IsNullOrWhiteSpace(safeId)) return (false, "", null);

        try
        {
            string json = JsonSerializer.Serialize(data, WriteJsonOptions);
            lock (_lock)
            {
                Directory.CreateDirectory(_pluginDataDir);
                File.WriteAllText(Path.Combine(_pluginDataDir, $"{safeId}.json"), json, Encoding.UTF8);
            }
            return (true, safeId, data.Clone());
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex);
            return (false, safeId, null);
        }
    }

    public static string SanitizePluginId(string? rawId)
    {
        var sb = new StringBuilder();
        foreach (char c in (rawId ?? "").Trim().ToLowerInvariant())
        {
            if (char.IsLetterOrDigit(c) || c == '_' || c == '-')
                sb.Append(c);
        }
        return sb.ToString();
    }

    private List<string> FindPluginFoldersOnDisk(string safeId)
    {
        var matches = new List<string>();
        foreach (string root in GetPluginsDirectories())
        {
            if (!Directory.Exists(root)) continue;

            foreach (string dir in Directory.GetDirectories(root))
            {
                string folderName = SanitizePluginId(Path.GetFileName(dir));
                string manifestPath = Path.Combine(dir, "plugin.json");

                if (string.Equals(folderName, safeId, StringComparison.OrdinalIgnoreCase))
                {
                    matches.Add(dir);
                    continue;
                }

                if (!File.Exists(manifestPath)) continue;
                try
                {
                    string raw = File.ReadAllText(manifestPath, Encoding.UTF8);
                    var m = JsonSerializer.Deserialize<PluginManifest>(raw, ReadJsonOptions);
                    if (m != null && string.Equals(SanitizePluginId(m.Id), safeId, StringComparison.OrdinalIgnoreCase))
                    {
                        matches.Add(dir);
                    }
                }
                catch (Exception ex)
                {
                    Debug.WriteLine(ex);
                }
            }
        }
        return matches;
    }

    private List<string> GetPluginsDirectories()
    {
        var dirs = new List<string>();
        string appPlugins = Path.Combine(_baseDirectory, "plugins");
        dirs.Add(appPlugins);

        const string devPlugins = @"C:\Users\Wolfy\Streams\StreamMediaBridge\plugins";
        if (!string.Equals(Path.GetFullPath(appPlugins), Path.GetFullPath(devPlugins), StringComparison.OrdinalIgnoreCase))
        {
            dirs.Add(devPlugins);
        }

        return dirs;
    }

    private string ResolveAssetUrl(string pluginId, string? relativePath)
    {
        string clean = (relativePath ?? "").Trim().Replace('\\', '/').TrimStart('/');
        if (clean.StartsWith("./", StringComparison.Ordinal)) clean = clean[2..];
        if (string.IsNullOrWhiteSpace(clean) || clean.Contains("..")) return "";
        return $"{_baseUrl}/plugins/{pluginId}/{clean}";
    }

    private object SerializeManifestDto(PluginManifest m)
    {
        string skinsCssUrl = ResolveAssetUrl(m.Id, m.SkinsCss);
        string windowStylesCssUrl = ResolveAssetUrl(m.Id, m.WindowStylesCss);

        return new
        {
            id = m.Id,
            name = m.Name,
            version = m.Version,
            author = m.Author,
            description = m.Description,
            enabled = m.Enabled,
            skinsCssUrl,
            skins = m.Skins
                .Where(s => !string.IsNullOrWhiteSpace(s.Id))
                .Select(s => new
                {
                    id = s.Id.Trim(),
                    name = string.IsNullOrWhiteSpace(s.Name) ? s.Id.Trim() : s.Name.Trim(),
                    swatch = string.IsNullOrWhiteSpace(s.Swatch) ? "#c0c0c0" : s.Swatch.Trim(),
                    pluginId = m.Id
                }).ToList(),
            windowStylesCssUrl,
            windowStyles = m.WindowStyles
                .Where(s => !string.IsNullOrWhiteSpace(s.Id))
                .Select(s => new
                {
                    id = s.Id.Trim(),
                    name = string.IsNullOrWhiteSpace(s.Name) ? s.Id.Trim() : s.Name.Trim(),
                    swatch = string.IsNullOrWhiteSpace(s.Swatch) ? "#c0c0c0" : s.Swatch.Trim(),
                    pluginId = m.Id
                }).ToList(),
            widgets = m.Widgets
                .Where(w => !string.IsNullOrWhiteSpace(w.Type) && !string.IsNullOrWhiteSpace(w.Entry))
                .Select(w => new
                {
                    type = w.Type.Trim(),
                    label = string.IsNullOrWhiteSpace(w.Label) ? w.Type.Trim() : w.Label.Trim(),
                    shortLabel = string.IsNullOrWhiteSpace(w.ShortLabel) ? (string.IsNullOrWhiteSpace(w.Label) ? w.Type.Trim() : w.Label.Trim()) : w.ShortLabel.Trim(),
                    addLabel = string.IsNullOrWhiteSpace(w.AddLabel) ? $"Añadir {(string.IsNullOrWhiteSpace(w.ShortLabel) ? w.Label : w.ShortLabel)}" : w.AddLabel.Trim(),
                    src = ResolveAssetUrl(m.Id, w.Entry),
                    minW = Math.Max(120, w.MinW),
                    minH = Math.Max(80, w.MinH),
                    defW = Math.Max(120, w.DefW),
                    defH = Math.Max(80, w.DefH),
                    defaultVisible = w.DefaultVisible,
                    pluginId = m.Id
                }).ToList(),
            runtimeScripts = m.RuntimeScripts
                .Select(s => ResolveAssetUrl(m.Id, s))
                .Where(u => !string.IsNullOrWhiteSpace(u))
                .ToList(),
            panelScripts = m.PanelScripts
                .Select(s => ResolveAssetUrl(m.Id, s))
                .Where(u => !string.IsNullOrWhiteSpace(u))
                .ToList()
        };
    }
}