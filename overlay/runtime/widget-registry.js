(function initWolfyWidgetRegistry() {
    const RT = window.WolfyRuntime = window.WolfyRuntime || {};

    RT.icons = {
        PIN_SVG: `<svg class="pin-ico" width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2h8v2h-1.5v3.5L12.5 10v1.5h-3.7V15h-1.6v-3.5H3.5V10l2-2.5V4H4V2z"/></svg>`,
        LINK_SVG: `<svg class="pin-ico" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M6.5 9.5l3-3"/><path d="M8.8 5.2l1.1-1.1a2.6 2.6 0 1 1 3.7 3.7l-1.1 1.1"/><path d="M7.2 10.8l-1.1 1.1a2.6 2.6 0 1 1-3.7-3.7l1.1-1.1"/></svg>`,
        EYE_OPEN_SVG: `<svg class="pin-ico" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M1.5 8s2.4-4 6.5-4 6.5 4 6.5 4-2.4 4-6.5 4-6.5-4-6.5-4z"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>`,
        EYE_OFF_SVG: `<svg class="pin-ico" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M1.5 8s2.4-4 6.5-4c1.3 0 2.5.4 3.5 1M14.5 8s-2.4 4-6.5 4c-1.3 0-2.5-.4-3.5-1"/><path d="M2 2l12 12"/></svg>`,
        DROP_UPLOAD_SVG: `<svg class="exp-drop-icon" width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
        TRASH_SVG: `<svg class="pin-ico" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5h11"/><path d="M6 2.5h4"/><path d="M4.5 4.5l.7 9h5.6l.7-9"/><path d="M6.8 7.2v4"/><path d="M9.2 7.2v4"/></svg>`,
        FOLDER_SVG: `<svg class="pin-ico" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.8 4.2a1 1 0 0 1 1-1h3.1l1.4 1.5h5.9a1 1 0 0 1 1 1v6.1a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1V4.2z"/></svg>`
    };

    RT.RES_PRESETS = {
        "16:9":  { label: "Panorámica 16:9",  resolutions: [[1920, 1080], [1600, 900], [1366, 768], [1280, 720], [960, 540], [854, 480]] },
        "4:3":   { label: "Normal 4:3",       resolutions: [[1440, 1080], [1280, 960], [1024, 768], [800, 600], [640, 480]] },
        "16:10": { label: "Panorámica 16:10", resolutions: [[1680, 1050], [1440, 900], [1280, 800]] },
        "21:9":  { label: "Ultrawide 21:9",   resolutions: [[2560, 1080], [1720, 720], [1280, 540]] },
        "1:1":   { label: "Cuadrada 1:1",     resolutions: [[1080, 1080], [720, 720], [600, 600]] }
    };

    const metaMap = {};
    const modeBasesMap = {};
    const contextMenus = new Map();
    const orderList = [];

    function register(type, config) {
        if (!type || !config) return;
        const cleanType = String(type).trim();
        if (!cleanType) return;

        const entry = {
            type: cleanType,
            label: config.label || cleanType,
            shortLabel: config.shortLabel || config.label || cleanType,
            addLabel: config.addLabel || `Añadir ${config.shortLabel || config.label || cleanType}`,
            src: config.src || "../player.html",
            minW: Number(config.minW ?? 200),
            minH: Number(config.minH ?? 140),
            defW: Number(config.defW ?? 360),
            defH: Number(config.defH ?? 240),
            defaultVisible: config.defaultVisible !== false,
            pluginId: config.pluginId ? String(config.pluginId) : "",
            createDefaultPluginData: typeof config.createDefaultPluginData === "function"
                ? config.createDefaultPluginData
                : null
        };

        if (!metaMap[cleanType]) {
            orderList.push(cleanType);
        }
        metaMap[cleanType] = entry;

        if (config.modeBases && typeof config.modeBases === "object") {
            modeBasesMap[cleanType] = config.modeBases;
        }
        if (typeof config.contextMenu === "function") {
            contextMenus.set(cleanType, config.contextMenu);
        }
    }

    function prunePlugins() {
        for (let i = orderList.length - 1; i >= 0; i--) {
            const type = orderList[i];
            if (metaMap[type]?.pluginId) {
                delete metaMap[type];
                delete modeBasesMap[type];
                orderList.splice(i, 1);
            }
        }
    }

    function get(type) {
        return metaMap[type] || null;
    }

    function list() {
        return orderList.map(t => metaMap[t]).filter(Boolean);
    }

    function getModeBases(type) {
        return modeBasesMap[type] || null;
    }

    function registerContextMenu(type, builderFn) {
        if (type && typeof builderFn === "function") {
            contextMenus.set(String(type), builderFn);
        }
    }

    function getContextMenu(type) {
        return contextMenus.get(String(type)) || null;
    }

    RT.widgets = {
        map: metaMap,
        modeBases: modeBasesMap,
        register,
        prunePlugins,
        get,
        list,
        getModeBases,
        registerContextMenu,
        getContextMenu
    };

    // Registro de widgets nativos de Wolfy FM
    register("player", {
        label: "Wolfy FM (Reproductor)",
        shortLabel: "Wolfy FM",
        addLabel: "Añadir Reproductor",
        src: "../player.html",
        minW: 452,
        minH: 204,
        defW: 452,
        defH: 204,
        modeBases: {
            normal:  { w: 452, h: 204 },
            compact: { w: 452, h: 90 },
            square:  { w: 280, h: 330 }
        }
    });

    register("counter", {
        label: "Wolfy Stats (Contador)",
        shortLabel: "Wolfy Stats",
        addLabel: "Añadir Contador",
        src: "../counter.html",
        minW: 318,
        minH: 204,
        defW: 318,
        defH: 204,
        modeBases: {
            normal:   { w: 318, h: 204 },
            compact:  { w: 318, h: 118 },
            vertical: { w: 165, h: 280 }
        }
    });

    register("frame", {
        label: "Marco de Juego",
        shortLabel: "Marco de Juego",
        addLabel: "Añadir Marco",
        src: "../frame.html",
        minW: 260,
        minH: 180,
        defW: 1280,
        defH: 720
    });

    register("chat", {
        label: "Chat MSN",
        shortLabel: "Chat MSN",
        addLabel: "Añadir Chat",
        src: "../chat.html",
        minW: 215,
        minH: 185,
        defW: 360,
        defH: 440
    });

    register("expositor", {
        label: "Expositor",
        shortLabel: "Expositor",
        addLabel: "Añadir Expositor",
        src: "../expositor.html",
        minW: 160,
        minH: 140,
        defW: 360,
        defH: 300,
        defaultVisible: false
    });

    register("alerts", {
        label: "Wolfy Alerts (Alertas)",
        shortLabel: "Alertas",
        addLabel: "Añadir Alertas",
        src: "../alerts.html",
        minW: 260,
        minH: 220,
        defW: 420,
        defH: 340,
        contextMenu: ({ menuEl, appendStandardFooter, positionMenu, api }) => {
            menuEl.style.width = "305px";

            const title = document.createElement("div");
            title.className = "profile-ctx-title";
            title.textContent = "Wolfy Alerts — Pruebas rápidas";
            menuEl.appendChild(title);

            const grp = document.createElement("div");
            grp.className = "profile-ctx-group";
            grp.innerHTML = `
                <div class="profile-ctx-group-label">Probar alerta en vivo</div>
                <div class="profile-ctx-btn-group" style="flex-wrap:wrap;">
                    <button type="button" class="win98-btn" data-test-alert="follow">Follow</button>
                    <button type="button" class="win98-btn" data-test-alert="subscription">Sub</button>
                    <button type="button" class="win98-btn" data-test-alert="gift">Subs Regaladas</button>
                    <button type="button" class="win98-btn" data-test-alert="donation">Donación</button>
                    <button type="button" class="win98-btn" data-test-alert="bits">Bits</button>
                    <button type="button" class="win98-btn" data-test-alert="raid">Raid</button>
                </div>
                <div class="profile-ctx-row" style="justify-content:flex-end;margin-top:4px;">
                    <button type="button" class="win98-btn" id="ctx-alerts-clear">Limpiar cola</button>
                </div>
            `;

            grp.querySelectorAll("[data-test-alert]").forEach(btn => {
                btn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    void fetch(`${api.baseUrl}/alerts/test?type=${encodeURIComponent(btn.dataset.testAlert)}`, { method: "POST" }).catch(() => {});
                });
            });

            grp.querySelector("#ctx-alerts-clear")?.addEventListener("click", (e) => {
                e.stopPropagation();
                void fetch(`${api.baseUrl}/alerts/clear`, { method: "POST" }).catch(() => {});
            });

            menuEl.appendChild(grp);
            appendStandardFooter();
            positionMenu();
        }
    });
    
})();