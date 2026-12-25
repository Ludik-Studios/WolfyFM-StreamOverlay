(function initWolfyEmbedBridge() {
    const isEmbedded = window.self !== window.top;
    const params = new URLSearchParams(location.search);
    const uid = params.get("uid") || "";
    const isEdit = params.get("edit") === "1";

    const messageHandlers = new Map();
    const resetHandlers = [];
    let readySent = false;

    function applyVisualPreferences(fontScale, borderTrans) {
        const fs = Math.max(75, Math.min(150, Math.round(Number(fontScale) || 100)));
        const bt = Math.max(0, Math.min(100, Math.round(Number(borderTrans) || 0)));
        document.documentElement.style.setProperty("--wolfy-font-scale", String(fs / 100));
        document.documentElement.style.setProperty("--wolfy-border-opacity", String((100 - bt) / 100));
        document.documentElement.setAttribute("data-font-custom", fs !== 100 ? "1" : "0");
        document.documentElement.setAttribute("data-border-trans", bt >= 100 ? "2" : (bt > 0 ? "1" : "0"));
    }

    try {
        applyVisualPreferences(
            localStorage.getItem("wolfy_ui_font_scale") || 100,
            localStorage.getItem("wolfy_border_trans") || 0
        );
    } catch { }

    function post(payload) {
        if (!isEmbedded) return;
        try {
            window.parent.postMessage({ source: "wolfy-embed", uid, ...payload }, "*");
        } catch { }
    }

    function onMessage(type, handler) {
        if (!type || typeof handler !== "function") return;
        if (!messageHandlers.has(type)) messageHandlers.set(type, []);
        messageHandlers.get(type).push(handler);
    }

    function registerResetHandler(handler) {
        if (typeof handler === "function") resetHandlers.push(handler);
    }

    window.WolfyEmbed = {
        isEmbedded,
        uid,
        isEdit,
        post,
        onMessage,
        registerResetHandler
    };

    if (!isEmbedded) return;

    document.documentElement.classList.add("is-embedded");

    function applyChromeDelta(deltaRaw) {
        const delta = Math.max(-4, Math.min(10, parseInt(deltaRaw, 10) || 0));
        const root = document.documentElement;
        if (delta === 0) {
            root.removeAttribute("data-chrome-custom");
            root.style.removeProperty("--chrome-border-w");
            root.style.removeProperty("--chrome-title-h");
            root.style.removeProperty("--chrome-title-font");
            root.style.removeProperty("--chrome-ctl-w");
            root.style.removeProperty("--chrome-ctl-h");
            root.style.removeProperty("--chrome-ctl-font");
            return;
        }

        root.setAttribute("data-chrome-custom", "1");
        root.style.setProperty("--chrome-border-w", `${Math.max(1, 2 + delta)}px`);
        root.style.setProperty("--chrome-title-h", `${Math.max(18, 24 + delta * 3)}px`);
        root.style.setProperty("--chrome-title-font", `${Math.max(10, 12 + delta)}px`);
        root.style.setProperty("--chrome-ctl-w", `${Math.max(14, 18 + delta * 2)}px`);
        root.style.setProperty("--chrome-ctl-h", `${Math.max(13, 16 + delta * 2)}px`);
        root.style.setProperty("--chrome-ctl-font", `${Math.max(9, 10 + Math.round(delta * 0.8))}px`);
    }

    const MIN_CHARS = new Set(["_", "-", "–", "—", "−", "🗕"]);

    function findMinimizeButton(target) {
        const btn = target?.closest?.(".title-bar-controls .win-btn-small, .title-bar-controls button, .msn-win-controls .msn-ctl, .msn-win-controls button");
        if (!btn || btn.classList.contains("wolfy-embed-close") || btn.classList.contains("msn-ctl-close")) return null;
        if (btn.id === "btn-minimize" || btn.classList.contains("wolfy-embed-min") || btn.classList.contains("msn-ctl-min")) return btn;
        return MIN_CHARS.has((btn.textContent || "").trim()) ? btn : null;
    }

    const controls = document.querySelector(".title-bar-controls, .msn-win-controls");
    if (controls) {
        let closeBtn = controls.querySelector(".msn-ctl-close, .wolfy-embed-close");
        if (!closeBtn) {
            const candidates = Array.from(controls.querySelectorAll(".win-btn-small, .msn-ctl"));
            closeBtn = candidates.find(el => {
                const t = (el.textContent || "").trim().toLowerCase();
                return t === "×" || t === "x";
            }) || null;
        }

        if (!closeBtn) {
            closeBtn = document.createElement("div");
            closeBtn.className = "win-btn-small wolfy-embed-close";
            closeBtn.textContent = "×";
            controls.appendChild(closeBtn);
        }

        closeBtn.title = "Cerrar y quitar del perfil";
        closeBtn.style.cursor = "pointer";
        closeBtn.addEventListener("mousedown", (e) => e.stopPropagation());
        closeBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            post({ type: "close" });
        });

        const minBtn = controls.querySelector("#btn-minimize, .wolfy-embed-min, .msn-ctl-min")
            || Array.from(controls.querySelectorAll(".win-btn-small, .msn-ctl, button")).find(el =>
                el !== closeBtn && MIN_CHARS.has((el.textContent || "").trim())
            );
        if (minBtn) {
            minBtn.classList.add("wolfy-embed-min");
            minBtn.title = "Minimizar / Ocultar en OBS";
            minBtn.style.cursor = "pointer";
        }
    }

    document.addEventListener("mousedown", (e) => {
        if (findMinimizeButton(e.target)) {
            e.stopPropagation();
        }
    }, true);

    document.addEventListener("click", (e) => {
        const minBtn = findMinimizeButton(e.target);
        if (!minBtn) return;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        post({ type: "minimize" });
    }, true);

    const titleBar = document.querySelector(".title-bar, .msn-titlebar");
    if (titleBar) {
        titleBar.style.cursor = "move";
        titleBar.addEventListener("mousedown", (e) => {
            if (e.button !== 0) return;
            if (e.target.closest(".title-bar-controls, .msn-win-controls, button, .win-btn-small, .msn-ctl")) return;
            e.preventDefault();
            post({ type: "dragstart", screenX: e.screenX, screenY: e.screenY });

            let rafId = 0;
            let lastSX = e.screenX;
            let lastSY = e.screenY;

            function onIframeMove(ev) {
                lastSX = ev.screenX;
                lastSY = ev.screenY;
                if (!rafId) {
                    rafId = requestAnimationFrame(() => {
                        rafId = 0;
                        post({ type: "dragmove", screenX: lastSX, screenY: lastSY });
                    });
                }
            }

            function finishIframeDrag(ev) {
                window.removeEventListener("mousemove", onIframeMove);
                window.removeEventListener("mouseup", finishIframeDrag);
                window.removeEventListener("blur", cancelIframeDrag);
                if (rafId) {
                    cancelAnimationFrame(rafId);
                    rafId = 0;
                }
                post({
                    type: "dragend",
                    screenX: ev ? ev.screenX : lastSX,
                    screenY: ev ? ev.screenY : lastSY
                });
            }

            function cancelIframeDrag() {
                finishIframeDrag(null);
            }

            window.addEventListener("mousemove", onIframeMove);
            window.addEventListener("mouseup", finishIframeDrag);
            window.addEventListener("blur", cancelIframeDrag);
        });
    }

    document.addEventListener("mousedown", () => {
        post({ type: "focus" });
    }, true);

    document.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        post({ type: "contextmenu", clientX: e.clientX, clientY: e.clientY });
    }, true);

    document.addEventListener("keydown", (e) => {
        if (!isEdit || !uid) return;
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        const tag = (e.target?.tagName || "").toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select" || e.target?.isContentEditable) return;

        const key = (e.key || "").toLowerCase();
        if (key === "z" && !e.shiftKey) {
            e.preventDefault();
            post({ type: "historyUndo" });
        } else if ((key === "z" && e.shiftKey) || (key === "y" && !e.shiftKey)) {
            e.preventDefault();
            post({ type: "historyRedo" });
        }
    });

    const mainWin = document.querySelector(".win98-window");
    if (mainWin && typeof MutationObserver !== "undefined") {
        let wasCompact = mainWin.classList.contains("compact");
        const obs = new MutationObserver(() => {
            const nowCompact = mainWin.classList.contains("compact");
            if (mainWin.dataset.wolfySkipCompact === "1") {
                delete mainWin.dataset.wolfySkipCompact;
                wasCompact = nowCompact;
                return;
            }
            if (nowCompact !== wasCompact) {
                wasCompact = nowCompact;
                post({ type: "compactChanged", compact: nowCompact });
            }
        });
        obs.observe(mainWin, { attributes: true, attributeFilter: ["class"] });
    }

    window.addEventListener("message", (e) => {
        const msg = e.data;
        if (!msg || msg.source !== "wolfy-profile") return;

        if (msg.type === "setChromeSize") {
            applyChromeDelta(msg.size);
        } else if (msg.type === "setTheme") {
            if (msg.windowStyle) {
                if (window.WolfyOsThemes?.apply) window.WolfyOsThemes.apply(msg.windowStyle);
                else document.documentElement.setAttribute("data-os", msg.windowStyle);
            }
            if (msg.skin) {
                if (window.WolfySkins?.apply) window.WolfySkins.apply(msg.skin);
                else document.documentElement.setAttribute("data-skin", msg.skin);
            }
        } else if (msg.type === "setPreferences") {
            applyVisualPreferences(msg.fontScale, msg.borderTransparency);
        } else if (msg.type === "resizing") {
            document.documentElement.classList.toggle("is-resizing", !!msg.active);
        } else if (msg.type === "resetDefaultMode") {
            const win = document.querySelector(".win98-window");
            if (win) {
                win.classList.remove("compact", "compact-stacked", "compact-card", "square-mode", "vertical-mode");
                const btnMin = document.getElementById("btn-minimize");
                if (btnMin) btnMin.textContent = "_";
                const btnExp = document.getElementById("btn-expand");
                if (btnExp) {
                    btnExp.textContent = "□";
                    btnExp.title = "Alternar modo compacto";
                }
            }
            resetHandlers.forEach(fn => {
                try { fn(); } catch { }
            });
            window.dispatchEvent(new Event("resize"));
        } else if (msg.type === "pluginsReloaded" && Array.isArray(msg.plugins)) {
            if (window.WolfyPlugins?.applyRemoteReload) {
                void window.WolfyPlugins.applyRemoteReload(msg.plugins);
            }
            if (msg.windowStyle) {
                if (window.WolfyOsThemes?.apply) window.WolfyOsThemes.apply(msg.windowStyle);
                else document.documentElement.setAttribute("data-os", msg.windowStyle);
            }
            if (msg.skin) {
                if (window.WolfySkins?.apply) window.WolfySkins.apply(msg.skin);
                else document.documentElement.setAttribute("data-skin", msg.skin);
            }
        }

        const customList = messageHandlers.get(msg.type);
        if (customList) {
            customList.forEach(fn => {
                try { fn(msg); } catch { }
            });
        }
    });

    function emitReady() {
        if (readySent) return;
        readySent = true;
        post({ type: "ready" });
    }

    // Espera a que los scripts del widget terminen de registrar sus listeners antes de avisar "ready"
    if (document.readyState === "complete") {
        queueMicrotask(emitReady);
    } else {
        window.addEventListener("DOMContentLoaded", emitReady, { once: true });
        window.addEventListener("load", emitReady, { once: true });
    }
})();