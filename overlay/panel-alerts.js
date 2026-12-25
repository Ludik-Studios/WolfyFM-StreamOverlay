(function initWolfyAlertsPanel() {
    const BASE_URL = "http://localhost:5123";

    const dom = {
        pane: document.getElementById("tab-alerts"),
        statusText: document.getElementById("status-text"),
        enterSelect: document.getElementById("select-alert-enter"),
        exitSelect: document.getElementById("select-alert-exit"),
        typeTabs: document.querySelectorAll(".alert-type-tab"),
        chkTypeEnabled: document.getElementById("chk-alert-type-enabled"),
        inTitle: document.getElementById("input-alert-title"),
        inTemplate: document.getElementById("input-alert-template"),
        selectTextStyle: document.getElementById("select-alert-text-style"),
        fontRow: document.getElementById("alert-font-row"),
        selectTextFont: document.getElementById("select-alert-text-font"),
        chkTextBold: document.getElementById("chk-alert-text-bold"),
        selectTextAnim: document.getElementById("select-alert-text-anim"),
        textStylePreview: document.getElementById("alert-text-style-preview"),
        chkShowMsg: document.getElementById("chk-alert-show-msg"),
        inDuration: document.getElementById("input-alert-duration"),
        inVolume: document.getElementById("input-alert-volume"),
        volLabel: document.getElementById("alert-vol-label"),
        imgCurrent: document.getElementById("alert-img-current"),
        imgPreview: document.getElementById("alert-img-preview"),
        inImgFile: document.getElementById("input-alert-img-file"),
        sndCurrent: document.getElementById("alert-snd-current"),
        inSndFile: document.getElementById("input-alert-snd-file")
    };

    if (!dom.pane) return;

    [dom.chkTypeEnabled, dom.chkShowMsg, dom.chkTextBold].forEach(chk => {
        if (!chk) return;
        chk.style.width = "auto";
        chk.style.minWidth = "0";
        chk.style.flex = "0 0 auto";
        chk.style.margin = "0";
        if (chk.parentElement) {
            chk.parentElement.style.justifyContent = "flex-start";
            chk.parentElement.style.width = "fit-content";
        }
    });

    const TYPE_LABELS = {
        follow: "Follow",
        subscription: "Suscripción",
        gift: "Subs Regaladas",
        donation: "Donación",
        bits: "Bits",
        raid: "Raid"
    };

    const SAMPLE_VALUES = {
        follow:       { user: "WolfyViewer", amount: "" },
        subscription: { user: "WolfySub", amount: "3 meses" },
        gift:         { user: "WolfyGeneroso", amount: "5" },
        donation:     { user: "Donador98", amount: "$5.00 USD" },
        bits:         { user: "CheererXP", amount: "500" },
        raid:         { user: "StreamerAmigo", amount: "42" }
    };

    const STYLE_LABELS = {
        classic: "Clásico del tema",
        wordart_rainbow: "WordArt Arcoíris",
        wordart_3d: "WordArt 3D Fuego",
        wordart_chrome: "Cromo",
        wordart_wave: "WordArt Ola Azul"
    };

    const ANIM_LABELS = {
        none: "Ninguna",
        wave: "Ola",
        float: "Flotar / Balanceo",
        bounce: "Rebote",
        pulse: "Pulso / Destello",
        shake: "Hype / Temblor",
        shine: "Desfile de color / Brillo"
    };

    let alertsConfig = null;
    let activeType = "follow";

    function notify(msg) {
        if (dom.statusText) dom.statusText.textContent = msg;
    }

    function escapeHtml(raw) {
        return String(raw ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function splitChars(word) {
        if (window.WolfyAlertFonts?.splitGraphemes) {
            return window.WolfyAlertFonts.splitGraphemes(word);
        }
        return Array.from(word);
    }

    function buildCharsMarkup(text, isWordArt) {
        const words = String(text || "").trim().split(/[\s\u3000]+/).filter(Boolean);
        const totalChars = Math.max(1, words.reduce((acc, w) => acc + splitChars(w).length, 0));
        let charIdx = 0;

        const htmlWords = words.map(word => {
            const chars = splitChars(word).map(ch => {
                const dy = (Math.sin(charIdx * 0.68) * 3.4).toFixed(2);
                const pct = totalChars > 1 ? ((charIdx / (totalChars - 1)) * 100).toFixed(1) : "50";
                const idx = charIdx++;
                const safeCh = escapeHtml(ch);

                if (isWordArt) {
                    return `<span class="wa-char" style="--ci:${idx};--wy:${dy}px;--wp:${pct}%;"><span class="wa-char-shadow" aria-hidden="true">${safeCh}</span><span class="wa-char-fill">${safeCh}</span></span>`;
                }
                return `<span class="wa-char" style="--ci:${idx};">${safeCh}</span>`;
            }).join("");
            return `<span class="wa-word">${chars}</span>`;
        }).join("");

        return `<span class="wa-wrap wa-chars-wrap">${htmlWords}</span>`;
    }

    function updateFontRowVisibility() {
        if (!dom.fontRow) return;
        const isClassic = (dom.selectTextStyle?.value || "classic") === "classic";
        dom.fontRow.hidden = !isClassic;
        dom.fontRow.style.display = isClassic ? "" : "none";
    }

    function renderTextStylePreview() {
        if (!dom.textStylePreview) return;
        const Fonts = window.WolfyAlertFonts;
        const sample = SAMPLE_VALUES[activeType] || SAMPLE_VALUES.follow;
        const rawTpl = (dom.inTemplate?.value || "¡{nombre}!").trim() || "¡{nombre}!";
        const rawText = rawTpl
            .replace(/\{nombre\}|\{user\}/gi, sample.user)
            .replace(/\{cantidad\}|\{amount\}/gi, sample.amount);

        const rawStyle = dom.selectTextStyle?.value || "classic";
        const styleKey = STYLE_LABELS[rawStyle] ? rawStyle : "classic";
        const rawAnim = dom.selectTextAnim?.value || "none";
        const animKey = ANIM_LABELS[rawAnim] ? rawAnim : "none";
        const isWordArt = styleKey !== "classic";
        const norm = Fonts?.normalizeFontAndBold
            ? Fonts.normalizeFontAndBold(dom.selectTextFont?.value || "default", !!dom.chkTextBold?.checked)
            : { font: "default", bold: !!dom.chkTextBold?.checked };
        const fontKey = !isWordArt ? norm.font : "default";
        const isBold = !isWordArt && norm.bold;
        const displayText = !isWordArt && Fonts ? Fonts.transformText(rawText, fontKey, isBold) : rawText;
        const needsChars = styleKey === "wordart_wave" || animKey === "wave" || animKey === "bounce";

        dom.textStylePreview.style.fontWeight = "";
        dom.textStylePreview.className = `wa-style-${styleKey}`;
        if (!isWordArt) {
            dom.textStylePreview.classList.add(`wa-font-${fontKey}`);
            if (isBold) dom.textStylePreview.classList.add("wa-font-bold");
        }
        if (isWordArt) dom.textStylePreview.classList.add("wa-active");
        if (animKey !== "none") dom.textStylePreview.classList.add("wa-has-anim");

        const motionClass = animKey !== "none" ? `wa-motion wa-anim-${animKey}` : "wa-motion";

        if (needsChars) {
            dom.textStylePreview.innerHTML = `<span class="${motionClass}">${buildCharsMarkup(displayText, isWordArt)}</span>`;
            return;
        }

        const safe = escapeHtml(displayText);
        if (!isWordArt) {
            dom.textStylePreview.innerHTML = `<span class="${motionClass}"><span class="wa-wrap wa-classic-fill">${safe}</span></span>`;
            return;
        }

        dom.textStylePreview.innerHTML = `<span class="${motionClass}"><span class="wa-wrap"><span class="wa-shadow" aria-hidden="true">${safe}</span><span class="wa-fill">${safe}</span></span></span>`;
    }

    async function fetchJson(endpoint, options = {}) {
        try {
            const res = await fetch(`${BASE_URL}${endpoint}`, { cache: "no-store", ...options });
            if (!res.ok) return null;
            return await res.json();
        } catch {
            return null;
        }
    }

    function renderGlobalControls() {
        if (!alertsConfig) return;
        document.querySelectorAll(".alert-global-enabled-btn").forEach(btn => {
            btn.classList.toggle("is-active", (btn.dataset.val === "true") === (alertsConfig.enabled !== false));
        });
        document.querySelectorAll(".alert-global-mute-btn").forEach(btn => {
            btn.classList.toggle("is-active", (btn.dataset.val === "true") === !!alertsConfig.muteAll);
        });
        if (dom.enterSelect) dom.enterSelect.value = alertsConfig.enterAnim || "pop";
        if (dom.exitSelect) dom.exitSelect.value = alertsConfig.exitAnim || "minimize";
    }

    function renderTypeTabsState() {
        dom.typeTabs.forEach(btn => {
            const typeKey = btn.dataset.alertType || "follow";
            const cfg = alertsConfig?.types?.[typeKey];
            const isDisabled = cfg && cfg.enabled === false;
            btn.classList.toggle("is-active", typeKey === activeType);
            btn.style.opacity = isDisabled ? "0.55" : "";
            btn.title = isDisabled ? `${TYPE_LABELS[typeKey] || typeKey} (Deshabilitada)` : (TYPE_LABELS[typeKey] || typeKey);
        });
    }

    function renderSelectedTypeForm() {
        if (!alertsConfig || !alertsConfig.types) return;
        const cfg = alertsConfig.types[activeType];
        if (!cfg) return;

        renderTypeTabsState();

        const Fonts = window.WolfyAlertFonts;
        const norm = Fonts?.normalizeFontAndBold
            ? Fonts.normalizeFontAndBold(cfg.textFont, cfg.textBold)
            : { font: cfg.textFont || "default", bold: !!cfg.textBold };

        if (dom.chkTypeEnabled) dom.chkTypeEnabled.checked = cfg.enabled !== false;
        if (dom.inTitle) dom.inTitle.value = cfg.windowTitle || "";
        if (dom.inTemplate) dom.inTemplate.value = cfg.messageTemplate || "";
        if (dom.selectTextStyle) dom.selectTextStyle.value = cfg.textStyle || "classic";
        if (dom.selectTextFont) dom.selectTextFont.value = norm.font;
        if (dom.chkTextBold) dom.chkTextBold.checked = norm.bold;
        if (dom.selectTextAnim) dom.selectTextAnim.value = cfg.textAnim || "none";
        if (dom.chkShowMsg) dom.chkShowMsg.checked = cfg.showUserMessage !== false;
        if (dom.inDuration) dom.inDuration.value = String((Number(cfg.durationMs || 5000) / 1000).toFixed(1));
        if (dom.inVolume) dom.inVolume.value = String(cfg.volume ?? 80);
        if (dom.volLabel) dom.volLabel.textContent = String(cfg.volume ?? 80);

        if (dom.imgCurrent) {
            dom.imgCurrent.textContent = cfg.hasImage ? (cfg.imageFileName || "Imagen cargada") : "Ícono retro por defecto";
        }
        if (dom.imgPreview) {
            if (cfg.hasImage) {
                dom.imgPreview.src = `${BASE_URL}/alerts/media?type=${encodeURIComponent(activeType)}&kind=image&v=${cfg.imageVersion}`;
                dom.imgPreview.hidden = false;
            } else {
                dom.imgPreview.removeAttribute("src");
                dom.imgPreview.hidden = true;
            }
        }
        if (dom.sndCurrent) {
            dom.sndCurrent.textContent = cfg.hasSound ? (cfg.soundFileName || "Audio cargado") : "Timbre retro integrado";
        }

        updateFontRowVisibility();
        renderTextStylePreview();
    }

    async function loadConfig() {
        const data = await fetchJson("/alerts/config");
        if (data?.config) {
            alertsConfig = data.config;
            renderGlobalControls();
            renderSelectedTypeForm();
        }
    }

    async function saveGlobalPatch(patch, noticeMsg) {
        const data = await fetchJson("/alerts/config", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(patch)
        });
        if (data?.config) {
            alertsConfig = data.config;
            renderGlobalControls();
            if (noticeMsg) notify(noticeMsg);
        }
    }

    async function patchActiveType(partialSettings, noticeMsg) {
        const targetType = activeType;
        if (alertsConfig?.types?.[targetType]) {
            Object.assign(alertsConfig.types[targetType], partialSettings);
            renderTypeTabsState();
        }

        const data = await fetchJson("/alerts/config", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ type: targetType, settings: partialSettings })
        });
        if (data?.config) {
            alertsConfig = data.config;
            renderTypeTabsState();
            if (activeType === targetType) renderSelectedTypeForm();
            if (noticeMsg) notify(noticeMsg);
        }
    }

    async function saveActiveTypeSettings(noticeMsg) {
        const sec = Math.max(1.5, Math.min(20, parseFloat(dom.inDuration?.value || "5") || 5));
        const settings = {
            enabled: !!dom.chkTypeEnabled?.checked,
            windowTitle: (dom.inTitle?.value || "").trim(),
            messageTemplate: (dom.inTemplate?.value || "").trim(),
            textStyle: dom.selectTextStyle?.value || "classic",
            textFont: dom.selectTextFont?.value || "default",
            textBold: !!dom.chkTextBold?.checked,
            textAnim: dom.selectTextAnim?.value || "none",
            showUserMessage: !!dom.chkShowMsg?.checked,
            durationMs: Math.round(sec * 1000),
            volume: Math.max(0, Math.min(100, parseInt(dom.inVolume?.value || "80", 10) || 0))
        };

        await patchActiveType(settings, noticeMsg || `Alerta de ${TYPE_LABELS[activeType] || activeType} guardada`);
    }

    // Eventos globales
    document.querySelectorAll(".alert-global-enabled-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const enabled = btn.dataset.val === "true";
            void saveGlobalPatch({ enabled }, enabled ? "Alertas activadas" : "Alertas en pausa");
        });
    });

    document.querySelectorAll(".alert-global-mute-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const muteAll = btn.dataset.val === "true";
            void saveGlobalPatch({ muteAll }, muteAll ? "Audio de alertas silenciado" : "Audio de alertas activo");
        });
    });

    dom.enterSelect?.addEventListener("change", () => {
        void saveGlobalPatch({ enterAnim: dom.enterSelect.value }, "Animación de entrada actualizada");
    });

    dom.exitSelect?.addEventListener("change", () => {
        void saveGlobalPatch({ exitAnim: dom.exitSelect.value }, "Animación de salida actualizada");
    });

    // Pruebas rápidas
    document.querySelectorAll(".alert-quick-test-btn").forEach(btn => {
        btn.addEventListener("click", async () => {
            const type = btn.dataset.testType || "follow";
            await fetchJson(`/alerts/test?type=${encodeURIComponent(type)}`, { method: "POST" });
            notify(`Alerta de prueba enviada: ${TYPE_LABELS[type] || type}`);
        });
    });

    document.getElementById("btn-alerts-clear")?.addEventListener("click", async () => {
        await fetchJson("/alerts/clear", { method: "POST" });
        notify("Cola de alertas limpiada");
    });

    // Cambio de tipo de alerta
    dom.typeTabs.forEach(btn => {
        btn.addEventListener("click", () => {
            activeType = btn.dataset.alertType || "follow";
            renderSelectedTypeForm();
        });
    });

    // Guardado inmediato y vista previa
    dom.chkTypeEnabled?.addEventListener("change", () => {
        const enabled = !!dom.chkTypeEnabled.checked;
        const label = TYPE_LABELS[activeType] || activeType;
        void patchActiveType({ enabled }, `${label}: ${enabled ? "habilitada" : "deshabilitada"}`);
    });

    dom.selectTextStyle?.addEventListener("change", () => {
        const textStyle = dom.selectTextStyle.value || "classic";
        const label = TYPE_LABELS[activeType] || activeType;
        updateFontRowVisibility();
        renderTextStylePreview();
        void patchActiveType({ textStyle }, `Estilo (${label}): ${STYLE_LABELS[textStyle] || textStyle}`);
    });

    dom.selectTextFont?.addEventListener("change", () => {
        const textFont = dom.selectTextFont.value || "default";
        const label = TYPE_LABELS[activeType] || activeType;
        const fontLabel = window.WolfyAlertFonts?.LABELS?.[textFont] || textFont;
        renderTextStylePreview();
        void patchActiveType({ textFont }, `Tipografía (${label}): ${fontLabel}`);
    });

    dom.chkTextBold?.addEventListener("change", () => {
        const textBold = !!dom.chkTextBold.checked;
        const label = TYPE_LABELS[activeType] || activeType;
        renderTextStylePreview();
        void patchActiveType({ textBold }, `Negrita (${label}): ${textBold ? "activada" : "desactivada"}`);
    });

    dom.selectTextAnim?.addEventListener("change", () => {
        const textAnim = dom.selectTextAnim.value || "none";
        const label = TYPE_LABELS[activeType] || activeType;
        renderTextStylePreview();
        void patchActiveType({ textAnim }, `Animación (${label}): ${ANIM_LABELS[textAnim] || textAnim}`);
    });

    dom.inTemplate?.addEventListener("input", () => {
        renderTextStylePreview();
    });

    dom.chkShowMsg?.addEventListener("change", () => {
        const showUserMessage = !!dom.chkShowMsg.checked;
        const label = TYPE_LABELS[activeType] || activeType;
        void patchActiveType({ showUserMessage }, `${label}: mensaje del viewer ${showUserMessage ? "visible" : "oculto"}`);
    });

    dom.inVolume?.addEventListener("input", () => {
        if (dom.volLabel) dom.volLabel.textContent = dom.inVolume.value;
    });

    dom.inVolume?.addEventListener("change", () => {
        const volume = Math.max(0, Math.min(100, parseInt(dom.inVolume.value || "80", 10) || 0));
        const label = TYPE_LABELS[activeType] || activeType;
        void patchActiveType({ volume }, `Volumen (${label}): ${volume}%`);
    });

    document.getElementById("btn-alert-save-type")?.addEventListener("click", () => {
        void saveActiveTypeSettings();
    });

    document.getElementById("btn-alert-test-current")?.addEventListener("click", async () => {
        await saveActiveTypeSettings(`Probando alerta: ${TYPE_LABELS[activeType] || activeType}...`);
        await fetchJson(`/alerts/test?type=${encodeURIComponent(activeType)}`, { method: "POST" });
    });

    // Subir / quitar imagen o GIF
    document.getElementById("btn-alert-upload-img")?.addEventListener("click", async () => {
        const file = dom.inImgFile?.files?.[0];
        if (!file) { notify("Selecciona primero un GIF, PNG, JPG o WebP"); return; }
        if (file.size > 12 * 1024 * 1024) { notify("La imagen/GIF supera 12 MB"); return; }

        notify("Subiendo imagen/GIF...");
        const data = await fetchJson(
            `/alerts/media?type=${encodeURIComponent(activeType)}&kind=image&name=${encodeURIComponent(file.name)}`,
            { method: "POST", headers: { "Content-Type": file.type || "image/gif" }, body: file }
        );
        if (data?.ok && data.config) {
            alertsConfig = data.config;
            dom.inImgFile.value = "";
            renderSelectedTypeForm();
            notify(`Imagen cargada para ${TYPE_LABELS[activeType]}: ${file.name}`);
        } else {
            notify(data?.error || "Error al subir la imagen/GIF");
        }
    });

    document.getElementById("btn-alert-reset-img")?.addEventListener("click", async () => {
        const data = await fetchJson(`/alerts/media/reset?type=${encodeURIComponent(activeType)}&kind=image`, { method: "POST" });
        if (data?.config) {
            alertsConfig = data.config;
            renderSelectedTypeForm();
            notify(`Imagen restablecida (${TYPE_LABELS[activeType]})`);
        }
    });

    // Subir / quitar / probar sonido
    document.getElementById("btn-alert-upload-snd")?.addEventListener("click", async () => {
        const file = dom.inSndFile?.files?.[0];
        if (!file) { notify("Selecciona primero un audio (.mp3, .wav, .ogg)"); return; }
        if (file.size > 8 * 1024 * 1024) { notify("El sonido supera 8 MB"); return; }

        notify("Subiendo sonido...");
        const data = await fetchJson(
            `/alerts/media?type=${encodeURIComponent(activeType)}&kind=sound&name=${encodeURIComponent(file.name)}`,
            { method: "POST", headers: { "Content-Type": file.type || "audio/mpeg" }, body: file }
        );
        if (data?.ok && data.config) {
            alertsConfig = data.config;
            dom.inSndFile.value = "";
            renderSelectedTypeForm();
            notify(`Sonido cargado para ${TYPE_LABELS[activeType]}: ${file.name}`);
        } else {
            notify(data?.error || "Error al subir el sonido");
        }
    });

    document.getElementById("btn-alert-reset-snd")?.addEventListener("click", async () => {
        const data = await fetchJson(`/alerts/media/reset?type=${encodeURIComponent(activeType)}&kind=sound`, { method: "POST" });
        if (data?.config) {
            alertsConfig = data.config;
            renderSelectedTypeForm();
            notify(`Restaurado timbre retro (${TYPE_LABELS[activeType]})`);
        }
    });

    document.getElementById("btn-alert-preview-snd")?.addEventListener("click", () => {
        const cfg = alertsConfig?.types?.[activeType];
        const vol = Math.max(0, Math.min(1, (parseInt(dom.inVolume?.value || "80", 10) || 0) / 100));
        if (cfg?.hasSound) {
            const audio = new Audio(`${BASE_URL}/alerts/media?type=${encodeURIComponent(activeType)}&kind=sound&v=${cfg.soundVersion}`);
            audio.volume = vol;
            audio.play().catch(() => notify("No se pudo reproducir el sonido"));
        } else {
            void fetchJson(`/alerts/test?type=${encodeURIComponent(activeType)}`, { method: "POST" });
            notify(`Probando alerta y sonido (${TYPE_LABELS[activeType]})`);
        }
    });

    document.querySelector('.tab-btn[data-tab="alerts"]')?.addEventListener("click", () => {
        void loadConfig();
    });

    updateFontRowVisibility();
    void loadConfig();
})();