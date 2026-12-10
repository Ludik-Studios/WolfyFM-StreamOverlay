const SKINS_CATALOG = [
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

function initSkinsMenu(onSkinChanged, baseUrl = "http://localhost:5123") {
    const storageKey = "wolfy_fm_skin";
    const menuBtn = document.getElementById("menu-skins");
    const dropdown = document.getElementById("skins-dropdown");

    let currentSkinId = localStorage.getItem(storageKey) || "classic_gray";
    if (!SKINS_CATALOG.some(s => s.id === currentSkinId)) {
        currentSkinId = "classic_gray";
    }

    let ignoreSyncUntil = 0;

    function applySkin(skinId, notify, pushToServer) {
        const skin = SKINS_CATALOG.find(s => s.id === skinId) || SKINS_CATALOG[0];
        currentSkinId = skin.id;
        document.documentElement.setAttribute("data-skin", skin.id);
        localStorage.setItem(storageKey, skin.id);
        renderDropdown();

        if (pushToServer) {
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
        if (!SKINS_CATALOG.some(s => s.id === skinId)) return;
        applySkin(skinId, false, false);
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
                applySkin(el.dataset.skin, true, true);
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

    applySkin(currentSkinId, false, false);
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
            // Texto corto: empieza a la izquierda, va hasta el borde derecho y regresa a la izquierda
            fromPx = 0;
            toPx = Math.floor(cw - tw);
        } else if (overflow > 2) {
            // Texto largo: empieza desplazado a la izquierda, recorre a la derecha hasta 0 y regresa a la izquierda
            fromPx = -overflow;
            toPx = 0;
        } else {
            // Ancho casi exacto al contenedor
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

    // Desplazamiento continuo en una dirección (left o right)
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