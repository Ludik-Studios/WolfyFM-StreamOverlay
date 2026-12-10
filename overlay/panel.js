const CONFIG = {
    baseUrl: "http://localhost:5123",
    customIconFile: "icon.png",
    pollIntervalMs: 1000
};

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
    skinsGrid: document.getElementById("skins-grid"),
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
    inputTwClientId: document.getElementById("input-tw-client-id"),
    inputTwClientSecret: document.getElementById("input-tw-client-secret"),
    twStatus: document.getElementById("tw-status"),
    twGoalBadge: document.getElementById("tw-goal-badge"),
    inputSlToken: document.getElementById("input-sl-token"),
    slStatus: document.getElementById("sl-status"),
    statusText: document.getElementById("status-text")
};

const state = {
    skin: localStorage.getItem("wolfy_fm_skin") || "classic_gray",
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
    lastSupporter: "Nadie todavía",
    tickerText: "Último follow/sub:",
    hasTwitchCredentials: false,
    formInitialized: false,
    ignoreSkinSyncUntil: 0,
    ignoreMarqueeSyncUntil: 0,
    isPolling: false,
    noticeTimer: null
};

dom.windowIcon.src = DEFAULT_ICON;
const iconPreloader = new Image();
iconPreloader.onload = () => { dom.windowIcon.src = CONFIG.customIconFile; };
iconPreloader.src = CONFIG.customIconFile;

document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
        const target = btn.dataset.tab;
        document.querySelectorAll(".tab-btn").forEach(b => b.classList.toggle("active", b === btn));
        document.querySelectorAll(".tab-pane").forEach(p => p.classList.toggle("active", p.id === `tab-${target}`));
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

function applySkinLocal(skinId) {
    if (!SKINS_CATALOG.some(s => s.id === skinId)) return;
    state.skin = skinId;
    document.documentElement.setAttribute("data-skin", skinId);
    localStorage.setItem("wolfy_fm_skin", skinId);
    renderSkinsGrid();
}

function renderSkinsGrid() {
    dom.skinsGrid.innerHTML = SKINS_CATALOG.map(skin => `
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
            applySkinLocal(id);
            const data = await fetchJson(`/skin?id=${encodeURIComponent(id)}`);
            if (data) setNotice(`Skin aplicada: ${skinObj ? skinObj.name : id}`);
        });
    });
}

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

function renderState(data) {
    dom.bridgePill.textContent = "En línea";
    dom.bridgePill.classList.add("online");
    dom.bridgePill.classList.remove("offline");

    if (data.skin && Date.now() >= state.ignoreSkinSyncUntil && data.skin !== state.skin) {
        applySkinLocal(data.skin);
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

    dom.twGoalBadge.textContent = data.twitchFollowerGoalActive ? "Meta oficial activa" : "";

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

// Eventos: Contador
async function updateCounter(query, noticeMsg) {
    const data = await fetchJson(`/counter?${query}`);
    if (data) {
        renderState(data);
        fillCounterForm();
        if (noticeMsg) setNotice(noticeMsg);
    }
}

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

// Inicio
applySkinLocal(state.skin);
updateMarqueeButtons();
pollAll();
setInterval(pollAll, CONFIG.pollIntervalMs);