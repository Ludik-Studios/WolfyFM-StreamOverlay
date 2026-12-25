using System.Diagnostics;
using StreamMediaBridge.Models;
using StreamMediaBridge.Services;

namespace StreamMediaBridge.Server;

internal static class BridgeEndpoints
{
public static void RegisterCoreRoutes(
        HttpRouter router,
        StateStore store,
        ProfileStore profiles,
        SseHub sse,
        MediaService media,
        ExpositorService expositors,
        PluginManager plugins,
        AlertsService alerts,
        Func<StreamlabsClient?> getStreamlabs,
        Func<TwitchClient?> getTwitch,
        Func<ChatHub?> getChatHub,
        Func<object> buildStatePayload,
        Action<string, string, bool> broadcastProfileUpdate,
        Action broadcastStateToAllProfiles,
        Action updateTrayLabels)
    {
        // ---------------- ARCHIVOS ESTÁTICOS PARA OVERLAY, PLUGINS Y CACHÉ ----------------
        router.MapStaticFolder("/overlay/", [
            Path.Combine(AppContext.BaseDirectory, "overlay"),
            @"C:\Users\Wolfy\Streams\StreamMediaBridge\overlay"
        ], "no-cache");

        router.MapStaticFolder("/plugins/", [
            Path.Combine(AppContext.BaseDirectory, "plugins"),
            @"C:\Users\Wolfy\Streams\StreamMediaBridge\plugins"
        ], "no-cache");

        router.MapStaticFolder("/cache/", [
            Path.Combine(AppContext.BaseDirectory, "cache")
        ], "public, max-age=3600");

        // ---------------- SISTEMA DE PLUGINS ----------------
        router.MapAny("/plugins/list", ctx => ctx.WriteJsonAsync(new
        {
            ok = true,
            plugins = plugins.BuildPluginsListPayload()
        }));

        router.MapAny("/plugins/reload", ctx =>
        {
            plugins.Load();
            var list = plugins.BuildPluginsListPayload();
            sse.BroadcastEvent("pluginsReloaded", new { type = "pluginsReloaded", plugins = list });
            return ctx.WriteJsonAsync(new { ok = true, plugins = list });
        });
        
        router.MapPost("/plugins/install", async ctx =>
        {
            string fileName = ctx.GetQuery("name").Trim();
            byte[] zipBytes = await ctx.ReadBodyBytesAsync();
            var res = plugins.InstallFromArchive(zipBytes, fileName);
            var list = plugins.BuildPluginsListPayload();

            if (res.Ok)
            {
                sse.BroadcastEvent("pluginsReloaded", new { type = "pluginsReloaded", plugins = list });
            }

            await ctx.WriteJsonAsync(new
            {
                ok = res.Ok,
                duplicate = res.Duplicate,
                pluginId = res.PluginId,
                pluginName = res.PluginName,
                error = res.Error,
                plugins = list
            });
        });

        router.MapPost("/plugins/uninstall", async ctx =>
        {
            string id = ctx.GetQuery("id").Trim();
            if (string.IsNullOrWhiteSpace(id))
            {
                using var doc = await ctx.ReadJsonBodyAsync();
                if (doc != null && doc.RootElement.TryGetProperty("id", out var idProp))
                    id = (idProp.GetString() ?? "").Trim();
            }

            var res = plugins.Uninstall(id);
            var list = plugins.BuildPluginsListPayload();

            if (!res.Ok)
            {
                await ctx.WriteJsonAsync(new
                {
                    ok = false,
                    pluginId = res.PluginId,
                    error = res.Error,
                    plugins = list
                });
                return;
            }

            var (skinReset, styleReset) = store.ResetThemeIfPluginRemoved(
                res.RemovedSkins,
                res.RemovedWindowStyles,
                res.ActivePluginSkins,
                res.ActivePluginWindowStyles);

            if (skinReset || styleReset)
                broadcastStateToAllProfiles();

            sse.BroadcastEvent("pluginsReloaded", new { type = "pluginsReloaded", plugins = list });

            await ctx.WriteJsonAsync(new
            {
                ok = true,
                pluginId = res.PluginId,
                pluginName = res.PluginName,
                skinReset,
                windowStyleReset = styleReset,
                state = buildStatePayload(),
                plugins = list
            });
        });

        router.MapGet("/plugins/data", ctx =>
        {
            string id = PluginManager.SanitizePluginId(ctx.GetQuery("id"));
            var data = plugins.ReadPluginData(id);
            return ctx.WriteJsonAsync(new { ok = !string.IsNullOrWhiteSpace(id), pluginId = id, data });
        });

        router.MapPost("/plugins/data", async ctx =>
        {
            string id = PluginManager.SanitizePluginId(ctx.GetQuery("id"));
            string senderId = ctx.GetQuery("senderId").Trim();
            using var doc = await ctx.ReadJsonBodyAsync();
            if (doc == null || string.IsNullOrWhiteSpace(id))
            {
                await ctx.WriteJsonAsync(new { ok = false, pluginId = id }, 400);
                return;
            }

            var root = doc.RootElement;
            if (string.IsNullOrWhiteSpace(senderId) && root.ValueKind == System.Text.Json.JsonValueKind.Object &&
                root.TryGetProperty("senderId", out var sProp))
            {
                senderId = (sProp.GetString() ?? "").Trim();
            }

            var dataElement = root.ValueKind == System.Text.Json.JsonValueKind.Object && root.TryGetProperty("data", out var dProp)
                ? dProp
                : root;

            var (ok, safeId, saved) = plugins.SavePluginData(id, dataElement);
            if (ok)
            {
                sse.BroadcastEvent("pluginData", new
                {
                    type = "pluginData",
                    pluginId = safeId,
                    senderId,
                    data = saved
                });
            }

            await ctx.WriteJsonAsync(new { ok, pluginId = safeId, data = saved });
        });

        // ---------------- SSE EN TIEMPO REAL ----------------
        router.MapGet("/profiles/stream", ctx =>
        {
            ctx.MarkDetached();
            string id = ctx.GetQuery("id").Trim();
            profiles.MarkLastLoaded(id);
            _ = Task.Run(() => sse.HandleProfileStreamAsync(
                ctx.RawContext,
                id,
                profiles.GetProfileDto(id),
                buildStatePayload(),
                () => router.IsListening));
            return Task.CompletedTask;
        });
        
        // ---------------- ALERTAS EN TIEMPO REAL ----------------
        router.MapGet("/alerts/stream", ctx =>
        {
            ctx.MarkDetached();
            _ = Task.Run(() => sse.HandleAlertStreamAsync(
                ctx.RawContext,
                alerts.BuildConfigPayload(),
                buildStatePayload(),
                () => router.IsListening));
            return Task.CompletedTask;
        });

        router.MapGet("/alerts/config", ctx => ctx.WriteJsonAsync(new
        {
            ok = true,
            config = alerts.BuildConfigPayload()
        }));

        router.MapPost("/alerts/config", async ctx =>
        {
            using var doc = await ctx.ReadJsonBodyAsync();
            bool ok = doc != null && alerts.UpdateConfigFromJson(doc.RootElement);
            await ctx.WriteJsonAsync(new
            {
                ok,
                config = alerts.BuildConfigPayload()
            });
        });

        router.MapGet("/alerts/media", async ctx =>
        {
            var (found, bytes, mime) = await alerts.TryReadMediaAsync(ctx.GetQuery("type"), ctx.GetQuery("kind"));
            if (!found)
            {
                ctx.WriteStatus(404);
                return;
            }
            await ctx.WriteBytesAsync(bytes, mime);
        });

        router.MapPost("/alerts/media", async ctx =>
        {
            string type = ctx.GetQuery("type").Trim();
            string kind = ctx.GetQuery("kind").Trim();
            string name = ctx.GetQuery("name").Trim();
            string mime = ctx.Request.ContentType ?? "";
            byte[] data = await ctx.ReadBodyBytesAsync();

            var (ok, error) = await alerts.SaveMediaAsync(type, kind, data, name, mime);
            await ctx.WriteJsonAsync(new
            {
                ok,
                error,
                config = alerts.BuildConfigPayload()
            }, ok ? 200 : 400);
        });

        router.MapAny("/alerts/media/reset", ctx =>
        {
            bool ok = alerts.ResetMedia(ctx.GetQuery("type"), ctx.GetQuery("kind"));
            return ctx.WriteJsonAsync(new
            {
                ok,
                config = alerts.BuildConfigPayload()
            });
        });

        router.MapAny("/alerts/test", async ctx =>
        {
            string type = ctx.GetQuery("type").Trim();
            string user = ctx.GetQuery("user").Trim();
            string amount = ctx.GetQuery("amount").Trim();
            string message = ctx.GetQuery("message").Trim();

            if (ctx.IsPost)
            {
                using var doc = await ctx.ReadJsonBodyAsync();
                if (doc != null)
                {
                    var r = doc.RootElement;
                    if (r.TryGetProperty("type", out var t)) type = (t.GetString() ?? type).Trim();
                    if (r.TryGetProperty("user", out var u)) user = (u.GetString() ?? user).Trim();
                    if (r.TryGetProperty("amount", out var a)) amount = (a.GetString() ?? amount).Trim();
                    if (r.TryGetProperty("message", out var m)) message = (m.GetString() ?? message).Trim();
                }
            }

            var emitted = alerts.EmitTestAlert(type, user, amount, message);
            await ctx.WriteJsonAsync(new { ok = emitted != null, alert = emitted });
        });

        router.MapAny("/alerts/clear", ctx =>
        {
            alerts.ClearQueue();
            return ctx.WriteJsonAsync(new { ok = true });
        });
        
        
        // ---------------- OAUTH TWITCH ----------------
        router.MapAny("/twitch/callback", async ctx =>
        {
            string errDesc = ctx.GetQuery("error_description");
            if (!string.IsNullOrEmpty(errDesc))
            {
                await ctx.WriteHtmlStatusAsync("Autorización cancelada", errDesc, false);
                return;
            }

            string code = ctx.GetQuery("code").Trim();
            if (string.IsNullOrWhiteSpace(code))
            {
                await ctx.WriteHtmlStatusAsync("Código faltante", "Twitch no devolvió un código de autorización válido.", false);
                return;
            }

            var twitch = getTwitch();
            var (ok, msg) = twitch != null
                ? await twitch.ExchangeCodeAsync(code)
                : (false, "Cliente de Twitch no inicializado.");

            await ctx.WriteHtmlStatusAsync(ok ? "¡Twitch conectado!" : "Error al conectar", msg, ok);
        });

        // ---------------- BINARIOS DE CHAT Y EXPOSITORES ----------------
        router.MapGet("/chat/sound", async ctx =>
        {
            if (!File.Exists(store.ChatSoundPath))
            {
                ctx.WriteStatus(404);
                return;
            }

            byte[] audioBytes = await File.ReadAllBytesAsync(store.ChatSoundPath);
            await ctx.WriteBytesAsync(audioBytes, store.GetChatSoundMime());
        });

        router.MapGet("/chat/avatar", async ctx =>
        {
            if (!File.Exists(store.ChatAvatarPath))
            {
                ctx.WriteStatus(404);
                return;
            }

            byte[] imgBytes = await File.ReadAllBytesAsync(store.ChatAvatarPath);
            await ctx.WriteBytesAsync(imgBytes, store.GetChatAvatarMime());
        });

        router.MapGet("/expositor/image", async ctx =>
        {
            var (found, imgBytes, mime) = await expositors.TryReadImageAsync(ctx.GetQuery("uid"));
            if (!found)
            {
                ctx.WriteStatus(404);
                return;
            }

            await ctx.WriteBytesAsync(imgBytes, mime);
        });

        // ---------------- ESTADO GLOBAL Y APARIENCIA ----------------
        router.MapAny("/state", ctx => ctx.WriteJsonAsync(buildStatePayload()));

        router.MapAny("/skin", async ctx =>
        {
            if (store.UpdateSkin(ctx.GetQuery("id")))
                broadcastStateToAllProfiles();
            await ctx.WriteJsonAsync(buildStatePayload());
        });

        router.MapAny("/window-style", async ctx =>
        {
            if (store.UpdateWindowStyle(ctx.GetQuery("id")))
                broadcastStateToAllProfiles();
            await ctx.WriteJsonAsync(buildStatePayload());
        });
        
        router.MapAny("/preferences", async ctx =>
        {
            if (store.UpdatePreferences(ctx.Query))
                broadcastStateToAllProfiles();
            await ctx.WriteJsonAsync(buildStatePayload());
        });

        router.MapAny("/marquee", async ctx =>
        {
            store.UpdateMarquee(ctx.Query);
            await ctx.WriteJsonAsync(buildStatePayload());
        });

        router.MapAny("/frame", async ctx =>
        {
            if (store.UpdateFrame(ctx.Query))
                broadcastStateToAllProfiles();
            await ctx.WriteJsonAsync(buildStatePayload());
        });
        
        // ---------------- PERFILES ----------------
        router.MapAny("/profiles", ctx => ctx.WriteJsonAsync(new
        {
            profiles = profiles.BuildProfilesListPayload(),
            profilesDir = profiles.GetPrimaryProfilesDir(),
            lastLoadedProfileId = profiles.GetLastLoadedProfileId()
        }));

        router.MapAny("/profiles/create", ctx =>
        {
            var createdDto = profiles.CreateNewProfile();
            return ctx.WriteJsonAsync(new
            {
                ok = true,
                profile = createdDto,
                profiles = profiles.BuildProfilesListPayload(),
                lastLoadedProfileId = profiles.GetLastLoadedProfileId()
            });
        });

        router.MapAny("/profiles/get", ctx =>
        {
            string id = ctx.GetQuery("id").Trim();
            var foundDto = profiles.GetProfileDto(id);
            if (foundDto != null) profiles.MarkLastLoaded(id);
            return ctx.WriteJsonAsync(new
            {
                ok = foundDto != null,
                profile = foundDto,
                state = buildStatePayload()
            });
        });

        router.MapAny("/profiles/rename", async ctx =>
        {
            string id = "";
            string newName = "";

            if (ctx.IsPost)
            {
                using var doc = await ctx.ReadJsonBodyAsync();
                if (doc != null)
                {
                    var r = doc.RootElement;
                    if (r.TryGetProperty("id", out var idProp)) id = (idProp.GetString() ?? "").Trim();
                    if (r.TryGetProperty("name", out var nProp)) newName = (nProp.GetString() ?? "").Trim();
                }
            }
            else
            {
                id = ctx.GetQuery("id").Trim();
                newName = ctx.GetQuery("name").Trim();
            }

            var (ok, updatedId, updatedDto) = profiles.RenameProfile(id, newName);
            if (ok) broadcastProfileUpdate(updatedId, "", false);

            await ctx.WriteJsonAsync(new
            {
                ok,
                profile = updatedDto,
                profiles = profiles.BuildProfilesListPayload(),
                lastLoadedProfileId = profiles.GetLastLoadedProfileId()
            });
        });

        router.MapPost("/profiles/duplicate", async ctx =>
        {
            string id = ctx.GetQuery("id").Trim();
            if (string.IsNullOrWhiteSpace(id))
            {
                using var doc = await ctx.ReadJsonBodyAsync();
                if (doc != null && doc.RootElement.TryGetProperty("id", out var idProp))
                    id = (idProp.GetString() ?? "").Trim();
            }

            var duplicatedDto = profiles.DuplicateProfile(id);
            await ctx.WriteJsonAsync(new
            {
                ok = duplicatedDto != null,
                profile = duplicatedDto,
                profiles = profiles.BuildProfilesListPayload(),
                lastLoadedProfileId = profiles.GetLastLoadedProfileId()
            });
        });

        router.MapPost("/profiles/reorder", async ctx =>
        {
            var order = new List<string>();
            using var doc = await ctx.ReadJsonBodyAsync();
            if (doc != null && doc.RootElement.TryGetProperty("order", out var orderProp) &&
                orderProp.ValueKind == System.Text.Json.JsonValueKind.Array)
            {
                foreach (var el in orderProp.EnumerateArray())
                {
                    string val = (el.GetString() ?? "").Trim();
                    if (!string.IsNullOrWhiteSpace(val)) order.Add(val);
                }
            }

            bool ok = profiles.ReorderProfiles(order);
            await ctx.WriteJsonAsync(new
            {
                ok,
                profiles = profiles.BuildProfilesListPayload(),
                lastLoadedProfileId = profiles.GetLastLoadedProfileId()
            });
        });
        
        router.MapPost("/profiles/import", async ctx =>
        {
            using var doc = await ctx.ReadJsonBodyAsync();
            if (doc == null)
            {
                await ctx.WriteJsonAsync(new
                {
                    ok = false,
                    importedCount = 0,
                    error = "JSON inválido o vacío."
                }, 400);
                return;
            }

            var (count, imported) = profiles.ImportProfilesFromJson(doc.RootElement);
            await ctx.WriteJsonAsync(new
            {
                ok = count > 0,
                importedCount = count,
                imported,
                profiles = profiles.BuildProfilesListPayload(),
                lastLoadedProfileId = profiles.GetLastLoadedProfileId(),
                error = count > 0 ? "" : "No se encontraron perfiles válidos en el archivo JSON."
            });
        });

        router.MapAny("/profiles/delete", async ctx =>
        {
            string id = "";
            if (ctx.IsPost)
            {
                using var doc = await ctx.ReadJsonBodyAsync();
                if (doc != null && doc.RootElement.TryGetProperty("id", out var idProp))
                    id = (idProp.GetString() ?? "").Trim();
            }
            else
            {
                id = ctx.GetQuery("id").Trim();
            }

            bool removed = profiles.DeleteProfile(id);
            await ctx.WriteJsonAsync(new
            {
                ok = removed,
                profiles = profiles.BuildProfilesListPayload(),
                lastLoadedProfileId = profiles.GetLastLoadedProfileId()
            });
        });

        router.MapPost("/profiles/live", async ctx =>
        {
            bool updated = false;
            using var doc = await ctx.ReadJsonBodyAsync();
            if (doc != null)
            {
                var res = profiles.UpdateLiveWidget(doc.RootElement);
                updated = res.Updated;
                if (res.Updated) broadcastProfileUpdate(res.ProfileId, res.SenderId, true);
            }

            await ctx.WriteJsonAsync(new { ok = updated });
        });

        router.MapPost("/profiles/save", async ctx =>
        {
            bool ok = false;
            object? savedDto = null;
            using var doc = await ctx.ReadJsonBodyAsync();
            if (doc != null)
            {
                var res = profiles.SaveProfileFromJson(doc.RootElement);
                ok = res.Ok;
                savedDto = res.ProfileDto;
                if (res.Ok) broadcastProfileUpdate(res.ProfileId, res.SenderId, false);
            }

            await ctx.WriteJsonAsync(new { ok, profile = savedDto });
        });

        // ---------------- EXPOSITORES ----------------
        router.MapPost("/expositor/upload", async ctx =>
        {
            string rawUid = ctx.GetQuery("uid").Trim();
            string rawName = ctx.GetQuery("name");
            var res = await expositors.UploadAsync(rawUid, rawName, ctx.Request.ContentType, ctx.Request.InputStream);
            await ctx.WriteJsonAsync(res);
        });

        router.MapAny("/expositor/from-clipboard", async ctx =>
        {
            var res = await expositors.LoadFromClipboardAsync(ctx.GetQuery("uid").Trim());
            await ctx.WriteJsonAsync(res);
        });

        router.MapAny("/expositor/from-url", async ctx =>
        {
            var res = await expositors.LoadFromUrlAsync(ctx.GetQuery("uid").Trim(), ctx.GetQuery("url").Trim());
            await ctx.WriteJsonAsync(res);
        });

        router.MapAny("/expositor/clear", ctx =>
            ctx.WriteJsonAsync(expositors.Clear(ctx.GetQuery("uid").Trim())));

        // ---------------- CHAT MSN ----------------
        router.MapAny("/chat/messages", ctx =>
        {
            long since = long.TryParse(ctx.GetQuery("since"), out long sVal) ? sVal : 0;
            var chat = getChatHub();
            return ctx.WriteJsonAsync(new
            {
                messages = chat?.GetMessagesSince(since) ?? new List<ChatMessage>(),
                lastId = chat?.GetLastId() ?? 0,
                state = buildStatePayload()
            });
        });

        router.MapAny("/chat/emotes", ctx =>
        {
            var chat = getChatHub();
            return ctx.WriteJsonAsync(new
            {
                version = chat?.EmotesVersion ?? 0,
                count = chat?.EmotesCount ?? 0,
                emotes = chat?.GetEmotesSnapshot() ?? new Dictionary<string, string>()
            });
        });

        router.MapAny("/chat/emotes/reload", async ctx =>
        {
            var chat = getChatHub();
            if (chat != null) await chat.ReloadEmotesAsync(force: true);
            await ctx.WriteJsonAsync(buildStatePayload());
        });

        router.MapAny("/chat/config", async ctx =>
        {
            var res = store.UpdateChatConfig(ctx.Query);
            var chat = getChatHub();
            if (res.Changed) broadcastStateToAllProfiles();
            if (res.ChannelsChanged)
                chat?.Configure(res.TwitchChannel, res.KickChannel, store.GetKnownRoomIdForChannel(res.TwitchChannel));
            if (res.AvatarModeIsChannel && chat != null && string.IsNullOrEmpty(chat.ChannelAvatarUrl))
                await chat.RefreshChannelAvatarAsync();

            await ctx.WriteJsonAsync(buildStatePayload());
        });

        router.MapPost("/chat/avatar", async ctx =>
        {
            string rawName = ctx.GetQuery("name").Trim();
            string fileName = !string.IsNullOrWhiteSpace(rawName) ? Path.GetFileName(rawName) : "avatar_personalizado.png";
            string mime = string.IsNullOrWhiteSpace(ctx.Request.ContentType)
                ? "image/png"
                : ctx.Request.ContentType.Split(';')[0].Trim();

            byte[] data = await ctx.ReadBodyBytesAsync();
            if (await store.SaveChatAvatarAsync(data, fileName, mime))
                broadcastStateToAllProfiles();

            await ctx.WriteJsonAsync(buildStatePayload());
        });

        router.MapAny("/chat/avatar/reset", async ctx =>
        {
            store.ResetChatAvatar();
            broadcastStateToAllProfiles();
            await ctx.WriteJsonAsync(buildStatePayload());
        });

        router.MapAny("/chat/avatar/refresh", async ctx =>
        {
            var chat = getChatHub();
            if (chat != null) await chat.RefreshChannelAvatarAsync();
            await ctx.WriteJsonAsync(buildStatePayload());
        });

        router.MapAny("/chat/push", async ctx =>
        {
            string platform = "custom";
            string author = "Viewer";
            string text = "";
            string color = "";
            string badge = "";
            string emotes = "";
            bool isNudge = false;

            if (ctx.IsPost)
            {
                using var doc = await ctx.ReadJsonBodyAsync();
                if (doc != null)
                {
                    var r = doc.RootElement;
                    if (r.TryGetProperty("platform", out var p)) platform = p.GetString() ?? platform;
                    if (r.TryGetProperty("author", out var a)) author = a.GetString() ?? author;
                    if (r.TryGetProperty("text", out var t)) text = t.GetString() ?? "";
                    if (r.TryGetProperty("color", out var col)) color = col.GetString() ?? "";
                    if (r.TryGetProperty("badge", out var b)) badge = b.GetString() ?? "";
                    if (r.TryGetProperty("emotes", out var em)) emotes = em.GetString() ?? "";
                    if (r.TryGetProperty("isNudge", out var nd) && nd.ValueKind == System.Text.Json.JsonValueKind.True) isNudge = true;
                }
            }
            else
            {
                if (ctx.Query.TryGetValue("platform", out var p)) platform = p;
                if (ctx.Query.TryGetValue("author", out var a)) author = a;
                if (ctx.Query.TryGetValue("text", out var t)) text = t;
                if (ctx.Query.TryGetValue("color", out var col)) color = col;
                if (ctx.Query.TryGetValue("badge", out var b)) badge = b;
                if (ctx.Query.TryGetValue("emotes", out var em)) emotes = em;
                if (ctx.Query.TryGetValue("isNudge", out var nd)) isNudge = BridgeNormalizers.ParseBool(nd);
            }

            var pushed = getChatHub()?.PushMessage(platform, author, text, color, badge, emotes, isNudge);
            await ctx.WriteJsonAsync(new { ok = true, message = pushed });
        });

        router.MapAny("/chat/nudge", ctx =>
        {
            string author = ctx.GetQuery("author").Trim();
            string platform = ctx.GetQuery("platform").Trim();
            var pushed = getChatHub()?.PushNudge(
                string.IsNullOrWhiteSpace(platform) ? "system" : platform,
                string.IsNullOrWhiteSpace(author) ? "Wolfy" : author);
            return ctx.WriteJsonAsync(new { ok = true, message = pushed });
        });

        router.MapAny("/chat/clear", ctx =>
        {
            getChatHub()?.ClearMessages();
            return ctx.WriteJsonAsync(new { ok = true });
        });

        router.MapPost("/chat/sound", async ctx =>
        {
            string rawName = ctx.GetQuery("name").Trim();
            string fileName = !string.IsNullOrWhiteSpace(rawName) ? Path.GetFileName(rawName) : "sonido_personalizado.mp3";
            string mime = string.IsNullOrWhiteSpace(ctx.Request.ContentType)
                ? "audio/mpeg"
                : ctx.Request.ContentType.Split(';')[0].Trim();

            byte[] audioData = await ctx.ReadBodyBytesAsync();
            await store.SaveChatSoundAsync(audioData, fileName, mime);
            await ctx.WriteJsonAsync(buildStatePayload());
        });

        router.MapAny("/chat/sound/reset", async ctx =>
        {
            store.ResetChatSound();
            await ctx.WriteJsonAsync(buildStatePayload());
        });

        // ---------------- CONTADOR, STREAMLABS Y TWITCH ----------------
        router.MapAny("/counter", async ctx =>
        {
            var twitch = getTwitch();
            if (store.UpdateCounter(ctx.Query) && twitch != null)
                await twitch.SyncNowAsync(CancellationToken.None);
            await ctx.WriteJsonAsync(buildStatePayload());
        });

        router.MapAny("/counter/reset-goals", async ctx =>
        {
            store.ResetCounterGoals();
            await ctx.WriteJsonAsync(buildStatePayload());
        });

        router.MapAny("/streamlabs", async ctx =>
        {
            string newTok = ctx.IsPost
                ? (await ctx.ReadBodyTextAsync()).Trim()
                : ctx.GetQuery("token").Trim();

            if (store.UpdateStreamlabsToken(newTok))
                getStreamlabs()?.Start(newTok);
            await ctx.WriteJsonAsync(buildStatePayload());
        });

        router.MapAny("/twitch/config", async ctx =>
        {
            if (ctx.IsPost)
            {
                using var doc = await ctx.ReadJsonBodyAsync();
                if (doc != null)
                {
                    string cid = doc.RootElement.TryGetProperty("clientId", out var cProp) ? (cProp.GetString() ?? "").Trim() : "";
                    string csec = doc.RootElement.TryGetProperty("clientSecret", out var sProp) ? (sProp.GetString() ?? "").Trim() : "";

                    var snap = store.UpdateTwitchConfig(cid, csec);
                    getTwitch()?.Configure(
                        snap.TwitchClientId,
                        snap.TwitchClientSecret,
                        snap.TwitchAccessToken,
                        snap.TwitchRefreshToken,
                        snap.TwitchBroadcasterId,
                        snap.TwitchBroadcasterName);
                }
            }
            await ctx.WriteJsonAsync(buildStatePayload());
        });

        router.MapAny("/twitch/open-auth", async ctx =>
        {
            string authUrl = getTwitch()?.GetAuthorizeUrl() ?? "";
            if (!string.IsNullOrWhiteSpace(authUrl))
                Process.Start(new ProcessStartInfo(authUrl) { UseShellExecute = true });
            await ctx.WriteJsonAsync(buildStatePayload());
        });

        router.MapAny("/twitch/sync", async ctx =>
        {
            var twitch = getTwitch();
            if (twitch != null) await twitch.SyncNowAsync(CancellationToken.None);
            await ctx.WriteJsonAsync(buildStatePayload());
        });

        // ---------------- REPRODUCTOR (WOLFY FM / GSMTC) ----------------
        async Task HandleMediaAsync(BridgeRouteContext ctx)
        {
            if (ctx.Path == "/refresh")
            {
                media.ClearCache();
            }
            else if (ctx.Path == "/priority")
            {
                store.SetOrTogglePriority(ctx.GetQuery("source"));
                media.ClearCache();
                updateTrayLabels();
                broadcastStateToAllProfiles();
            }

            object payload = await media.ExecuteCommandAndGetCurrentAsync(ctx.Path, ctx.GetQuery("pos"));
            await ctx.WriteJsonAsync(payload);
        }

        router.MapAny("/", HandleMediaAsync);
        router.MapAny("/nowplaying", HandleMediaAsync);
        router.MapAny("/refresh", HandleMediaAsync);
        router.MapAny("/priority", HandleMediaAsync);
        router.MapAny("/toggle", HandleMediaAsync);
        router.MapAny("/next", HandleMediaAsync);
        router.MapAny("/prev", HandleMediaAsync);
        router.MapAny("/seek", HandleMediaAsync);
    }
}