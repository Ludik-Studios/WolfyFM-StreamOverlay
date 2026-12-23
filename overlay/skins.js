const SKINS_CATALOG = [
    { id: "default",       name: "Default (Del SO)", swatch: "linear-gradient(135deg, #4b91ff 0%, #ece9d8 50%, #28c840 100%)" },
    { id: "classic_gray",  name: "Clásico Gris",  swatch: "#c0c0c0" },
    { id: "lavender",      name: "Lavanda",       swatch: "#b2b2e6" },
    { id: "pastel_pink",   name: "Rosa Pastel",   swatch: "#cbb0b6" },
    { id: "slate_blue",    name: "Azul Pizarra",  swatch: "#a6bccb" },
    { id: "rusted",        name: "Oxidado",       swatch: "#8c4420" },
    { id: "holographic",   name: "Holográfico",   swatch: "#1aff66" },
    { id: "frutiger_aero", name: "Frutiger Aero", swatch: "linear-gradient(135deg, #48cae4, #80ed99)" },
    { id: "vista_classic", name: "Classic",       swatch: "linear-gradient(180deg, #4b657a, #11181f)" },
    { id: "windows_7",     name: "Windows 7",     swatch: "linear-gradient(135deg, #bfe3fc, #5ca8e6)" }
];

(function initWolfySkinsApi() {
    const STORAGE_KEY = "wolfy_fm_skin";
    const loadedCssHrefs = new Set();

    function applyGlobalSkin(skinId, persist = true) {
        if (!skinId || typeof skinId !== "string") return;
        document.documentElement.setAttribute("data-skin", skinId);
        if (persist) {
            try { localStorage.setItem(STORAGE_KEY, skinId); } catch { }
        }
    }

    function registerPluginSkins(skinsList, cssHref = "") {
        if (cssHref && !loadedCssHrefs.has(cssHref)) {
            loadedCssHrefs.add(cssHref);
            if (!document.querySelector(`link[rel="stylesheet"][href="${cssHref}"]`)) {
                const link = document.createElement("link");
                link.rel = "stylesheet";
                link.href = cssHref;
                document.head.appendChild(link);
            }
        }

        let added = false;
        if (Array.isArray(skinsList)) {
            for (const entry of skinsList) {
                if (!entry || !entry.id || SKINS_CATALOG.some(s => s.id === entry.id)) continue;
                SKINS_CATALOG.push({
                    id: String(entry.id),
                    name: String(entry.name || entry.id),
                    swatch: String(entry.swatch || "#c0c0c0"),
                    pluginId: entry.pluginId ? String(entry.pluginId) : ""
                });
                added = true;
            }
        }

        if (added) {
            window.dispatchEvent(new CustomEvent("wolfy:skins-updated", { detail: { catalog: SKINS_CATALOG } }));
        }
    }

    window.WolfySkins = {
        catalog: SKINS_CATALOG,
        apply: applyGlobalSkin,
        register: registerPluginSkins
    };
})();

function initSkinsMenu(onSkinChanged, baseUrl = "http://localhost:5123") {
    const storageKey = "wolfy_fm_skin";
    const menuBtn = document.getElementById("menu-skins");
    const dropdown = document.getElementById("skins-dropdown");

    let currentSkinId = localStorage.getItem(storageKey) || "classic_gray";
    let ignoreSyncUntil = 0;
    let pendingServerSkinId = "";

    if (!SKINS_CATALOG.some(s => s.id === currentSkinId)) {
        pendingServerSkinId = currentSkinId;
        currentSkinId = "classic_gray";
    }

    function applySkin(skinId, notify, pushToServer, persist = true) {
        const skin = SKINS_CATALOG.find(s => s.id === skinId) || SKINS_CATALOG[0];
        currentSkinId = skin.id;
        window.WolfySkins.apply(skin.id, persist);
        renderDropdown();

        if (pushToServer) {
            pendingServerSkinId = "";
            ignoreSyncUntil = Date.now() + 1200;
            fetch(`${baseUrl}/skin?id=${encodeURIComponent(skin.id)}`, { cache: "no-store" }).catch(() => {});
        }

        if (notify && typeof onSkinChanged === "function") {
            onSkinChanged(skin.name);
        }
    }

    function syncFromServer(skinId) {
        if (Date.now() < ignoreSyncUntil) return;
        if (!skinId || skinId === currentSkinId) return;
        if (!SKINS_CATALOG.some(s => s.id === skinId)) {
            pendingServerSkinId = skinId;
            return;
        }
        pendingServerSkinId = "";
        applySkin(skinId, false, false, true);
    }

    function renderDropdown() {
        if (!dropdown) return;
        dropdown.innerHTML = SKINS_CATALOG.map(skin => `
      <div class="skin-option" data-skin="${skin.id}">
        <div class="skin-option-left">
          <span class="skin-swatch" style="background:${skin.swatch};"></span>
          <span>${skin.name}</span>
        </div>
        <span class="skin-check">${skin.id === currentSkinId ? "✓" : ""}</span>
      </div>
    `).join("");

        dropdown.querySelectorAll(".skin-option").forEach(el => {
            el.addEventListener("click", (e) => {
                e.stopPropagation();
                applySkin(el.dataset.skin, true, true, true);
                closeDropdown();
            });
        });
    }

    function closeDropdown() {
        if (!dropdown || !menuBtn) return;
        dropdown.classList.remove("open");
        menuBtn.classList.remove("active");
    }

    if (menuBtn && dropdown) {
        menuBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const isOpen = dropdown.classList.toggle("open");
            menuBtn.classList.toggle("active", isOpen);
        });

        document.addEventListener("click", closeDropdown);
    }

    window.addEventListener("wolfy:skins-updated", () => {
        if (pendingServerSkinId && SKINS_CATALOG.some(s => s.id === pendingServerSkinId)) {
            const target = pendingServerSkinId;
            pendingServerSkinId = "";
            applySkin(target, false, false, true);
            return;
        }
        renderDropdown();
    });

    applySkin(currentSkinId, false, false, !pendingServerSkinId);
    return { closeDropdown, syncFromServer };
}

function applyMarqueeToElement(el, mode, direction = "left", force = false) {
    if (!el) return;

    const normalized = (mode === "always" || mode === "off") ? mode : "auto";
    const dir = (direction === "right" || direction === "loop") ? direction : "left";

    el.setAttribute("data-marquee", normalized);
    el.setAttribute("data-marquee-dir", dir);
    el.classList.remove("is-scrolling");

    const container = el.parentElement;
    if (!container) return;

    if (normalized === "off") {
        el.classList.remove("is-marquee-linear", "is-marquee-loop");
        el.dataset.marqueeSig = "off";
        return;
    }

    const cw = container.clientWidth;
    const tw = el.scrollWidth;
    if (cw <= 0) return;

    const overflow = Math.ceil(tw - cw);
    if (normalized === "auto" && overflow <= 2) {
        el.classList.remove("is-marquee-linear", "is-marquee-loop");
        el.dataset.marqueeSig = `static|${el.textContent}|${cw}|${tw}`;
        return;
    }

    if (dir === "loop") {
        let fromPx = 0;
        let toPx = 0;

        if (tw < cw - 4) {
            fromPx = 0;
            toPx = Math.floor(cw - tw);
        } else if (overflow > 2) {
            fromPx = -overflow;
            toPx = 0;
        } else {
            fromPx = -20;
            toPx = 20;
        }

        const sig = `loop|${normalized}|${el.textContent}|${cw}|${tw}|${fromPx}|${toPx}`;
        if (!force && el.dataset.marqueeSig === sig && el.classList.contains("is-marquee-loop")) {
            return;
        }

        el.dataset.marqueeSig = sig;
        el.classList.remove("is-marquee-linear", "is-marquee-loop");

        const travel = Math.abs(toPx - fromPx);
        const durSec = Math.max(3.5, Math.min(24, 2.2 + (travel * 2) / 55));

        el.style.setProperty("--loop-from", `${fromPx}px`);
        el.style.setProperty("--loop-to", `${toPx}px`);
        el.style.setProperty("--loop-dur", `${durSec.toFixed(2)}s`);
        void el.offsetWidth;
        el.classList.add("is-marquee-loop");
        return;
    }

    const sig = `${dir}|${normalized}|${el.textContent}|${cw}|${tw}`;
    if (!force && el.dataset.marqueeSig === sig && el.classList.contains("is-marquee-linear")) {
        return;
    }

    el.dataset.marqueeSig = sig;
    el.classList.remove("is-marquee-linear", "is-marquee-loop");

    const totalDist = cw + tw;
    const durSec = Math.max(4.5, Math.min(28, totalDist / 48));

    if (dir === "right") {
        el.style.setProperty("--marquee-start", `-${tw}px`);
        el.style.setProperty("--marquee-end", `${cw}px`);
    } else {
        el.style.setProperty("--marquee-start", `${cw}px`);
        el.style.setProperty("--marquee-end", `-${tw}px`);
    }

    el.style.setProperty("--always-dur", `${durSec.toFixed(2)}s`);
    void el.offsetWidth;
    el.classList.add("is-marquee-linear");
}

function syncMarqueeMode(mode, direction = "left", force = false) {
    if (typeof direction === "boolean") {
        force = direction;
        direction = "left";
    }
    requestAnimationFrame(() => {
        document.querySelectorAll(".marquee-text").forEach(el => {
            applyMarqueeToElement(el, mode, direction, force);
        });
    });
}

function syncPlayerMarqueeModes(titleMode, artistMode, titleDir = "left", artistDir = "left", force = false) {
    requestAnimationFrame(() => {
        const titleEl = document.querySelector(".song-title .marquee-text") || document.querySelector(".song-title.marquee-text");
        const artistEl = document.querySelector(".song-artist .marquee-text") || document.querySelector(".song-artist.marquee-text");
        applyMarqueeToElement(titleEl, titleMode, titleDir, force);
        applyMarqueeToElement(artistEl, artistMode, artistDir, force);
    });
}