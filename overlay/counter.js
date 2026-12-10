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
    menuEdit: document.getElementById("menu-edit"),
    editPanel: document.getElementById("edit-panel"),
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
    inputSlToken: document.getElementById("input-sl-token"),
    slStatus: document.getElementById("sl-status"),
    inputTwClientId: document.getElementById("input-tw-client-id"),
    inputTwClientSecret: document.getElementById("input-tw-client-secret"),
    twStatus: document.getElementById("tw-status"),
    btnConnectTwitch: document.getElementById("btn-connect-twitch"),
    statusMarquee: document.getElementById("status-marquee"),
    statusText: document.getElementById("status-text")
};

const state = {
    followers: 0,
    followersGoal: 100,
    followersStep: 10,
    subs: 0,
    subsGoal: 10,
    subsStep: 0,
    lastSupporter: "Nadie todavía",
    tickerText: "Último follow/sub:",
    hasTwitchCredentials: false,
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

function updateMarquee(container, textEl) {
    if (!container || !textEl) return;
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

function setStatusLine(text) {
    if (!dom.statusText) return;
    if (dom.statusText.textContent !== text) {
        dom.statusText.textContent = text;
        updateMarquee(dom.statusMarquee, dom.statusText);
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
        updateMarquee(dom.statusMarquee, dom.statusText);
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
    state.followersStep = data.followersStep ?? 10;
    state.subs = newSubs;
    state.subsGoal = newSubsGoal;
    state.subsStep = data.subsStep ?? 0;
    state.hasTwitchCredentials = !!data.hasTwitchCredentials;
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

    if (dom.slStatus) {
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

    if (dom.twStatus) {
        if (data.twitchConnected) {
            dom.twStatus.textContent = data.twitchBroadcaster ? `En vivo: ${data.twitchBroadcaster}` : "Conectado";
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
    }

    if (!state.showingTempNotice) {
        setStatusLine(buildTickerMessage());
    }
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

async function saveTwitchCredentialsIfFilled() {
    const clientId = dom.inputTwClientId ? dom.inputTwClientId.value.trim() : "";
    const clientSecret = dom.inputTwClientSecret ? dom.inputTwClientSecret.value.trim() : "";
    if (!clientId && !clientSecret) return true;

    try {
        const res = await fetch(`${CONFIG.baseUrl}/twitch/config`, {
            method: "POST",
            body: JSON.stringify({ clientId, clientSecret }),
            cache: "no-store"
        });
        if (res.ok) {
            const data = await res.json();
            renderCounter(data);
            if (dom.inputTwClientId) dom.inputTwClientId.value = "";
            if (dom.inputTwClientSecret) dom.inputTwClientSecret.value = "";
            return true;
        }
    } catch { }
    return false;
}

document.getElementById("btn-f-plus")?.addEventListener("click", () => fetchState("/counter?addFollowers=1"));
document.getElementById("btn-f-minus")?.addEventListener("click", () => fetchState("/counter?addFollowers=-1"));
document.getElementById("btn-s-plus")?.addEventListener("click", () => fetchState("/counter?addSubs=1"));
document.getElementById("btn-s-minus")?.addEventListener("click", () => fetchState("/counter?addSubs=-1"));

dom.menuEdit?.addEventListener("click", () => {
    skinsController?.closeDropdown?.();
    const isOpen = dom.editPanel.classList.toggle("open");
    dom.menuEdit.classList.toggle("active", isOpen);
    if (isOpen) {
        if (dom.inputFollowers) dom.inputFollowers.value = state.followers;
        if (dom.inputFollowersGoal) dom.inputFollowersGoal.value = state.followersGoal;
        if (dom.inputFollowersStep) dom.inputFollowersStep.value = state.followersStep;
        if (dom.inputSubs) dom.inputSubs.value = state.subs;
        if (dom.inputSubsGoal) dom.inputSubsGoal.value = state.subsGoal;
        if (dom.inputSubsStep) dom.inputSubsStep.value = state.subsStep;
        if (dom.inputLastSupporter) dom.inputLastSupporter.value = state.lastSupporter;
        if (dom.inputTickerText) dom.inputTickerText.value = state.tickerText;
    }
});

dom.btnConnectTwitch?.addEventListener("click", async () => {
    const clientId = dom.inputTwClientId ? dom.inputTwClientId.value.trim() : "";
    const clientSecret = dom.inputTwClientSecret ? dom.inputTwClientSecret.value.trim() : "";

    if (!state.hasTwitchCredentials && (!clientId || !clientSecret)) {
        showTemporaryNotice("Pega primero Client ID y Client Secret");
        return;
    }

    await saveTwitchCredentialsIfFilled();
    await fetchState("/twitch/open-auth");
    showTemporaryNotice("Autoriza en tu navegador...", 4000);
});

document.getElementById("btn-save-edit")?.addEventListener("click", async () => {
    const params = new URLSearchParams({
        followers: String(parseInt(dom.inputFollowers?.value, 10) || 0),
        followersGoal: String(parseInt(dom.inputFollowersGoal?.value, 10) || 0),
        followersStep: String(parseInt(dom.inputFollowersStep?.value, 10) || 0),
        subs: String(parseInt(dom.inputSubs?.value, 10) || 0),
        subsGoal: String(parseInt(dom.inputSubsGoal?.value, 10) || 0),
        subsStep: String(parseInt(dom.inputSubsStep?.value, 10) || 0),
        lastSupporter: (dom.inputLastSupporter?.value || "").trim(),
        tickerText: (dom.inputTickerText?.value || "").trim()
    });

    const saved = await fetchState(`/counter?${params.toString()}`);
    if (!saved) {
        showTemporaryNotice("Error: Puente apagado");
        return;
    }

    const newToken = dom.inputSlToken ? dom.inputSlToken.value.trim() : "";
    if (newToken) {
        try {
            const res = await fetch(`${CONFIG.baseUrl}/streamlabs`, {
                method: "POST",
                body: newToken,
                cache: "no-store"
            });
            if (res.ok) {
                const data = await res.json();
                renderCounter(data);
                dom.inputSlToken.value = "";
            }
        } catch {
            showTemporaryNotice("Error al enviar token");
            return;
        }
    }

    await saveTwitchCredentialsIfFilled();

    dom.editPanel?.classList.remove("open");
    dom.menuEdit?.classList.remove("active");
    showTemporaryNotice("Datos guardados");
});

document.getElementById("btn-cancel-edit")?.addEventListener("click", () => {
    dom.editPanel?.classList.remove("open");
    dom.menuEdit?.classList.remove("active");
});

dom.btnMinimize?.addEventListener("click", () => {
    skinsController?.closeDropdown?.();
    dom.editPanel?.classList.remove("open");
    dom.menuEdit?.classList.remove("active");
    const isCompact = dom.window.classList.toggle("compact");
    dom.btnMinimize.textContent = isCompact ? "+" : "_";
});

dom.btnExpand?.addEventListener("click", () => {
    dom.window?.classList.remove("compact");
    if (dom.btnMinimize) dom.btnMinimize.textContent = "_";
});

fetchState("/state");
setInterval(() => fetchState("/state", true), CONFIG.pollIntervalMs);