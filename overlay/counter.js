const CONFIG = {
    windowTitle: "Wolfy Stats",
    customIconFile: "icon.png",
    baseUrl: "http://localhost:5123",
    pollIntervalMs: 500
};

const DEFAULT_ICON = "data:image/svg+xml;utf8," + encodeURIComponent(`
  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" shape-rendering="crispEdges">
    <rect x="1" y="2" width="14" height="12" fill="#c0c0c0" stroke="#000"/>
    <rect x="3" y="4" width="10" height="6" fill="#000080"/>
    <rect x="5" y="6" width="2" height="2" fill="#ffd700"/>
    <rect x="9" y="6" width="2" height="2" fill="#ff4d6d"/>
    <rect x="4" y="11" width="8" height="2" fill="#404040"/>
  </svg>`);

const dom = {
    window: document.getElementById("counter-window"),
    windowTitle: document.getElementById("window-title"),
    windowIcon: document.getElementById("window-icon"),
    btnMinimize: document.getElementById("btn-minimize"),
    btnExpand: document.getElementById("btn-expand"),
    followersFill: document.getElementById("followers-fill"),
    followersText: document.getElementById("followers-text"),
    subsFill: document.getElementById("subs-fill"),
    subsText: document.getElementById("subs-text"),
    statusMarquee: document.getElementById("status-marquee"),
    statusText: document.getElementById("status-text")
};

const state = {
    followers: 0,
    followersGoal: 100,
    subs: 0,
    subsGoal: 10,
    lastSupporter: "Nadie todavía",
    tickerText: "Último follow/sub:",
    marqueeMode: "auto",
    marqueeDir: "left",
    hasInitialized: false,
    isPolling: false,
    showingTempNotice: false,
    tempNoticeTimer: null
};

if (dom.windowTitle) dom.windowTitle.textContent = CONFIG.windowTitle;
if (dom.windowIcon) {
    dom.windowIcon.src = DEFAULT_ICON;
    const iconPreloader = new Image();
    iconPreloader.onload = () => { dom.windowIcon.src = CONFIG.customIconFile; };
    iconPreloader.src = CONFIG.customIconFile;
}

const skinsController = typeof initSkinsMenu === "function"
    ? initSkinsMenu((skinName) => { showTemporaryNotice(`Skin: ${skinName}`); }, CONFIG.baseUrl)
    : { closeDropdown() {}, syncFromServer() {} };

function applyCounterMarquee(force = false) {
    if (typeof syncMarqueeMode === "function") {
        syncMarqueeMode(state.marqueeMode, state.marqueeDir, force);
    }
}

function setStatusLine(text) {
    if (!dom.statusText) return;
    if (dom.statusText.textContent !== text) {
        dom.statusText.textContent = text;
        applyCounterMarquee(true);
    }
}

function buildTickerMessage() {
    const custom = (state.tickerText || "").trim();
    const supporter = (state.lastSupporter || "").trim();

    if (!custom && !supporter) return "Sincronizado con Wolfy FM";
    if (custom.toLowerCase().includes("{nombre}")) {
        return custom.replace(/\{nombre\}/gi, supporter);
    }
    return supporter ? `${custom} ${supporter}`.trim() : custom;
}

function showTemporaryNotice(message, durationMs = 2500) {
    state.showingTempNotice = true;
    clearTimeout(state.tempNoticeTimer);
    setStatusLine(message);

    state.tempNoticeTimer = setTimeout(() => {
        state.showingTempNotice = false;
        setStatusLine(buildTickerMessage());
    }, durationMs);
}

if (typeof ResizeObserver !== "undefined" && dom.statusMarquee) {
    const statusObserver = new ResizeObserver(() => {
        applyCounterMarquee(false);
    });
    statusObserver.observe(dom.statusMarquee);
}

function renderCounter(data) {
    if (data.skin) {
        if (skinsController && typeof skinsController.syncFromServer === "function") {
            skinsController.syncFromServer(data.skin);
        } else {
            document.documentElement.setAttribute("data-skin", data.skin);
        }
    }

    let marqueeChanged = false;
    if (data.counterMarquee && data.counterMarquee !== state.marqueeMode) {
        state.marqueeMode = data.counterMarquee;
        marqueeChanged = true;
    }
    if (data.counterDir && data.counterDir !== state.marqueeDir) {
        state.marqueeDir = data.counterDir;
        marqueeChanged = true;
    }

    const prevFollowersGoal = state.followersGoal;
    const prevSubsGoal = state.subsGoal;

    const newFollowers = data.followers ?? 0;
    const newFollowersGoal = data.followersGoal ?? 0;
    const newSubs = data.subs ?? 0;
    const newSubsGoal = data.subsGoal ?? 0;

    if (state.hasInitialized) {
        if (prevFollowersGoal > 0 && newFollowersGoal > prevFollowersGoal && newFollowers >= prevFollowersGoal) {
            showTemporaryNotice(`¡Meta cumplida! Nueva meta: ${newFollowersGoal} seguidores`, 3500);
        } else if (prevSubsGoal > 0 && newSubsGoal > prevSubsGoal && newSubs >= prevSubsGoal) {
            showTemporaryNotice(`¡Meta cumplida! Nueva meta: ${newSubsGoal} subs`, 3500);
        }
    }

    state.followers = newFollowers;
    state.followersGoal = newFollowersGoal;
    state.subs = newSubs;
    state.subsGoal = newSubsGoal;
    if (typeof data.lastSupporter === "string") state.lastSupporter = data.lastSupporter;
    if (typeof data.tickerText === "string") state.tickerText = data.tickerText;
    state.hasInitialized = true;

    if (dom.followersText) {
        dom.followersText.textContent = state.followersGoal > 0
            ? `${state.followers} / ${state.followersGoal}`
            : `${state.followers}`;
    }
    if (dom.followersFill) {
        const fPct = state.followersGoal > 0 ? Math.min(100, (state.followers / state.followersGoal) * 100) : 100;
        dom.followersFill.style.width = `${fPct}%`;
    }

    if (dom.subsText) {
        dom.subsText.textContent = state.subsGoal > 0
            ? `${state.subs} / ${state.subsGoal}`
            : `${state.subs}`;
    }
    if (dom.subsFill) {
        const sPct = state.subsGoal > 0 ? Math.min(100, (state.subs / state.subsGoal) * 100) : 100;
        dom.subsFill.style.width = `${sPct}%`;
    }

    if (!state.showingTempNotice) {
        setStatusLine(buildTickerMessage());
    }

    applyCounterMarquee(marqueeChanged);
}

async function fetchState(endpoint, isPoll = false) {
    if (isPoll && state.isPolling) return null;
    if (isPoll) state.isPolling = true;

    let data;
    try {
        const res = await fetch(`${CONFIG.baseUrl}${endpoint}`, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        data = await res.json();
    } catch {
        if (!state.showingTempNotice) {
            setStatusLine("Puente desconectado");
        }
        if (isPoll) state.isPolling = false;
        return null;
    }

    try {
        renderCounter(data);
    } catch (err) {
        if (!state.showingTempNotice) {
            setStatusLine(`Error UI: ${err.message}`);
        }
    } finally {
        if (isPoll) state.isPolling = false;
    }

    return data;
}

document.getElementById("btn-f-plus")?.addEventListener("click", () => fetchState("/counter?addFollowers=1"));
document.getElementById("btn-f-minus")?.addEventListener("click", () => fetchState("/counter?addFollowers=-1"));
document.getElementById("btn-s-plus")?.addEventListener("click", () => fetchState("/counter?addSubs=1"));
document.getElementById("btn-s-minus")?.addEventListener("click", () => fetchState("/counter?addSubs=-1"));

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
    skinsController?.closeDropdown?.();
    dom.window?.classList.toggle("compact", nextCompact);
    if (dom.btnMinimize) dom.btnMinimize.textContent = "_";
    if (dom.btnExpand) {
        dom.btnExpand.textContent = nextCompact ? "❐" : "□";
        dom.btnExpand.title = nextCompact ? "Salir de modo compacto" : "Alternar modo compacto";
    }
    applyCounterMarquee(true);
    if (notifyParent) notifyEmbedCompact(nextCompact);
}

dom.btnMinimize?.addEventListener("click", () => {
    skinsController?.closeDropdown?.();
});

dom.btnExpand?.addEventListener("click", (e) => {
    e.stopPropagation();
    setCompactMode(!dom.window?.classList.contains("compact"), true);
});

window.addEventListener("message", (e) => {
    if (e.data?.source === "wolfy-profile" && e.data?.type === "resetDefaultMode") {
        setCompactMode(false, false);
    }
});

fetchState("/state");
setInterval(() => fetchState("/state", true), CONFIG.pollIntervalMs);