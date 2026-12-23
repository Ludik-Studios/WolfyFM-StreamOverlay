const OS_THEMES_CATALOG = [
    { id: "win98",       name: "Windows 98 (Clásico)",   swatch: "linear-gradient(135deg, #000080, #c0c0c0)" },
    { id: "msn_gloss",   name: "MSN / Vista Glossy",     swatch: "linear-gradient(180deg, #7db4f5, #2867cc)" },
    { id: "winxp",       name: "Windows XP (Luna)",      swatch: "linear-gradient(180deg, #0a6aff, #0046c7)" },
    { id: "vista_aero",  name: "Windows Vista Aero",     swatch: "linear-gradient(135deg, #d7ecfc, #6ea3d4)" },
    { id: "vista_basic", name: "Windows Vista Basic",    swatch: "linear-gradient(180deg, #c6dcf5, #73a1d6)" },
    { id: "win7",        name: "Windows 7 Aero",         swatch: "linear-gradient(135deg, #e5f5ff, #5bb5f2)" },
    { id: "win10",       name: "Windows 10",             swatch: "linear-gradient(135deg, #ffffff 60%, #0078d7 60%)" },
    { id: "win11",       name: "Windows 11 (Mica)",      swatch: "linear-gradient(135deg, #f3f3f3 55%, #0067c0 55%)" },
    { id: "macos9",      name: "Mac OS 9 (Platinum)",    swatch: "repeating-linear-gradient(180deg, #fff 0 2px, #8c8c8c 2px 4px)" },
    { id: "macosx_aqua", name: "Mac OS X Aqua",          swatch: "linear-gradient(90deg, #ff5f57 33%, #febc2e 33% 66%, #28c840 66%)" },
    { id: "win31",       name: "Windows 3.1 (1992)",     swatch: "linear-gradient(135deg, #000080 50%, #c0c0c0 50%)" }
];

(function initWolfyOsThemeSync() {
    const STORAGE_KEY = "wolfy_fm_window_style";
    const loadedCssHrefs = new Set();

    function sanitizeStyleId(id) {
        return String(id || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "") || "win98";
    }

    function applyOsTheme(id, persist = true) {
        const clean = sanitizeStyleId(id);
        document.documentElement.setAttribute("data-os", clean);
        if (persist) {
            try { localStorage.setItem(STORAGE_KEY, clean); } catch { }
        }
    }

    function registerPluginOsThemes(stylesList, cssHref = "") {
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
        if (Array.isArray(stylesList)) {
            for (const entry of stylesList) {
                if (!entry || !entry.id || OS_THEMES_CATALOG.some(t => t.id === entry.id)) continue;
                OS_THEMES_CATALOG.push({
                    id: sanitizeStyleId(entry.id),
                    name: String(entry.name || entry.id),
                    swatch: String(entry.swatch || "#c0c0c0"),
                    pluginId: entry.pluginId ? String(entry.pluginId) : ""
                });
                added = true;
            }
        }

        if (added) {
            window.dispatchEvent(new CustomEvent("wolfy:os-themes-updated", { detail: { catalog: OS_THEMES_CATALOG } }));
        }
    }

    window.WolfyOsThemes = {
        catalog: OS_THEMES_CATALOG,
        apply: applyOsTheme,
        register: registerPluginOsThemes,
        isValid: (id) => OS_THEMES_CATALOG.some(t => t.id === id)
    };

    const saved = (() => {
        try { return localStorage.getItem(STORAGE_KEY); } catch { return null; }
    })();
    applyOsTheme(saved || "win98", false);

    window.addEventListener("storage", (e) => {
        if (e.key === STORAGE_KEY && e.newValue) {
            applyOsTheme(e.newValue, false);
        }
    });

    const isPanel = document.body.classList.contains("panel-page") || document.body.dataset.widget === "panel";
    const isProfileHost = document.body.classList.contains("profile-page");
    const isEmbedded = window.self !== window.top;

    if (isPanel || isProfileHost || isEmbedded) return;

    async function syncOsThemeFromBridge() {
        try {
            const res = await fetch("http://localhost:5123/state", { cache: "no-store" });
            if (!res.ok) return;
            const data = await res.json();
            if (data && typeof data.windowStyle === "string") {
                applyOsTheme(data.windowStyle, true);
            }
        } catch { }
    }

    void syncOsThemeFromBridge();
    setInterval(() => { void syncOsThemeFromBridge(); }, 1200);
})();