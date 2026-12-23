(function initWolfyPluginLoader() {
    const BASE_URL = "http://localhost:5123";
    const CACHE_KEY = "wolfy_plugins_manifest_cache";
    const PLUGIN_URL_PREFIX = `${BASE_URL}/plugins/`;
    const loadedScriptUrls = new Set();
    let allManifests = [];
    let manifests = [];
    let fetchPromise = null;

    function prunePluginCatalogEntries(catalog) {
        if (!Array.isArray(catalog)) return false;
        let removed = false;
        for (let i = catalog.length - 1; i >= 0; i--) {
            if (catalog[i]?.pluginId) {
                catalog.splice(i, 1);
                removed = true;
            }
        }
        return removed;
    }

    function disableAllPluginStylesheets() {
        document.querySelectorAll('link[rel="stylesheet"]').forEach(link => {
            const href = link.getAttribute("href") || "";
            if (href.startsWith(PLUGIN_URL_PREFIX)) {
                link.disabled = true;
            }
        });
    }

    function activateAndRefreshPluginStylesheet(baseUrl, bustCss) {
        if (!baseUrl) return;
        const links = Array.from(document.querySelectorAll('link[rel="stylesheet"]'));
        for (const link of links) {
            const href = link.getAttribute("href") || "";
            if (href === baseUrl || href.startsWith(`${baseUrl}?`)) {
                link.disabled = false;
                if (bustCss) link.setAttribute("href", `${baseUrl}?v=${Date.now()}`);
            }
        }
    }

    function applyManifestList(list, { resetCatalogs = false, bustCss = false } = {}) {
        if (!Array.isArray(list)) return;

        let prunedSkins = false;
        let prunedOs = false;
        if (resetCatalogs) {
            prunedSkins = prunePluginCatalogEntries(window.WolfySkins?.catalog);
            prunedOs = prunePluginCatalogEntries(window.WolfyOsThemes?.catalog);
            window.WolfyRuntime?.widgets?.prunePlugins?.();
            disableAllPluginStylesheets();
        }

        allManifests = list.filter(p => p && p.id);
        manifests = allManifests.filter(p => p.enabled !== false);

        for (const p of manifests) {
            if (window.WolfyOsThemes?.register && (p.windowStylesCssUrl || (Array.isArray(p.windowStyles) && p.windowStyles.length > 0))) {
                window.WolfyOsThemes.register(p.windowStyles || [], p.windowStylesCssUrl || "");
                activateAndRefreshPluginStylesheet(p.windowStylesCssUrl, bustCss);
            }

            if (window.WolfySkins?.register && (p.skinsCssUrl || (Array.isArray(p.skins) && p.skins.length > 0))) {
                window.WolfySkins.register(p.skins || [], p.skinsCssUrl || "");
                activateAndRefreshPluginStylesheet(p.skinsCssUrl, bustCss);
            }

            if (window.WolfyRuntime?.widgets?.register && Array.isArray(p.widgets)) {
                for (const w of p.widgets) {
                    if (!w || !w.type || !w.src) continue;
                    window.WolfyRuntime.widgets.register(w.type, {
                        label: w.label,
                        shortLabel: w.shortLabel,
                        addLabel: w.addLabel,
                        src: w.src,
                        minW: w.minW,
                        minH: w.minH,
                        defW: w.defW,
                        defH: w.defH,
                        defaultVisible: w.defaultVisible !== false,
                        pluginId: p.id
                    });
                }
            }
        }

        if (prunedSkins) {
            window.dispatchEvent(new CustomEvent("wolfy:skins-updated", { detail: { catalog: window.WolfySkins?.catalog || [] } }));
        }
        if (prunedOs) {
            window.dispatchEvent(new CustomEvent("wolfy:os-themes-updated", { detail: { catalog: window.WolfyOsThemes?.catalog || [] } }));
        }

        window.dispatchEvent(new CustomEvent("wolfy:plugins-updated", {
            detail: { plugins: manifests, allPlugins: allManifests }
        }));
    }

    function loadScriptOnce(url) {
        if (!url || loadedScriptUrls.has(url)) return Promise.resolve();
        loadedScriptUrls.add(url);
        return new Promise((resolve) => {
            const script = document.createElement("script");
            script.src = url;
            script.async = false;
            script.onload = () => resolve();
            script.onerror = () => resolve();
            document.head.appendChild(script);
        });
    }

    async function fetchManifests(force = false, opts = {}) {
        if (!force && fetchPromise) return fetchPromise;
        fetchPromise = (async () => {
            try {
                const res = await fetch(`${BASE_URL}/plugins/list`, { cache: "no-store" });
                if (!res.ok) return manifests;
                const data = await res.json();
                if (data && Array.isArray(data.plugins)) {
                    applyManifestList(data.plugins, opts);
                    try { localStorage.setItem(CACHE_KEY, JSON.stringify(data.plugins)); } catch { }
                }
            } catch { }
            return manifests;
        })();
        return fetchPromise;
    }

    async function initProfileRuntime(runtimeApi) {
        const list = await fetchManifests();
        for (const p of list) {
            if (!Array.isArray(p.runtimeScripts)) continue;
            for (const scriptUrl of p.runtimeScripts) {
                await loadScriptOnce(scriptUrl);
            }
        }
        runtimeApi?.onPluginsLoaded?.(list);
        return list;
    }

    async function applyRemoteReload(list, runtimeApi = null) {
        if (!Array.isArray(list)) return manifests;
        applyManifestList(list, { resetCatalogs: true, bustCss: true });
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(list)); } catch { }

        if (runtimeApi) {
            for (const p of manifests) {
                if (!Array.isArray(p.runtimeScripts)) continue;
                for (const scriptUrl of p.runtimeScripts) {
                    await loadScriptOnce(scriptUrl);
                }
            }
            runtimeApi.onPluginsLoaded?.(manifests, { fromReload: true, allPlugins: allManifests });
        }

        return manifests;
    }

    async function installZip(file) {
        if (!file) return { ok: false, error: "No se seleccionó ningún archivo." };
        const res = await fetch(
            `${BASE_URL}/plugins/install?name=${encodeURIComponent(file.name || "plugin.zip")}`,
            {
                method: "POST",
                headers: { "Content-Type": file.type || "application/octet-stream" },
                body: file
            }
        );
        if (!res.ok) return { ok: false, error: `Error HTTP ${res.status} al instalar.` };
        const data = await res.json();
        if (data && data.ok && Array.isArray(data.plugins)) {
            await applyRemoteReload(data.plugins);
        }
        return data;
    }

    async function uninstall(pluginId) {
        const res = await fetch(`${BASE_URL}/plugins/uninstall`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: pluginId })
        });
        if (!res.ok) return { ok: false, error: `Error HTTP ${res.status} al desinstalar.` };
        const data = await res.json();
        if (data && data.ok && Array.isArray(data.plugins)) {
            await applyRemoteReload(data.plugins);
        }
        return data;
    }

    async function loadData(pluginId) {
        try {
            const res = await fetch(`${BASE_URL}/plugins/data?id=${encodeURIComponent(pluginId)}`, { cache: "no-store" });
            if (!res.ok) return null;
            const json = await res.json();
            return json?.data ?? null;
        } catch {
            return null;
        }
    }

    async function saveData(pluginId, data, senderId = "") {
        try {
            const res = await fetch(
                `${BASE_URL}/plugins/data?id=${encodeURIComponent(pluginId)}&senderId=${encodeURIComponent(senderId)}`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ senderId, data })
                }
            );
            return res.ok;
        } catch {
            return false;
        }
    }

    // 1) Registro síncrono desde caché local
    try {
        const cached = localStorage.getItem(CACHE_KEY);
        if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed)) applyManifestList(parsed);
        }
    } catch { }

    window.WolfyPlugins = {
        get list() { return manifests; },
        get all() { return allManifests; },
        get: (id) => allManifests.find(p => p.id === id) || null,
        fetchManifests,
        initProfileRuntime,
        applyRemoteReload,
        installZip,
        uninstall,
        loadData,
        saveData,
        reload: async () => {
            try {
                const res = await fetch(`${BASE_URL}/plugins/reload`, { method: "POST" });
                if (res.ok) {
                    const data = await res.json();
                    if (data && Array.isArray(data.plugins)) {
                        applyManifestList(data.plugins, { resetCatalogs: true, bustCss: true });
                        try { localStorage.setItem(CACHE_KEY, JSON.stringify(data.plugins)); } catch { }
                        return manifests;
                    }
                }
            } catch { }
            return fetchManifests(true, { resetCatalogs: true, bustCss: true });
        }
    };

    // 2) En vistas individuales sincroniza plugins y panelScripts en segundo plano
    if (!document.body.classList.contains("profile-page")) {
        const bootNonProfile = async () => {
            const list = await fetchManifests();
            if (document.body.classList.contains("panel-page") || document.body.dataset.widget === "panel") {
                for (const p of list) {
                    if (!Array.isArray(p.panelScripts)) continue;
                    for (const url of p.panelScripts) {
                        await loadScriptOnce(url);
                    }
                }
            }
        };
        if (document.readyState === "loading") {
            document.addEventListener("DOMContentLoaded", () => { void bootNonProfile(); }, { once: true });
        } else {
            void bootNonProfile();
        }
    }
})();