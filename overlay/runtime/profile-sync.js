(function initWolfyProfileSync() {
    const RT = window.WolfyRuntime = window.WolfyRuntime || {};

    function create(deps) {
        const {
            baseUrl,
            profileId,
            clientId,
            state,
            dom,
            getWidgetByUid,
            applyTheme,
            syncPlayersForPriority,
            syncFramesForResolution,
            enforceChatMinSizes,
            sendToWidgetIframe,
            applyWidgetNodeGeometry,
            updateStageSize,
            renderWidgets,
            normalizeExpositorTitleMode,
            normalizeExpositorBgMode,
            normalizeExpositorBgColor,
            onHistoryChange,
            onHistoryRestore
        } = deps;

        const customSseListeners = new Map();
        let activeEventSource = null;
        let bridgeStateInitialized = false;

        /* ================= HISTORIAL UNDO / REDO ================= */
        const MAX_HISTORY = 50;
        const undoStack = [];
        const redoStack = [];
        let currentHistorySnap = null;
        let currentHistorySig = "";

        function cloneProfile(prof) {
            try {
                if (typeof structuredClone === "function") return structuredClone(prof);
            } catch { }
            return JSON.parse(JSON.stringify(prof));
        }

        function emitHistoryChange() {
            if (typeof onHistoryChange !== "function") return;
            try {
                onHistoryChange({
                    canUndo: undoStack.length > 0,
                    canRedo: redoStack.length > 0,
                    undoCount: undoStack.length,
                    redoCount: redoStack.length
                });
            } catch { }
        }

        function syncHistoryBaseline(prof, clearStacks = false) {
            if (clearStacks) {
                undoStack.length = 0;
                redoStack.length = 0;
            }
            currentHistorySnap = cloneProfile(prof);
            currentHistorySig = computeLayoutSig(prof);
            emitHistoryChange();
        }

        function recordHistoryIfChanged(prof) {
            const nextSig = computeLayoutSig(prof);
            if (!currentHistorySnap) {
                currentHistorySnap = cloneProfile(prof);
                currentHistorySig = nextSig;
                emitHistoryChange();
                return false;
            }
            if (nextSig === currentHistorySig) return false;

            undoStack.push(currentHistorySnap);
            if (undoStack.length > MAX_HISTORY) undoStack.shift();
            redoStack.length = 0;
            currentHistorySnap = cloneProfile(prof);
            currentHistorySig = nextSig;
            emitHistoryChange();
            return true;
        }

        function getHistoryState() {
            return {
                canUndo: undoStack.length > 0,
                canRedo: redoStack.length > 0,
                undoCount: undoStack.length,
                redoCount: redoStack.length
            };
        }

        function getCacheKey() {
            return `wolfy_profile_cache_${profileId}`;
        }

        function applyVisualPreferencesToDoc(fontScale, borderTrans) {
            const fs = Math.max(75, Math.min(150, Math.round(Number(fontScale) || 100)));
            const bt = Math.max(0, Math.min(100, Math.round(Number(borderTrans) || 0)));
            document.documentElement.style.setProperty("--wolfy-font-scale", String(fs / 100));
            document.documentElement.style.setProperty("--wolfy-border-opacity", String((100 - bt) / 100));
            document.documentElement.setAttribute("data-font-custom", fs !== 100 ? "1" : "0");
            document.documentElement.setAttribute("data-border-trans", bt >= 100 ? "2" : (bt > 0 ? "1" : "0"));
            return { fs, bt };
        }

        function computeLayoutSig(profile) {
            return JSON.stringify({
                name: profile.name,
                width: profile.width,
                height: profile.height,
                chromeSize: profile.chromeSize || 0,
                pluginData: profile.pluginData || null,
                widgets: (profile.widgets || []).map(w => [
                    w.uid, w.type, Math.round(w.x), Math.round(w.y),
                    Math.round(w.width), Math.round(w.height), w.zIndex,
                    w.chromeSize ?? null, w.fontScale ?? null, w.borderTransparency ?? null,
                    !!w.freeResize, w.autoPriorityHeight !== false, !!w.pinned,
                    w.expositorTitle || "", Number(w.expositorVersion || 0),
                    w.expositorAutoSize !== false, w.expositorLimitEnabled !== false,
                    Number(w.expositorMaxW || 600), Number(w.expositorMaxH || 500),
                    Number(w.expositorImgW || 0), Number(w.expositorImgH || 0),
                    w.expositorVisible !== false,
                    normalizeExpositorTitleMode(w.expositorTitleMode),
                    w.expositorCustomTitle || "",
                    Number(w.expositorIndex || 0),
                    normalizeExpositorBgMode(w.expositorBgMode),
                    normalizeExpositorBgColor(w.expositorBgColor),
                    w.pluginData || null
                ])
            });
        }

        function normalizeProfileData(raw) {
            return {
                id: raw.id ?? profileId,
                name: raw.name ?? state.profile.name,
                width: Number(raw.width ?? 1920),
                height: Number(raw.height ?? 1080),
                chromeSize: Number(raw.chromeSize ?? 0),
                pluginData: raw.pluginData ?? null,
                widgets: (raw.widgets ?? []).map(w => {
                    const expVer = Number(w.expositorVersion ?? 0);
                    return {
                        uid: w.uid,
                        type: w.type,
                        x: Number(w.x ?? 20),
                        y: Number(w.y ?? 20),
                        width: Number(w.width ?? 360),
                        height: Number(w.height ?? 200),
                        zIndex: Number(w.zIndex ?? 1),
                        chromeSize: (w.chromeSize ?? null),
                        fontScale: (w.fontScale ?? null),
                        borderTransparency: (w.borderTransparency ?? null),
                        freeResize: Boolean(w.freeResize ?? false),
                        autoPriorityHeight: w.autoPriorityHeight !== false,
                        pinned: Boolean(w.pinned ?? false),
                        expositorTitle: String(w.expositorTitle ?? ""),
                        expositorVersion: expVer,
                        expositorAutoSize: w.expositorAutoSize !== false,
                        expositorLimitEnabled: w.expositorLimitEnabled !== false,
                        expositorMaxW: Number(w.expositorMaxW ?? 600),
                        expositorMaxH: Number(w.expositorMaxH ?? 500),
                        expositorImgW: Number(w.expositorImgW ?? 0),
                        expositorImgH: Number(w.expositorImgH ?? 0),
                        expositorVisible: w.type === "expositor"
                            ? (expVer > 0 && Boolean(w.expositorVisible))
                            : (typeof w.expositorVisible === "boolean" ? w.expositorVisible : true),
                        expositorTitleMode: normalizeExpositorTitleMode(w.expositorTitleMode ?? "file"),
                        expositorCustomTitle: String(w.expositorCustomTitle ?? ""),
                        expositorIndex: Number(w.expositorIndex ?? 0),
                        expositorBgMode: normalizeExpositorBgMode(w.expositorBgMode ?? "theme"),
                        expositorBgColor: normalizeExpositorBgColor(w.expositorBgColor ?? "#ffffff"),
                        pluginData: w.pluginData ?? null
                    };
                })
            };
        }

        function cancelPendingLiveSync() {
            if (state.liveSyncTimer) {
                clearTimeout(state.liveSyncTimer);
                state.liveSyncTimer = 0;
            }
            state.liveSyncPending = null;
        }

        function flushLiveWidgetGeometry(snapshot) {
            if (!profileId || !snapshot) return;
            state.liveSyncLastSent = performance.now();
            void fetch(`${baseUrl}/profiles/live`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    id: profileId,
                    senderId: clientId,
                    uid: snapshot.uid,
                    x: Math.round(snapshot.x),
                    y: Math.round(snapshot.y),
                    width: Math.round(snapshot.width),
                    height: Math.round(snapshot.height),
                    zIndex: snapshot.zIndex || 1
                })
            }).catch(() => {});
        }

        function pushLiveWidgetGeometry(item) {
            if (!profileId || !item) return;
            const snap = {
                uid: item.uid,
                x: item.x,
                y: item.y,
                width: item.width,
                height: item.height,
                zIndex: item.zIndex || 1
            };
            const elapsed = performance.now() - state.liveSyncLastSent;
            if (elapsed >= 33) {
                cancelPendingLiveSync();
                flushLiveWidgetGeometry(snap);
                return;
            }
            state.liveSyncPending = snap;
            if (!state.liveSyncTimer) {
                state.liveSyncTimer = setTimeout(() => {
                    state.liveSyncTimer = 0;
                    const pending = state.liveSyncPending;
                    state.liveSyncPending = null;
                    if (pending) flushLiveWidgetGeometry(pending);
                }, Math.max(8, 33 - elapsed));
            }
        }

        async function saveProfileToBridge(options = {}) {
            cancelPendingLiveSync();
            const skipHistory = Boolean(options && typeof options === "object" && options.skipHistory);
            if (!skipHistory) {
                recordHistoryIfChanged(state.profile);
            } else {
                currentHistorySnap = cloneProfile(state.profile);
                currentHistorySig = computeLayoutSig(state.profile);
                emitHistoryChange();
            }

            state.mutationVersion++;
            state.ignoreSyncUntil = Date.now() + 3000;
            state.lastLayoutSig = computeLayoutSig(state.profile);
            try { localStorage.setItem(getCacheKey(), JSON.stringify(state.profile)); } catch { }

            if (!profileId) return;
            try {
                await fetch(`${baseUrl}/profiles/save`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        id: profileId,
                        senderId: clientId,
                        width: state.profile.width,
                        height: state.profile.height,
                        chromeSize: state.profile.chromeSize || 0,
                        pluginData: state.profile.pluginData || null,
                        widgets: state.profile.widgets
                    })
                });
                state.ignoreSyncUntil = Date.now() + 2000;
            } catch { }
        }

        async function applyHistorySnapshot(targetSnap) {
            const normalized = normalizeProfileData(targetSnap);
            state.profile = normalized;
            state.widgetModes.clear();
            state.lastLayoutSig = computeLayoutSig(normalized);
            updateStageSize();
            renderWidgets();
            if (typeof onHistoryRestore === "function") {
                try { onHistoryRestore(); } catch { }
            }
            await saveProfileToBridge({ skipHistory: true });
        }

        async function undo() {
            if (undoStack.length === 0) return false;
            const prevSnap = undoStack.pop();
            redoStack.push(currentHistorySnap || cloneProfile(state.profile));
            if (redoStack.length > MAX_HISTORY) redoStack.shift();
            await applyHistorySnapshot(prevSnap);
            return true;
        }

        async function redo() {
            if (redoStack.length === 0) return false;
            const nextSnap = redoStack.pop();
            undoStack.push(currentHistorySnap || cloneProfile(state.profile));
            if (undoStack.length > MAX_HISTORY) undoStack.shift();
            await applyHistorySnapshot(nextSnap);
            return true;
        }

        function applyBridgeState(s) {
            if (!s) return;
            const prevPrio = state.bridgeState.priority;
            const prevFrameW = state.bridgeState.frameWidth;
            const prevFrameH = state.bridgeState.frameHeight;
            const allowFrameSync = Date.now() >= (state.ignoreFrameSyncUntil || 0);

            const prevChatVisSig = [
                state.bridgeState.chatShowMenuBar,
                state.bridgeState.chatShowToolBar,
                state.bridgeState.chatShowContactBar,
                state.bridgeState.chatShowNoticeBanner,
                state.bridgeState.chatShowCompose,
                state.bridgeState.chatShowAvatar
            ].join(",");

            const nextBgMode = typeof s.frameBgMode === "string"
                ? s.frameBgMode
                : (typeof s.frameStandby === "boolean" ? (s.frameStandby ? "standby" : "tinted") : state.bridgeState.frameBgMode);

            state.bridgeState = {
                ...state.bridgeState,
                skin: s.skin || state.bridgeState.skin,
                windowStyle: s.windowStyle || state.bridgeState.windowStyle,
                uiFontScale: typeof s.uiFontScale === "number" ? s.uiFontScale : (state.bridgeState.uiFontScale ?? 100),
                windowBorderTransparency: typeof s.windowBorderTransparency === "number" ? s.windowBorderTransparency : (state.bridgeState.windowBorderTransparency ?? 0),
                priority: s.priority || state.bridgeState.priority,
                frameWidth: allowFrameSync ? (s.frameWidth ?? state.bridgeState.frameWidth) : state.bridgeState.frameWidth,
                frameHeight: allowFrameSync ? (s.frameHeight ?? state.bridgeState.frameHeight) : state.bridgeState.frameHeight,
                frameTitle: s.frameTitle ?? state.bridgeState.frameTitle,
                frameStandby: nextBgMode === "standby",
                frameBgMode: nextBgMode,
                frameChromaColor: typeof s.frameChromaColor === "string" ? s.frameChromaColor : (state.bridgeState.frameChromaColor || "#00b140"),
                chatWidth: s.chatWidth ?? state.bridgeState.chatWidth,
                chatHeight: s.chatHeight ?? state.bridgeState.chatHeight,
                chatShowMenuBar: s.chatShowMenuBar !== false,
                chatShowToolBar: s.chatShowToolBar !== false,
                chatShowContactBar: s.chatShowContactBar !== false,
                chatShowNoticeBanner: s.chatShowNoticeBanner !== false,
                chatShowCompose: s.chatShowCompose !== false,
                chatShowAvatar: s.chatShowAvatar !== false,
                chatAvatarMode: s.chatAvatarMode || "default"
            };

            applyTheme(state.bridgeState.skin, state.bridgeState.windowStyle);
            const prefs = applyVisualPreferencesToDoc(
                state.bridgeState.uiFontScale,
                state.bridgeState.windowBorderTransparency
            );

            if (s.priority && s.priority !== prevPrio) {
                syncPlayersForPriority(s.priority);
            }

            if (bridgeStateInitialized && allowFrameSync && !state.isManipulating &&
                (state.bridgeState.frameWidth !== prevFrameW || state.bridgeState.frameHeight !== prevFrameH)) {
                syncFramesForResolution?.(
                    state.bridgeState.frameWidth,
                    state.bridgeState.frameHeight,
                    prevFrameW,
                    prevFrameH
                );
            }
            bridgeStateInitialized = true;

            const nextChatVisSig = [
                state.bridgeState.chatShowMenuBar,
                state.bridgeState.chatShowToolBar,
                state.bridgeState.chatShowContactBar,
                state.bridgeState.chatShowNoticeBanner,
                state.bridgeState.chatShowCompose,
                state.bridgeState.chatShowAvatar
            ].join(",");

            if (nextChatVisSig !== prevChatVisSig) {
                enforceChatMinSizes(false);
            }

            dom.widgetsLayer.querySelectorAll(".profile-widget").forEach(el => {
                const item = getWidgetByUid(el.dataset.uid);
                if (!item) return;
                sendToWidgetIframe(el, {
                    type: "setPreferences",
                    fontScale: typeof item.fontScale === "number" ? item.fontScale : prefs.fs,
                    borderTransparency: typeof item.borderTransparency === "number" ? item.borderTransparency : prefs.bt
                });
                if (item.type === "frame") {
                    sendToWidgetIframe(el, {
                        type: "setFrameBgMode",
                        mode: state.bridgeState.frameBgMode,
                        chromaColor: state.bridgeState.frameChromaColor || "#00b140"
                    });
                }
            });
        }

        async function sendBridgeGet(endpoint) {
            try {
                const res = await fetch(`${baseUrl}${endpoint}`, { cache: "no-store" });
                if (!res.ok) return null;
                const data = await res.json();
                if (data) applyBridgeState(data);
                return data;
            } catch {
                return null;
            }
        }

        function applyIncomingProfile(rawProfile, isLive = false) {
            const normalized = normalizeProfileData(rawProfile);

            if (isLive && normalized.widgets.length === state.profile.widgets.length) {
                let fastApplied = true;
                for (const nw of normalized.widgets) {
                    const cur = getWidgetByUid(nw.uid);
                    const el = dom.widgetsLayer.querySelector(`[data-uid="${nw.uid}"]`);
                    if (!cur || !el) {
                        fastApplied = false;
                        break;
                    }
                    if (cur.x !== nw.x || cur.y !== nw.y || cur.width !== nw.width || cur.height !== nw.height || cur.zIndex !== nw.zIndex) {
                        cur.x = nw.x;
                        cur.y = nw.y;
                        cur.width = nw.width;
                        cur.height = nw.height;
                        cur.zIndex = nw.zIndex;
                        applyWidgetNodeGeometry(el, cur, false);
                    }
                }
                if (fastApplied) {
                    state.lastLayoutSig = computeLayoutSig(state.profile);
                    syncHistoryBaseline(state.profile, false);
                    return;
                }
            }

            const sig = computeLayoutSig(normalized);
            if (sig !== state.lastLayoutSig) {
                state.lastLayoutSig = sig;
                state.profile = normalized;
                syncHistoryBaseline(state.profile, false);
                updateStageSize();
                renderWidgets();
                try { localStorage.setItem(getCacheKey(), JSON.stringify(normalized)); } catch { }
            }
        }

        function bindCustomEventOnSource(es, eventName) {
            if (!es) return;
            es.addEventListener(eventName, (ev) => {
                let parsed = null;
                try { parsed = JSON.parse(ev.data); } catch { parsed = ev.data; }
                const handlers = customSseListeners.get(eventName);
                if (!handlers) return;
                handlers.forEach(fn => {
                    try { fn(parsed); } catch { }
                });
            });
        }

        function onSseEvent(eventName, handler) {
            if (!eventName || typeof handler !== "function") return;
            const isNewEvent = !customSseListeners.has(eventName);
            if (isNewEvent) customSseListeners.set(eventName, []);
            customSseListeners.get(eventName).push(handler);
            if (isNewEvent && activeEventSource) {
                bindCustomEventOnSource(activeEventSource, eventName);
            }
        }

        function connectProfileStream() {
            if (!profileId || typeof EventSource === "undefined") return;
            try {
                const es = new EventSource(`${baseUrl}/profiles/stream?id=${encodeURIComponent(profileId)}`);
                activeEventSource = es;

                es.addEventListener("open", () => {
                    state.sseConnected = true;
                });

                es.addEventListener("profile", (ev) => {
                    try {
                        const msg = JSON.parse(ev.data);
                        if (!msg) return;
                        if (msg.senderId && msg.senderId === clientId) return;
                        if (state.isManipulating) return;
                        if (msg.state) applyBridgeState(msg.state);
                        if (msg.profile) {
                            applyIncomingProfile(msg.profile, msg.type === "live");
                        }
                    } catch { }
                });

                es.addEventListener("state", (ev) => {
                    try {
                        if (state.isManipulating) return;
                        const msg = JSON.parse(ev.data);
                        if (msg && msg.state) applyBridgeState(msg.state);
                    } catch { }
                });

                es.addEventListener("error", () => {
                    state.sseConnected = false;
                });

                for (const eventName of customSseListeners.keys()) {
                    bindCustomEventOnSource(es, eventName);
                }
            } catch { }
        }

        async function pollProfile() {
            if (!profileId || state.isManipulating) return;
            const versionAtStart = state.mutationVersion;
            try {
                const res = await fetch(`${baseUrl}/profiles/get?id=${encodeURIComponent(profileId)}`, { cache: "no-store" });
                if (!res.ok) return;
                const data = await res.json();

                if (state.isManipulating) return;
                if (data.state) applyBridgeState(data.state);

                if (state.mutationVersion !== versionAtStart || Date.now() < state.ignoreSyncUntil) {
                    return;
                }

                if (data.profile) {
                    applyIncomingProfile(data.profile, false);
                }
            } catch { }
        }

        function loadFromCache() {
            try {
                if (profileId) localStorage.setItem("wolfy_last_loaded_profile_id", profileId);
                applyTheme(
                    localStorage.getItem("wolfy_fm_skin") || "default",
                    localStorage.getItem("wolfy_fm_window_style") || "win98"
                );
                applyVisualPreferencesToDoc(
                    localStorage.getItem("wolfy_ui_font_scale") || 100,
                    localStorage.getItem("wolfy_border_trans") || 0
                );
                const cached = localStorage.getItem(getCacheKey());
                if (cached) {
                    const parsed = JSON.parse(cached);
                    if (parsed && parsed.width && parsed.height) {
                        state.profile = normalizeProfileData(parsed);
                    }
                }
            } catch { }
            syncHistoryBaseline(state.profile, true);
        }

        return {
            computeLayoutSig,
            normalizeProfileData,
            cancelPendingLiveSync,
            flushLiveWidgetGeometry,
            pushLiveWidgetGeometry,
            saveProfileToBridge,
            sendBridgeGet,
            applyBridgeState,
            applyIncomingProfile,
            connectProfileStream,
            pollProfile,
            loadFromCache,
            onSseEvent,
            undo,
            redo,
            getHistoryState
        };
    }

    RT.sync = { create };
})();