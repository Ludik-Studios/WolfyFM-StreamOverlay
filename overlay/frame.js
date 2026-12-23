const CONFIG = {
    baseUrl: "http://localhost:5123",
    customIconFile: "icon.png",
    pollIntervalMs: 800
};

const DEFAULT_ICON = "data:image/svg+xml;utf8," + encodeURIComponent(`
  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" shape-rendering="crispEdges">
    <rect x="1" y="2" width="14" height="12" fill="#c0c0c0" stroke="#000"/>
    <rect x="3" y="4" width="10" height="7" fill="#000080"/>
    <rect x="5" y="6" width="2" height="2" fill="#00ff88"/>
    <rect x="9" y="6" width="2" height="2" fill="#ffd700"/>
  </svg>`);

const dom = {
    frameWindow: document.getElementById("frame-window"),
    windowIcon: document.getElementById("window-icon"),
    frameTitle: document.getElementById("frame-title"),
    viewport: document.getElementById("game-viewport"),
    standbyText: document.getElementById("standby-text"),
    standbyRes: document.getElementById("standby-res"),
    resBadge: document.getElementById("frame-res-badge")
};

const state = {
    skin: localStorage.getItem("wolfy_fm_skin") || "classic_gray",
    width: 1280,
    height: 720,
    title: "Wolfy Game.exe",
    bgMode: "standby",
    chromaColor: "#00b140",
    ignoreBgSyncUntil: 0,
    freeResize: false,
    isPolling: false
};

// Marcar el marco y el hueco interior para los estilos de os-themes.css
document.documentElement.classList.add("is-frame-page");
if (dom.frameWindow) {
    dom.frameWindow.classList.add("is-frame-window");
    Array.from(dom.frameWindow.children).forEach(child => {
        if (!child.classList.contains("title-bar") &&
            !child.classList.contains("menu-bar") &&
            !child.classList.contains("status-bar")) {
            child.classList.add("wolfy-frame-hole");
        }
    });
}

dom.windowIcon.src = DEFAULT_ICON;
const iconPreloader = new Image();
iconPreloader.onload = () => { dom.windowIcon.src = CONFIG.customIconFile; };
iconPreloader.src = CONFIG.customIconFile;

function normalizeHexColor(val, fallback = "#00b140") {
    const clean = String(val || "").trim().toLowerCase();
    return /^#[0-9a-f]{6}$/.test(clean) ? clean : fallback;
}

function getAspectLabel(w, h) {
    const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
    const d = gcd(w, h);
    const rw = w / d;
    const rh = h / d;
    if (rw === 16 && rh === 9) return "16:9";
    if (rw === 4 && rh === 3) return "4:3";
    if (rw === 8 && rh === 5) return "16:10";
    if (rw === 1 && rh === 1) return "1:1";
    if (Math.abs(w / h - 21 / 9) < 0.05) return "21:9";
    return `${rw}:${rh}`;
}

function applyFrameBgMode(mode, chromaColor = null) {
    const clean = (mode === "empty" || mode === "tinted" || mode === "chroma") ? mode : "standby";
    state.bgMode = clean;
    if (chromaColor !== null && chromaColor !== undefined) {
        state.chromaColor = normalizeHexColor(chromaColor, "#00b140");
    }
    document.documentElement.setAttribute("data-frame-bg", clean);
    document.documentElement.style.setProperty("--frame-chroma-color", state.chromaColor);
    dom.viewport.classList.toggle("is-transparent", clean === "tinted" || clean === "empty");
    dom.viewport.classList.toggle("is-chroma", clean === "chroma");
}

function updateFreeFrameReadout() {
    if (!state.freeResize || !dom.viewport) return;
    const w = Math.round(dom.viewport.clientWidth);
    const h = Math.round(dom.viewport.clientHeight);
    dom.standbyRes.textContent = `${w} × ${h}`;
    dom.resBadge.textContent = `${w} × ${h} (Libre)`;
}

function applyFrame() {
    document.documentElement.setAttribute("data-skin", state.skin);
    applyFrameBgMode(state.bgMode, state.chromaColor);
    dom.frameTitle.textContent = state.title || "Wolfy Game.exe";

    if (state.freeResize) {
        updateFreeFrameReadout();
        return;
    }

    dom.viewport.style.width = `${state.width}px`;
    dom.viewport.style.height = `${state.height}px`;
    const label = `${state.width} × ${state.height}`;
    dom.standbyRes.textContent = label;
    dom.resBadge.textContent = `${label} (${getAspectLabel(state.width, state.height)})`;
}

window.WolfyEmbed?.onMessage?.("freeResizeState", (msg) => {
    state.freeResize = !!msg.free;
    document.documentElement.classList.toggle("is-free-frame", state.freeResize);
    applyFrame();
});

window.WolfyEmbed?.onMessage?.("setFrameBgMode", (msg) => {
    state.ignoreBgSyncUntil = Date.now() + 2000;
    applyFrameBgMode(msg.mode, msg.chromaColor);
});

window.addEventListener("resize", updateFreeFrameReadout);

async function pollState() {
    if (state.isPolling) return;
    state.isPolling = true;
    try {
        const res = await fetch(`${CONFIG.baseUrl}/state`, { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();

        if (data.skin) {
            state.skin = data.skin;
            localStorage.setItem("wolfy_fm_skin", data.skin);
        }
        if (typeof data.frameWidth === "number" && data.frameWidth >= 160) state.width = data.frameWidth;
        if (typeof data.frameHeight === "number" && data.frameHeight >= 120) state.height = data.frameHeight;
        if (typeof data.frameTitle === "string") state.title = data.frameTitle;

        if (Date.now() >= state.ignoreBgSyncUntil) {
            if (typeof data.frameBgMode === "string") {
                state.bgMode = data.frameBgMode;
            } else if (typeof data.frameStandby === "boolean") {
                state.bgMode = data.frameStandby ? "standby" : "tinted";
            }
            if (typeof data.frameChromaColor === "string") {
                state.chromaColor = normalizeHexColor(data.frameChromaColor, "#00b140");
            }
        }

        applyFrame();
    } catch {
        // Mantiene la última configuración local
    } finally {
        state.isPolling = false;
    }
}

applyFrame();
pollState();
setInterval(pollState, CONFIG.pollIntervalMs);