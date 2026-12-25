(function initWolfyAlertsWidget() {
    const BASE_URL = "http://localhost:5123";
    const params = new URLSearchParams(location.search);
    const IS_EMBED = window.self !== window.top;
    const IS_EDIT = params.get("edit") === "1";

    const dom = {
        win: document.getElementById("alert-window"),
        titleIcon: document.getElementById("alert-title-icon"),
        titleText: document.getElementById("alert-title-text"),
        minBtn: document.getElementById("btn-minimize"),
        mediaImg: document.getElementById("alert-media-img"),
        mediaFallback: document.getElementById("alert-media-fallback"),
        headline: document.getElementById("alert-headline"),
        submessage: document.getElementById("alert-submessage")
    };

    const TYPE_META = {
        follow:       { icon: "★", label: "Nuevo Seguidor" },
        subscription: { icon: "✦", label: "Nueva Suscripción" },
        gift:         { icon: "🎁", label: "Subs Regaladas" },
        donation:     { icon: "💎", label: "Nueva Donación" },
        bits:         { icon: "⚡", label: "Bits Recibidos" },
        raid:         { icon: "🚀", label: "Raid Entrante" }
    };

    const WORDART_STYLES = new Set([
        "wordart_rainbow",
        "wordart_3d",
        "wordart_chrome",
        "wordart_wave"
    ]);

    const VALID_ANIMS = new Set([
        "none",
        "wave",
        "float",
        "bounce",
        "pulse",
        "shake",
        "shine"
    ]);

    const queue = [];
    let isPlaying = false;
    let currentTimer = 0;
    let exitTimer = 0;
    let nextTimer = 0;
    let activeAudio = null;
    let audioCtx = null;
    let playSeq = 0;

    function escapeHtml(raw) {
        return String(raw ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function applyTheme(skin, windowStyle) {
        if (windowStyle) {
            if (window.WolfyOsThemes?.apply) window.WolfyOsThemes.apply(windowStyle);
            else document.documentElement.setAttribute("data-os", windowStyle);
        }
        if (skin) {
            if (window.WolfySkins?.apply) window.WolfySkins.apply(skin);
            else document.documentElement.setAttribute("data-skin", skin);
        }
    }

    function applyVisualPrefs(fontScale, borderTrans) {
        if (IS_EMBED) return;
        const fs = Math.max(75, Math.min(150, Math.round(Number(fontScale) || 100)));
        const bt = Math.max(0, Math.min(100, Math.round(Number(borderTrans) || 0)));
        document.documentElement.style.setProperty("--wolfy-font-scale", String(fs / 100));
        document.documentElement.style.setProperty("--wolfy-border-opacity", String((100 - bt) / 100));
        document.documentElement.setAttribute("data-font-custom", fs !== 100 ? "1" : "0");
        document.documentElement.setAttribute("data-border-trans", bt >= 100 ? "2" : (bt > 0 ? "1" : "0"));
    }

    function normalizeAlert(raw) {
        if (!raw || typeof raw !== "object") return null;
        return {
            id: raw.id ?? raw.Id ?? "",
            type: String(raw.type ?? raw.Type ?? "follow").toLowerCase(),
            windowTitle: raw.windowTitle ?? raw.WindowTitle ?? "¡Nueva Alerta!",
            userName: raw.userName ?? raw.UserName ?? "",
            amountText: raw.amountText ?? raw.AmountText ?? "",
            formattedText: raw.formattedText ?? raw.FormattedText ?? "",
            userMessage: raw.userMessage ?? raw.UserMessage ?? "",
            showUserMessage: (raw.showUserMessage ?? raw.ShowUserMessage) !== false,
            durationMs: Math.max(1500, Math.min(20000, Number(raw.durationMs ?? raw.DurationMs ?? 5000))),
            volume: Math.max(0, Math.min(100, Number(raw.volume ?? raw.Volume ?? 80))),
            muted: Boolean(raw.muted ?? raw.Muted ?? false),
            textStyle: String(raw.textStyle ?? raw.TextStyle ?? "classic").toLowerCase(),
            textFont: String(raw.textFont ?? raw.TextFont ?? "default").toLowerCase(),
            textBold: Boolean(raw.textBold ?? raw.TextBold ?? false),
            textAnim: String(raw.textAnim ?? raw.TextAnim ?? "none").toLowerCase(),
            enterAnim: raw.enterAnim ?? raw.EnterAnim ?? "pop",
            exitAnim: raw.exitAnim ?? raw.ExitAnim ?? "minimize",
            hasImage: Boolean(raw.hasImage ?? raw.HasImage ?? false),
            imageVersion: Number(raw.imageVersion ?? raw.ImageVersion ?? 0),
            hasSound: Boolean(raw.hasSound ?? raw.HasSound ?? false),
            soundVersion: Number(raw.soundVersion ?? raw.SoundVersion ?? 0)
        };
    }

    function clearAnimClasses() {
        dom.win.classList.remove(
            "is-idle",
            "is-edit-idle",
            "enter-pop",
            "enter-slide",
            "enter-zoom",
            "enter-fade",
            "exit-minimize",
            "exit-fade"
        );
        dom.minBtn?.classList.remove("is-pressed");
    }

    function renderIdleState() {
        clearAnimClasses();
        dom.headline.className = "alert-headline";
        if (IS_EDIT) {
            dom.win.classList.add("is-edit-idle");
            dom.titleIcon.textContent = "🔔";
            dom.titleText.textContent = "Wolfy Alerts — Modo edición";
            dom.mediaImg.hidden = true;
            dom.mediaImg.removeAttribute("src");
            dom.mediaFallback.hidden = false;
            dom.mediaFallback.innerHTML = `
                <div class="alert-fallback-badge">🔔</div>
                <div class="alert-fallback-hint">Aquí aparecerá el GIF / imagen de tus alertas</div>
            `;
            dom.headline.textContent = "Texto de la alerta (ej. ¡WolfyViewer ahora te sigue!)";
            dom.submessage.hidden = false;
            dom.submessage.textContent = "En OBS esta ventana permanece invisible hasta que llegue una alerta.";
        } else {
            dom.win.classList.add("is-idle");
        }
    }

    function stopCurrentSound() {
        if (activeAudio) {
            try {
                activeAudio.pause();
                activeAudio.currentTime = 0;
            } catch { }
            activeAudio = null;
        }
    }

    function unlockAudioContext() {
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            if (!audioCtx) audioCtx = new AudioCtx();
            if (audioCtx.state === "suspended") {
                audioCtx.resume().catch(() => {});
            }
        } catch { }
    }

    window.addEventListener("pointerdown", unlockAudioContext, { passive: true });
    window.addEventListener("keydown", unlockAudioContext, { passive: true });
    window.addEventListener("message", (e) => {
        if (e.data?.source === "wolfy-profile" && e.data?.type === "unlockAudio") {
            unlockAudioContext();
        }
    });

    function playRetroChime(type, volume01) {
        if (volume01 <= 0) return;
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            if (!audioCtx) audioCtx = new AudioCtx();

            const playNotes = () => {
                const patterns = {
                    follow:       [523.25, 659.25, 783.99],
                    subscription: [523.25, 659.25, 783.99, 1046.5],
                    gift:         [587.33, 739.99, 880.0, 1174.66],
                    donation:     [659.25, 880.0, 1046.5, 1318.5],
                    bits:         [783.99, 987.77, 1174.66],
                    raid:         [440.0, 554.37, 659.25, 880.0]
                };
                const notes = patterns[type] || patterns.follow;
                const now = audioCtx.currentTime;

                notes.forEach((freq, idx) => {
                    const osc = audioCtx.createOscillator();
                    const gain = audioCtx.createGain();
                    osc.type = "triangle";
                    const start = now + idx * 0.085;
                    osc.frequency.setValueAtTime(freq, start);
                    gain.gain.setValueAtTime(0.0001, start);
                    gain.gain.exponentialRampToValueAtTime(Math.max(0.01, volume01 * 0.24), start + 0.02);
                    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.34);
                    osc.connect(gain);
                    gain.connect(audioCtx.destination);
                    osc.start(start);
                    osc.stop(start + 0.36);
                });
            };

            if (audioCtx.state === "suspended") {
                audioCtx.resume().then(playNotes).catch(() => {});
            } else {
                playNotes();
            }
        } catch { }
    }

    function playAlertAudio(al) {
        stopCurrentSound();
        if (al.muted || al.volume <= 0) return;
        const vol = Math.max(0, Math.min(1, al.volume / 100));

        if (al.hasSound) {
            const url = `${BASE_URL}/alerts/media?type=${encodeURIComponent(al.type)}&kind=sound&v=${al.soundVersion}&p=${playSeq}`;
            const audio = new Audio(url);
            audio.volume = vol;
            activeAudio = audio;
            audio.play().catch(() => {
                playRetroChime(al.type, vol);
            });
        } else {
            playRetroChime(al.type, vol);
        }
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
                const dy = (Math.sin(charIdx * 0.68) * 3.8).toFixed(2);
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

    function renderFormattedHeadline(al) {
        const Fonts = window.WolfyAlertFonts;
        const rawText = al.formattedText || al.userName || "¡Nueva alerta!";
        const styleKey = WORDART_STYLES.has(al.textStyle) ? al.textStyle : "classic";
        const animKey = VALID_ANIMS.has(al.textAnim) ? al.textAnim : "none";
        const isWordArt = styleKey !== "classic";
        const norm = Fonts?.normalizeFontAndBold
            ? Fonts.normalizeFontAndBold(al.textFont, al.textBold)
            : { font: "default", bold: !!al.textBold };
        const fontKey = !isWordArt ? norm.font : "default";
        const isBold = !isWordArt && norm.bold;
        const displayText = !isWordArt && Fonts ? Fonts.transformText(rawText, fontKey, isBold) : rawText;
        const needsChars = styleKey === "wordart_wave" || animKey === "wave" || animKey === "bounce";

        dom.headline.className = `alert-headline wa-style-${styleKey}`;
        if (!isWordArt) {
            dom.headline.classList.add(`wa-font-${fontKey}`);
            if (isBold) dom.headline.classList.add("wa-font-bold");
        }
        if (isWordArt) dom.headline.classList.add("wa-active");
        if (animKey !== "none") dom.headline.classList.add("wa-has-anim");

        const motionClass = animKey !== "none" ? `wa-motion wa-anim-${animKey}` : "wa-motion";

        if (needsChars) {
            dom.headline.innerHTML = `<span class="${motionClass}">${buildCharsMarkup(displayText, isWordArt)}</span>`;
            return;
        }

        if (!isWordArt) {
            let html = escapeHtml(displayText);
            if (al.userName) {
                const txUser = Fonts ? Fonts.transformText(al.userName, fontKey, isBold) : al.userName;
                const safeUser = escapeHtml(txUser);
                html = html.replace(safeUser, `<span class="alert-highlight">${safeUser}</span>`);
            }
            if (al.amountText) {
                const txAmt = Fonts ? Fonts.transformText(al.amountText, fontKey, isBold) : al.amountText;
                const safeAmt = escapeHtml(txAmt);
                html = html.replace(safeAmt, `<span class="alert-highlight">${safeAmt}</span>`);
            }
            dom.headline.innerHTML = `<span class="${motionClass}"><span class="wa-wrap wa-classic-fill">${html}</span></span>`;
            return;
        }

        const safeText = escapeHtml(displayText);
        dom.headline.innerHTML = `<span class="${motionClass}"><span class="wa-wrap"><span class="wa-shadow" aria-hidden="true">${safeText}</span><span class="wa-fill">${safeText}</span></span></span>`;
    }

    function renderAlertContent(al) {
        const meta = TYPE_META[al.type] || TYPE_META.follow;
        dom.titleIcon.textContent = meta.icon;
        dom.titleText.textContent = al.windowTitle || meta.label;

        if (al.hasImage) {
            dom.mediaFallback.hidden = true;
            dom.mediaImg.hidden = false;
            dom.mediaImg.src = `${BASE_URL}/alerts/media?type=${encodeURIComponent(al.type)}&kind=image&v=${al.imageVersion}&p=${playSeq}`;
            dom.mediaImg.onerror = () => {
                dom.mediaImg.hidden = true;
                dom.mediaFallback.hidden = false;
                dom.mediaFallback.innerHTML = `<div class="alert-fallback-badge">${meta.icon}</div>`;
            };
        } else {
            dom.mediaImg.hidden = true;
            dom.mediaImg.removeAttribute("src");
            dom.mediaFallback.hidden = false;
            dom.mediaFallback.innerHTML = `<div class="alert-fallback-badge">${meta.icon}</div>`;
        }

        renderFormattedHeadline(al);

        if (al.showUserMessage && al.userMessage) {
            dom.submessage.textContent = al.userMessage;
            dom.submessage.hidden = false;
        } else {
            dom.submessage.textContent = "";
            dom.submessage.hidden = true;
        }
    }

    function playNext() {
        if (isPlaying) return;
        if (queue.length === 0) {
            renderIdleState();
            return;
        }

        const al = queue.shift();
        isPlaying = true;
        playSeq++;

        clearAnimClasses();
        renderAlertContent(al);

        void dom.win.offsetWidth;

        const enterClass = al.enterAnim === "slide" ? "enter-slide"
            : al.enterAnim === "zoom" ? "enter-zoom"
                : al.enterAnim === "fade" ? "enter-fade"
                    : "enter-pop";

        dom.win.classList.add(enterClass);
        playAlertAudio(al);

        const exitClass = al.exitAnim === "fade" ? "exit-fade" : "exit-minimize";
        const exitDurationMs = exitClass === "exit-minimize" ? 440 : 300;
        const holdMs = Math.max(1000, al.durationMs);

        clearTimeout(currentTimer);
        clearTimeout(exitTimer);
        clearTimeout(nextTimer);

        currentTimer = setTimeout(() => {
            dom.win.classList.remove("enter-pop", "enter-slide", "enter-zoom", "enter-fade");
            if (exitClass === "exit-minimize") {
                dom.minBtn?.classList.add("is-pressed");
            }
            void dom.win.offsetWidth;
            dom.win.classList.add(exitClass);

            exitTimer = setTimeout(() => {
                stopCurrentSound();
                isPlaying = false;
                if (queue.length > 0) {
                    dom.win.classList.remove(exitClass);
                    dom.win.classList.add("is-idle");
                    nextTimer = setTimeout(playNext, 240);
                } else {
                    renderIdleState();
                }
            }, exitDurationMs);
        }, holdMs);
    }

    function clearQueueNow() {
        queue.length = 0;
        clearTimeout(currentTimer);
        clearTimeout(exitTimer);
        clearTimeout(nextTimer);
        stopCurrentSound();
        isPlaying = false;
        renderIdleState();
    }

    function connectAlertsStream() {
        if (typeof EventSource === "undefined") return;
        try {
            const es = new EventSource(`${BASE_URL}/alerts/stream`);

            es.addEventListener("alertsInit", (ev) => {
                try {
                    const data = JSON.parse(ev.data);
                    if (data?.state) {
                        applyTheme(data.state.skin, data.state.windowStyle);
                        applyVisualPrefs(data.state.uiFontScale, data.state.windowBorderTransparency);
                    }
                } catch { }
            });

            es.addEventListener("state", (ev) => {
                try {
                    const msg = JSON.parse(ev.data);
                    if (msg?.state) {
                        applyTheme(msg.state.skin, msg.state.windowStyle);
                        applyVisualPrefs(msg.state.uiFontScale, msg.state.windowBorderTransparency);
                    }
                } catch { }
            });

            es.addEventListener("alert", (ev) => {
                try {
                    const parsed = normalizeAlert(JSON.parse(ev.data));
                    if (!parsed) return;
                    queue.push(parsed);
                    if (!isPlaying) playNext();
                } catch { }
            });

            es.addEventListener("alertsClear", () => {
                clearQueueNow();
            });
        } catch { }
    }

    try {
        applyTheme(
            localStorage.getItem("wolfy_fm_skin") || "default",
            localStorage.getItem("wolfy_fm_window_style") || "win98"
        );
    } catch { }

    renderIdleState();
    connectAlertsStream();

    if (!IS_EMBED && window.WolfyPlugins?.initStandalone) {
        void window.WolfyPlugins.initStandalone();
    }
})();