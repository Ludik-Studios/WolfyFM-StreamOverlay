const CONFIG = {
    baseUrl: "http://localhost:5123",
    customIconFile: "icon.png",
    pollIntervalMs: 1000
};

const ACTIVE_TAB_KEY = "wolfy_panel_active_tab";
const LAST_PROFILE_KEY = "wolfy_last_loaded_profile_id";

if (new URLSearchParams(location.search).get("embed") === "1") {
    document.body.classList.add("is-panel-embedded");
}

const DEFAULT_ICON = "data:image/svg+xml;utf8," + encodeURIComponent(`
  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" shape-rendering="crispEdges">
    <rect x="1" y="2" width="14" height="12" fill="#c0c0c0" stroke="#000"/>
    <rect x="3" y="4" width="10" height="6" fill="#000080"/>
    <rect x="5" y="6" width="2" height="2" fill="#00ffff"/>
    <rect x="9" y="6" width="2" height="2" fill="#ff69b4"/>
    <rect x="4" y="11" width="8" height="2" fill="#404040"/>
  </svg>`);

const dom = {
    windowIcon: document.getElementById("window-icon"),
    bridgePill: document.getElementById("bridge-pill"),
    selectSkinsSource: document.getElementById("select-skins-source"),
    skinsGrid: document.getElementById("skins-grid"),
    selectOsSource: document.getElementById("select-os-source"),
    osThemesGrid: document.getElementById("os-themes-grid"),
    mediaTitle: document.getElementById("media-title"),
    mediaArtist: document.getElementById("media-artist"),
    btnToggle: document.getElementById("btn-toggle"),
    btnPrioSpotify: document.getElementById("btn-prio-spotify"),
    btnPrioYoutube: document.getElementById("btn-prio-youtube"),
    followersFill: document.getElementById("followers-fill"),
    followersText: document.getElementById("followers-text"),
    subsFill: document.getElementById("subs-fill"),
    subsText: document.getElementById("subs-text"),
    inputFollowers: document.getElementById("input-followers"),
    inputFollowersGoal: document.getElementById("input-followers-goal"),
    inputFollowersStep: document.getElementById("input-followers-step"),
    inputSubs: document.getElementById("input-subs"),
    inputSubsGoal: document.getElementById("input-subs-goal"),
    inputSubsStep: document.getElementById("input-subs-step"),
    inputLastSupporter: document.getElementById("input-last-supporter"),
    inputTickerText: document.getElementById("input-ticker-text"),
    counterLinkHint: document.getElementById("counter-link-hint"),
    inputTwClientId: document.getElementById("input-tw-client-id"),
    inputTwClientSecret: document.getElementById("input-tw-client-secret"),
    twStatus: document.getElementById("tw-status"),
    twGoalBadge: document.getElementById("tw-goal-badge"),
    inputSlToken: document.getElementById("input-sl-token"),
    slStatus: document.getElementById("sl-status"),
    statusText: document.getElementById("status-text"),
    inputPrefFontScale: document.getElementById("input-pref-font-scale"),
    prefFontScaleLabel: document.getElementById("pref-font-scale-label"),
    inputPrefBorderTrans: document.getElementById("input-pref-border-trans"),
    prefBorderTransLabel: document.getElementById("pref-border-trans-label"),
    btnResetPrefs: document.getElementById("btn-reset-prefs"),
};

const state = {
    skin: localStorage.getItem("wolfy_fm_skin") || "default",
    windowStyle: localStorage.getItem("wolfy_fm_window_style") || "win98",
    pendingSkin: "",
    pendingWindowStyle: "",
    skinSourceFilter: "default",
    osSourceFilter: "default",
    skinFilterTouched: false,
    osFilterTouched: false,
    priority: "spotify",
    playerTitleMarquee: "auto",
    playerArtistMarquee: "auto",
    counterMarquee: "auto",
    playerTitleDir: "left",
    playerArtistDir: "left",
    counterDir: "left",
    followers: 0,
    followersGoal: 100,
    followersStep: 10,
    subs: 0,
    subsGoal: 10,
    subsStep: 0,
    linkTwitchFollowers: true,
    linkTwitchSubs: true,
    lastSupporter: "Nadie todavía",
    tickerText: "Último follow/sub:",
    hasTwitchCredentials: false,
    formInitialized: false,
    ignoreSkinSyncUntil: 0,
    ignoreOsSyncUntil: 0,
    ignoreMarqueeSyncUntil: 0,
    ignoreCounterLinkSyncUntil: 0,
    isPolling: false,
    noticeTimer: null,

    frameWidth: 1280,
    frameHeight: 720,
    frameTitle: "Wolfy Game.exe",
    frameStandby: true,
    frameBgMode: "standby",
    frameChromaColor: "#00b140",
    frameAspect: "16:9",
    frameFormInitialized: false,
    ignoreFrameSyncUntil: 0,
    lastSyncedFrameW: 1280,
    lastSyncedFrameH: 720,

    chatWidth: 360,
    chatHeight: 440,
    chatFontSize: 12,
    chatSizeCategory: "standard",
    chatHeaderTitle: "Conversación - Stream Chat",
    chatTwitchChannel: "",
    chatKickChannel: "",
    chatSoundEnabled: true,
    chatSoundVolume: 75,
    chatSoundCooldownMs: 1200,
    chatSoundFileName: "",
    chatSoundVersion: 0,
    chatUseGlobalSkin: false,
    chatShowMenuBar: true,
    chatShowToolBar: true,
    chatShowContactBar: true,
    chatShowNoticeBanner: true,
    chatShowCompose: true,
    chatShowAvatar: true,
    chatAvatarMode: "default",
    chatAvatarFileName: "",
    chatChannelAvatarUrl: "",
    chatFormInitialized: false,
    ignoreChatSyncUntil: 0,
    lastSyncedChatW: 360,
    lastSyncedChatH: 440,
    previewAudioCtx: null,
    uiFontScale: Number(localStorage.getItem("wolfy_ui_font_scale") || 100),
    windowBorderTransparency: Number(localStorage.getItem("wolfy_border_trans") || 0),
    ignorePrefsSyncUntil: 0,
};

dom.windowIcon.src = DEFAULT_ICON;
const iconPreloader = new Image();
iconPreloader.onload = () => { dom.windowIcon.src = CONFIG.customIconFile; };
iconPreloader.src = CONFIG.customIconFile;

function activateTab(tabId, persist = true) {
    const targetBtn = document.querySelector(`.tab-btn[data-tab="${tabId}"]`)
        || document.querySelector('.tab-btn[data-tab="general"]');
    if (!targetBtn) return;

    const finalId = targetBtn.dataset.tab;
    document.querySelectorAll(".tab-btn").forEach(b => b.classList.toggle("active", b === targetBtn));
    document.querySelectorAll(".tab-pane").forEach(p => p.classList.toggle("active", p.id === `tab-${finalId}`));

    if (persist) {
        try { localStorage.setItem(ACTIVE_TAB_KEY, finalId); } catch { }
    }

    if (finalId === "profiles" || finalId === "last-profile") {
        void loadProfilesList();
    } else if (finalId === "plugins") {
        void window.WolfyPlugins?.fetchManifests?.(true).then(() => renderPluginsTab());
    }
}

document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
        activateTab(btn.dataset.tab, true);
    });
});

function setNotice(msg, durationMs = 2600) {
    clearTimeout(state.noticeTimer);
    dom.statusText.textContent = msg;
    if (durationMs > 0) {
        state.noticeTimer = setTimeout(() => {
            dom.statusText.textContent = "Conectado con Wolfy FM Bridge";
        }, durationMs);
    }
}

/* ================= SELECTORES DEFAULT / PLUGINS (SKINS Y ESTILOS SO) ================= */
function getPluginDisplayName(pluginId) {
    const manifest = window.WolfyPlugins?.get?.(pluginId);
    return manifest?.name || pluginId;
}

function getDistinctPluginIds(catalog) {
    const ids = [];
    for (const item of catalog) {
        if (item.pluginId && !ids.includes(item.pluginId)) {
            ids.push(item.pluginId);
        }
    }
    return ids;
}

function populateSourceSelect(selectEl, catalog, currentValue, defaultLabel) {
    if (!selectEl) return "default";
    const pluginIds = getDistinctPluginIds(catalog);

    const options = [{ value: "default", label: defaultLabel }];

    if (pluginIds.length === 0) {
        options.push({ value: "plugins", label: "Plugins" });
    } else if (pluginIds.length === 1) {
        options.push({ value: "plugins", label: `Plugins (${getPluginDisplayName(pluginIds[0])})` });
    } else {
        options.push({ value: "plugins", label: "Plugins (Todos)" });
        for (const pid of pluginIds) {
            options.push({ value: `plugin:${pid}`, label: `Plugin: ${getPluginDisplayName(pid)}` });
        }
    }

    const validValues = new Set(options.map(o => o.value));
    const nextValue = validValues.has(currentValue) ? currentValue : "default";

    selectEl.innerHTML = options
        .map(o => `<option value="${o.value}" ${o.value === nextValue ? "selected" : ""}>${o.label}</option>`)
        .join("");

    return nextValue;
}

function filterCatalogBySource(catalog, filterValue) {
    if (filterValue === "default") {
        return catalog.filter(item => !item.pluginId);
    }
    if (filterValue === "plugins") {
        return catalog.filter(item => !!item.pluginId);
    }
    if (filterValue.startsWith("plugin:")) {
        const pid = filterValue.slice("plugin:".length);
        return catalog.filter(item => item.pluginId === pid);
    }
    return catalog;
}

function applySkinLocal(skinId, fromUser = false) {
    const found = SKINS_CATALOG.find(s => s.id === skinId);
    if (!found) {
        if (skinId) state.pendingSkin = skinId;
        renderSkinsGrid();
        return;
    }

    state.pendingSkin = "";
    state.skin = found.id;
    document.documentElement.setAttribute("data-skin", found.id);
    try { localStorage.setItem("wolfy_fm_skin", found.id); } catch { }

    if (!fromUser && !state.skinFilterTouched) {
        state.skinSourceFilter = found.pluginId ? "plugins" : "default";
    }

    renderSkinsGrid();
}

function renderSkinsGrid() {
    if (!dom.skinsGrid) return;

    state.skinSourceFilter = populateSourceSelect(
        dom.selectSkinsSource,
        SKINS_CATALOG,
        state.skinSourceFilter,
        "Default (Wolfy FM)"
    );

    const visibleSkins = filterCatalogBySource(SKINS_CATALOG, state.skinSourceFilter);

    if (visibleSkins.length === 0) {
        dom.skinsGrid.innerHTML = `<div class="profiles-empty" style="grid-column:1/-1;">No hay skins de plugins cargadas todavía.</div>`;
        return;
    }

    dom.skinsGrid.innerHTML = visibleSkins.map(skin => `
    <button type="button" class="win98-btn skin-card ${skin.id === state.skin ? "is-active" : ""}" data-skin="${skin.id}">
      <span class="skin-swatch" style="background:${skin.swatch};"></span>
      <span>${skin.name}</span>
    </button>
  `).join("");

    dom.skinsGrid.querySelectorAll(".skin-card").forEach(btn => {
        btn.addEventListener("click", async () => {
            const id = btn.dataset.skin;
            const skinObj = SKINS_CATALOG.find(s => s.id === id);
            state.ignoreSkinSyncUntil = Date.now() + 1500;
            applySkinLocal(id, true);
            const data = await fetchJson(`/skin?id=${encodeURIComponent(id)}`);
            if (data) setNotice(`Skin aplicada: ${skinObj ? skinObj.name : id}`);
        });
    });
}

function applyOsStyleLocal(osId, fromUser = false) {
    if (typeof OS_THEMES_CATALOG === "undefined") return;
    const found = OS_THEMES_CATALOG.find(t => t.id === osId);
    if (!found) {
        if (osId) state.pendingWindowStyle = osId;
        renderOsThemesGrid();
        return;
    }

    state.pendingWindowStyle = "";
    state.windowStyle = found.id;
    document.documentElement.setAttribute("data-os", found.id);
    try { localStorage.setItem("wolfy_fm_window_style", found.id); } catch { }

    if (!fromUser && !state.osFilterTouched) {
        state.osSourceFilter = found.pluginId ? "plugins" : "default";
    }

    renderOsThemesGrid();
}

function renderOsThemesGrid() {
    if (!dom.osThemesGrid || typeof OS_THEMES_CATALOG === "undefined") return;

    state.osSourceFilter = populateSourceSelect(
        dom.selectOsSource,
        OS_THEMES_CATALOG,
        state.osSourceFilter,
        "Default (Sistemas Operativos)"
    );

    const visibleStyles = filterCatalogBySource(OS_THEMES_CATALOG, state.osSourceFilter);

    if (visibleStyles.length === 0) {
        dom.osThemesGrid.innerHTML = `<div class="profiles-empty" style="grid-column:1/-1;">No hay estilos de ventana de plugins cargados todavía.</div>`;
        return;
    }

    dom.osThemesGrid.innerHTML = visibleStyles.map(theme => `
    <button type="button" class="win98-btn skin-card ${theme.id === state.windowStyle ? "is-active" : ""}" data-os="${theme.id}">
      <span class="skin-swatch" style="background:${theme.swatch};"></span>
      <span>${theme.name}</span>
    </button>
  `).join("");

    dom.osThemesGrid.querySelectorAll(".skin-card").forEach(btn => {
        btn.addEventListener("click", async () => {
            const id = btn.dataset.os;
            const themeObj = OS_THEMES_CATALOG.find(t => t.id === id);
            state.ignoreOsSyncUntil = Date.now() + 1500;
            applyOsStyleLocal(id, true);
            const data = await fetchJson(`/window-style?id=${encodeURIComponent(id)}`);
            if (data) setNotice(`Estilo de ventana: ${themeObj ? themeObj.name : id}`);
        });
    });
}

function applyPreferencesLocal(fontScale, borderTrans) {
    const fs = Math.max(75, Math.min(150, Math.round(Number(fontScale) || 100)));
    const bt = Math.max(0, Math.min(100, Math.round(Number(borderTrans) || 0)));

    state.uiFontScale = fs;
    state.windowBorderTransparency = bt;

    document.documentElement.style.setProperty("--wolfy-font-scale", String(fs / 100));
    document.documentElement.style.setProperty("--wolfy-border-opacity", String((100 - bt) / 100));
    document.documentElement.setAttribute("data-font-custom", fs !== 100 ? "1" : "0");
    document.documentElement.setAttribute("data-border-trans", bt >= 100 ? "2" : (bt > 0 ? "1" : "0"));

    try {
        localStorage.setItem("wolfy_ui_font_scale", String(fs));
        localStorage.setItem("wolfy_border_trans", String(bt));
    } catch { }

    if (window.self !== window.top) {
        try {
            window.parent.postMessage({
                source: "wolfy-panel",
                type: "preferencesPreview",
                fontScale: fs,
                borderTransparency: bt
            }, "*");
        } catch { }
    }

    if (dom.inputPrefFontScale) dom.inputPrefFontScale.value = String(fs);
    if (dom.prefFontScaleLabel) dom.prefFontScaleLabel.textContent = String(fs);
    if (dom.inputPrefBorderTrans) dom.inputPrefBorderTrans.value = String(bt);
    if (dom.prefBorderTransLabel) dom.prefBorderTransLabel.textContent = String(bt);
}

async function pushPreferencesUpdate(noticeMsg) {
    state.ignorePrefsSyncUntil = Date.now() + 1500;
    const params = new URLSearchParams({
        fontScale: String(state.uiFontScale),
        borderTransparency: String(state.windowBorderTransparency)
    });
    const data = await fetchJson(`/preferences?${params.toString()}`);
    if (data && noticeMsg) setNotice(noticeMsg);
}

dom.inputPrefFontScale?.addEventListener("input", () => {
    applyPreferencesLocal(dom.inputPrefFontScale.value, state.windowBorderTransparency);
});

dom.inputPrefFontScale?.addEventListener("change", () => {
    void pushPreferencesUpdate(`Tamaño de fuente: ${state.uiFontScale}%`);
});

dom.inputPrefBorderTrans?.addEventListener("input", () => {
    applyPreferencesLocal(state.uiFontScale, dom.inputPrefBorderTrans.value);
});

dom.inputPrefBorderTrans?.addEventListener("change", () => {
    void pushPreferencesUpdate(`Transparencia de bordes: ${state.windowBorderTransparency}%`);
});

dom.btnResetPrefs?.addEventListener("click", () => {
    applyPreferencesLocal(100, 0);
    void pushPreferencesUpdate("Preferencias visuales restablecidas");
});

dom.selectSkinsSource?.addEventListener("change", () => {
    state.skinFilterTouched = true;
    state.skinSourceFilter = dom.selectSkinsSource.value;
    renderSkinsGrid();
});

dom.selectOsSource?.addEventListener("change", () => {
    state.osFilterTouched = true;
    state.osSourceFilter = dom.selectOsSource.value;
    renderOsThemesGrid();
});

window.addEventListener("wolfy:skins-updated", () => {
    if (state.pendingSkin && SKINS_CATALOG.some(s => s.id === state.pendingSkin)) {
        applySkinLocal(state.pendingSkin, false);
        return;
    }
    renderSkinsGrid();
});

window.addEventListener("wolfy:os-themes-updated", () => {
    if (state.pendingWindowStyle && typeof OS_THEMES_CATALOG !== "undefined" && OS_THEMES_CATALOG.some(t => t.id === state.pendingWindowStyle)) {
        applyOsStyleLocal(state.pendingWindowStyle, false);
        return;
    }
    renderOsThemesGrid();
});

function updateMarqueeButtons() {
    const modes = {
        playerTitle: state.playerTitleMarquee,
        playerArtist: state.playerArtistMarquee,
        counter: state.counterMarquee
    };
    const dirs = {
        playerTitleDir: state.playerTitleDir,
        playerArtistDir: state.playerArtistDir,
        counterDir: state.counterDir
    };

    document.querySelectorAll(".marquee-btn").forEach(btn => {
        const activeMode = modes[btn.dataset.target] || "auto";
        btn.classList.toggle("is-active", activeMode === btn.dataset.mode);
    });

    document.querySelectorAll(".marquee-dir-btn").forEach(btn => {
        const activeDir = dirs[btn.dataset.target] || "left";
        btn.classList.toggle("is-active", activeDir === btn.dataset.dir);
    });
}

function updateCounterLinkButtons() {
    document.querySelectorAll(".counter-link-btn").forEach(btn => {
        const isFollowers = btn.dataset.target === "linkFollowers";
        const current = isFollowers ? state.linkTwitchFollowers : state.linkTwitchSubs;
        btn.classList.toggle("is-active", (btn.dataset.linked === "true") === current);
    });
}

function fillCounterForm() {
    dom.inputFollowers.value = state.followers;
    dom.inputFollowersGoal.value = state.followersGoal;
    dom.inputFollowersStep.value = state.followersStep;
    dom.inputSubs.value = state.subs;
    dom.inputSubsGoal.value = state.subsGoal;
    dom.inputSubsStep.value = state.subsStep;
    dom.inputLastSupporter.value = state.lastSupporter;
    dom.inputTickerText.value = state.tickerText;
}

function renderState(data)
{
    dom.bridgePill.textContent = "En línea";
    dom.bridgePill.classList.add("online");
    dom.bridgePill.classList.remove("offline");

    if (data.skin && Date.now() >= state.ignoreSkinSyncUntil && (data.skin !== state.skin || state.pendingSkin)) {
        applySkinLocal(data.skin, false);
    }

    if (data.windowStyle && Date.now() >= state.ignoreOsSyncUntil && (data.windowStyle !== state.windowStyle || state.pendingWindowStyle)) {
        applyOsStyleLocal(data.windowStyle, false);
    }

    if (data.priority) {
        state.priority = data.priority;
        dom.btnPrioSpotify.classList.toggle("is-active", state.priority === "spotify");
        dom.btnPrioYoutube.classList.toggle("is-active", state.priority === "youtube");
    }

    if (Date.now() >= state.ignoreMarqueeSyncUntil) {
        if (data.playerTitleMarquee) state.playerTitleMarquee = data.playerTitleMarquee;
        if (data.playerArtistMarquee) state.playerArtistMarquee = data.playerArtistMarquee;
        if (data.counterMarquee) state.counterMarquee = data.counterMarquee;
        if (data.playerTitleDir) state.playerTitleDir = data.playerTitleDir;
        if (data.playerArtistDir) state.playerArtistDir = data.playerArtistDir;
        if (data.counterDir) state.counterDir = data.counterDir;
        updateMarqueeButtons();
    }

    if (Date.now() >= state.ignoreCounterLinkSyncUntil) {
        if (typeof data.linkTwitchFollowers === "boolean") state.linkTwitchFollowers = data.linkTwitchFollowers;
        if (typeof data.linkTwitchSubs === "boolean") state.linkTwitchSubs = data.linkTwitchSubs;
        updateCounterLinkButtons();
    }

    state.followers = data.followers ?? 0;
    state.followersGoal = data.followersGoal ?? 0;
    state.followersStep = data.followersStep ?? 10;
    state.subs = data.subs ?? 0;
    state.subsGoal = data.subsGoal ?? 0;
    state.subsStep = data.subsStep ?? 0;
    state.hasTwitchCredentials = !!data.hasTwitchCredentials;
    if (typeof data.lastSupporter === "string") state.lastSupporter = data.lastSupporter;
    if (typeof data.tickerText === "string") state.tickerText = data.tickerText;

    if (!state.formInitialized) {
        fillCounterForm();
        state.formInitialized = true;
    }

    dom.followersText.textContent = state.followersGoal > 0 ? `${state.followers} / ${state.followersGoal}` : `${state.followers}`;
    const fPct = state.followersGoal > 0 ? Math.min(100, (state.followers / state.followersGoal) * 100) : 100;
    dom.followersFill.style.width = `${fPct}%`;

    dom.subsText.textContent = state.subsGoal > 0 ? `${state.subs} / ${state.subsGoal}` : `${state.subs}`;
    const sPct = state.subsGoal > 0 ? Math.min(100, (state.subs / state.subsGoal) * 100) : 100;
    dom.subsFill.style.width = `${sPct}%`;

    if (data.twitchConnected) {
        dom.twStatus.textContent = data.twitchBroadcaster ? `Conectado (${data.twitchBroadcaster})` : "Conectado";
        dom.twStatus.style.color = "#1f8b4c";
    } else if (data.twitchError) {
        dom.twStatus.textContent = data.twitchError;
        dom.twStatus.style.color = "#c1121f";
    } else if (data.hasTwitchAuth) {
        dom.twStatus.textContent = "Sincronizando...";
        dom.twStatus.style.color = "";
    } else if (data.hasTwitchCredentials) {
        dom.twStatus.textContent = "Falta autorizar";
        dom.twStatus.style.color = "";
    } else {
        dom.twStatus.textContent = "Sin configurar";
        dom.twStatus.style.color = "";
    }

    const activeGoals = [];
    if (data.twitchFollowerGoalActive) activeGoals.push("Seguidores");
    if (data.twitchSubGoalActive) activeGoals.push("Subs");
    dom.twGoalBadge.textContent = activeGoals.length > 0 ? `Meta oficial activa (${activeGoals.join(" + ")})` : "";

    if (dom.counterLinkHint) {
        dom.counterLinkHint.textContent = activeGoals.length > 0
            ? `Metas oficiales de Twitch activas: ${activeGoals.join(" y ")} • Cambia a Personalizado para editar libremente`
            : "Vinculado: sincroniza cantidad y meta oficial desde Twitch • Personalizado: usa tus cantidades y metas manuales";
    }

    if (data.streamlabsConnected) {
        dom.slStatus.textContent = "Conectado";
        dom.slStatus.style.color = "#1f8b4c";
    } else if (data.streamlabsError) {
        dom.slStatus.textContent = data.streamlabsError;
        dom.slStatus.style.color = "#c1121f";
    } else if (data.hasStreamlabsToken) {
        dom.slStatus.textContent = "Conectando...";
        dom.slStatus.style.color = "";
    } else {
        dom.slStatus.textContent = "Sin token";
        dom.slStatus.style.color = "";
    }

    if (Date.now() >= state.ignoreFrameSyncUntil) {
        if (typeof data.frameWidth === "number") state.frameWidth = data.frameWidth;
        if (typeof data.frameHeight === "number") state.frameHeight = data.frameHeight;
        if (typeof data.frameTitle === "string") state.frameTitle = data.frameTitle;
        if (typeof data.frameStandby === "boolean") state.frameStandby = data.frameStandby;
        if (typeof data.frameBgMode === "string") state.frameBgMode = data.frameBgMode;
        else if (typeof data.frameStandby === "boolean") state.frameBgMode = data.frameStandby ? "standby" : "tinted";
        if (typeof data.frameChromaColor === "string") state.frameChromaColor = data.frameChromaColor;
        syncFrameUi(!state.frameFormInitialized);
        state.frameFormInitialized = true;
    }

    if (Date.now() >= state.ignoreChatSyncUntil) {
        if (typeof data.chatWidth === "number") state.chatWidth = data.chatWidth;
        if (typeof data.chatHeight === "number") state.chatHeight = data.chatHeight;
        if (typeof data.chatFontSize === "number") state.chatFontSize = data.chatFontSize;
        if (typeof data.chatHeaderTitle === "string") state.chatHeaderTitle = data.chatHeaderTitle;
        if (typeof data.chatTwitchChannel === "string") state.chatTwitchChannel = data.chatTwitchChannel;
        if (typeof data.chatKickChannel === "string") state.chatKickChannel = data.chatKickChannel;
        if (typeof data.chatSoundEnabled === "boolean") state.chatSoundEnabled = data.chatSoundEnabled;
        if (typeof data.chatSoundVolume === "number") state.chatSoundVolume = data.chatSoundVolume;
        if (typeof data.chatSoundCooldownMs === "number") state.chatSoundCooldownMs = data.chatSoundCooldownMs;
        if (typeof data.chatSoundFileName === "string") state.chatSoundFileName = data.chatSoundFileName;
        if (typeof data.chatSoundVersion === "number") state.chatSoundVersion = data.chatSoundVersion;
        if (typeof data.chatUseGlobalSkin === "boolean") state.chatUseGlobalSkin = data.chatUseGlobalSkin;

        if (typeof data.chatShowMenuBar === "boolean") state.chatShowMenuBar = data.chatShowMenuBar;
        if (typeof data.chatShowToolBar === "boolean") state.chatShowToolBar = data.chatShowToolBar;
        if (typeof data.chatShowContactBar === "boolean") state.chatShowContactBar = data.chatShowContactBar;
        if (typeof data.chatShowNoticeBanner === "boolean") state.chatShowNoticeBanner = data.chatShowNoticeBanner;
        if (typeof data.chatShowCompose === "boolean") state.chatShowCompose = data.chatShowCompose;
        if (typeof data.chatShowAvatar === "boolean") state.chatShowAvatar = data.chatShowAvatar;
        if (typeof data.chatAvatarMode === "string") state.chatAvatarMode = data.chatAvatarMode;
        if (typeof data.chatAvatarFileName === "string") state.chatAvatarFileName = data.chatAvatarFileName;
        if (typeof data.chatChannelAvatarUrl === "string") state.chatChannelAvatarUrl = data.chatChannelAvatarUrl;

        syncChatUi(!state.chatFormInitialized, data);
        state.chatFormInitialized = true;
    }

    if (Date.now() >= state.ignorePrefsSyncUntil) {
        const nextFs = typeof data.uiFontScale === "number" ? data.uiFontScale : state.uiFontScale;
        const nextBt = typeof data.windowBorderTransparency === "number" ? data.windowBorderTransparency : state.windowBorderTransparency;
        if (nextFs !== state.uiFontScale || nextBt !== state.windowBorderTransparency) {
            applyPreferencesLocal(nextFs, nextBt);
        }
    }
}

function renderMedia(media) {
    if (!media) return;
    if (media.priority) {
        state.priority = media.priority;
        dom.btnPrioSpotify.classList.toggle("is-active", state.priority === "spotify");
        dom.btnPrioYoutube.classList.toggle("is-active", state.priority === "youtube");
    }

    if (!media.active) {
        dom.mediaTitle.textContent = "Sin reproducción activa";
        dom.mediaArtist.textContent = "Abre Spotify o YouTube";
        dom.btnToggle.textContent = "▶";
        return;
    }

    dom.mediaTitle.textContent = media.title || "Sin título";
    dom.mediaArtist.textContent = media.artist || "Artista desconocido";
    dom.btnToggle.textContent = media.isPlaying ? "⏸" : "▶";
}

async function fetchJson(endpoint, options = {}) {
    try {
        const res = await fetch(`${CONFIG.baseUrl}${endpoint}`, { cache: "no-store", ...options });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
    } catch {
        dom.bridgePill.textContent = "Desconectado";
        dom.bridgePill.classList.remove("online");
        dom.bridgePill.classList.add("offline");
        dom.statusText.textContent = "Puente desconectado (abre StreamMediaBridge.exe)";
        return null;
    }
}

async function pollAll() {
    if (state.isPolling) return;
    state.isPolling = true;
    try {
        const [stateData, mediaData] = await Promise.all([
            fetchJson("/state"),
            fetchJson("/")
        ]);
        if (stateData) renderState(stateData);
        if (mediaData) renderMedia(mediaData);
    } finally {
        state.isPolling = false;
    }
}

// Eventos: Media y Prioridad
dom.btnPrioSpotify.addEventListener("click", async () => {
    const m = await fetchJson("/priority?source=spotify");
    if (m) {
        renderMedia(m);
        setNotice("Prioridad cambiada a Spotify");
    }
});

dom.btnPrioYoutube.addEventListener("click", async () => {
    const m = await fetchJson("/priority?source=youtube");
    if (m) {
        renderMedia(m);
        setNotice("Prioridad cambiada a YouTube / Navegador");
    }
});

document.getElementById("btn-refresh-cache").addEventListener("click", async () => {
    const m = await fetchJson("/refresh");
    if (m) {
        renderMedia(m);
        setNotice("Caché de música refrescada");
    }
});

document.getElementById("btn-prev").addEventListener("click", async () => {
    const m = await fetchJson("/prev");
    if (m) renderMedia(m);
});

dom.btnToggle.addEventListener("click", async () => {
    const m = await fetchJson("/toggle");
    if (m) renderMedia(m);
});

document.getElementById("btn-next").addEventListener("click", async () => {
    const m = await fetchJson("/next");
    if (m) renderMedia(m);
});

document.getElementById("menu-refresh-all").addEventListener("click", async () => {
    setNotice("Actualizando caché y Twitch...", 0);
    const [m, s] = await Promise.all([fetchJson("/refresh"), fetchJson("/twitch/sync")]);
    if (m) renderMedia(m);
    if (s) {
        renderState(s);
        fillCounterForm();
        setNotice("Todo actualizado");
    }
});

// Eventos: Marquesina (modo y dirección / loop)
document.querySelectorAll(".marquee-btn").forEach(btn => {
    btn.addEventListener("click", async () => {
        const target = btn.dataset.target;
        const mode = btn.dataset.mode;
        state.ignoreMarqueeSyncUntil = Date.now() + 1500;

        if (target === "playerTitle") state.playerTitleMarquee = mode;
        else if (target === "playerArtist") state.playerArtistMarquee = mode;
        else state.counterMarquee = mode;

        updateMarqueeButtons();

        const data = await fetchJson(`/marquee?${target}=${encodeURIComponent(mode)}`);
        if (!data) return;

        const labels = { auto: "Auto", always: "Siempre animado", off: "Apagado" };
        const names = { playerTitle: "Título", playerArtist: "Artista", counter: "Contador" };
        setNotice(`Marquesina (${names[target] || target}): ${labels[mode] || mode}`);
    });
});

document.querySelectorAll(".marquee-dir-btn").forEach(btn => {
    btn.addEventListener("click", async () => {
        const target = btn.dataset.target;
        const dir = btn.dataset.dir;
        state.ignoreMarqueeSyncUntil = Date.now() + 1500;

        if (target === "playerTitleDir") state.playerTitleDir = dir;
        else if (target === "playerArtistDir") state.playerArtistDir = dir;
        else state.counterDir = dir;

        updateMarqueeButtons();

        const data = await fetchJson(`/marquee?${target}=${encodeURIComponent(dir)}`);
        if (!data) return;
        if (!("playerTitleDir" in data)) {
            setNotice("Recompila y reinicia StreamMediaBridge.exe para activar dirección", 4500);
            return;
        }

        const names = { playerTitleDir: "Título", playerArtistDir: "Artista", counterDir: "Contador" };
        const dirLabels = { left: "Izquierda", right: "Derecha", loop: "Loop (ida y vuelta)" };
        setNotice(`Dirección (${names[target] || target}): ${dirLabels[dir] || dir}`);
    });
});

// Eventos: Contador y vínculo Twitch / Personalizado
async function updateCounter(query, noticeMsg) {
    const data = await fetchJson(`/counter?${query}`);
    if (data) {
        renderState(data);
        fillCounterForm();
        if (noticeMsg) setNotice(noticeMsg);
    }
}

document.querySelectorAll(".counter-link-btn").forEach(btn => {
    btn.addEventListener("click", async () => {
        const target = btn.dataset.target;
        const linked = btn.dataset.linked === "true";
        state.ignoreCounterLinkSyncUntil = Date.now() + 2000;

        if (target === "linkFollowers") state.linkTwitchFollowers = linked;
        else state.linkTwitchSubs = linked;

        updateCounterLinkButtons();
        const label = target === "linkFollowers" ? "Seguidores" : "Suscriptores";
        setNotice(linked ? `Sincronizando ${label.toLowerCase()} con Twitch...` : `${label} en modo personalizado`, 0);

        const data = await fetchJson(`/counter?${target}=${linked}`);
        if (data) {
            renderState(data);
            fillCounterForm();
            setNotice(linked
                ? `${label}: vinculado con Twitch`
                : `${label}: modo personalizado (metas y cantidad manuales)`);
        }
    });
});

document.getElementById("btn-reset-goals")?.addEventListener("click", async () => {
    const data = await fetchJson("/counter/reset-goals", { method: "POST" });
    if (data) {
        renderState(data);
        fillCounterForm();
        const linkedAny = state.linkTwitchFollowers || state.linkTwitchSubs;
        setNotice(linkedAny
            ? "Metas restablecidas (100 seg / 10 subs) • Cambia a Personalizado si Twitch tiene meta activa"
            : "Metas restablecidas a default (100 seg / 10 subs)", 3800);
    }
});

document.getElementById("btn-f-plus").addEventListener("click", () => updateCounter("addFollowers=1"));
document.getElementById("btn-f-minus").addEventListener("click", () => updateCounter("addFollowers=-1"));
document.getElementById("btn-s-plus").addEventListener("click", () => updateCounter("addSubs=1"));
document.getElementById("btn-s-minus").addEventListener("click", () => updateCounter("addSubs=-1"));
document.getElementById("btn-s-reset").addEventListener("click", () => updateCounter("subs=0", "Suscriptores reiniciados a 0"));
document.getElementById("btn-reload-form").addEventListener("click", () => {
    fillCounterForm();
    setNotice("Valores actuales recargados");
});

document.getElementById("btn-save-counter").addEventListener("click", async () => {
    const params = new URLSearchParams({
        followers: String(parseInt(dom.inputFollowers.value, 10) || 0),
        followersGoal: String(parseInt(dom.inputFollowersGoal.value, 10) || 0),
        followersStep: String(parseInt(dom.inputFollowersStep.value, 10) || 0),
        subs: String(parseInt(dom.inputSubs.value, 10) || 0),
        subsGoal: String(parseInt(dom.inputSubsGoal.value, 10) || 0),
        subsStep: String(parseInt(dom.inputSubsStep.value, 10) || 0),
        lastSupporter: dom.inputLastSupporter.value.trim(),
        tickerText: dom.inputTickerText.value.trim()
    });
    await updateCounter(params.toString(), "Contador guardado");
});

// Eventos: Twitch y Streamlabs
async function saveTwitchCredentials() {
    const clientId = dom.inputTwClientId.value.trim();
    const clientSecret = dom.inputTwClientSecret.value.trim();
    if (!clientId && !clientSecret) return null;

    const data = await fetchJson("/twitch/config", {
        method: "POST",
        body: JSON.stringify({ clientId, clientSecret })
    });
    if (data) {
        renderState(data);
        dom.inputTwClientId.value = "";
        dom.inputTwClientSecret.value = "";
    }
    return data;
}

document.getElementById("btn-save-twitch").addEventListener("click", async () => {
    if (!dom.inputTwClientId.value.trim() && !dom.inputTwClientSecret.value.trim()) {
        setNotice("Escribe Client ID o Client Secret para guardar");
        return;
    }
    const data = await saveTwitchCredentials();
    if (data) setNotice("Credenciales de Twitch guardadas");
});

document.getElementById("btn-connect-twitch").addEventListener("click", async () => {
    const cid = dom.inputTwClientId.value.trim();
    const csec = dom.inputTwClientSecret.value.trim();
    if (!state.hasTwitchCredentials && (!cid || !csec)) {
        setNotice("Pega primero tu Client ID y Client Secret");
        return;
    }
    if (cid || csec) await saveTwitchCredentials();
    const data = await fetchJson("/twitch/open-auth");
    if (data) setNotice("Autoriza el acceso en la pestaña de Twitch...", 4000);
});

document.getElementById("btn-sync-twitch").addEventListener("click", async () => {
    setNotice("Sincronizando con Twitch...", 0);
    const data = await fetchJson("/twitch/sync");
    if (data) {
        renderState(data);
        fillCounterForm();
        setNotice("Twitch sincronizado");
    }
});

document.getElementById("btn-save-streamlabs").addEventListener("click", async () => {
    const token = dom.inputSlToken.value.trim();
    if (!token) {
        setNotice("Pega tu Socket API Token de Streamlabs primero");
        return;
    }
    const data = await fetchJson("/streamlabs", {
        method: "POST",
        body: token
    });
    if (data) {
        renderState(data);
        dom.inputSlToken.value = "";
        setNotice("Token de Streamlabs guardado");
    }
});

// Selector de resolución estilo Valve (Marco de Juego)
const FRAME_PRESETS = {
    "16:9":  { label: "Panorámica 16:9",  resolutions: [[1920, 1080], [1600, 900], [1366, 768], [1280, 720], [960, 540], [854, 480]] },
    "4:3":   { label: "Normal 4:3",       resolutions: [[1440, 1080], [1280, 960], [1024, 768], [800, 600], [640, 480]] },
    "16:10": { label: "Panorámica 16:10", resolutions: [[1680, 1050], [1440, 900], [1280, 800]] },
    "21:9":  { label: "Ultrawide 21:9",   resolutions: [[1720, 720], [1280, 540]] },
    "1:1":   { label: "Cuadrada 1:1",     resolutions: [[1080, 1080], [720, 720], [600, 600]] }
};

const frameDom = {
    aspectTrigger: document.getElementById("btn-aspect-trigger"),
    aspectLabel: document.getElementById("aspect-current-label"),
    aspectMenu: document.getElementById("aspect-menu"),
    resTrigger: document.getElementById("btn-res-trigger"),
    resLabel: document.getElementById("res-current-label"),
    resMenu: document.getElementById("res-menu"),
    inputW: document.getElementById("input-frame-width"),
    inputH: document.getElementById("input-frame-height"),
    inputTitle: document.getElementById("input-frame-title"),
    inputChromaColor: document.getElementById("input-frame-chroma-color"),
    chromaHexLabel: document.getElementById("frame-chroma-hex")
};

function detectAspectKey(w, h) {
    for (const [key, group] of Object.entries(FRAME_PRESETS)) {
        if (group.resolutions.some(([rw, rh]) => rw === w && rh === h)) return key;
    }
    return state.frameAspect in FRAME_PRESETS ? state.frameAspect : "16:9";
}

function closeFrameValveMenus() {
    frameDom.aspectMenu?.classList.remove("open");
    frameDom.resMenu?.classList.remove("open");
}

function renderValveMenus() {
    if (!frameDom.aspectMenu || !frameDom.resMenu) return;

    frameDom.aspectLabel.textContent = FRAME_PRESETS[state.frameAspect]?.label || "Panorámica 16:9";
    frameDom.resLabel.textContent = `${state.frameWidth} × ${state.frameHeight}`;

    if (!frameDom.aspectMenu.classList.contains("open")) {
        frameDom.aspectMenu.innerHTML = Object.entries(FRAME_PRESETS).map(([key, group]) => `
        <div class="valve-option ${key === state.frameAspect ? "is-selected" : ""}" data-aspect="${key}">
          <span>${group.label}</span>
          <span>${key === state.frameAspect ? "✓" : ""}</span>
        </div>
      `).join("");

        frameDom.aspectMenu.querySelectorAll(".valve-option").forEach(opt => {
            opt.addEventListener("click", (e) => {
                e.stopPropagation();
                state.frameAspect = opt.dataset.aspect;
                frameDom.aspectMenu.classList.remove("open");
                frameDom.resMenu.classList.remove("open");
                renderValveMenus();
                frameDom.resMenu.classList.add("open");
            });
        });
    }

    if (!frameDom.resMenu.classList.contains("open")) {
        const list = FRAME_PRESETS[state.frameAspect]?.resolutions || [];
        frameDom.resMenu.innerHTML = list.map(([w, h]) => {
            const isSel = w === state.frameWidth && h === state.frameHeight;
            return `
          <div class="valve-option ${isSel ? "is-selected" : ""}" data-w="${w}" data-h="${h}">
            <span>${w} × ${h}</span>
            <span>${isSel ? "✓" : ""}</span>
          </div>
        `;
        }).join("");

        frameDom.resMenu.querySelectorAll(".valve-option").forEach(opt => {
            opt.addEventListener("click", async (e) => {
                e.stopPropagation();
                const w = parseInt(opt.dataset.w, 10);
                const h = parseInt(opt.dataset.h, 10);
                closeFrameValveMenus();
                await pushFrameUpdate({ width: w, height: h }, `Resolución del marco: ${w} × ${h}`);
            });
        });
    }
}

function syncFrameUi(fillInputs = false) {
    if (fillInputs || state.frameWidth !== state.lastSyncedFrameW || state.frameHeight !== state.lastSyncedFrameH) {
        state.frameAspect = detectAspectKey(state.frameWidth, state.frameHeight);
        state.lastSyncedFrameW = state.frameWidth;
        state.lastSyncedFrameH = state.frameHeight;
    }
    renderValveMenus();

    if (fillInputs) {
        if (frameDom.inputW) frameDom.inputW.value = state.frameWidth;
        if (frameDom.inputH) frameDom.inputH.value = state.frameHeight;
        if (frameDom.inputTitle) frameDom.inputTitle.value = state.frameTitle;
    }

    document.querySelectorAll(".frame-bg-btn").forEach(btn => {
        const mode = btn.dataset.bgmode || "standby";
        btn.classList.toggle("is-active", state.frameBgMode === mode);
    });

    const chroma = state.frameChromaColor || "#00b140";
    if (frameDom.inputChromaColor && document.activeElement !== frameDom.inputChromaColor) {
        frameDom.inputChromaColor.value = chroma;
    }
    if (frameDom.chromaHexLabel) {
        frameDom.chromaHexLabel.textContent = chroma;
    }
}

async function pushFrameUpdate(fields, noticeMsg) {
    state.ignoreFrameSyncUntil = Date.now() + 1500;
    if (fields.width) {
        state.frameWidth = fields.width;
        state.lastSyncedFrameW = fields.width;
    }
    if (fields.height) {
        state.frameHeight = fields.height;
        state.lastSyncedFrameH = fields.height;
    }
    if (typeof fields.title === "string") state.frameTitle = fields.title;
    if (typeof fields.bgMode === "string") {
        state.frameBgMode = fields.bgMode;
        state.frameStandby = fields.bgMode === "standby";
    } else if (typeof fields.standby === "boolean") {
        state.frameStandby = fields.standby;
        state.frameBgMode = fields.standby ? "standby" : "tinted";
    }
    if (typeof fields.chromaColor === "string") state.frameChromaColor = fields.chromaColor;

    syncFrameUi(true);

    const params = new URLSearchParams();
    if (fields.width) params.set("width", String(fields.width));
    if (fields.height) params.set("height", String(fields.height));
    if (typeof fields.title === "string") params.set("title", fields.title);
    if (typeof fields.bgMode === "string") {
        params.set("bgMode", fields.bgMode);
        params.set("standby", String(fields.bgMode === "standby"));
    } else if (typeof fields.standby === "boolean") {
        params.set("standby", String(fields.standby));
    }
    if (typeof fields.chromaColor === "string") params.set("chromaColor", fields.chromaColor);

    const data = await fetchJson(`/frame?${params.toString()}`);
    if (data && noticeMsg) setNotice(noticeMsg);
}

frameDom.aspectTrigger?.addEventListener("click", (e) => {
    e.stopPropagation();
    closeChatValveMenus();
    frameDom.resMenu?.classList.remove("open");
    frameDom.aspectMenu?.classList.toggle("open");
});

frameDom.resTrigger?.addEventListener("click", (e) => {
    e.stopPropagation();
    closeChatValveMenus();
    frameDom.aspectMenu?.classList.remove("open");
    frameDom.resMenu?.classList.toggle("open");
});

document.getElementById("btn-apply-custom-res")?.addEventListener("click", async () => {
    const w = Math.max(160, Math.min(3840, parseInt(frameDom.inputW.value, 10) || 1280));
    const h = Math.max(120, Math.min(2160, parseInt(frameDom.inputH.value, 10) || 720));
    await pushFrameUpdate({ width: w, height: h }, `Resolución personalizada: ${w} × ${h}`);
});

document.getElementById("btn-save-frame-title")?.addEventListener("click", async () => {
    const title = frameDom.inputTitle.value.trim() || "Wolfy Game.exe";
    await pushFrameUpdate({ title }, "Título del marco actualizado");
});

document.querySelectorAll(".frame-bg-btn").forEach(btn => {
    btn.addEventListener("click", async () => {
        const bgMode = btn.dataset.bgmode || "standby";
        const labels = {
            standby: "Interior del marco: Negro + Reloj de arena",
            tinted: "Interior del marco: Transparente (Tema)",
            empty: "Interior del marco: Vacío (Juego debajo en OBS)",
            chroma: "Interior del marco: Chroma Key"
        };
        await pushFrameUpdate({ bgMode }, labels[bgMode] || "Interior del marco actualizado");
    });
});

frameDom.inputChromaColor?.addEventListener("input", () => {
    state.ignoreFrameSyncUntil = Date.now() + 2000;
    state.frameChromaColor = frameDom.inputChromaColor.value;
    if (frameDom.chromaHexLabel) frameDom.chromaHexLabel.textContent = frameDom.inputChromaColor.value;
});

frameDom.inputChromaColor?.addEventListener("change", async () => {
    const color = frameDom.inputChromaColor.value;
    await pushFrameUpdate({ bgMode: "chroma", chromaColor: color }, `Chroma Key: ${color}`);
});

document.querySelectorAll(".frame-chroma-preset").forEach(btn => {
    btn.addEventListener("click", async () => {
        const color = btn.dataset.color || "#00b140";
        await pushFrameUpdate({ bgMode: "chroma", chromaColor: color }, `Chroma Key: ${color}`);
    });
});

// Controles de Chat MSN y Selector de tamaños estilo Valve
const CHAT_SIZE_PRESETS = {
    compact: {
        label: "Compacto (Solo chat)",
        sizes: [
            { w: 250, h: 340, tag: "Mini lateral" },
            { w: 280, h: 400, tag: "Compacto" },
            { w: 300, h: 500, tag: "Columna alta" },
            { w: 320, h: 260, tag: "Caja chica" }
        ]
    },
    standard: {
        label: "Estándar (MSN Clásico)",
        sizes: [
            { w: 360, h: 440, tag: "Clásico" },
            { w: 400, h: 520, tag: "Mediano" },
            { w: 440, h: 600, tag: "Alto" }
        ]
    },
    wide: {
        label: "Ancho (Just Chatting)",
        sizes: [
            { w: 520, h: 420, tag: "Ancho" },
            { w: 640, h: 480, tag: "Just Chatting" },
            { w: 780, h: 540, tag: "Protagonista" }
        ]
    },
    banner: {
        label: "Horizontal (Franja)",
        sizes: [
            { w: 680, h: 240, tag: "Franja media" },
            { w: 920, h: 260, tag: "Franja ancha" },
            { w: 1150, h: 280, tag: "Barra inferior" }
        ]
    }
};

const chatDom = {
    twStatus: document.getElementById("chat-tw-status"),
    kkStatus: document.getElementById("chat-kk-status"),
    emotesCount: document.getElementById("chat-emotes-count"),
    inTwitch: document.getElementById("input-chat-twitch"),
    inKick: document.getElementById("input-chat-kick"),
    catTrigger: document.getElementById("btn-chat-cat-trigger"),
    catLabel: document.getElementById("chat-cat-current-label"),
    catMenu: document.getElementById("chat-cat-menu"),
    sizeTrigger: document.getElementById("btn-chat-size-trigger"),
    sizeLabel: document.getElementById("chat-size-current-label"),
    sizeMenu: document.getElementById("chat-size-menu"),
    inW: document.getElementById("input-chat-width"),
    inH: document.getElementById("input-chat-height"),
    inFont: document.getElementById("input-chat-font"),
    inTitle: document.getElementById("input-chat-title"),
    avatarCurrent: document.getElementById("chat-avatar-current"),
    channelAvatarState: document.getElementById("chat-channel-avatar-state"),
    inAvatarFile: document.getElementById("input-chat-avatar-file"),
    soundCurrent: document.getElementById("chat-sound-current"),
    volLabel: document.getElementById("chat-vol-label"),
    inVol: document.getElementById("input-chat-vol"),
    inCooldown: document.getElementById("input-chat-cooldown"),
    inFile: document.getElementById("input-chat-sound-file"),
    btnHideAll: document.getElementById("btn-chat-vis-hide-all"),
    btnOnlyAvatar: document.getElementById("btn-chat-vis-only-avatar"),
    btnShowAll: document.getElementById("btn-chat-vis-show-all")
};

function detectChatSizeCategory(w, h) {
    for (const [key, group] of Object.entries(CHAT_SIZE_PRESETS)) {
        if (group.sizes.some(item => item.w === w && item.h === h)) return key;
    }
    return state.chatSizeCategory in CHAT_SIZE_PRESETS ? state.chatSizeCategory : "standard";
}

function closeChatValveMenus() {
    chatDom.catMenu?.classList.remove("open");
    chatDom.sizeMenu?.classList.remove("open");
}

function renderChatValveMenus() {
    if (!chatDom.catMenu || !chatDom.sizeMenu) return;

    chatDom.catLabel.textContent = CHAT_SIZE_PRESETS[state.chatSizeCategory]?.label || "Estándar (MSN Clásico)";
    chatDom.sizeLabel.textContent = `${state.chatWidth} × ${state.chatHeight}`;

    if (!chatDom.catMenu.classList.contains("open")) {
        chatDom.catMenu.innerHTML = Object.entries(CHAT_SIZE_PRESETS).map(([key, group]) => `
        <div class="valve-option ${key === state.chatSizeCategory ? "is-selected" : ""}" data-cat="${key}">
          <span>${group.label}</span>
          <span>${key === state.chatSizeCategory ? "✓" : ""}</span>
        </div>
      `).join("");

        chatDom.catMenu.querySelectorAll(".valve-option").forEach(opt => {
            opt.addEventListener("click", (e) => {
                e.stopPropagation();
                state.chatSizeCategory = opt.dataset.cat;
                chatDom.catMenu.classList.remove("open");
                chatDom.sizeMenu.classList.remove("open");
                renderChatValveMenus();
                chatDom.sizeMenu.classList.add("open");
            });
        });
    }

    if (!chatDom.sizeMenu.classList.contains("open")) {
        const list = CHAT_SIZE_PRESETS[state.chatSizeCategory]?.sizes || [];
        chatDom.sizeMenu.innerHTML = list.map(item => {
            const isSel = item.w === state.chatWidth && item.h === state.chatHeight;
            return `
          <div class="valve-option ${isSel ? "is-selected" : ""}" data-w="${item.w}" data-h="${item.h}">
            <span>${item.w} × ${item.h} (${item.tag})</span>
            <span>${isSel ? "✓" : ""}</span>
          </div>
        `;
        }).join("");

        chatDom.sizeMenu.querySelectorAll(".valve-option").forEach(opt => {
            opt.addEventListener("click", async (e) => {
                e.stopPropagation();
                const w = parseInt(opt.dataset.w, 10);
                const h = parseInt(opt.dataset.h, 10);
                closeChatValveMenus();
                if (chatDom.inW) chatDom.inW.value = w;
                if (chatDom.inH) chatDom.inH.value = h;
                await pushChatConfig({ width: w, height: h }, `Tamaño del chat: ${w} × ${h}`);
            });
        });
    }
}

chatDom.catTrigger?.addEventListener("click", (e) => {
    e.stopPropagation();
    closeFrameValveMenus();
    chatDom.sizeMenu?.classList.remove("open");
    chatDom.catMenu?.classList.toggle("open");
});

chatDom.sizeTrigger?.addEventListener("click", (e) => {
    e.stopPropagation();
    closeFrameValveMenus();
    chatDom.catMenu?.classList.remove("open");
    chatDom.sizeMenu?.classList.toggle("open");
});

document.addEventListener("click", () => {
    closeFrameValveMenus();
    closeChatValveMenus();
});

function playClassicMsnPreview(volume01) {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        if (!state.previewAudioCtx) state.previewAudioCtx = new AudioCtx();
        const ctx = state.previewAudioCtx;
        if (ctx.state === "suspended") ctx.resume().catch(() => {});

        const now = ctx.currentTime;
        const notes = [880, 1174.66, 1567.98];
        notes.forEach((freq, i) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "triangle";
            osc.frequency.setValueAtTime(freq, now + i * 0.08);
            gain.gain.setValueAtTime(0.0001, now + i * 0.08);
            gain.gain.exponentialRampToValueAtTime(Math.max(0.01, volume01 * 0.25), now + i * 0.08 + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.08 + 0.28);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + i * 0.08);
            osc.stop(now + i * 0.08 + 0.3);
        });
    } catch { }
}

function syncChatUi(fillInputs = false, rawData = null) {
    if (fillInputs || state.chatWidth !== state.lastSyncedChatW || state.chatHeight !== state.lastSyncedChatH) {
        state.chatSizeCategory = detectChatSizeCategory(state.chatWidth, state.chatHeight);
        state.lastSyncedChatW = state.chatWidth;
        state.lastSyncedChatH = state.chatHeight;
    }
    renderChatValveMenus();

    if (rawData && chatDom.twStatus) {
        if (rawData.chatTwitchConnected) {
            chatDom.twStatus.textContent = `Conectado (#${state.chatTwitchChannel})`;
            chatDom.twStatus.style.color = "#1f8b4c";
        } else if (rawData.chatTwitchError) {
            chatDom.twStatus.textContent = rawData.chatTwitchError;
            chatDom.twStatus.style.color = "#c1121f";
        } else {
            chatDom.twStatus.textContent = state.chatTwitchChannel ? "Conectando..." : "Sin canal";
            chatDom.twStatus.style.color = "";
        }
    }

    if (rawData && chatDom.kkStatus) {
        if (rawData.chatKickConnected) {
            chatDom.kkStatus.textContent = `Conectado (${state.chatKickChannel})`;
            chatDom.kkStatus.style.color = "#1f8b4c";
        } else if (rawData.chatKickError) {
            chatDom.kkStatus.textContent = rawData.chatKickError;
            chatDom.kkStatus.style.color = "#c1121f";
        } else {
            chatDom.kkStatus.textContent = state.chatKickChannel ? "Conectando..." : "Sin canal";
            chatDom.kkStatus.style.color = "";
        }
    }

    if (rawData && chatDom.emotesCount && typeof rawData.chatEmotesCount === "number") {
        chatDom.emotesCount.textContent = String(rawData.chatEmotesCount);
    }

    if (chatDom.avatarCurrent) {
        chatDom.avatarCurrent.textContent = state.chatAvatarFileName || "Ninguna";
    }

    if (chatDom.channelAvatarState) {
        chatDom.channelAvatarState.textContent = state.chatChannelAvatarUrl
            ? "Avatar del canal listo"
            : "Sin avatar de canal detectado";
    }

    if (chatDom.soundCurrent) {
        chatDom.soundCurrent.textContent = state.chatSoundFileName
            ? state.chatSoundFileName
            : "Timbre MSN clásico (integrado)";
    }

    if (fillInputs) {
        if (chatDom.inTwitch) chatDom.inTwitch.value = state.chatTwitchChannel;
        if (chatDom.inKick) chatDom.inKick.value = state.chatKickChannel;
        if (chatDom.inW) chatDom.inW.value = state.chatWidth;
        if (chatDom.inH) chatDom.inH.value = state.chatHeight;
        if (chatDom.inFont) chatDom.inFont.value = state.chatFontSize;
        if (chatDom.inTitle) chatDom.inTitle.value = state.chatHeaderTitle;
        if (chatDom.inVol) chatDom.inVol.value = state.chatSoundVolume;
        if (chatDom.volLabel) chatDom.volLabel.textContent = String(state.chatSoundVolume);
        if (chatDom.inCooldown) chatDom.inCooldown.value = state.chatSoundCooldownMs;
    }

    const visMap = {
        showMenuBar: state.chatShowMenuBar,
        showToolBar: state.chatShowToolBar,
        showContactBar: state.chatShowContactBar,
        showNoticeBanner: state.chatShowNoticeBanner,
        showCompose: state.chatShowCompose,
        showAvatar: state.chatShowAvatar
    };

    document.querySelectorAll(".chat-vis-btn").forEach(btn => {
        const currentVal = visMap[btn.dataset.prop] !== false;
        btn.classList.toggle("is-active", (btn.dataset.val === "true") === currentVal);
    });

    const panelsHidden = !state.chatShowMenuBar && !state.chatShowToolBar && !state.chatShowContactBar && !state.chatShowNoticeBanner && !state.chatShowCompose;
    const allShown = state.chatShowMenuBar && state.chatShowToolBar && state.chatShowContactBar && state.chatShowNoticeBanner && state.chatShowCompose && state.chatShowAvatar;

    chatDom.btnHideAll?.classList.toggle("is-active", panelsHidden && !state.chatShowAvatar);
    chatDom.btnOnlyAvatar?.classList.toggle("is-active", panelsHidden && state.chatShowAvatar);
    chatDom.btnShowAll?.classList.toggle("is-active", allShown);

    document.querySelectorAll(".chat-avatar-mode-btn").forEach(btn => {
        btn.classList.toggle("is-active", btn.dataset.mode === (state.chatAvatarMode || "default"));
    });

    document.querySelectorAll(".chat-skin-btn").forEach(btn => {
        btn.classList.toggle("is-active", (btn.dataset.global === "true") === state.chatUseGlobalSkin);
    });

    document.querySelectorAll(".chat-sound-toggle").forEach(btn => {
        btn.classList.toggle("is-active", (btn.dataset.enabled === "true") === state.chatSoundEnabled);
    });
}

async function pushChatConfig(paramsObj, noticeMsg) {
    state.ignoreChatSyncUntil = Date.now() + 1500;

    if (typeof paramsObj.width === "number") {
        state.chatWidth = paramsObj.width;
        state.lastSyncedChatW = paramsObj.width;
    }
    if (typeof paramsObj.height === "number") {
        state.chatHeight = paramsObj.height;
        state.lastSyncedChatH = paramsObj.height;
    }
    if (typeof paramsObj.fontSize === "number") state.chatFontSize = paramsObj.fontSize;
    if (typeof paramsObj.headerTitle === "string") state.chatHeaderTitle = paramsObj.headerTitle;
    if (typeof paramsObj.twitchChannel === "string") state.chatTwitchChannel = paramsObj.twitchChannel;
    if (typeof paramsObj.kickChannel === "string") state.chatKickChannel = paramsObj.kickChannel;
    if (typeof paramsObj.soundEnabled === "boolean") state.chatSoundEnabled = paramsObj.soundEnabled;
    if (typeof paramsObj.soundVolume === "number") state.chatSoundVolume = paramsObj.soundVolume;
    if (typeof paramsObj.soundCooldownMs === "number") state.chatSoundCooldownMs = paramsObj.soundCooldownMs;
    if (typeof paramsObj.useGlobalSkin === "boolean") state.chatUseGlobalSkin = paramsObj.useGlobalSkin;
    if (typeof paramsObj.showMenuBar === "boolean") state.chatShowMenuBar = paramsObj.showMenuBar;
    if (typeof paramsObj.showToolBar === "boolean") state.chatShowToolBar = paramsObj.showToolBar;
    if (typeof paramsObj.showContactBar === "boolean") state.chatShowContactBar = paramsObj.showContactBar;
    if (typeof paramsObj.showNoticeBanner === "boolean") state.chatShowNoticeBanner = paramsObj.showNoticeBanner;
    if (typeof paramsObj.showCompose === "boolean") state.chatShowCompose = paramsObj.showCompose;
    if (typeof paramsObj.showAvatar === "boolean") state.chatShowAvatar = paramsObj.showAvatar;
    if (typeof paramsObj.avatarMode === "string") state.chatAvatarMode = paramsObj.avatarMode;

    syncChatUi(false);

    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(paramsObj)) {
        params.set(k, String(v));
    }

    const data = await fetchJson(`/chat/config?${params.toString()}`);
    if (data) {
        renderState(data);
        if (noticeMsg) setNotice(noticeMsg);
    }
}

chatDom.btnHideAll?.addEventListener("click", async () => {
    await pushChatConfig({
        showMenuBar: false,
        showToolBar: false,
        showContactBar: false,
        showNoticeBanner: false,
        showCompose: false,
        showAvatar: false
    }, "Modo ultra compacto: todos los paneles ocultos");
});

chatDom.btnOnlyAvatar?.addEventListener("click", async () => {
    await pushChatConfig({
        showMenuBar: false,
        showToolBar: false,
        showContactBar: false,
        showNoticeBanner: false,
        showCompose: false,
        showAvatar: true
    }, "Modo Solo imagen: chat y foto de perfil visibles");
});

chatDom.btnShowAll?.addEventListener("click", async () => {
    await pushChatConfig({
        showMenuBar: true,
        showToolBar: true,
        showContactBar: true,
        showNoticeBanner: true,
        showCompose: true,
        showAvatar: true
    }, "Todos los elementos del chat visibles");
});

document.querySelectorAll(".chat-vis-btn").forEach(btn => {
    btn.addEventListener("click", async () => {
        const prop = btn.dataset.prop;
        const val = btn.dataset.val === "true";
        const labels = {
            showMenuBar: "Barra de menú",
            showToolBar: "Barra de herramientas",
            showContactBar: "Barra de contacto",
            showNoticeBanner: "Aviso de seguridad",
            showCompose: "Caja de escritura baja",
            showAvatar: "Ícono de perfil"
        };
        await pushChatConfig({ [prop]: val }, `${labels[prop] || prop}: ${val ? "Visible" : "Oculto"}`);
    });
});

document.querySelectorAll(".chat-avatar-mode-btn").forEach(btn => {
    btn.addEventListener("click", async () => {
        const mode = btn.dataset.mode;
        if (mode === "custom" && !state.chatAvatarFileName) {
            setNotice("Sube primero una foto personalizada o selecciona otra opción");
            return;
        }
        const labels = {
            default: "Ícono virtual MSN (Verde)",
            custom: "Foto personalizada",
            channel: "Avatar automático del canal"
        };
        await pushChatConfig({ avatarMode: mode, showAvatar: true }, `Perfil: ${labels[mode] || mode}`);
    });
});

document.getElementById("btn-upload-chat-avatar")?.addEventListener("click", async () => {
    const file = chatDom.inAvatarFile?.files?.[0];
    if (!file) {
        setNotice("Selecciona primero una imagen (.png, .jpg, .webp, .gif)");
        return;
    }
    if (file.size > 5 * 1024 * 1024) {
        setNotice("La imagen supera el máximo permitido de 5 MB");
        return;
    }

    setNotice("Subiendo foto de perfil...", 0);
    try {
        const res = await fetch(`${CONFIG.baseUrl}/chat/avatar?name=${encodeURIComponent(file.name)}`, {
            method: "POST",
            headers: { "Content-Type": file.type || "image/png" },
            body: file
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        renderState(data);
        chatDom.inAvatarFile.value = "";
        setNotice(`Foto de perfil aplicada: ${file.name}`);
    } catch {
        setNotice("Error al subir la foto de perfil");
    }
});

document.getElementById("btn-refresh-channel-avatar")?.addEventListener("click", async () => {
    setNotice("Obteniendo avatar del canal...", 0);
    const data = await fetchJson("/chat/avatar/refresh", { method: "POST" });
    if (data) {
        renderState(data);
        setNotice(data.chatChannelAvatarUrl ? "Avatar del canal actualizado" : "No se encontró avatar para el canal configurado");
    }
});

document.getElementById("btn-save-chat-conn")?.addEventListener("click", async () => {
    await pushChatConfig({
        twitchChannel: chatDom.inTwitch.value.trim(),
        kickChannel: chatDom.inKick.value.trim()
    }, "Canales de chat guardados");
});

document.getElementById("btn-apply-chat-custom-res")?.addEventListener("click", async () => {
    const w = Math.max(240, Math.min(1200, parseInt(chatDom.inW.value, 10) || 360));
    const h = Math.max(200, Math.min(1080, parseInt(chatDom.inH.value, 10) || 440));
    const fontSize = Math.max(10, Math.min(28, parseInt(chatDom.inFont.value, 10) || 12));
    if (chatDom.inW) chatDom.inW.value = w;
    if (chatDom.inH) chatDom.inH.value = h;
    if (chatDom.inFont) chatDom.inFont.value = fontSize;
    await pushChatConfig({ width: w, height: h, fontSize }, `Tamaño personalizado: ${w} × ${h} (${fontSize}px)`);
});

document.getElementById("btn-save-chat-layout")?.addEventListener("click", async () => {
    const w = Math.max(240, Math.min(1200, parseInt(chatDom.inW.value, 10) || 360));
    const h = Math.max(200, Math.min(1080, parseInt(chatDom.inH.value, 10) || 440));
    const fontSize = Math.max(10, Math.min(28, parseInt(chatDom.inFont.value, 10) || 12));
    await pushChatConfig({
        width: w,
        height: h,
        fontSize,
        headerTitle: chatDom.inTitle.value.trim() || "Conversación - Stream Chat"
    }, "Tamaño y título del chat actualizados");
});

document.querySelectorAll(".chat-skin-btn").forEach(btn => {
    btn.addEventListener("click", async () => {
        const useGlobalSkin = btn.dataset.global === "true";
        await pushChatConfig({ useGlobalSkin }, useGlobalSkin ? "Chat sincronizado con skins Wolfy FM" : "Tema MSN Clásico activado");
    });
});

document.querySelectorAll(".chat-sound-toggle").forEach(btn => {
    btn.addEventListener("click", async () => {
        const soundEnabled = btn.dataset.enabled === "true";
        await pushChatConfig({ soundEnabled }, soundEnabled ? "Sonido del chat activado" : "Sonido del chat silenciado");
    });
});

chatDom.inVol?.addEventListener("input", () => {
    if (chatDom.volLabel) chatDom.volLabel.textContent = chatDom.inVol.value;
});

chatDom.inVol?.addEventListener("change", async () => {
    await pushChatConfig({ soundVolume: parseInt(chatDom.inVol.value, 10) || 0 }, `Volumen del chat: ${chatDom.inVol.value}%`);
});

chatDom.inCooldown?.addEventListener("change", async () => {
    const ms = Math.max(0, Math.min(15000, parseInt(chatDom.inCooldown.value, 10) || 0));
    await pushChatConfig({ soundCooldownMs: ms }, `Cooldown de sonido: ${ms} ms`);
});

document.getElementById("btn-upload-chat-sound")?.addEventListener("click", async () => {
    const file = chatDom.inFile?.files?.[0];
    if (!file) {
        setNotice("Selecciona primero un archivo de audio (.mp3, .wav, .ogg)");
        return;
    }
    if (file.size > 5 * 1024 * 1024) {
        setNotice("El audio supera el máximo permitido de 5 MB");
        return;
    }

    setNotice("Subiendo sonido local...", 0);
    try {
        const res = await fetch(`${CONFIG.baseUrl}/chat/sound?name=${encodeURIComponent(file.name)}`, {
            method: "POST",
            headers: { "Content-Type": file.type || "audio/mpeg" },
            body: file
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        renderState(data);
        chatDom.inFile.value = "";
        setNotice(`Sonido cargado: ${file.name}`);
    } catch {
        setNotice("Error al subir el sonido (verifica que el puente esté abierto)");
    }
});

document.getElementById("btn-reset-chat-sound")?.addEventListener("click", async () => {
    const data = await fetchJson("/chat/sound/reset", { method: "POST" });
    if (data) {
        renderState(data);
        setNotice("Restaurado el timbre MSN clásico");
    }
});

document.getElementById("btn-preview-chat-sound")?.addEventListener("click", () => {
    const vol = Math.max(0, Math.min(1, (parseInt(chatDom.inVol?.value || "75", 10) || 0) / 100));
    if (state.chatSoundFileName) {
        const audio = new Audio(`${CONFIG.baseUrl}/chat/sound?v=${state.chatSoundVersion}`);
        audio.volume = vol;
        audio.play().catch(() => setNotice("No se pudo reproducir el audio"));
    } else {
        playClassicMsnPreview(vol);
        setNotice("Reproduciendo timbre MSN clásico");
    }
});

document.getElementById("btn-chat-reload-emotes")?.addEventListener("click", async () => {
    setNotice("Actualizando emotes de 7TV y BTTV...", 0);
    const data = await fetchJson("/chat/emotes/reload", { method: "POST" });
    if (data) {
        renderState(data);
        setNotice(`Emotes cargados: ${data.chatEmotesCount ?? 0} (7TV + BTTV)`);
    }
});

document.getElementById("btn-chat-nudge")?.addEventListener("click", async () => {
    await fetchJson("/chat/nudge?author=Wolfy&platform=twitch", { method: "POST" });
    setNotice("⚡ ¡Zumbido enviado al chat MSN!");
});

document.getElementById("btn-chat-test")?.addEventListener("click", async () => {
    await fetchJson("/chat/push", {
        method: "POST",
        body: JSON.stringify({
            platform: "twitch",
            author: "WolfyViewer",
            text: "¡Hola! Probando emotes Kappa LUL catJAM",
            emotes: "25:23-27/425618:29-31",
            color: "#772ce8",
            badge: "VIP"
        })
    });
    setNotice("Mensaje de prueba con emotes enviado");
});

document.getElementById("btn-chat-clear")?.addEventListener("click", async () => {
    await fetchJson("/chat/clear", { method: "POST" });
    setNotice("Historial del chat limpiado");
});

syncFrameUi(true);
syncChatUi(true);

// =========================================================================
// GESTOR DE PERFILES (DUPLICAR, REORDENAR Y ÚLTIMO PERFIL CARGADO)
// =========================================================================
const profilesDom = {
    list: document.getElementById("profiles-list"),
    btnCreateTop: document.getElementById("btn-profile-create-top"),
    btnCreateBottom: document.getElementById("btn-profile-create-bottom"),
    tabBtnLastProfile: document.getElementById("tab-btn-last-profile"),
    lastProfileContainer: document.getElementById("last-profile-container"),
    btnExport: document.getElementById("btn-profiles-export"),
    btnImport: document.getElementById("btn-profiles-import"),
    inputImport: document.getElementById("input-profiles-import")
};

let cachedProfiles = [];
let editingProfileId = null;
let draggedProfileId = null;
let lastLoadedProfileId = (() => {
    try { return localStorage.getItem(LAST_PROFILE_KEY) || ""; } catch { return ""; }
})();

const BASE_WIDGET_LABELS = {
    player: "Wolfy FM",
    counter: "Wolfy Stats",
    frame: "Marco de Juego",
    chat: "Chat MSN",
    expositor: "Expositor",
    alerts: "Alertas"
};

function resolveWidgetDisplayName(w) {
    if (!w) return "Panel";
    if (w.type === "expositor") {
        const custom = (w.expositorCustomTitle || w.expositorTitle || "").trim();
        return custom || (Number(w.expositorIndex) > 1 ? `Imagen ${w.expositorIndex}` : "Expositor");
    }
    if (BASE_WIDGET_LABELS[w.type]) return BASE_WIDGET_LABELS[w.type];
    const plugins = window.WolfyPlugins?.all || window.WolfyPlugins?.list || [];
    for (const p of plugins) {
        const found = (p.widgets || []).find(pw => pw.type === w.type);
        if (found) return found.shortLabel || found.label || w.type;
    }
    return w.type;
}

function setLastLoadedProfile(profileId) {
    if (!profileId) return;
    lastLoadedProfileId = profileId;
    try { localStorage.setItem(LAST_PROFILE_KEY, profileId); } catch { }
    renderLastProfileTab();
    if (!editingProfileId) renderProfilesList();
}

async function copyProfileObsPath(prof) {
    const targetPath = prof.filePath || `profiles/${prof.fileName}`;
    let copied = false;
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(targetPath);
            copied = true;
        }
    } catch { }
    if (!copied) {
        const ta = document.createElement("textarea");
        ta.value = targetPath;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); copied = true; } catch { }
        ta.remove();
    }
    setNotice(copied ? `Ruta OBS copiada: ${targetPath}` : `Ruta: ${targetPath}`, 4000);
}

function openProfileEditor(prof) {
    setLastLoadedProfile(prof.id);
    window.open(`profiles/${encodeURIComponent(prof.fileName)}?edit=1`, "_blank");
    setNotice(`Editando ${prof.name} • Usa clic derecho para añadir paneles y arrastrar`, 4000);
}

async function duplicateProfileById(prof) {
    const data = await fetchJson("/profiles/duplicate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: prof.id })
    });
    if (data && data.ok && Array.isArray(data.profiles)) {
        cachedProfiles = data.profiles;
        renderProfilesList();
        renderLastProfileTab();
        setNotice(`Perfil duplicado: ${data.profile?.name || `${prof.name} (copia)`}`, 3600);
    } else {
        setNotice("No se pudo duplicar el perfil (verifica StreamMediaBridge.exe)");
    }
}

async function persistProfilesOrder() {
    const order = cachedProfiles.map(p => p.id);
    const data = await fetchJson("/profiles/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order })
    });
    if (data && Array.isArray(data.profiles)) {
        cachedProfiles = data.profiles;
        renderProfilesList();
        renderLastProfileTab();
    }
}

function moveProfileStep(profileId, direction) {
    const idx = cachedProfiles.findIndex(p => p.id === profileId);
    if (idx < 0) return;
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= cachedProfiles.length) return;

    const [moved] = cachedProfiles.splice(idx, 1);
    cachedProfiles.splice(targetIdx, 0, moved);
    renderProfilesList();
    void persistProfilesOrder();
}

function reorderProfilesByDrop(fromId, targetId) {
    if (!fromId || !targetId || fromId === targetId) return;
    const fromIdx = cachedProfiles.findIndex(p => p.id === fromId);
    const targetIdx = cachedProfiles.findIndex(p => p.id === targetId);
    if (fromIdx < 0 || targetIdx < 0) return;

    const [moved] = cachedProfiles.splice(fromIdx, 1);
    cachedProfiles.splice(targetIdx, 0, moved);
    renderProfilesList();
    void persistProfilesOrder();
}

function renderLastProfileTab() {
    const prof = cachedProfiles.find(p => p.id === lastLoadedProfileId) || null;

    if (profilesDom.tabBtnLastProfile) {
        profilesDom.tabBtnLastProfile.textContent = prof ? `Último: ${prof.name}` : "Último perfil";
        profilesDom.tabBtnLastProfile.title = prof
            ? `Último perfil cargado: ${prof.name} (${prof.width} × ${prof.height})`
            : "Último perfil cargado";
    }

    if (!profilesDom.lastProfileContainer) return;

    if (!prof) {
        profilesDom.lastProfileContainer.innerHTML = `<div class="profiles-empty">Todavía no se ha cargado ningún perfil. Abre uno con <strong>Editar perfil</strong> o cárgalo en OBS.</div>`;
        return;
    }

    const widgets = Array.isArray(prof.widgets) ? prof.widgets : [];
    const sortedWidgets = [...widgets].sort((a, b) => (b.zIndex || 1) - (a.zIndex || 1));

    const card = document.createElement("div");
    card.className = "last-profile-card";
    card.innerHTML = `
      <div class="last-profile-head">
        <div>
          <div class="last-profile-title">${escapeHtml(prof.name)}</div>
          <div class="profile-meta-line">${prof.width} × ${prof.height} • ${widgets.length} panel${widgets.length === 1 ? "" : "es"} • profiles/${escapeHtml(prof.fileName)}</div>
        </div>
        <div class="last-profile-actions">
          <button type="button" class="win98-btn" id="btn-last-prof-edit">Editar perfil</button>
          <button type="button" class="win98-btn" id="btn-last-prof-copy">Copiar ruta OBS</button>
          <button type="button" class="win98-btn" id="btn-last-prof-dup">Duplicar perfil</button>
          <button type="button" class="win98-btn" id="btn-last-prof-all">Ver todos</button>
        </div>
      </div>
      <div class="last-profile-widgets-title">Paneles en este perfil (${widgets.length})</div>
      <div class="last-profile-widgets" id="last-profile-widgets-list"></div>
    `;

    card.querySelector("#btn-last-prof-edit")?.addEventListener("click", () => openProfileEditor(prof));
    card.querySelector("#btn-last-prof-copy")?.addEventListener("click", () => { void copyProfileObsPath(prof); });
    card.querySelector("#btn-last-prof-dup")?.addEventListener("click", () => { void duplicateProfileById(prof); });
    card.querySelector("#btn-last-prof-all")?.addEventListener("click", () => activateTab("profiles", true));

    const widgetsListEl = card.querySelector("#last-profile-widgets-list");
    if (sortedWidgets.length === 0) {
        widgetsListEl.innerHTML = `<span class="profile-meta-line">Este perfil todavía no tiene paneles añadidos.</span>`;
    } else {
        for (const w of sortedWidgets) {
            const isHidden = w.expositorVisible === false;
            const chip = document.createElement("span");
            chip.className = `last-profile-widget-chip${isHidden ? " is-hidden" : ""}`;
            const flags = [];
            if (w.pinned) flags.push("Fijado");
            if (isHidden) flags.push("Oculto");
            const suffix = flags.length > 0 ? ` • ${flags.join(", ")}` : "";
            chip.textContent = `${resolveWidgetDisplayName(w)} (${Math.round(w.width)}×${Math.round(w.height)})${suffix}`;
            widgetsListEl.appendChild(chip);
        }
    }

    profilesDom.lastProfileContainer.innerHTML = "";
    profilesDom.lastProfileContainer.appendChild(card);
}

function renderProfilesList() {
    if (!profilesDom.list) return;

    if (!Array.isArray(cachedProfiles) || cachedProfiles.length === 0) {
        profilesDom.list.innerHTML = `<div class="profiles-empty">Todavía no hay perfiles creados. Pulsa "+ Perfil nuevo" para generar perfil1.</div>`;
        return;
    }

    profilesDom.list.innerHTML = "";

    cachedProfiles.forEach((prof, index) => {
        const isLast = prof.id === lastLoadedProfileId;
        const row = document.createElement("div");
        row.className = `profile-row${isLast ? " is-last-loaded" : ""}`;
        row.draggable = editingProfileId !== prof.id;
        row.dataset.id = prof.id;

        const grip = document.createElement("span");
        grip.className = "profile-grip";
        grip.textContent = "⋮⋮";
        grip.title = "Arrastra para reorganizar el perfil";

        const info = document.createElement("div");
        info.className = "profile-info";

        if (editingProfileId === prof.id) {
            const input = document.createElement("input");
            input.type = "text";
            input.className = "profile-name-input";
            input.value = prof.name;

            let committed = false;
            const commitRename = async () => {
                if (committed) return;
                committed = true;
                const nextName = input.value.trim();
                editingProfileId = null;
                if (nextName && nextName !== prof.name) {
                    const data = await fetchJson("/profiles/rename", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ id: prof.id, name: nextName })
                    });
                    if (data && Array.isArray(data.profiles)) {
                        cachedProfiles = data.profiles;
                        setNotice(`Perfil renombrado a "${nextName}"`);
                    }
                }
                renderProfilesList();
                renderLastProfileTab();
            };

            input.addEventListener("keydown", (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    commitRename();
                } else if (e.key === "Escape") {
                    committed = true;
                    editingProfileId = null;
                    renderProfilesList();
                }
            });
            input.addEventListener("blur", commitRename);

            info.appendChild(input);
            setTimeout(() => { input.focus(); input.select(); }, 0);
        } else {
            const nameEl = document.createElement("span");
            nameEl.className = "profile-name-display";
            nameEl.title = "Doble clic para renombrar";
            nameEl.textContent = isLast ? `${prof.name} • Último` : prof.name;
            nameEl.addEventListener("dblclick", () => {
                editingProfileId = prof.id;
                renderProfilesList();
            });
            info.appendChild(nameEl);
        }

        const count = Array.isArray(prof.widgets) ? prof.widgets.length : 0;
        const meta = document.createElement("span");
        meta.className = "profile-meta-line";
        meta.textContent = `${prof.width} × ${prof.height} • ${count} panel${count === 1 ? "" : "es"} • profiles/${prof.fileName}`;
        info.appendChild(meta);

        const orderBtns = document.createElement("div");
        orderBtns.className = "profile-order-btns";

        const btnUp = document.createElement("button");
        btnUp.type = "button";
        btnUp.className = "win98-btn profile-mini-btn";
        btnUp.textContent = "▲";
        btnUp.title = "Subir perfil";
        btnUp.disabled = index === 0;
        btnUp.addEventListener("click", (e) => {
            e.stopPropagation();
            moveProfileStep(prof.id, "up");
        });

        const btnDown = document.createElement("button");
        btnDown.type = "button";
        btnDown.className = "win98-btn profile-mini-btn";
        btnDown.textContent = "▼";
        btnDown.title = "Bajar perfil";
        btnDown.disabled = index === cachedProfiles.length - 1;
        btnDown.addEventListener("click", (e) => {
            e.stopPropagation();
            moveProfileStep(prof.id, "down");
        });

        orderBtns.appendChild(btnUp);
        orderBtns.appendChild(btnDown);

        const actions = document.createElement("div");
        actions.className = "profile-actions";

        const btnCopyObs = document.createElement("button");
        btnCopyObs.type = "button";
        btnCopyObs.className = "win98-btn";
        btnCopyObs.textContent = "Copiar ruta OBS";
        btnCopyObs.title = prof.filePath || `profiles/${prof.fileName}`;
        btnCopyObs.addEventListener("click", () => { void copyProfileObsPath(prof); });

        const btnEdit = document.createElement("button");
        btnEdit.type = "button";
        btnEdit.className = "win98-btn";
        btnEdit.textContent = "Editar perfil";
        btnEdit.addEventListener("click", () => openProfileEditor(prof));

        const btnDuplicate = document.createElement("button");
        btnDuplicate.type = "button";
        btnDuplicate.className = "win98-btn";
        btnDuplicate.textContent = "Duplicar";
        btnDuplicate.title = "Crear una copia exacta de este perfil";
        btnDuplicate.addEventListener("click", () => { void duplicateProfileById(prof); });

        const btnDelete = document.createElement("button");
        btnDelete.type = "button";
        btnDelete.className = "win98-btn";
        btnDelete.textContent = "Eliminar";
        btnDelete.addEventListener("click", async () => {
            if (!confirm(`¿Eliminar "${prof.name}" y su archivo ${prof.fileName}?`)) return;
            const data = await fetchJson("/profiles/delete", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: prof.id })
            });
            if (data && Array.isArray(data.profiles)) {
                cachedProfiles = data.profiles;
                if (lastLoadedProfileId === prof.id) {
                    lastLoadedProfileId = "";
                    try { localStorage.removeItem(LAST_PROFILE_KEY); } catch { }
                }
                renderProfilesList();
                renderLastProfileTab();
                setNotice(`Perfil "${prof.name}" eliminado`);
            }
        });

        actions.appendChild(btnCopyObs);
        actions.appendChild(btnEdit);
        actions.appendChild(btnDuplicate);
        actions.appendChild(btnDelete);

        row.appendChild(grip);
        row.appendChild(info);
        row.appendChild(orderBtns);
        row.appendChild(actions);

        row.addEventListener("dragstart", (e) => {
            if (editingProfileId === prof.id) {
                e.preventDefault();
                return;
            }
            draggedProfileId = prof.id;
            if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", prof.id);
            }
        });

        row.addEventListener("dragover", (e) => {
            if (!draggedProfileId) return;
            e.preventDefault();
            row.classList.add("is-drag-over");
        });

        row.addEventListener("dragleave", () => {
            row.classList.remove("is-drag-over");
        });

        row.addEventListener("drop", (e) => {
            e.preventDefault();
            row.classList.remove("is-drag-over");
            const fromId = draggedProfileId || (e.dataTransfer ? e.dataTransfer.getData("text/plain") : "");
            draggedProfileId = null;
            reorderProfilesByDrop(fromId, prof.id);
        });

        row.addEventListener("dragend", () => {
            draggedProfileId = null;
            profilesDom.list.querySelectorAll(".is-drag-over").forEach(el => el.classList.remove("is-drag-over"));
        });

        profilesDom.list.appendChild(row);
    });
}

async function loadProfilesList() {
    const data = await fetchJson("/profiles");
    if (data && Array.isArray(data.profiles)) {
        cachedProfiles = data.profiles;
        if (data.lastLoadedProfileId) {
            lastLoadedProfileId = data.lastLoadedProfileId;
            try { localStorage.setItem(LAST_PROFILE_KEY, lastLoadedProfileId); } catch { }
        }
        if (!editingProfileId) renderProfilesList();
        renderLastProfileTab();
    }
}

async function createNewProfileHandler() {
    const data = await fetchJson("/profiles/create", { method: "POST" });
    if (data && Array.isArray(data.profiles)) {
        cachedProfiles = data.profiles;
        renderProfilesList();
        renderLastProfileTab();
        const createdName = data.profile?.name || "perfil";
        setNotice(`Perfil creado: ${createdName} (overlay\\profiles\\${data.profile?.fileName || ""})`, 3600);
    }
}

profilesDom.btnCreateTop?.addEventListener("click", createNewProfileHandler);
profilesDom.btnCreateBottom?.addEventListener("click", createNewProfileHandler);

function exportProfilesJson(list, fileName) {
    const payload = {
        app: "Wolfy-FM",
        version: 1,
        exportedAt: new Date().toISOString(),
        profiles: list
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

profilesDom.btnExport?.addEventListener("click", () => {
    if (!Array.isArray(cachedProfiles) || cachedProfiles.length === 0) {
        setNotice("No hay perfiles para exportar");
        return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    exportProfilesJson(cachedProfiles, `wolfy_profiles_${stamp}.json`);
    setNotice(`Exportados ${cachedProfiles.length} perfil${cachedProfiles.length === 1 ? "" : "es"} a JSON`, 3200);
});

profilesDom.btnImport?.addEventListener("click", () => {
    if (!profilesDom.inputImport) return;
    profilesDom.inputImport.value = "";
    profilesDom.inputImport.click();
});

profilesDom.inputImport?.addEventListener("change", async () => {
    const file = profilesDom.inputImport.files && profilesDom.inputImport.files[0];
    profilesDom.inputImport.value = "";
    if (!file) return;

    try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const data = await fetchJson("/profiles/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(parsed)
        });

        if (!data || !data.ok) {
            setNotice(data?.error || "No se pudo importar el archivo JSON", 4000);
            return;
        }

        if (Array.isArray(data.profiles)) {
            cachedProfiles = data.profiles;
            renderProfilesList();
            renderLastProfileTab();
        }
        const n = data.importedCount || 0;
        setNotice(`Importado${n === 1 ? "" : "s"} ${n} perfil${n === 1 ? "" : "es"} correctamente`, 3600);
    } catch {
        setNotice("El archivo seleccionado no es un JSON válido", 4000);
    }
});

window.addEventListener("storage", (e) => {
    if (e.key === LAST_PROFILE_KEY && e.newValue) {
        lastLoadedProfileId = e.newValue;
        renderLastProfileTab();
        if (!editingProfileId) renderProfilesList();
    }
});

loadProfilesList();

// =========================================================================
// GESTOR DE PLUGINS INSTALADOS (INSTALAR ZIP, DESINSTALAR Y RECARGAR)
// =========================================================================
const pluginsDom = {
    dropzone: document.getElementById("plugin-dropzone"),
    fileInput: document.getElementById("input-plugin-zip"),
    installStatus: document.getElementById("plugin-install-status"),
    list: document.getElementById("plugins-list"),
    count: document.getElementById("plugins-count"),
    btnReload: document.getElementById("btn-plugins-reload")
};

function escapeHtml(raw) {
    return String(raw ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function setPluginInstallStatus(text, kind = "") {
    if (!pluginsDom.installStatus) return;
    pluginsDom.installStatus.textContent = text;
    pluginsDom.installStatus.classList.remove("is-ok", "is-warn", "is-error");
    if (kind) pluginsDom.installStatus.classList.add(`is-${kind}`);
}

async function handlePluginZipFile(file) {
    if (!file) return;
    const rawName = (file.name || "").trim();
    const mime = (file.type || "").toLowerCase();
    const isArchive = /\.(zip|rar|7z)$/i.test(rawName) || mime.includes("zip") || mime.includes("rar") || mime.includes("7z");
    if (!isArchive) {
        const extMatch = /\.[^.]+$/.exec(rawName);
        const detail = extMatch
            ? `Se detectó "${rawName}" (${extMatch[0]}). Solo se admiten archivos .zip, .rar o .7z.`
            : `"${rawName || "Carpeta"}" no es un archivo comprimido. Comprímelo en .zip, .rar o .7z.`;
        setPluginInstallStatus(detail, "error");
        return;
    }
    if (file.size > 25 * 1024 * 1024) {
        setPluginInstallStatus("El archivo supera el máximo permitido de 25 MB.", "error");
        return;
    }

    setPluginInstallStatus(`Instalando ${file.name}...`, "");
    setNotice(`Instalando plugin (${file.name})...`, 0);

    try {
        const data = await window.WolfyPlugins.installZip(file);
        if (!data) {
            setPluginInstallStatus("No se pudo conectar con StreamMediaBridge.exe.", "error");
            setNotice("Error al instalar plugin");
            return;
        }

        if (data.duplicate) {
            setPluginInstallStatus(data.error || "Este plugin ya está instalado.", "warn");
            setNotice(data.error || "Plugin duplicado (ya instalado)", 4000);
            return;
        }

        if (!data.ok) {
            setPluginInstallStatus(data.error || "No se pudo instalar el archivo .zip.", "error");
            setNotice(data.error || "Error al instalar el plugin", 4000);
            return;
        }

        renderPluginsTab();
        renderSkinsGrid();
        renderOsThemesGrid();
        const msg = `Plugin instalado correctamente: ${data.pluginName || data.pluginId}`;
        setPluginInstallStatus(msg, "ok");
        setNotice(msg, 3600);
    } catch {
        setPluginInstallStatus("Error al instalar el plugin (verifica que el puente esté abierto).", "error");
        setNotice("Error al instalar plugin");
    }
}

async function handleUninstallPlugin(pluginObj) {
    if (!pluginObj || !pluginObj.id) return;
    const label = pluginObj.name || pluginObj.id;
    const confirmed = confirm(
        `¿Desinstalar "${label}"?\n\n` +
        `Si tienes seleccionada una skin o estilo de ventana de este plugin, se restaurará automáticamente a las opciones base de Wolfy FM.`
    );
    if (!confirmed) return;

    setPluginInstallStatus(`Desinstalando ${label}...`, "");
    setNotice(`Desinstalando ${label}...`, 0);

    try {
        const data = await window.WolfyPlugins.uninstall(pluginObj.id);
        if (!data || !data.ok) {
            const err = data?.error || "No se pudo desinstalar el plugin.";
            setPluginInstallStatus(err, "error");
            setNotice(err, 4000);
            return;
        }

        state.ignoreSkinSyncUntil = 0;
        state.ignoreOsSyncUntil = 0;

        if (data.skinReset) {
            state.skinSourceFilter = "default";
            state.skinFilterTouched = false;
            applySkinLocal(data.state?.skin || "default", false);
        }
        if (data.windowStyleReset) {
            state.osSourceFilter = "default";
            state.osFilterTouched = false;
            applyOsStyleLocal(data.state?.windowStyle || "win98", false);
        }

        if (data.state) {
            renderState(data.state);
        }

        renderPluginsTab();
        renderSkinsGrid();
        renderOsThemesGrid();

        const resetParts = [];
        if (data.skinReset) resetParts.push("skin base");
        if (data.windowStyleReset) resetParts.push("estilo de ventana base");

        const msg = resetParts.length > 0
            ? `Plugin "${label}" desinstalado • Restaurado a ${resetParts.join(" y ")}.`
            : `Plugin "${label}" desinstalado correctamente.`;

        setPluginInstallStatus(msg, "ok");
        setNotice(msg, 4200);
    } catch {
        setPluginInstallStatus("Error al desinstalar (verifica StreamMediaBridge.exe).", "error");
        setNotice("Error al desinstalar plugin");
    }
}

if (pluginsDom.dropzone && pluginsDom.fileInput) {
    let zipDragDepth = 0;

    pluginsDom.dropzone.addEventListener("click", () => {
        pluginsDom.fileInput.value = "";
        pluginsDom.fileInput.click();
    });

    pluginsDom.dropzone.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            pluginsDom.fileInput.value = "";
            pluginsDom.fileInput.click();
        }
    });

    pluginsDom.fileInput.addEventListener("change", () => {
        const file = pluginsDom.fileInput.files && pluginsDom.fileInput.files[0];
        pluginsDom.fileInput.value = "";
        if (file) void handlePluginZipFile(file);
    });

    pluginsDom.dropzone.addEventListener("dragenter", (e) => {
        e.preventDefault();
        e.stopPropagation();
        zipDragDepth++;
        pluginsDom.dropzone.classList.add("is-drag-over");
    });

    pluginsDom.dropzone.addEventListener("dragover", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    });

    pluginsDom.dropzone.addEventListener("dragleave", (e) => {
        e.preventDefault();
        e.stopPropagation();
        zipDragDepth = Math.max(0, zipDragDepth - 1);
        if (zipDragDepth === 0) pluginsDom.dropzone.classList.remove("is-drag-over");
    });

    pluginsDom.dropzone.addEventListener("drop", (e) => {
        e.preventDefault();
        e.stopPropagation();
        zipDragDepth = 0;
        pluginsDom.dropzone.classList.remove("is-drag-over");
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file) void handlePluginZipFile(file);
    });
}

function renderPluginsTab() {
    if (!pluginsDom.list) return;

    const list = window.WolfyPlugins?.all || window.WolfyPlugins?.list || [];
    if (pluginsDom.count) pluginsDom.count.textContent = String(list.length);

    if (!Array.isArray(list) || list.length === 0) {
        pluginsDom.list.innerHTML = `<div class="profiles-empty">No hay plugins instalados. Arrastra un archivo <strong>.zip</strong> arriba o coloca una carpeta en <code>plugins\\</code>.</div>`;
        return;
    }

    pluginsDom.list.innerHTML = "";

    for (const p of list) {
        const card = document.createElement("article");
        card.className = "plugin-card";

        const isEnabled = p.enabled !== false;
        const skins = Array.isArray(p.skins) ? p.skins : [];
        const windowStyles = Array.isArray(p.windowStyles) ? p.windowStyles : [];
        const widgets = Array.isArray(p.widgets) ? p.widgets : [];

        const metaParts = [`ID: ${p.id}`];
        if (p.author) metaParts.push(`Autor: ${p.author}`);
        metaParts.push(`${skins.length} skin${skins.length === 1 ? "" : "s"}`);
        metaParts.push(`${windowStyles.length} estilo${windowStyles.length === 1 ? "" : "s"}`);
        metaParts.push(`${widgets.length} widget${widgets.length === 1 ? "" : "s"}`);

        card.innerHTML = `
          <div class="plugin-card-head">
            <div class="plugin-title-group">
              <div class="plugin-title-row">
                <span class="plugin-name">${escapeHtml(p.name || p.id)}</span>
                <span class="plugin-ver-badge">v${escapeHtml(p.version || "1.0.0")}</span>
              </div>
              <span class="plugin-meta-line">${escapeHtml(metaParts.join(" • "))}</span>
            </div>
            <div class="plugin-card-head-actions">
              <span class="plugin-status-pill ${isEnabled ? "is-enabled" : "is-disabled"}">${isEnabled ? "Activo" : "Deshabilitado"}</span>
              <button type="button" class="win98-btn plugin-uninstall-btn" data-uninstall="${escapeHtml(p.id)}" title="Desinstalar este plugin">Desinstalar</button>
            </div>
          </div>
          ${p.description ? `<p class="plugin-desc">${escapeHtml(p.description)}</p>` : ""}
        `;

        card.querySelector("[data-uninstall]")?.addEventListener("click", () => {
            void handleUninstallPlugin(p);
        });

        if (skins.length > 0) {
            const sec = document.createElement("div");
            sec.className = "plugin-section";
            sec.innerHTML = `<div class="plugin-section-label">Skins (${skins.length}) — clic para aplicar</div>`;
            const chips = document.createElement("div");
            chips.className = "plugin-chips";

            for (const sk of skins) {
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = `win98-btn plugin-chip-btn ${sk.id === state.skin ? "is-active" : ""}`;
                btn.title = `Aplicar skin: ${sk.name}`;
                btn.innerHTML = `<span class="skin-swatch" style="background:${escapeHtml(sk.swatch || "#c0c0c0")};"></span><span>${escapeHtml(sk.name || sk.id)}</span>`;
                btn.addEventListener("click", async () => {
                    state.ignoreSkinSyncUntil = Date.now() + 1500;
                    applySkinLocal(sk.id, true);
                    renderPluginsTab();
                    const data = await fetchJson(`/skin?id=${encodeURIComponent(sk.id)}`);
                    if (data) setNotice(`Skin aplicada: ${sk.name || sk.id}`);
                });
                chips.appendChild(btn);
            }

            sec.appendChild(chips);
            card.appendChild(sec);
        }

        if (windowStyles.length > 0) {
            const sec = document.createElement("div");
            sec.className = "plugin-section";
            sec.innerHTML = `<div class="plugin-section-label">Estilos de ventana (${windowStyles.length}) — clic para aplicar</div>`;
            const chips = document.createElement("div");
            chips.className = "plugin-chips";

            for (const ws of windowStyles) {
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = `win98-btn plugin-chip-btn ${ws.id === state.windowStyle ? "is-active" : ""}`;
                btn.title = `Aplicar estilo de ventana: ${ws.name}`;
                btn.innerHTML = `<span class="skin-swatch" style="background:${escapeHtml(ws.swatch || "#c0c0c0")};"></span><span>${escapeHtml(ws.name || ws.id)}</span>`;
                btn.addEventListener("click", async () => {
                    state.ignoreOsSyncUntil = Date.now() + 1500;
                    applyOsStyleLocal(ws.id, true);
                    renderPluginsTab();
                    const data = await fetchJson(`/window-style?id=${encodeURIComponent(ws.id)}`);
                    if (data) setNotice(`Estilo de ventana: ${ws.name || ws.id}`);
                });
                chips.appendChild(btn);
            }

            sec.appendChild(chips);
            card.appendChild(sec);
        }

        if (widgets.length > 0) {
            const sec = document.createElement("div");
            sec.className = "plugin-section";
            sec.innerHTML = `<div class="plugin-section-label">Widgets (${widgets.length}) — disponibles en Perfiles o sueltos</div>`;
            const chips = document.createElement("div");
            chips.className = "plugin-chips";

            for (const w of widgets) {
                const link = document.createElement("a");
                link.className = "win98-btn plugin-chip-btn";
                link.href = w.src;
                link.target = "_blank";
                link.rel = "noopener";
                link.title = `Abrir ${w.label || w.type} en otra pestaña (${w.src})`;
                link.innerHTML = `<span>${escapeHtml(w.label || w.shortLabel || w.type)}</span><span class="plugin-chip-dim">${w.defW}×${w.defH}</span>`;
                chips.appendChild(link);
            }

            sec.appendChild(chips);
            card.appendChild(sec);
        }

        pluginsDom.list.appendChild(card);
    }
}

pluginsDom.btnReload?.addEventListener("click", async () => {
    pluginsDom.btnReload.disabled = true;
    setNotice("Recargando plugins desde disco...", 0);
    try {
        if (window.WolfyPlugins?.reload) {
            await window.WolfyPlugins.reload();
        } else {
            await fetchJson("/plugins/reload", { method: "POST" });
        }
        renderPluginsTab();
        renderSkinsGrid();
        renderOsThemesGrid();
        const total = (window.WolfyPlugins?.all || []).length;
        setNotice(`Plugins recargados (${total} encontrado${total === 1 ? "" : "s"})`);
    } catch {
        setNotice("Error al recargar plugins (verifica StreamMediaBridge.exe)");
    } finally {
        pluginsDom.btnReload.disabled = false;
    }
});

window.addEventListener("wolfy:plugins-updated", renderPluginsTab);
window.addEventListener("wolfy:skins-updated", renderPluginsTab);
window.addEventListener("wolfy:os-themes-updated", renderPluginsTab);
renderPluginsTab();

// Inicio
applySkinLocal(state.skin, false);
applyOsStyleLocal(state.windowStyle, false);
updateMarqueeButtons();
updateCounterLinkButtons();
const savedTab = (() => {
    try { return localStorage.getItem(ACTIVE_TAB_KEY) || "general"; } catch { return "general"; }
})();
activateTab(savedTab, false);
pollAll();
setInterval(pollAll, CONFIG.pollIntervalMs);
applyPreferencesLocal(state.uiFontScale, state.windowBorderTransparency);