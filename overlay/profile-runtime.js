(function () {
    const BASE_URL = "http://localhost:5123";
    const PROFILE_ID = window.WOLFY_PROFILE_ID || new URLSearchParams(location.search).get("id") || "";
    const IS_EDIT_URL = new URLSearchParams(location.search).get("edit") === "1";
    const CLIENT_ID = `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

    const RT = window.WolfyRuntime;
    const WidgetRegistry = RT.widgets;
    const DockHost = RT.dock;
    const WIDGET_META = WidgetRegistry.map;
    const MODE_BASES = WidgetRegistry.modeBases;

    const dom = {
        stage: document.getElementById("profile-stage"),
        boundsLabel: document.getElementById("profile-bounds-label"),
        widgetsLayer: document.getElementById("profile-widgets-layer"),
        ctxMenu: document.getElementById("profile-context-menu"),
        resModal: document.getElementById("profile-res-modal"),
        dragOverlay: null,
        sideDock: null,
        layersDock: null,
        layersList: null,
        layersCount: null,
        expositorsDock: null,
        pluginsDock: null
    };

    const dragOverlay = document.createElement("div");
    dragOverlay.className = "profile-drag-overlay";
    document.body.appendChild(dragOverlay);
    dom.dragOverlay = dragOverlay;

    const dockRefs = DockHost.init(dom.stage, IS_EDIT_URL);
    dom.sideDock = dockRefs.sideDock;
    dom.layersDock = dockRefs.layersDock;
    dom.layersList = dockRefs.layersList;
    dom.layersCount = dockRefs.layersCount;
    dom.expositorsDock = dockRefs.expositorsDock;
    dom.pluginsDock = dockRefs.pluginsDock;

    window.addEventListener("dragover", (e) => {
        if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) {
            e.preventDefault();
        }
    });
    window.addEventListener("drop", (e) => {
        if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) {
            e.preventDefault();
        }
    });

    const state = {
        profile: {
            id: PROFILE_ID,
            name: window.WOLFY_PROFILE_NAME || "perfil",
            width: 1920,
            height: 1080,
            chromeSize: 0,
            pluginData: null,
            widgets: []
        },
        bridgeState: {
            skin: "default",
            windowStyle: "win98",
            uiFontScale: 100,
            windowBorderTransparency: 0,
            priority: "spotify",
            frameWidth: 1280,
            frameHeight: 720,
            frameTitle: "Wolfy Game.exe",
            frameStandby: true,
            frameBgMode: "standby",
            frameChromaColor: "#00b140",
            chatWidth: 360,
            chatHeight: 440,
            chatShowMenuBar: true,
            chatShowToolBar: true,
            chatShowContactBar: true,
            chatShowNoticeBanner: true,
            chatShowCompose: true,
            chatShowAvatar: true,
            chatAvatarMode: "default"
        },
        widgetModes: new Map(),
        playerAppliedPriority: new Map(),
        playerSpotifyHeights: new Map(),
        expositorVisState: new Map(),
        expositorAnimTimers: new Map(),
        expositorStatusMsgs: new Map(),
        lastExpDockSig: "",
        menuClickPos: { x: 40, y: 40 },
        isManipulating: false,
        isMouseInside: IS_EDIT_URL,
        ignoreSyncUntil: 0,
        ignoreFrameSyncUntil: 0,
        mutationVersion: 0,
        lastLayoutSig: "",
        draggedLayerUid: null,
        screenToCssScale: 1,
        activeDrag: null,
        liveSyncTimer: 0,
        liveSyncLastSent: 0,
        liveSyncPending: null,
        sseConnected: false
    };

    const customWidgetMessageHandlers = new Map();
    const historyUi = {
        syncButtons: null,
        toastEl: null,
        toastTimer: 0
    };

    function onWidgetMessage(type, handler) {
        if (!type || typeof handler !== "function") return;
        if (!customWidgetMessageHandlers.has(type)) customWidgetMessageHandlers.set(type, []);
        customWidgetMessageHandlers.get(type).push(handler);
    }

    function getWidgetByUid(uid) {
        return state.profile.widgets.find(w => w.uid === uid) || null;
    }

    /* ================= CABLEADO DE MÓDULOS ================= */
    let sync = null;
    let expositor = null;
    let layers = null;
    let menus = null;
    let dragResize = null;

    function saveProfileToBridge(opts) { return sync.saveProfileToBridge(opts); }
    function sendBridgeGet(ep) { return sync.sendBridgeGet(ep); }
    function bringToFront(uid, persist) { return layers.bringToFront(uid, persist); }
    function sendToBack(uid, persist) { return layers.sendToBack(uid, persist); }
    function togglePin(uid) { return layers.togglePin(uid); }
    function pulseWidgetHighlight(uid) { return layers.pulseWidgetHighlight(uid); }
    function renderLayersPanel() { return layers.renderLayersPanel(); }
    function normalizeLayers() { return layers.normalizeLayers(); }
    function closeContextMenu() { return menus.closeContextMenu(); }
    function closeResolutionModal() { return menus.closeResolutionModal(); }
    function openCanvasContextMenu(x, y) { return menus.openCanvasContextMenu(x, y); }
    function openWidgetContextMenu(x, y, uid) { return menus.openWidgetContextMenu(x, y, uid); }
    function isExpositorEmpty(item) { return expositor.isExpositorEmpty(item); }
    function syncExpositorVisibility(el, item, anim) { return expositor.syncExpositorVisibility(el, item, anim); }
    function toggleExpositorVisibility(uid) { return expositor.toggleExpositorVisibility(uid); }
    function pushExpositorDataToIframe(el, item) { return expositor.pushExpositorDataToIframe(el, item); }
    function getExpositorGenericName(item) { return expositor.getExpositorGenericName(item); }
    function resolveExpositorLayerLabel(item) { return expositor.resolveExpositorLayerLabel(item); }
    function setExpositorLoaderStatus(uid, txt, kind) { return expositor.setExpositorLoaderStatus(uid, txt, kind); }
    function applyExpositorSizing(uid, opts) { return expositor.applyExpositorSizing(uid, opts); }
    function pasteClipboardToExpositor(uid) { return expositor.pasteClipboardToExpositor(uid); }
    function clearExpositorImage(uid) { return expositor.clearExpositorImage(uid); }
    function renderExpositorsDock(force) { return expositor.renderExpositorsDock(force); }
    function ensureExpositorIndices() { return expositor.ensureExpositorIndices(); }
    function getNextExpositorIndex() { return expositor.getNextExpositorIndex(); }
    function cleanupExpositorState(uid) { return expositor.cleanupExpositorState(uid); }

    sync = RT.sync.create({
        baseUrl: BASE_URL,
        profileId: PROFILE_ID,
        clientId: CLIENT_ID,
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
        normalizeExpositorTitleMode: RT.expositor.normalizeTitleMode,
        normalizeExpositorBgMode: RT.expositor.normalizeBgMode,
        normalizeExpositorBgColor: RT.expositor.normalizeBgColor,
        onHistoryChange: (info) => {
            if (typeof historyUi.syncButtons === "function") historyUi.syncButtons(info);
        },
        onHistoryRestore: () => {
            DockHost.refreshPanels(getRuntimeApi());
        }
    });

    expositor = RT.expositor.create({
        baseUrl: BASE_URL,
        isEdit: IS_EDIT_URL,
        state,
        dom,
        getWidgetByUid,
        sendToWidgetIframe,
        applyWidgetNodeGeometry,
        getExpositorChromeOffsets,
        getMinConstraintsFor,
        bringToFront,
        pulseWidgetHighlight,
        renderLayersPanel,
        openWidgetContextMenu,
        saveProfileToBridge,
        getRuntimeApi
    });

    layers = RT.layers.create({
        isEdit: IS_EDIT_URL,
        state,
        dom,
        getWidgetByUid,
        removeWidget,
        resolveExpositorLayerLabel,
        toggleExpositorVisibility,
        renderExpositorsDock,
        openWidgetContextMenu,
        saveProfileToBridge
    });

    menus = RT.menus.create({
        state,
        dom,
        getWidgetByUid,
        addWidgetAt,
        removeWidget,
        updateHoverVisual,
        updateStageSize,
        clampAllWidgetsToStage,
        renderWidgets,
        getEffectiveChromeSize,
        getEffectiveFontScale,
        getEffectiveBorderTransparency,
        formatChromeLabel,
        syncChromeToAllWidgets,
        linkAllWidgetsChromeToGlobal,
        linkAllWidgetsPrefsToGlobal,
        getFrameChromeOffsets,
        applyFrameResolutionToWidget,
        applyWidgetNodeGeometry,
        sendToWidgetIframe,
        enforceChatMinSizes,
        resetWidgetToDefaultSize,
        inferWidgetMode,
        transitionWidgetMode,
        computePlayerPriorityDeltaH,
        bringToFront,
        sendToBack,
        togglePin,
        renderLayersPanel,
        isExpositorEmpty,
        toggleExpositorVisibility,
        pasteClipboardToExpositor,
        clearExpositorImage,
        pushExpositorDataToIframe,
        getExpositorGenericName,
        applyExpositorSizing,
        normalizeExpositorBgMode: RT.expositor.normalizeBgMode,
        normalizeExpositorBgColor: RT.expositor.normalizeBgColor,
        normalizeExpositorTitleMode: RT.expositor.normalizeTitleMode,
        saveProfileToBridge,
        sendBridgeGet,
        getRuntimeApi
    });

    dragResize = RT.dragResize.create({
        state,
        dom,
        sync,
        getWidgetByUid,
        closeContextMenu,
        bringToFront,
        updateHoverVisual,
        applyWidgetNodeGeometry,
        sendToWidgetIframe,
        getFrameChromeOffsets,
        getMinConstraintsFor,
        inferWidgetMode,
        renderLayersPanel
    });

    /* ================= HISTORIAL (CTRL+Z / CTRL+Y) ================= */
    function isEditableTarget(target) {
        if (!target || !(target instanceof Element)) return false;
        const tag = (target.tagName || "").toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select") return true;
        return Boolean(target.isContentEditable);
    }

    function showHistoryToast(text) {
        if (!IS_EDIT_URL) return;
        if (!historyUi.toastEl) {
            const el = document.createElement("div");
            el.id = "profile-history-toast";
            el.className = "win98-window";
            el.style.cssText = [
                "position:fixed",
                "left:50%",
                "bottom:18px",
                "transform:translateX(-50%)",
                "padding:5px 12px",
                "font-size:12px",
                "font-weight:bold",
                "z-index:99999",
                "pointer-events:none",
                "opacity:0",
                "transition:opacity 0.16s ease"
            ].join(";");
            document.body.appendChild(el);
            historyUi.toastEl = el;
        }
        historyUi.toastEl.textContent = text;
        historyUi.toastEl.style.opacity = "1";
        clearTimeout(historyUi.toastTimer);
        historyUi.toastTimer = setTimeout(() => {
            if (historyUi.toastEl) historyUi.toastEl.style.opacity = "0";
        }, 1400);
    }

    async function performUndo() {
        if (!IS_EDIT_URL || state.isManipulating || state.activeDrag) return;
        closeContextMenu();
        const ok = await sync.undo();
        if (ok) {
            const info = sync.getHistoryState();
            showHistoryToast(info.undoCount > 0 ? `↶ Deshecho (${info.undoCount} más)` : "↶ Deshecho");
        }
    }

    async function performRedo() {
        if (!IS_EDIT_URL || state.isManipulating || state.activeDrag) return;
        closeContextMenu();
        const ok = await sync.redo();
        if (ok) {
            const info = sync.getHistoryState();
            showHistoryToast(info.redoCount > 0 ? `↷ Rehecho (${info.redoCount} más)` : "↷ Rehecho");
        }
    }

    function initHistoryControls() {
        if (!IS_EDIT_URL || !dom.sideDock || document.getElementById("profile-dock-history-bar")) return;

        const bar = document.createElement("div");
        bar.id = "profile-dock-history-bar";
        bar.className = "win98-window";
        bar.style.cssText = "display:flex;gap:6px;padding:6px;align-items:center;";
        bar.innerHTML = `
            <button type="button" class="win98-btn" id="btn-dock-undo" style="flex:1;padding:3px 6px;" title="Deshacer (Ctrl + Z)" disabled>↶ Deshacer</button>
            <button type="button" class="win98-btn" id="btn-dock-redo" style="flex:1;padding:3px 6px;" title="Rehacer (Ctrl + Y)" disabled>↷ Rehacer</button>
        `;

        const fontBar = document.getElementById("profile-dock-font-bar");
        if (fontBar && fontBar.parentNode === dom.sideDock) {
            fontBar.insertAdjacentElement("afterend", bar);
        } else {
            dom.sideDock.prepend(bar);
        }

        const btnUndo = bar.querySelector("#btn-dock-undo");
        const btnRedo = bar.querySelector("#btn-dock-redo");

        btnUndo.addEventListener("click", () => { void performUndo(); });
        btnRedo.addEventListener("click", () => { void performRedo(); });

        historyUi.syncButtons = (info) => {
            if (!info) return;
            btnUndo.disabled = !info.canUndo;
            btnRedo.disabled = !info.canRedo;
            btnUndo.title = info.canUndo ? `Deshacer (Ctrl + Z) • ${info.undoCount} paso${info.undoCount === 1 ? "" : "s"}` : "Nada que deshacer";
            btnRedo.title = info.canRedo ? `Rehacer (Ctrl + Y) • ${info.redoCount} paso${info.redoCount === 1 ? "" : "s"}` : "Nada que rehacer";
        };

        historyUi.syncButtons(sync.getHistoryState());
    }

    /* ================= TEMA, MARCOS Y GEOMETRÍA ================= */
    function applyTheme(skin, osStyle) {
        if (skin) document.documentElement.setAttribute("data-skin", skin);
        if (osStyle) document.documentElement.setAttribute("data-os", osStyle);
        if (dom.widgetsLayer) {
            dom.widgetsLayer.querySelectorAll(".profile-widget").forEach(el => {
                sendToWidgetIframe(el, { type: "setTheme", skin, windowStyle: osStyle });
            });
        }
    }

    function getEffectiveChromeSize(item) {
        if (item && typeof item.chromeSize === "number") return item.chromeSize;
        return state.profile.chromeSize || 0;
    }

    function getEffectiveFontScale(item) {
        if (item && typeof item.fontScale === "number") return item.fontScale;
        return state.bridgeState.uiFontScale ?? 100;
    }

    function getEffectiveBorderTransparency(item) {
        if (item && typeof item.borderTransparency === "number") return item.borderTransparency;
        return state.bridgeState.windowBorderTransparency ?? 0;
    }

    function getExtraChromeHeight(item) {
        const delta = Math.max(0, getEffectiveChromeSize(item));
        return delta * 5;
    }

    function getFrameChromeOffsets(item) {
        const delta = getEffectiveChromeSize(item);
        const borderAdd = delta > 0 ? delta * 2 : 0;
        const titleAdd = delta * 3;
        return {
            chromeW: Math.max(8, 12 + borderAdd),
            chromeH: Math.max(40, 50 + titleAdd + borderAdd)
        };
    }

    function getExpositorChromeOffsets(item) {
        const delta = getEffectiveChromeSize(item);
        const borderAdd = delta > 0 ? delta * 2 : 0;
        const titleAdd = delta * 3;
        return {
            chromeW: Math.max(12, 16 + borderAdd),
            chromeH: Math.max(36, 42 + titleAdd + borderAdd)
        };
    }

    function formatChromeLabel(val, isInherited = false) {
        const num = val === 0 ? "Normal" : (val > 0 ? `+${val}` : String(val));
        return isInherited ? `${num} (Global)` : num;
    }

    function sendToWidgetIframe(el, payload) {
        const iframe = el?.querySelector(".profile-widget-iframe");
        if (!iframe || !iframe.contentWindow) return;
        try {
            iframe.contentWindow.postMessage({ source: "wolfy-profile", ...payload }, "*");
        } catch { }
    }

    function syncChromeToAllWidgets() {
        dom.widgetsLayer.querySelectorAll(".profile-widget").forEach(el => {
            const item = getWidgetByUid(el.dataset.uid);
            if (!item) return;
            applyWidgetNodeGeometry(el, item, true);
        });
        renderLayersPanel();
    }

    function linkAllWidgetsChromeToGlobal() {
        for (const w of state.profile.widgets) {
            w.chromeSize = null;
        }
        syncChromeToAllWidgets();
        void saveProfileToBridge();
    }

    function linkAllWidgetsPrefsToGlobal() {
        for (const w of state.profile.widgets) {
            w.fontScale = null;
            w.borderTransparency = null;
        }
        dom.widgetsLayer.querySelectorAll(".profile-widget").forEach(el => {
            const item = getWidgetByUid(el.dataset.uid);
            if (!item) return;
            sendToWidgetIframe(el, {
                type: "setPreferences",
                fontScale: getEffectiveFontScale(item),
                borderTransparency: getEffectiveBorderTransparency(item)
            });
        });
        void saveProfileToBridge();
    }

    function enforceChatMinSizes(persist = false) {
        let resized = false;
        dom.widgetsLayer.querySelectorAll(".profile-widget").forEach(el => {
            const item = getWidgetByUid(el.dataset.uid);
            if (!item || item.type !== "chat") return;
            const prevW = item.width;
            const prevH = item.height;
            applyWidgetNodeGeometry(el, item, false);
            if (item.width !== prevW || item.height !== prevH) resized = true;
        });
        if (resized) {
            renderLayersPanel();
            if (persist) void saveProfileToBridge();
        }
    }

    function inferWidgetMode(item) {
        const known = state.widgetModes.get(item.uid);
        if (known) return known;
        if (item.type === "player") {
            if (item.height <= 140) return "compact";
            if (item.height >= 245 && item.height >= item.width * 0.56) return "square";
            if (item.width < 430 && item.height >= 200) return "square";
            return "normal";
        }
        if (item.type === "counter") {
            if (item.height >= 220 && item.height > item.width * 1.06) return "vertical";
            if (item.height <= 150) return "compact";
            return "normal";
        }
        return "normal";
    }

    function getChatMinConstraints(item) {
        const bs = state.bridgeState;
        const extraChromeH = getExtraChromeHeight(item);

        let minW = bs.chatShowAvatar ? 264 : 215;
        if (bs.chatShowMenuBar) minW = Math.max(minW, bs.chatShowAvatar ? 320 : 295);
        if (bs.chatShowToolBar) minW = Math.max(minW, bs.chatShowAvatar ? 340 : 310);
        if (bs.chatShowCompose) minW = Math.max(minW, bs.chatShowAvatar ? 320 : 275);

        let minH = 56 + extraChromeH;
        if (bs.chatShowMenuBar) minH += 24;
        if (bs.chatShowToolBar) minH += 48;
        if (bs.chatShowContactBar) minH += 26;
        if (bs.chatShowNoticeBanner) minH += 34;
        if (bs.chatShowCompose) minH += 92;
        minH += bs.chatShowAvatar ? 140 : 120;

        return { minW, minH };
    }

    function getMinConstraintsFor(item, rawW = null, rawH = null) {
        const meta = WIDGET_META[item.type] || { minW: 160, minH: 120, defW: 360, defH: 240 };
        const mode = inferWidgetMode(item);
        const wProbe = rawW !== null ? rawW : item.width;
        const hProbe = rawH !== null ? rawH : item.height;
        const extraChromeH = getExtraChromeHeight(item);

        if (item.type === "player") {
            if (mode === "compact") {
                const minWCompact = hProbe >= 150 ? 250 : 290;
                return { minW: minWCompact, minH: 88 + extraChromeH };
            }
            const isYoutube = state.bridgeState.priority === "youtube";
            const allowShort = isYoutube && item.autoPriorityHeight !== false;
            if (mode === "square" || (hProbe >= 245 && hProbe >= wProbe * 0.56)) {
                return { minW: 260, minH: (allowShort ? 210 : 285) + extraChromeH };
            }
            return { minW: 452, minH: 204 + extraChromeH };
        }

        if (item.type === "counter") {
            const wantVertical = mode === "vertical" || (hProbe >= 220 && hProbe > wProbe * 1.06);
            if (wantVertical) {
                return mode === "compact"
                    ? { minW: 140, minH: 220 + extraChromeH }
                    : { minW: 150, minH: 250 + extraChromeH };
            }
            if (mode === "compact") return { minW: 318, minH: 118 + extraChromeH };
            return { minW: 318, minH: 204 + extraChromeH };
        }

        if (item.type === "chat") return getChatMinConstraints(item);
        return { minW: meta.minW, minH: meta.minH + extraChromeH };
    }

    function getDefaultSizeForType(type) {
        const meta = WIDGET_META[type] || { minW: 160, minH: 120, defW: 360, defH: 240 };
        if (type === "frame") {
            const fw = state.bridgeState.frameWidth || 1280;
            const fh = state.bridgeState.frameHeight || 720;
            const { chromeW, chromeH } = getFrameChromeOffsets(null);
            const fit = Math.min(1, (state.profile.width - chromeW) / fw, (state.profile.height - chromeH) / fh);
            return {
                w: Math.round(fw * fit + chromeW),
                h: Math.round(fh * fit + chromeH)
            };
        }
        if (type === "chat") {
            const chatMins = getChatMinConstraints(null);
            return { w: Math.max(360, chatMins.minW), h: Math.max(440, chatMins.minH) };
        }
        return { w: meta.defW, h: meta.defH };
    }

    function applyFrameResolutionToWidget(item, nextW, nextH, prevW = null, prevH = null) {
        if (!item || item.type !== "frame") return false;

        const w = Math.max(160, Math.min(3840, Math.round(Number(nextW) || 1280)));
        const h = Math.max(120, Math.min(2160, Math.round(Number(nextH) || 720)));
        const oldW = Math.max(160, Math.round(Number(prevW || state.bridgeState.frameWidth || 1280)));
        const oldH = Math.max(120, Math.round(Number(prevH || state.bridgeState.frameHeight || 720)));

        const cx = item.x + item.width / 2;
        const cy = item.y + item.height / 2;

        const { chromeW, chromeH } = getFrameChromeOffsets(item);
        const { minW, minH } = getMinConstraintsFor(item);
        const curInnerW = Math.max(40, item.width - chromeW);
        const curInnerH = Math.max(40, item.height - chromeH);

        // Mantiene la escala relativa a la resolución anterior
        const prevScale = Math.sqrt((curInnerW * curInnerH) / (oldW * oldH));

        const minScale = Math.max(
            Math.max(1, minW - chromeW) / w,
            Math.max(1, minH - chromeH) / h
        );
        const maxScale = Math.max(
            minScale,
            Math.min(
                Math.max(1, state.profile.width - chromeW) / w,
                Math.max(1, state.profile.height - chromeH) / h
            )
        );
        const finalScale = Math.max(minScale, Math.min(maxScale, prevScale));

        item.freeResize = false;
        item.width = Math.max(minW, Math.min(state.profile.width, Math.round(w * finalScale + chromeW)));
        item.height = Math.max(minH, Math.min(state.profile.height, Math.round(h * finalScale + chromeH)));
        item.x = Math.max(0, Math.min(Math.max(0, state.profile.width - item.width), Math.round(cx - item.width / 2)));
        item.y = Math.max(0, Math.min(Math.max(0, state.profile.height - item.height), Math.round(cy - item.height / 2)));

        const el = dom.widgetsLayer.querySelector(`[data-uid="${item.uid}"]`);
        if (el) applyWidgetNodeGeometry(el, item, true);
        return true;
    }

    function syncFramesForResolution(nextW, nextH, prevW, prevH) {
        let changed = false;
        for (const item of state.profile.widgets) {
            if (item.type !== "frame" || item.freeResize) continue;
            if (applyFrameResolutionToWidget(item, nextW, nextH, prevW, prevH)) {
                changed = true;
            }
        }
        if (changed) {
            renderLayersPanel();
            if (IS_EDIT_URL) void saveProfileToBridge();
        }
    }

    async function resetWidgetToDefaultSize(uid) {
        const live = getWidgetByUid(uid);
        const el = dom.widgetsLayer.querySelector(`[data-uid="${uid}"]`);
        if (!live || !el) return;

        const cx = live.x + live.width / 2;
        const cy = live.y + live.height / 2;

        live.chromeSize = null;

        if (live.type === "frame") {
            const defW = 1280;
            const defH = 720;
            const { chromeW, chromeH } = getFrameChromeOffsets(live);
            const fit = Math.min(1, (state.profile.width - chromeW) / defW, (state.profile.height - chromeH) / defH);
            live.freeResize = false;
            live.width = Math.max(260, Math.min(state.profile.width, Math.round(defW * fit + chromeW)));
            live.height = Math.max(180, Math.min(state.profile.height, Math.round(defH * fit + chromeH)));
            live.x = Math.max(0, Math.min(Math.max(0, state.profile.width - live.width), Math.round(cx - live.width / 2)));
            live.y = Math.max(0, Math.min(Math.max(0, state.profile.height - live.height), Math.round(cy - live.height / 2)));
            state.bridgeState.frameWidth = defW;
            state.bridgeState.frameHeight = defH;
            applyWidgetNodeGeometry(el, live, true);
            renderLayersPanel();
            await saveProfileToBridge();
            await sendBridgeGet(`/frame?width=${defW}&height=${defH}`);
            return;
        }

        if (live.type === "expositor" && live.expositorAutoSize !== false && live.expositorImgW > 0 && live.expositorImgH > 0) {
            applyExpositorSizing(uid, { forceLimitClamp: true, persist: false });
            await saveProfileToBridge();
            return;
        }

        const def = getDefaultSizeForType(live.type);
        state.widgetModes.set(uid, "normal");
        state.playerSpotifyHeights.delete(uid);

        if (live.type === "player" || live.type === "counter") {
            sendToWidgetIframe(el, { type: "resetDefaultMode" });
        }

        live.width = Math.min(state.profile.width, def.w);
        live.height = Math.min(state.profile.height, def.h);
        live.x = Math.max(0, Math.min(Math.max(0, state.profile.width - live.width), Math.round(cx - live.width / 2)));
        live.y = Math.max(0, Math.min(Math.max(0, state.profile.height - live.height), Math.round(cy - live.height / 2)));

        applyWidgetNodeGeometry(el, live, true);
        renderLayersPanel();
        await saveProfileToBridge();
    }

    function updateHoverVisual() {
        const keepVisible = state.isMouseInside ||
            state.isManipulating ||
            dom.ctxMenu.classList.contains("open") ||
            dom.resModal.classList.contains("open");
        dom.stage.classList.toggle("is-hovering", keepVisible);
    }

    function updateStageSize() {
        const w = Math.max(320, state.profile.width || 1920);
        const h = Math.max(240, state.profile.height || 1080);
        dom.stage.style.width = `${w}px`;
        dom.stage.style.height = `${h}px`;
        dom.boundsLabel.textContent = `${state.profile.name} • ${w} × ${h} • Clic derecho en zona vacía para añadir paneles`;
        document.title = `Wolfy Perfil - ${state.profile.name}`;
    }

    function applyWidgetNodeGeometry(el, item, notifyIframe = true) {
        const { minW, minH } = getMinConstraintsFor(item);
        const w = Math.max(minW, Math.min(state.profile.width, Math.round(item.width)));
        const h = Math.max(minH, Math.min(state.profile.height, Math.round(item.height)));
        const x = Math.max(0, Math.min(Math.max(0, state.profile.width - w), Math.round(item.x)));
        const y = Math.max(0, Math.min(Math.max(0, state.profile.height - h), Math.round(item.y)));

        item.x = x;
        item.y = y;
        item.width = w;
        item.height = h;

        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
        el.style.width = `${w}px`;
        el.style.height = `${h}px`;
        el.style.zIndex = String(item.zIndex || 1);

        syncExpositorVisibility(el, item, false);

        if (notifyIframe) {
            sendToWidgetIframe(el, { type: "setChromeSize", size: getEffectiveChromeSize(item) });
            sendToWidgetIframe(el, {
                type: "setPreferences",
                fontScale: getEffectiveFontScale(item),
                borderTransparency: getEffectiveBorderTransparency(item)
            });
            if (item.type === "frame") {
                sendToWidgetIframe(el, { type: "freeResizeState", free: !!item.freeResize });
                sendToWidgetIframe(el, {
                    type: "setFrameBgMode",
                    mode: state.bridgeState.frameBgMode || "standby",
                    chromaColor: state.bridgeState.frameChromaColor || "#00b140"
                });
            } else if (item.type === "expositor") {
                pushExpositorDataToIframe(el, item);
            } else if (item.pluginData) {
                sendToWidgetIframe(el, { type: "setPluginData", data: item.pluginData });
            }
        }
    }

    function computePlayerPriorityDeltaH(item) {
        const coverW = Math.max(100, item.width - 32);
        return Math.round(coverW * 0.34);
    }

    function syncPlayersForPriority(nextPriority) {
        const clean = nextPriority === "youtube" ? "youtube" : "spotify";
        let changed = false;

        for (const item of state.profile.widgets) {
            if (item.type !== "player") continue;
            const mode = inferWidgetMode(item);
            const prevPrio = state.playerAppliedPriority.get(item.uid);

            if (!prevPrio) {
                state.playerAppliedPriority.set(item.uid, clean);
                continue;
            }
            if (prevPrio === clean) continue;

            state.playerAppliedPriority.set(item.uid, clean);
            if (mode !== "square" || item.autoPriorityHeight === false) continue;

            const el = dom.widgetsLayer.querySelector(`[data-uid="${item.uid}"]`);
            const deltaH = computePlayerPriorityDeltaH(item);

            if (clean === "youtube") {
                state.playerSpotifyHeights.set(item.uid, item.height);
                item.height = Math.max(210, item.height - deltaH);
            } else {
                const savedH = state.playerSpotifyHeights.get(item.uid);
                item.height = Math.min(state.profile.height, savedH ? savedH : item.height + deltaH);
            }

            if (el) applyWidgetNodeGeometry(el, item);
            changed = true;
        }

        if (changed) {
            renderLayersPanel();
            void saveProfileToBridge();
        }
    }

    function transitionWidgetMode(uid, el, item, nextMode) {
        const bases = MODE_BASES[item.type];
        if (!bases || !bases[nextMode]) return;

        const prevMode = inferWidgetMode(item);
        if (item.type === "counter" && prevMode === "vertical" && (nextMode === "compact" || nextMode === "normal")) {
            applyWidgetNodeGeometry(el, item);
            void saveProfileToBridge();
            return;
        }

        const prevBase = bases[prevMode] || bases.normal;
        const isShortSquare = item.type === "player" && nextMode === "square" &&
            state.bridgeState.priority === "youtube" && item.autoPriorityHeight !== false;
        const nextBase = isShortSquare ? { w: 280, h: 245 } : bases[nextMode];

        const wRatio = Math.max(1, item.width / prevBase.w);
        const hRatio = Math.max(1, item.height / prevBase.h);

        let nextW;
        let nextH;
        if ((prevMode === "normal" && nextMode === "compact") || (prevMode === "compact" && nextMode === "normal")) {
            nextW = Math.round(nextBase.w * wRatio);
            nextH = Math.round(nextBase.h * Math.min(hRatio, wRatio * 1.35));
        } else {
            const uniformScale = Math.max(1, (wRatio + hRatio) / 2);
            nextW = Math.round(nextBase.w * uniformScale);
            nextH = Math.round(nextBase.h * uniformScale);
        }

        state.widgetModes.set(uid, nextMode);
        if (item.type === "player") {
            state.playerAppliedPriority.set(uid, state.bridgeState.priority || "spotify");
            if (nextMode === "square" && isShortSquare) {
                state.playerSpotifyHeights.set(uid, Math.round(bases.square.h * Math.max(1, (wRatio + hRatio) / 2)));
            }
        }

        item.width = Math.min(state.profile.width, nextW);
        item.height = Math.min(state.profile.height, nextH);
        applyWidgetNodeGeometry(el, item);
        renderLayersPanel();
        void saveProfileToBridge();
    }

    function clampAllWidgetsToStage() {
        for (const item of state.profile.widgets) {
            const { minW, minH } = getMinConstraintsFor(item);
            item.width = Math.max(minW, Math.min(state.profile.width, Math.round(item.width)));
            item.height = Math.max(minH, Math.min(state.profile.height, Math.round(item.height)));
            item.x = Math.max(0, Math.min(Math.max(0, state.profile.width - item.width), Math.round(item.x)));
            item.y = Math.max(0, Math.min(Math.max(0, state.profile.height - item.height), Math.round(item.y)));
        }
    }

    /* ================= CICLO DE VIDA DE WIDGETS ================= */
    function buildWidgetElement(initialItem) {
        const uid = initialItem.uid;
        const meta = WIDGET_META[initialItem.type];

        const wrap = document.createElement("div");
        wrap.className = "profile-widget";
        wrap.dataset.uid = uid;

        if (!meta) {
            wrap.dataset.pendingWidget = "1";
            applyWidgetNodeGeometry(wrap, initialItem, false);
            return wrap;
        }

        const iframe = document.createElement("iframe");
        iframe.className = "profile-widget-iframe";
        iframe.allow = "autoplay";
        iframe.setAttribute("scrolling", "no");
        iframe.setAttribute("allowtransparency", "true");
        const sep = meta.src.includes("?") ? "&" : "?";
        iframe.src = `${meta.src}${sep}embed=1&uid=${encodeURIComponent(uid)}${IS_EDIT_URL ? "&edit=1" : ""}`;
        iframe.addEventListener("load", () => {
            const live = getWidgetByUid(uid);
            if (!live) return;
            sendToWidgetIframe(wrap, { type: "setChromeSize", size: getEffectiveChromeSize(live) });
            sendToWidgetIframe(wrap, { type: "setTheme", skin: state.bridgeState.skin, windowStyle: state.bridgeState.windowStyle });
            sendToWidgetIframe(wrap, {
                type: "setPreferences",
                fontScale: getEffectiveFontScale(live),
                borderTransparency: getEffectiveBorderTransparency(live)
            });
            if (live.type === "frame") {
                sendToWidgetIframe(wrap, { type: "freeResizeState", free: !!live.freeResize });
                sendToWidgetIframe(wrap, {
                    type: "setFrameBgMode",
                    mode: state.bridgeState.frameBgMode || "standby",
                    chromaColor: state.bridgeState.frameChromaColor || "#00b140"
                });
            } else if (live.type === "expositor") {
                pushExpositorDataToIframe(wrap, live);
            } else if (live.pluginData) {
                sendToWidgetIframe(wrap, { type: "setPluginData", data: live.pluginData });
            }
        });

        const resizeHandle = document.createElement("div");
        resizeHandle.className = "profile-resize-handle";
        resizeHandle.title = "Arrastra para cambiar el tamaño";
        dragResize.attachResizeHandle(resizeHandle, wrap, uid);

        const hiddenBadge = document.createElement("div");
        hiddenBadge.className = "profile-widget-hidden-badge";
        hiddenBadge.textContent = "Oculto en OBS";

        wrap.appendChild(iframe);
        wrap.appendChild(resizeHandle);
        wrap.appendChild(hiddenBadge);

        applyWidgetNodeGeometry(wrap, initialItem, true);
        return wrap;
    }

    function renderWidgets() {
        ensureExpositorIndices();

        const existingByUid = new Map();
        dom.widgetsLayer.querySelectorAll(".profile-widget").forEach((el) => {
            existingByUid.set(el.dataset.uid, el);
        });

        const activeUids = new Set();
        for (const item of state.profile.widgets) {
            activeUids.add(item.uid);
            if (item.type === "player" && !state.playerAppliedPriority.has(item.uid)) {
                state.playerAppliedPriority.set(item.uid, state.bridgeState.priority || "spotify");
            }
            let el = existingByUid.get(item.uid);
            if (!el) {
                el = buildWidgetElement(item);
                dom.widgetsLayer.appendChild(el);
            } else {
                applyWidgetNodeGeometry(el, item, true);
            }
        }

        for (const [uid, el] of existingByUid.entries()) {
            if (!activeUids.has(uid)) {
                cleanupExpositorState(uid);
                el.remove();
            }
        }

        normalizeLayers();
    }

    function addWidgetAt(type, posX, posY) {
        const def = getDefaultSizeForType(type);
        const meta = WidgetRegistry.get(type) || WIDGET_META.player;
        const minW = type === "chat" ? getChatMinConstraints(null).minW : meta.minW;
        const minH = type === "chat" ? getChatMinConstraints(null).minH : meta.minH;
        const w = Math.max(minW, Math.min(state.profile.width, def.w));
        const h = Math.max(minH, Math.min(state.profile.height, def.h));

        const x = Math.max(0, Math.min(Math.max(0, state.profile.width - w), Math.round(posX)));
        const y = Math.max(0, Math.min(Math.max(0, state.profile.height - h), Math.round(posY)));

        const item = {
            uid: `w_${Date.now()}_${Math.floor(Math.random() * 9000 + 1000)}`,
            type,
            x,
            y,
            width: w,
            height: h,
            zIndex: 999,
            chromeSize: null,
            fontScale: null,
            borderTransparency: null,
            freeResize: false,
            autoPriorityHeight: true,
            pinned: false,
            expositorTitle: "",
            expositorVersion: 0,
            expositorAutoSize: true,
            expositorLimitEnabled: true,
            expositorMaxW: 600,
            expositorMaxH: 500,
            expositorImgW: 0,
            expositorImgH: 0,
            expositorVisible: meta.defaultVisible !== false,
            expositorTitleMode: "file",
            expositorCustomTitle: "",
            expositorIndex: type === "expositor" ? getNextExpositorIndex() : 0,
            expositorBgMode: "theme",
            expositorBgColor: "#ffffff",
            pluginData: meta.createDefaultPluginData ? meta.createDefaultPluginData() : null
        };

        state.profile.widgets.push(item);
        renderWidgets();
        void saveProfileToBridge();
    }

    function removeWidget(uid) {
        const target = getWidgetByUid(uid);
        if (state.activeDrag && state.activeDrag.uid === uid) {
            dragResize.endActiveDrag(false);
        }
        if (target && target.type === "expositor") {
            void fetch(`${BASE_URL}/expositor/clear?uid=${encodeURIComponent(uid)}`, { method: "POST" }).catch(() => {});
        }
        cleanupExpositorState(uid);

        state.profile.widgets = state.profile.widgets.filter(w => w.uid !== uid);
        state.widgetModes.delete(uid);
        state.playerAppliedPriority.delete(uid);
        state.playerSpotifyHeights.delete(uid);
        renderWidgets();
        void saveProfileToBridge();
    }

    function onPluginsLoaded(list = [], opts = {}) {
        dom.widgetsLayer.querySelectorAll('.profile-widget[data-pending-widget="1"]').forEach(el => {
            const item = getWidgetByUid(el.dataset.uid);
            if (item && WIDGET_META[item.type]) {
                el.remove();
            }
        });

        if (opts.fromReload) {
            closeContextMenu();
            const rev = Date.now();
            const pluginsPayload = Array.isArray(opts.allPlugins) ? opts.allPlugins : list;

            dom.widgetsLayer.querySelectorAll(".profile-widget").forEach(el => {
                const item = getWidgetByUid(el.dataset.uid);
                if (!item) return;
                const meta = WIDGET_META[item.type];

                if (meta?.pluginId) {
                    const iframe = el.querySelector(".profile-widget-iframe");
                    if (iframe) {
                        const sep = meta.src.includes("?") ? "&" : "?";
                        iframe.src = `${meta.src}${sep}embed=1&uid=${encodeURIComponent(item.uid)}${IS_EDIT_URL ? "&edit=1" : ""}&rv=${rev}`;
                    }
                } else {
                    sendToWidgetIframe(el, {
                        type: "pluginsReloaded",
                        plugins: pluginsPayload,
                        skin: state.bridgeState.skin,
                        windowStyle: state.bridgeState.windowStyle
                    });
                }
            });
        }

        applyTheme(state.bridgeState.skin, state.bridgeState.windowStyle);
        renderWidgets();
        DockHost.refreshPanels(getRuntimeApi());
    }

    function getRuntimeApi() {
        return {
            baseUrl: BASE_URL,
            profileId: PROFILE_ID,
            isEdit: IS_EDIT_URL,
            state,
            dom,
            getWidgetByUid,
            addWidgetAt,
            removeWidget,
            toggleWidgetVisibility: toggleExpositorVisibility,
            bringToFront,
            pulseWidgetHighlight,
            sendToWidgetIframe,
            saveProfile: saveProfileToBridge,
            undo: performUndo,
            redo: performRedo,
            getHistoryState: sync.getHistoryState,
            onSseEvent: sync.onSseEvent,
            onWidgetMessage,
            onPluginsLoaded,
            renderLayersPanel,
            openWidgetContextMenu
        };
    }

    RT.api = getRuntimeApi();

    /* ================= MENSAJES DESDE LOS IFRAMES EMBEBIDOS ================= */
    window.addEventListener("message", (e) => {
        const msg = e.data;
        if (!msg || msg.source !== "wolfy-embed" || !msg.uid) return;

        if (msg.type === "historyUndo") {
            void performUndo();
            return;
        }
        if (msg.type === "historyRedo") {
            void performRedo();
            return;
        }

        const uid = msg.uid;
        const item = getWidgetByUid(uid);
        const el = dom.widgetsLayer.querySelector(`[data-uid="${uid}"]`);
        if (!item || !el) return;

        if (msg.type === "ready") {
            sendToWidgetIframe(el, { type: "setChromeSize", size: getEffectiveChromeSize(item) });
            sendToWidgetIframe(el, { type: "setTheme", skin: state.bridgeState.skin, windowStyle: state.bridgeState.windowStyle });
            sendToWidgetIframe(el, {
                type: "setPreferences",
                fontScale: getEffectiveFontScale(item),
                borderTransparency: getEffectiveBorderTransparency(item)
            });
            if (item.type === "frame") {
                sendToWidgetIframe(el, { type: "freeResizeState", free: !!item.freeResize });
                sendToWidgetIframe(el, {
                    type: "setFrameBgMode",
                    mode: state.bridgeState.frameBgMode || "standby",
                    chromaColor: state.bridgeState.frameChromaColor || "#00b140"
                });
            } else if (item.type === "expositor") {
                pushExpositorDataToIframe(el, item);
            } else if (item.pluginData) {
                sendToWidgetIframe(el, { type: "setPluginData", data: item.pluginData });
            }
        } else if (msg.type === "minimize") {
            closeContextMenu();
            toggleExpositorVisibility(uid);
        } else if (msg.type === "expositorMetrics") {
            const nw = Number(msg.naturalWidth || 0);
            const nh = Number(msg.naturalHeight || 0);
            if (nw > 0 && nh > 0) {
                item.expositorImgW = nw;
                item.expositorImgH = nh;
            }
        } else if (msg.type === "expositorUpdated") {
            item.expositorTitle = msg.title || "";
            item.expositorVersion = Number(msg.version || 0);
            item.expositorVisible = true;
            if (Number(msg.naturalWidth) > 0 && Number(msg.naturalHeight) > 0) {
                item.expositorImgW = Number(msg.naturalWidth);
                item.expositorImgH = Number(msg.naturalHeight);
            }
            setExpositorLoaderStatus(uid, `Cargado: ${item.expositorTitle || "imagen"}`, "ok");
            pushExpositorDataToIframe(el, item);
            if (item.expositorAutoSize !== false) {
                applyExpositorSizing(uid, { forceLimitClamp: true, persist: true });
            } else {
                syncExpositorVisibility(el, item, false);
                renderLayersPanel();
                void saveProfileToBridge();
            }
        } else if (msg.type === "close") {
            closeContextMenu();
            removeWidget(uid);
        } else if (msg.type === "focus") {
            bringToFront(uid, false);
        } else if (msg.type === "dragstart") {
            dragResize.startDraggingWidget(uid, el, msg.screenX || 0, msg.screenY || 0);
        } else if (msg.type === "dragmove") {
            if (state.activeDrag && state.activeDrag.uid === uid && state.activeDrag.mode === "hold") {
                dragResize.updateActiveDragPosition(msg.screenX || 0, msg.screenY || 0);
            }
        } else if (msg.type === "dragend") {
            if (state.activeDrag && state.activeDrag.uid === uid && state.activeDrag.mode === "hold") {
                dragResize.handleHoldDragEnd(msg.screenX || 0, msg.screenY || 0);
            }
        } else if (msg.type === "contextmenu") {
            const rect = el.getBoundingClientRect();
            openWidgetContextMenu(rect.left + (msg.clientX || 0), rect.top + (msg.clientY || 0), uid);
        } else if (msg.type === "layoutModeSync") {
            if (msg.mode) state.widgetModes.set(uid, msg.mode);
        } else if (msg.type === "priorityChanged") {
            if (msg.priority) {
                state.bridgeState.priority = msg.priority;
                syncPlayersForPriority(msg.priority);
            }
        } else if (msg.type === "playerSquareToggled") {
            transitionWidgetMode(uid, el, item, msg.square ? "square" : "normal");
        } else if (msg.type === "compactChanged") {
            transitionWidgetMode(uid, el, item, msg.compact ? "compact" : "normal");
        } else if (msg.type === "updatePluginData" && msg.data && typeof msg.data === "object") {
            item.pluginData = { ...(item.pluginData || {}), ...msg.data };
            renderLayersPanel();
            void saveProfileToBridge();
        }

        const customList = customWidgetMessageHandlers.get(msg.type);
        if (customList) {
            customList.forEach(fn => {
                try { fn({ uid, item, el, msg, api: getRuntimeApi() }); } catch { }
            });
        }
    });

    /* ================= EVENTOS DEL LIENZO ================= */
    dom.stage.addEventListener("mouseenter", () => {
        state.isMouseInside = true;
        updateHoverVisual();
    });

    dom.stage.addEventListener("mouseleave", () => {
        state.isMouseInside = false;
        updateHoverVisual();
    });

    dom.stage.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        const widgetEl = e.target.closest(".profile-widget");
        if (widgetEl) {
            openWidgetContextMenu(e.clientX, e.clientY, widgetEl.dataset.uid);
            return;
        }

        const stageRect = dom.stage.getBoundingClientRect();
        state.menuClickPos = {
            x: Math.max(0, e.clientX - stageRect.left),
            y: Math.max(0, e.clientY - stageRect.top)
        };
        openCanvasContextMenu(e.clientX, e.clientY);
    });

    document.addEventListener("click", (e) => {
        if (!dom.ctxMenu.contains(e.target)) closeContextMenu();
    });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            if (state.activeDrag) dragResize.endActiveDrag(false);
            closeContextMenu();
            closeResolutionModal();
            return;
        }

        if (!IS_EDIT_URL) return;
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        if (isEditableTarget(e.target) || isEditableTarget(document.activeElement)) return;
        const ctrlModal = document.getElementById("profile-control-modal");
        if (ctrlModal?.classList.contains("is-open")) return;
        if (dom.resModal?.classList.contains("open")) return;

        const key = (e.key || "").toLowerCase();
        if (key === "z" && !e.shiftKey) {
            e.preventDefault();
            void performUndo();
        } else if ((key === "z" && e.shiftKey) || (key === "y" && !e.shiftKey)) {
            e.preventDefault();
            void performRedo();
        }
    });

    function initEmbeddedControlPanel() {
        if (!IS_EDIT_URL || document.getElementById("profile-control-modal")) return;

        const triggerBtn = document.createElement("button");
        triggerBtn.type = "button";
        triggerBtn.id = "profile-ctrl-trigger";
        triggerBtn.className = "win98-btn profile-ctrl-trigger";
        triggerBtn.title = "Abrir menú de pausa / Panel de Control (Esc)";
        triggerBtn.textContent = "⚙ Panel de Control (Esc)";

        const backdropEl = document.createElement("div");
        backdropEl.id = "profile-ctrl-backdrop";
        backdropEl.className = "profile-ctrl-backdrop";

        const modalEl = document.createElement("aside");
        modalEl.id = "profile-control-modal";
        modalEl.className = "win98-window profile-control-modal";
        modalEl.innerHTML = `
            <div class="title-bar" id="profile-ctrl-titlebar">
                <div class="title-bar-left">
                    <span class="title-bar-text">Wolfy Control Panel — Menú de Pausa</span>
                </div>
                <div class="profile-control-dock-actions">
                    <button type="button" class="win98-btn" id="btn-ctrl-modal-center" title="Volver a centrar en pantalla">Centrar</button>
                    <button type="button" class="win98-btn" id="btn-ctrl-modal-close" title="Cerrar (Esc)">×</button>
                </div>
            </div>
            <div class="profile-control-dock-body">
                <iframe class="profile-control-dock-iframe" src="../index.html?embed=1" allow="autoplay" title="Wolfy Control Panel"></iframe>
            </div>
        `;

        document.body.appendChild(triggerBtn);
        document.body.appendChild(backdropEl);
        document.body.appendChild(modalEl);

        const titleBarEl = modalEl.querySelector("#profile-ctrl-titlebar");
        const btnCenter = modalEl.querySelector("#btn-ctrl-modal-center");
        const btnClose = modalEl.querySelector("#btn-ctrl-modal-close");

        let isOpen = false;
        let hasCustomPos = false;
        let curX = 0;
        let curY = 0;
        let dragState = null;
        let dragRaf = 0;
        let pendingPos = null;

        function clampModalPosition(left, top) {
            const w = modalEl.offsetWidth || Math.min(650, window.innerWidth - 24);
            const h = modalEl.offsetHeight || Math.min(Math.round(window.innerHeight * 0.82), window.innerHeight - 24);
            const maxL = Math.max(8, window.innerWidth - w - 8);
            const maxT = Math.max(8, window.innerHeight - h - 8);
            return {
                left: Math.max(8, Math.min(maxL, Math.round(left))),
                top: Math.max(8, Math.min(maxT, Math.round(top)))
            };
        }

        function applyModalTransform(x, y) {
            curX = x;
            curY = y;
            modalEl.style.transform = `translate3d(${curX}px, ${curY}px, 0)`;
        }

        function centerModal() {
            const w = modalEl.offsetWidth || Math.min(650, window.innerWidth - 24);
            const h = modalEl.offsetHeight || Math.min(Math.round(window.innerHeight * 0.82), window.innerHeight - 24);
            const pos = clampModalPosition((window.innerWidth - w) / 2, (window.innerHeight - h) / 2);
            applyModalTransform(pos.left, pos.top);
            hasCustomPos = false;
        }

        function setOpen(nextOpen) {
            isOpen = Boolean(nextOpen);
            backdropEl.classList.toggle("is-open", isOpen);
            modalEl.classList.toggle("is-open", isOpen);
            if (isOpen) {
                closeContextMenu();
                if (!hasCustomPos) {
                    requestAnimationFrame(centerModal);
                } else {
                    const clamped = clampModalPosition(curX, curY);
                    applyModalTransform(clamped.left, clamped.top);
                }
            }
        }

        triggerBtn.addEventListener("click", () => setOpen(!isOpen));
        btnClose?.addEventListener("click", (e) => {
            e.stopPropagation();
            setOpen(false);
        });
        btnCenter?.addEventListener("click", (e) => {
            e.stopPropagation();
            centerModal();
        });
        backdropEl.addEventListener("click", () => setOpen(false));

        // Arrastre fluido por GPU (translate3d + requestAnimationFrame)
        titleBarEl?.addEventListener("mousedown", (e) => {
            if (e.button !== 0 || e.target.closest("button")) return;
            e.preventDefault();
            dragState = {
                offsetX: e.clientX - curX,
                offsetY: e.clientY - curY
            };
            modalEl.classList.add("is-dragging");
        });

        window.addEventListener("mousemove", (e) => {
            if (!dragState) return;
            pendingPos = clampModalPosition(e.clientX - dragState.offsetX, e.clientY - dragState.offsetY);
            hasCustomPos = true;
            if (!dragRaf) {
                dragRaf = requestAnimationFrame(() => {
                    dragRaf = 0;
                    if (pendingPos) {
                        applyModalTransform(pendingPos.left, pendingPos.top);
                        pendingPos = null;
                    }
                });
            }
        });

        window.addEventListener("mouseup", () => {
            if (!dragState) return;
            dragState = null;
            if (dragRaf) {
                cancelAnimationFrame(dragRaf);
                dragRaf = 0;
            }
            if (pendingPos) {
                applyModalTransform(pendingPos.left, pendingPos.top);
                pendingPos = null;
            }
            modalEl.classList.remove("is-dragging");
        });

        // Tecla Esc para abrir/cerrar el menú de pausa
        window.addEventListener("keydown", (e) => {
            if (e.key !== "Escape") return;
            const tag = (document.activeElement?.tagName || "").toLowerCase();
            if (!isOpen && (tag === "input" || tag === "textarea" || tag === "select")) return;
            if (!isOpen && dom.ctxMenu?.classList.contains("open")) return;
            e.preventDefault();
            setOpen(!isOpen);
        });

        window.addEventListener("resize", () => {
            if (!isOpen) return;
            if (!hasCustomPos) {
                centerModal();
            } else {
                const clamped = clampModalPosition(curX, curY);
                applyModalTransform(clamped.left, clamped.top);
            }
        });
    }

    function initDockFontSlider() {
        if (!IS_EDIT_URL || !dom.sideDock || document.getElementById("profile-dock-font-bar")) return;

        const DOCK_FONT_KEY = "wolfy_dock_font_scale";

        const bar = document.createElement("div");
        bar.id = "profile-dock-font-bar";
        bar.className = "win98-window profile-dock-font-bar";
        bar.innerHTML = `
            <div class="profile-dock-font-head">
                <span>Fuente paneles: <strong id="dock-font-val">100% (Global)</strong></span>
                <button type="button" class="win98-btn" id="btn-dock-font-global" title="Usar tamaño de fuente global">Global</button>
            </div>
            <input type="range" id="input-dock-font-scale" min="75" max="150" step="5" value="100" />
        `;

        dom.sideDock.prepend(bar);
        dom.sideDock.setAttribute("data-wolfy-dock", "1");

        const rangeEl = bar.querySelector("#input-dock-font-scale");
        const valEl = bar.querySelector("#dock-font-val");
        const btnGlobal = bar.querySelector("#btn-dock-font-global");

        function getSavedDockFont() {
            try {
                const raw = localStorage.getItem(DOCK_FONT_KEY);
                if (!raw) return null;
                const n = parseInt(raw, 10);
                return Number.isFinite(n) ? Math.max(75, Math.min(150, n)) : null;
            } catch {
                return null;
            }
        }

        function applyDockFont(customScale) {
            const globalFs = state.bridgeState.uiFontScale ?? 100;
            if (typeof customScale === "number") {
                const clamped = Math.max(75, Math.min(150, Math.round(customScale)));
                dom.sideDock.style.setProperty("--wolfy-dock-font-scale", String(clamped / 100));
                dom.sideDock.style.setProperty("--wolfy-font-scale", String(clamped / 100));
                dom.sideDock.setAttribute("data-dock-font-custom", "1");
                rangeEl.value = String(clamped);
                valEl.textContent = `${clamped}%`;
                btnGlobal.disabled = false;
            } else {
                dom.sideDock.style.removeProperty("--wolfy-dock-font-scale");
                dom.sideDock.style.removeProperty("--wolfy-font-scale");
                dom.sideDock.removeAttribute("data-dock-font-custom");
                rangeEl.value = String(globalFs);
                valEl.textContent = `${globalFs}% (Global)`;
                btnGlobal.disabled = true;
            }
        }

        rangeEl.addEventListener("input", () => {
            const v = Number(rangeEl.value);
            try { localStorage.setItem(DOCK_FONT_KEY, String(v)); } catch { }
            applyDockFont(v);
        });

        btnGlobal.addEventListener("click", () => {
            try { localStorage.removeItem(DOCK_FONT_KEY); } catch { }
            applyDockFont(null);
        });

        // Recibir cambios en vivo desde el menú de pausa (Panel de Control embebido)
        window.addEventListener("message", (e) => {
            const msg = e.data;
            if (!msg || msg.source !== "wolfy-panel" || msg.type !== "preferencesPreview") return;
            sync.applyBridgeState({
                uiFontScale: msg.fontScale,
                windowBorderTransparency: msg.borderTransparency
            });
            if (getSavedDockFont() === null) {
                applyDockFont(null);
            }
        });

        applyDockFont(getSavedDockFont());
    }

    function initDockResizer() {
        if (!IS_EDIT_URL || !dom.sideDock || dom.sideDock.parentElement?.classList.contains("profile-side-dock-shell")) return;

        const DOCK_SIZE_KEY = "wolfy_dock_layout_size";
        const MIN_W = 240;
        const MAX_W = 900;
        const MIN_H = 260;
        const MAX_H = 2400;
        const MIN_LAYERS_H = 120;
        const MAX_LAYERS_H = 900;

        const shell = document.createElement("div");
        shell.id = "profile-side-dock-shell";
        shell.className = "profile-side-dock-shell";

        dom.sideDock.parentNode.insertBefore(shell, dom.sideDock);
        shell.appendChild(dom.sideDock);

        const handleR = document.createElement("div");
        handleR.className = "profile-dock-resize-handle profile-dock-resize-r";
        handleR.title = "Arrastra a la derecha/izquierda para cambiar el ancho • Doble clic para restaurar";

        const handleB = document.createElement("div");
        handleB.className = "profile-dock-resize-handle profile-dock-resize-b";
        handleB.title = "Arrastra hacia abajo/arriba para dar más alto • Doble clic para restaurar";

        const handleRB = document.createElement("div");
        handleRB.className = "profile-dock-resize-handle profile-dock-resize-rb";
        handleRB.title = "Arrastra para ajustar ancho y alto • Doble clic para restaurar";

        shell.appendChild(handleR);
        shell.appendChild(handleB);
        shell.appendChild(handleRB);

        let layersHandleB = null;
        if (dom.layersDock) {
            layersHandleB = document.createElement("div");
            layersHandleB.className = "profile-layers-resize-b";
            layersHandleB.title = "Arrastra hacia abajo para ampliar la lista de Capas • Doble clic para restaurar";
            dom.layersDock.appendChild(layersHandleB);
        }

        const saved = { w: null, h: null, layersH: null };
        try {
            const raw = localStorage.getItem(DOCK_SIZE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === "object") {
                    if (typeof parsed.w === "number" && Number.isFinite(parsed.w)) {
                        saved.w = Math.max(MIN_W, Math.min(MAX_W, Math.round(parsed.w)));
                    }
                    if (typeof parsed.h === "number" && Number.isFinite(parsed.h)) {
                        saved.h = Math.max(MIN_H, Math.min(MAX_H, Math.round(parsed.h)));
                    }
                    if (typeof parsed.layersH === "number" && Number.isFinite(parsed.layersH)) {
                        saved.layersH = Math.max(MIN_LAYERS_H, Math.min(MAX_LAYERS_H, Math.round(parsed.layersH)));
                    }
                }
            }
        } catch { }

        function persistSize() {
            try { localStorage.setItem(DOCK_SIZE_KEY, JSON.stringify(saved)); } catch { }
        }

        function applyDockLayout() {
            if (typeof saved.w === "number") {
                shell.style.setProperty("--wolfy-dock-w", `${saved.w}px`);
            } else {
                shell.style.removeProperty("--wolfy-dock-w");
            }

            const maxStickyH = Math.max(260, window.innerHeight - 24);
            if (typeof saved.h === "number") {
                shell.style.setProperty("--wolfy-dock-h", `${saved.h}px`);
                shell.classList.toggle("is-tall-dock", saved.h > maxStickyH);
            } else {
                shell.style.removeProperty("--wolfy-dock-h");
                shell.classList.remove("is-tall-dock");
            }

            if (typeof saved.layersH === "number") {
                shell.style.setProperty("--wolfy-layers-max-h", `${saved.layersH}px`);
            } else if (typeof saved.h === "number" && saved.h > 750) {
                shell.style.setProperty("--wolfy-layers-max-h", `${Math.min(MAX_LAYERS_H, Math.round(saved.h * 0.36))}px`);
            } else {
                shell.style.removeProperty("--wolfy-layers-max-h");
            }
        }

        function startDockDrag(e, mode) {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();

            const rect = shell.getBoundingClientRect();
            const startW = rect.width || 265;
            const startH = rect.height || Math.min(680, window.innerHeight - 24);
            const startClientX = e.clientX;
            const startClientY = e.clientY;
            const startScrollX = window.scrollX;
            const startScrollY = window.scrollY;

            shell.classList.add("is-resizing");
            document.body.classList.add("is-dock-resizing");

            function onMove(ev) {
                if (mode === "x" || mode === "xy") {
                    if (ev.clientX > window.innerWidth - 24) window.scrollBy(18, 0);
                    const dx = (ev.clientX - startClientX) + (window.scrollX - startScrollX);
                    saved.w = Math.max(MIN_W, Math.min(MAX_W, Math.round(startW + dx)));
                }
                if (mode === "y" || mode === "xy") {
                    if (ev.clientY > window.innerHeight - 24) window.scrollBy(0, 18);
                    const dy = (ev.clientY - startClientY) + (window.scrollY - startScrollY);
                    saved.h = Math.max(MIN_H, Math.min(MAX_H, Math.round(startH + dy)));
                }
                applyDockLayout();
            }

            function onEnd() {
                window.removeEventListener("mousemove", onMove);
                window.removeEventListener("mouseup", onEnd);
                window.removeEventListener("blur", onEnd);
                shell.classList.remove("is-resizing");
                document.body.classList.remove("is-dock-resizing");
                persistSize();
            }

            window.addEventListener("mousemove", onMove);
            window.addEventListener("mouseup", onEnd);
            window.addEventListener("blur", onEnd);
        }

        handleR.addEventListener("mousedown", (e) => startDockDrag(e, "x"));
        handleB.addEventListener("mousedown", (e) => startDockDrag(e, "y"));
        handleRB.addEventListener("mousedown", (e) => startDockDrag(e, "xy"));

        handleR.addEventListener("dblclick", () => {
            saved.w = null;
            applyDockLayout();
            persistSize();
        });
        handleB.addEventListener("dblclick", () => {
            saved.h = null;
            applyDockLayout();
            persistSize();
        });
        handleRB.addEventListener("dblclick", () => {
            saved.w = null;
            saved.h = null;
            applyDockLayout();
            persistSize();
        });

        if (layersHandleB && dom.layersDock) {
            layersHandleB.addEventListener("mousedown", (e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();

                const bodyEl = dom.layersDock.querySelector(".layers-body");
                const startLayersH = bodyEl ? Math.round(bodyEl.getBoundingClientRect().height) : 290;
                const startY = e.clientY;

                dom.layersDock.classList.add("is-resizing-layers");
                document.body.classList.add("is-dock-resizing");

                function onMove(ev) {
                    const dy = ev.clientY - startY;
                    saved.layersH = Math.max(MIN_LAYERS_H, Math.min(MAX_LAYERS_H, Math.round(startLayersH + dy)));
                    applyDockLayout();
                }

                function onEnd() {
                    window.removeEventListener("mousemove", onMove);
                    window.removeEventListener("mouseup", onEnd);
                    window.removeEventListener("blur", onEnd);
                    dom.layersDock.classList.remove("is-resizing-layers");
                    document.body.classList.remove("is-dock-resizing");
                    persistSize();
                }

                window.addEventListener("mousemove", onMove);
                window.addEventListener("mouseup", onEnd);
                window.addEventListener("blur", onEnd);
            });

            layersHandleB.addEventListener("dblclick", () => {
                saved.layersH = null;
                applyDockLayout();
                persistSize();
            });
        }

        window.addEventListener("resize", applyDockLayout);
        applyDockLayout();
    }

    function unlockAllWidgetAudio() {
        dom.widgetsLayer?.querySelectorAll(".profile-widget").forEach(el => {
            sendToWidgetIframe(el, { type: "unlockAudio" });
        });
    }

    window.addEventListener("pointerdown", unlockAllWidgetAudio, { passive: true });
    window.addEventListener("keydown", unlockAllWidgetAudio, { passive: true });

    /* ================= ARRANQUE ================= */
    sync.loadFromCache();
    updateStageSize();
    renderWidgets();
    updateHoverVisual();

    sync.onSseEvent("pluginsReloaded", (ev) => {
        if (!ev || !Array.isArray(ev.plugins)) return;
        if (window.WolfyPlugins?.applyRemoteReload) {
            void window.WolfyPlugins.applyRemoteReload(ev.plugins, RT.api);
        } else {
            onPluginsLoaded(ev.plugins, { fromReload: true, allPlugins: ev.plugins });
        }
    });

    sync.connectProfileStream();
    initEmbeddedControlPanel();
    initDockFontSlider();
    initHistoryControls();
    initDockResizer();

    void sync.pollProfile();
    setInterval(() => {
        if (!state.sseConnected) void sync.pollProfile();
    }, 3000);

    if (window.WolfyPlugins?.initProfileRuntime) {
        void window.WolfyPlugins.initProfileRuntime(RT.api);
    }
})();