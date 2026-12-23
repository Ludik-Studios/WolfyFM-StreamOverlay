const CONFIG = {
    windowTitle: "Wolfy FM",
    customIconFile: "icon.png",
    baseUrl: "http://localhost:5123",
    pollIntervalMs: 500
};

const ASSETS = {
    spotifyIcon: `
    <svg width="15" height="15" viewBox="0 0 16 16">
      <circle cx="8" cy="8" r="7" fill="#1db954" stroke="#000000" stroke-width="1"/>
      <path d="M4.2 6.3 Q8 4.8 11.8 6.5" fill="none" stroke="#000000" stroke-width="1.4" stroke-linecap="round"/>
      <path d="M4.8 8.6 Q8 7.4 11.2 8.8" fill="none" stroke="#000000" stroke-width="1.3" stroke-linecap="round"/>
      <path d="M5.4 10.8 Q8 9.9 10.5 11" fill="none" stroke="#000000" stroke-width="1.2" stroke-linecap="round"/>
    </svg>`,
    youtubeIcon: `
    <svg width="16" height="14" viewBox="0 0 16 14">
      <rect x="1" y="1.5" width="14" height="11" rx="2.5" fill="#ff0000" stroke="#000000" stroke-width="1"/>
      <polygon points="6.5,4.2 6.5,9.8 11.2,7" fill="#ffffff"/>
    </svg>`,
    defaultIcon: "data:image/svg+xml;utf8," + encodeURIComponent(`
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" shape-rendering="crispEdges">
      <rect x="1" y="2" width="14" height="12" fill="#c0c0c0" stroke="#000"/>
      <rect x="3" y="4" width="10" height="6" fill="#000080"/>
      <rect x="5" y="6" width="2" height="2" fill="#00ffff"/>
      <rect x="9" y="6" width="2" height="2" fill="#ff71ce"/>
      <rect x="4" y="11" width="8" height="2" fill="#404040"/>
    </svg>`),
    fallbackCover: "data:image/svg+xml;utf8," + encodeURIComponent(`
    <svg xmlns="http://www.w3.org/2000/svg" width="112" height="112">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#191970"/>
          <stop offset="100%" stop-color="#008080"/>
        </linearGradient>
      </defs>
      <rect width="112" height="112" fill="url(#bg)"/>
      <circle cx="56" cy="52" r="24" fill="#ff71ce"/>
      <line x1="0" y1="80" x2="112" y2="80" stroke="#01cdfe" stroke-width="2"/>
      <line x1="0" y1="95" x2="112" y2="95" stroke="#01cdfe" stroke-width="2"/>
    </svg>`)
};

const dom = {
    window: document.getElementById("win98-window"),
    windowTitle: document.getElementById("window-title"),
    windowIcon: document.getElementById("window-icon"),
    btnMinimize: document.getElementById("btn-minimize"),
    btnExpand: document.getElementById("btn-expand"),
    coverImg: document.getElementById("cover-img"),
    trackMeta: document.getElementById("track-meta"),
    songTitle: document.getElementById("song-title"),
    songTitleText: document.getElementById("song-title-text"),
    songArtist: document.getElementById("song-artist"),
    songArtistText: document.getElementById("song-artist-text"),
    timerBox: document.getElementById("timer-box"),
    timerText: document.getElementById("timer-text"),
    progressFill: document.getElementById("progress-fill"),
    playBtn: document.getElementById("play-status-btn"),
    compactPlayBtn: document.getElementById("compact-play-btn"),
    priorityBtn: document.getElementById("btn-priority"),
    compactPriorityBtn: document.getElementById("compact-priority-btn"),
    statusText: document.getElementById("status-text")
};

const state = {
    priority: "spotify",
    coverData: "",
    duration: 0,
    lastSong: "",
    previousSong: "Ninguna todavía",
    lastTimer: "",
    isPolling: false
};

// Inicializar título, ícono y menú de skins
dom.windowTitle.textContent = CONFIG.windowTitle;
dom.windowIcon.src = ASSETS.defaultIcon;
dom.coverImg.src = ASSETS.fallbackCover;

const iconPreloader = new Image();
iconPreloader.onload = () => { dom.windowIcon.src = CONFIG.customIconFile; };
iconPreloader.src = CONFIG.customIconFile;

const skinsController = initSkinsMenu((skinName) => {
    dom.statusText.textContent = `Skin: ${skinName}`;
});

function formatTime(totalSeconds) {
    if (!totalSeconds || totalSeconds < 0) return "00:00";
    const mins = Math.floor(totalSeconds / 60);
    const secs = Math.floor(totalSeconds % 60);
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function updateMarquee(container, textEl) {
    textEl.classList.remove("is-scrolling");
    textEl.style.removeProperty("--scroll-dist");
    textEl.style.removeProperty("--scroll-dur");

    const overflow = Math.ceil(textEl.scrollWidth - container.clientWidth);
    if (overflow > 2) {
        const durationSec = Math.max(5, Math.min(22, 3.2 + overflow / 24));
        textEl.style.setProperty("--scroll-dist", `-${overflow}px`);
        textEl.style.setProperty("--scroll-dur", `${durationSec.toFixed(2)}s`);
        void textEl.offsetWidth;
        textEl.classList.add("is-scrolling");
    }
}

function setTrackTexts(title, artist) {
    if (dom.songTitleText.textContent !== title) {
        dom.songTitleText.textContent = title;
        updateMarquee(dom.songTitle, dom.songTitleText);
    }
    if (dom.songArtistText.textContent !== artist) {
        dom.songArtistText.textContent = artist;
        updateMarquee(dom.songArtist, dom.songArtistText);
    }
}

// Recalcular marquee si cambia el tamaño (ej. al entrar o salir del modo compacto)
if (typeof ResizeObserver !== "undefined" && dom.trackMeta) {
    const metaObserver = new ResizeObserver(() => {
        updateMarquee(dom.songTitle, dom.songTitleText);
        updateMarquee(dom.songArtist, dom.songArtistText);
    });
    metaObserver.observe(dom.trackMeta);
}

function updatePriorityUI(priority) {
    const isYoutube = priority === "youtube";
    const iconHtml = isYoutube ? ASSETS.youtubeIcon : ASSETS.spotifyIcon;
    const tip = isYoutube
        ? "Prioridad: YouTube (clic para cambiar a Spotify)"
        : "Prioridad: Spotify (clic para cambiar a YouTube)";

    document.documentElement.setAttribute("data-priority", isYoutube ? "youtube" : "spotify");

    if (dom.priorityBtn.dataset.source !== priority) {
        dom.priorityBtn.dataset.source = priority;
        dom.priorityBtn.innerHTML = iconHtml;
        dom.priorityBtn.title = tip;
        dom.compactPriorityBtn.innerHTML = iconHtml;
        dom.compactPriorityBtn.title = tip;
    }
}

function renderData(data) {
    if (data.skin) {
        skinsController?.syncFromServer?.(data.skin);

        if (typeof syncPlayerMarqueeModes === "function") {
            syncPlayerMarqueeModes(
                data.titleMarqueeMode,
                data.artistMarqueeMode,
                data.titleMarqueeDir,
                data.artistMarqueeDir
            );
        }
    }

    if (data.priority && data.priority !== state.priority) {
        state.priority = data.priority;
        updatePriorityUI(state.priority);
        dom.statusText.textContent = `Prioridad: ${state.priority === "youtube" ? "YouTube" : "Spotify"}`;
    }

    if (!data.active) {
        setTrackTexts("Sin reproducción", "En espera...");
        dom.timerText.textContent = "00:00 / 00:00";
        dom.progressFill.style.width = "0%";
        dom.playBtn.textContent = "Reproducir";
        dom.compactPlayBtn.textContent = "▶";
        state.duration = 0;
        return;
    }

    const nextTitle = data.title || "Sin título";
    const nextArtist = data.artist || "Artista desconocido";
    const fullTrack = `${nextTitle} - ${nextArtist}`;

    if (state.lastSong && state.lastSong !== fullTrack) {
        state.previousSong = state.lastSong;
    }
    state.lastSong = fullTrack;

    setTrackTexts(nextTitle, nextArtist);

    const pos = data.positionSeconds || 0;
    const dur = data.durationSeconds || 0;
    state.duration = dur;

    const formattedTimer = `${formatTime(pos)} / ${formatTime(dur)}`;
    if (state.lastTimer !== formattedTimer) {
        state.lastTimer = formattedTimer;
        dom.timerText.textContent = formattedTimer;
        const percent = dur > 0 ? Math.min(100, (pos / dur) * 100) : 0;
        dom.progressFill.style.width = `${percent}%`;
    }

    const playLabel = data.isPlaying ? "Pausar" : "Reproducir";
    if (dom.playBtn.textContent !== playLabel) {
        dom.playBtn.textContent = playLabel;
        dom.compactPlayBtn.textContent = data.isPlaying ? "❚❚" : "▶";
    }

    if (data.cover && data.cover !== state.coverData) {
        state.coverData = data.cover;
        dom.coverImg.src = data.cover;
    } else if (!data.cover && state.coverData !== "fallback") {
        state.coverData = "fallback";
        dom.coverImg.src = ASSETS.fallbackCover;
    }
}

async function sendCommand(endpoint, isPoll = false) {
    if (isPoll && state.isPolling) return null;
    if (isPoll) state.isPolling = true;

    try {
        const res = await fetch(`${CONFIG.baseUrl}${endpoint}`, { cache: "no-store" });
        const data = await res.json();
        renderData(data);
        return data;
    } catch {
        setTrackTexts("Puente desconectado", "Ejecuta StreamMediaBridge");
        return null;
    } finally {
        if (isPoll) state.isPolling = false;
    }
}

async function togglePriority() {
    const nextPriority = state.priority === "spotify" ? "youtube" : "spotify";
    state.coverData = "";
    const data = await sendCommand(`/priority?source=${nextPriority}`);
    if (data) {
        state.priority = data.priority || nextPriority;
        updatePriorityUI(state.priority);
        dom.statusText.textContent = `Prioridad: ${state.priority === "youtube" ? "YouTube" : "Spotify"}`;
    }
}

async function triggerHardRefresh() {
    dom.statusText.textContent = "Sincronizando...";
    state.coverData = "";
    state.lastTimer = "";
    dom.coverImg.src = ASSETS.fallbackCover;
    const data = await sendCommand("/refresh");
    if (data) dom.statusText.textContent = "Actualizado";
}

// Asignar eventos
updatePriorityUI("spotify");
dom.priorityBtn.addEventListener("click", togglePriority);
dom.compactPriorityBtn.addEventListener("click", togglePriority);

dom.playBtn.addEventListener("click", () => sendCommand("/toggle"));
dom.compactPlayBtn.addEventListener("click", () => sendCommand("/toggle"));
document.getElementById("btn-prev").addEventListener("click", () => sendCommand("/prev"));
document.getElementById("compact-prev-btn").addEventListener("click", () => sendCommand("/prev"));
document.getElementById("btn-next").addEventListener("click", () => sendCommand("/next"));
document.getElementById("compact-next-btn").addEventListener("click", () => sendCommand("/next"));
document.getElementById("menu-prev").addEventListener("click", () => sendCommand("/prev"));
document.getElementById("menu-next").addEventListener("click", () => sendCommand("/next"));

document.getElementById("btn-hard-refresh").addEventListener("click", triggerHardRefresh);
document.getElementById("compact-refresh-btn").addEventListener("click", triggerHardRefresh);

dom.timerBox.addEventListener("click", (e) => {
    if (state.duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    sendCommand(`/seek?pos=${Math.floor(ratio * state.duration)}`);
});

document.getElementById("volume-track").addEventListener("click", (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = Math.max(0, Math.min(92, ((e.clientX - rect.left) / rect.width) * 100));
    document.getElementById("volume-thumb").style.left = `${pct}%`;
});

const embedParams = new URLSearchParams(location.search);
const IS_EMBED = embedParams.get("embed") === "1" && window.self !== window.top;
const EMBED_UID = embedParams.get("uid") || "";

function notifyEmbedCompact(isCompact) {
    if (!IS_EMBED || !EMBED_UID) return;
    try {
        window.parent.postMessage({ source: "wolfy-embed", uid: EMBED_UID, type: "compactChanged", compact: isCompact }, "*");
    } catch { }
}

function setCompactMode(nextCompact, notifyParent = true) {
    skinsController.closeDropdown();
    dom.window.classList.toggle("compact", nextCompact);
    dom.btnMinimize.textContent = "_";
    dom.btnExpand.textContent = nextCompact ? "❐" : "□";
    dom.btnExpand.title = nextCompact ? "Salir de modo compacto" : "Alternar modo compacto";
    if (notifyParent) notifyEmbedCompact(nextCompact);
}

dom.btnMinimize.addEventListener("click", () => {
    skinsController.closeDropdown();
});

dom.btnExpand.addEventListener("click", (e) => {
    e.stopPropagation();
    setCompactMode(!dom.window.classList.contains("compact"), true);
});

window.addEventListener("message", (e) => {
    if (e.data?.source === "wolfy-profile" && e.data?.type === "resetDefaultMode") {
        setCompactMode(false, false);
    }
});

document.getElementById("menu-history").addEventListener("click", () => {
    dom.statusText.textContent = `Anterior: ${state.previousSong}`;
});

document.getElementById("menu-about").addEventListener("click", () => {
    dom.statusText.textContent = `${CONFIG.windowTitle} v1.0 • OBS Stream Widget`;
});

// Arranque
sendCommand("/nowplaying");
setInterval(() => sendCommand("/nowplaying", true), CONFIG.pollIntervalMs);