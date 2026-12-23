const CONFIG = {
    baseUrl: "http://localhost:5123",
    pollIntervalMs: 650,
    maxDomMessages: 60
};

const DEFAULT_AVATAR = "data:image/svg+xml;utf8," + encodeURIComponent(`
  <svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#bfe2ff"/>
        <stop offset="100%" stop-color="#6fa8e8"/>
      </linearGradient>
    </defs>
    <rect width="64" height="64" fill="url(#bg)"/>
    <circle cx="32" cy="24" r="12" fill="#46c92e" stroke="#1b5911" stroke-width="2"/>
    <path d="M12 56c0-13 9-20 20-20s20 7 20 20z" fill="#32b21c" stroke="#1b5911" stroke-width="2"/>
  </svg>`);

const dom = {
    window: document.getElementById("msn-window"),
    titleText: document.getElementById("msn-title-text"),
    menuBar: document.getElementById("msn-menubar"),
    toolBar: document.getElementById("msn-toolbar"),
    contactBar: document.getElementById("msn-contact-bar"),
    noticeBanner: document.getElementById("msn-notice-banner"),
    composeArea: document.getElementById("msn-compose-area"),
    avatarCol: document.getElementById("msn-avatar-col"),
    channelLabel: document.getElementById("msn-channel-label"),
    messages: document.getElementById("msn-messages"),
    avatarImg: document.getElementById("msn-avatar-img"),
    soundLabel: document.getElementById("msn-sound-label"),
    lastActivity: document.getElementById("msn-last-activity"),
    statusText: document.getElementById("msn-status-text"),
    chipTwitch: document.getElementById("chip-twitch"),
    chipKick: document.getElementById("chip-kick")
};

const state = {
    lastId: 0,
    initialized: false,
    isPolling: false,
    soundEnabled: true,
    soundVolume: 75,
    soundCooldownMs: 1200,
    soundFileName: "",
    soundVersion: 0,
    lastSoundPlayedAt: 0,
    lastNudgeSoundAt: 0,
    nudgeTimer: null,
    audioCtx: null,
    thirdPartyEmotes: {},
    emotesVersion: 0,
    isFetchingEmotes: false,
    appliedAvatarSig: ""
};

dom.avatarImg.src = DEFAULT_AVATAR;
dom.avatarImg.addEventListener("error", () => {
    if (dom.avatarImg.src !== DEFAULT_AVATAR) {
        dom.avatarImg.src = DEFAULT_AVATAR;
    }
});

function normalizeMessage(raw) {
    if (!raw) return null;
    return {
        id: Number(raw.id ?? raw.Id ?? 0),
        platform: raw.platform ?? raw.Platform ?? "custom",
        author: raw.author ?? raw.Author ?? "Anónimo",
        color: raw.color ?? raw.Color ?? "#003399",
        text: raw.text ?? raw.Text ?? "",
        badge: raw.badge ?? raw.Badge ?? "",
        emotes: raw.emotes ?? raw.Emotes ?? "",
        isNudge: Boolean(raw.isNudge ?? raw.IsNudge ?? false),
        time: raw.time ?? raw.Time ?? ""
    };
}

async function fetchThirdPartyEmotes() {
    if (state.isFetchingEmotes) return;
    state.isFetchingEmotes = true;
    try {
        const res = await fetch(`${CONFIG.baseUrl}/chat/emotes`, { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        const map = data.emotes ?? data.Emotes;
        const ver = Number(data.version ?? data.Version ?? 0);
        if (map && typeof map === "object") {
            state.thirdPartyEmotes = map;
            state.emotesVersion = ver;
        }
    } catch { } finally {
        state.isFetchingEmotes = false;
    }
}

function getAudioContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!state.audioCtx) state.audioCtx = new AudioCtx();
    if (state.audioCtx.state === "suspended") state.audioCtx.resume().catch(() => {});
    return state.audioCtx;
}

function playClassicMsnChime(volume01) {
    try {
        const ctx = getAudioContext();
        if (!ctx) return;

        const now = ctx.currentTime;
        const notes = [880, 1174.66, 1567.98];
        notes.forEach((freq, i) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "triangle";
            osc.frequency.setValueAtTime(freq, now + i * 0.08);
            gain.gain.setValueAtTime(0.0001, now + i * 0.08);
            gain.gain.exponentialRampToValueAtTime(Math.max(0.01, volume01 * 0.25), now + i * 0.08 + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.08 + 0.28);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + i * 0.08);
            osc.stop(now + i * 0.08 + 0.3);
        });
    } catch { }
}

function playMsnNudgeSound() {
    if (!state.soundEnabled || state.soundVolume <= 0) return;

    const nowMs = Date.now();
    if (nowMs - state.lastNudgeSoundAt < 650) return;
    state.lastNudgeSoundAt = nowMs;

    try {
        const ctx = getAudioContext();
        if (!ctx) return;

        const vol = Math.max(0.02, Math.min(1, state.soundVolume / 100) * 0.32);
        const now = ctx.currentTime;

        const bursts = [
            { start: 0.00, dur: 0.28 },
            { start: 0.34, dur: 0.34 }
        ];

        bursts.forEach(({ start, dur }) => {
            const osc = ctx.createOscillator();
            const lfo = ctx.createOscillator();
            const lfoGain = ctx.createGain();
            const filter = ctx.createBiquadFilter();
            const master = ctx.createGain();

            osc.type = "sawtooth";
            osc.frequency.setValueAtTime(145, now + start);
            osc.frequency.linearRampToValueAtTime(118, now + start + dur);

            lfo.type = "square";
            lfo.frequency.setValueAtTime(28, now + start);
            lfoGain.gain.setValueAtTime(35, now + start);

            filter.type = "bandpass";
            filter.frequency.setValueAtTime(520, now + start);
            filter.Q.setValueAtTime(2.2, now + start);

            master.gain.setValueAtTime(0.0001, now + start);
            master.gain.linearRampToValueAtTime(vol, now + start + 0.025);
            master.gain.setValueAtTime(vol, now + start + dur - 0.04);
            master.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);

            lfo.connect(lfoGain);
            lfoGain.connect(osc.frequency);
            osc.connect(filter);
            filter.connect(master);
            master.connect(ctx.destination);

            lfo.start(now + start);
            osc.start(now + start);
            lfo.stop(now + start + dur + 0.02);
            osc.stop(now + start + dur + 0.02);
        });
    } catch { }
}

function triggerNudgeVisual() {
    clearTimeout(state.nudgeTimer);
    dom.window.classList.remove("is-nudging");
    void dom.window.offsetWidth;
    dom.window.classList.add("is-nudging");
    state.nudgeTimer = setTimeout(() => {
        dom.window.classList.remove("is-nudging");
    }, 760);
}

function playNotificationSound() {
    if (!state.soundEnabled || state.soundVolume <= 0) return;

    const now = Date.now();
    if (now - state.lastSoundPlayedAt < state.soundCooldownMs) return;
    state.lastSoundPlayedAt = now;

    const vol = Math.max(0, Math.min(1, state.soundVolume / 100));

    if (state.soundFileName) {
        const audio = new Audio(`${CONFIG.baseUrl}/chat/sound?v=${state.soundVersion}`);
        audio.volume = vol;
        audio.play().catch(() => playClassicMsnChime(vol));
    } else {
        playClassicMsnChime(vol);
    }
}

function parseTwitchEmoteTag(emotesTag) {
    if (!emotesTag || typeof emotesTag !== "string") return [];
    const occurrences = [];

    for (const group of emotesTag.split("/")) {
        const sepIdx = group.indexOf(":");
        if (sepIdx <= 0) continue;

        const emoteId = group.slice(0, sepIdx).trim();
        if (!/^[a-zA-Z0-9_-]+$/.test(emoteId)) continue;

        const ranges = group.slice(sepIdx + 1).split(",");
        for (const r of ranges) {
            const parts = r.split("-");
            if (parts.length !== 2) continue;
            const start = parseInt(parts[0], 10);
            const end = parseInt(parts[1], 10);
            if (!Number.isNaN(start) && !Number.isNaN(end) && end >= start) {
                occurrences.push({ id: emoteId, start, end });
            }
        }
    }

    occurrences.sort((a, b) => a.start - b.start);
    return occurrences;
}

function appendTextWithThirdPartyEmotes(container, plainSegment) {
    if (!plainSegment) return;

    const tokens = plainSegment.split(/(\s+)/);
    for (const token of tokens) {
        if (!token) continue;

        if (/^\s+$/.test(token)) {
            container.appendChild(document.createTextNode(token));
            continue;
        }

        const emoteUrl = Object.prototype.hasOwnProperty.call(state.thirdPartyEmotes, token)
            ? state.thirdPartyEmotes[token]
            : null;

        if (emoteUrl) {
            const img = document.createElement("img");
            img.className = "msn-emote";
            img.alt = token;
            img.title = token;
            img.loading = "lazy";
            img.src = emoteUrl;
            container.appendChild(img);
        } else {
            container.appendChild(document.createTextNode(token));
        }
    }
}

function renderTextWithEmotes(container, text, emotesTag) {
    const occurrences = parseTwitchEmoteTag(emotesTag);
    if (occurrences.length === 0) {
        appendTextWithThirdPartyEmotes(container, text || "");
        return;
    }

    const chars = Array.from(text || "");
    let cursor = 0;

    for (const em of occurrences) {
        if (em.start < cursor || em.start >= chars.length) continue;

        if (em.start > cursor) {
            appendTextWithThirdPartyEmotes(container, chars.slice(cursor, em.start).join(""));
        }

        const endExclusive = Math.min(em.end + 1, chars.length);
        const altCode = chars.slice(em.start, endExclusive).join("");

        const img = document.createElement("img");
        img.className = "msn-emote";
        img.alt = altCode;
        img.title = altCode;
        img.loading = "lazy";
        img.src = `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(em.id)}/default/light/2.0`;
        container.appendChild(img);

        cursor = endExclusive;
    }

    if (cursor < chars.length) {
        appendTextWithThirdPartyEmotes(container, chars.slice(cursor).join(""));
    }
}

function updateAvatarFromState(s) {
    const mode = s.chatAvatarMode || "default";
    const sig = `${mode}|${s.chatAvatarFileName || ""}|${s.chatAvatarVersion || 0}|${s.chatChannelAvatarUrl || ""}`;
    if (sig === state.appliedAvatarSig) return;
    state.appliedAvatarSig = sig;

    if (mode === "custom" && s.chatAvatarFileName) {
        dom.avatarImg.src = `${CONFIG.baseUrl}/chat/avatar?v=${s.chatAvatarVersion || 1}`;
    } else if (mode === "channel" && s.chatChannelAvatarUrl) {
        dom.avatarImg.src = s.chatChannelAvatarUrl;
    } else {
        dom.avatarImg.src = DEFAULT_AVATAR;
    }
}

function applyConfig(s) {
    if (!s) return;

    const w = s.chatWidth || 360;
    const h = s.chatHeight || 440;
    const fs = s.chatFontSize || 12;

    dom.window.style.width = `${w}px`;
    dom.window.style.height = `${h}px`;
    dom.messages.style.setProperty("--chat-font-size", `${fs}px`);

    dom.menuBar?.classList.toggle("is-hidden", s.chatShowMenuBar === false);
    dom.toolBar?.classList.toggle("is-hidden", s.chatShowToolBar === false);
    dom.contactBar?.classList.toggle("is-hidden", s.chatShowContactBar === false);
    dom.noticeBanner?.classList.toggle("is-hidden", s.chatShowNoticeBanner === false);
    dom.composeArea?.classList.toggle("is-hidden", s.chatShowCompose === false);
    dom.avatarCol?.classList.toggle("is-hidden", s.chatShowAvatar === false);

    updateAvatarFromState(s);

    dom.titleText.textContent = s.chatHeaderTitle || "Conversación - Stream Chat";

    document.documentElement.setAttribute("data-skin", s.skin || "default");
    document.documentElement.setAttribute("data-msn-mode", s.chatUseGlobalSkin ? "global" : "classic");

    state.soundEnabled = s.chatSoundEnabled !== false;
    state.soundVolume = typeof s.chatSoundVolume === "number" ? s.chatSoundVolume : 75;
    state.soundCooldownMs = typeof s.chatSoundCooldownMs === "number" ? s.chatSoundCooldownMs : 1200;
    state.soundFileName = s.chatSoundFileName || "";
    state.soundVersion = s.chatSoundVersion || 0;

    if (typeof s.chatEmotesVersion === "number" && s.chatEmotesVersion !== state.emotesVersion) {
        fetchThirdPartyEmotes();
    }

    dom.soundLabel.textContent = state.soundEnabled ? "Sonido ON" : "Silencio";

    dom.chipTwitch.classList.toggle("is-on", !!s.chatTwitchConnected);
    dom.chipKick.classList.toggle("is-on", !!s.chatKickConnected);

    const channels = [];
    if (s.chatTwitchChannel) channels.push(`Twitch: #${s.chatTwitchChannel}`);
    if (s.chatKickChannel) channels.push(`Kick: ${s.chatKickChannel}`);
    dom.channelLabel.textContent = channels.length > 0 ? channels.join("  •  ") : "Multiplataforma (listo)";

    if (s.chatTwitchConnected || s.chatKickConnected) {
        dom.statusText.textContent = "MSN Messenger • Conectado al chat";
    } else if (s.chatTwitchError || s.chatKickError) {
        dom.statusText.textContent = s.chatTwitchError || s.chatKickError;
    } else {
        dom.statusText.textContent = "MSN Messenger • En espera de canales";
    }
}

function appendMessage(msg) {
    if (msg.isNudge) {
        const item = document.createElement("div");
        item.className = "msn-msg msn-msg-nudge";

        const bolt = document.createElement("span");
        bolt.className = "msn-nudge-bolt";
        bolt.textContent = "⚡";
        item.appendChild(bolt);

        const text = document.createElement("span");
        text.textContent = msg.text || `${msg.author} acaba de enviar un zumbido.`;
        item.appendChild(text);

        dom.messages.appendChild(item);
    } else {
        const item = document.createElement("div");
        item.className = "msn-msg";

        const header = document.createElement("div");
        header.className = "msn-msg-header wolfy-chat-head";
        header.dataset.wolfyGrouped = "1";

        const badgesWrap = document.createElement("span");
        badgesWrap.className = "wolfy-chat-badges";

        const plat = document.createElement("span");
        const pKey = (msg.platform || "custom").toLowerCase();
        plat.className = `msn-plat-tag msn-plat-${pKey}`;
        plat.textContent = pKey === "twitch" ? "TW" : pKey === "kick" ? "KK" : pKey === "youtube" ? "YT" : "MSG";
        badgesWrap.appendChild(plat);

        if (msg.badge) {
            const badge = document.createElement("span");
            badge.className = "msn-badge";
            badge.textContent = msg.badge;
            badgesWrap.appendChild(badge);
        }

        const authorWrap = document.createElement("span");
        authorWrap.className = "wolfy-chat-author-wrap";

        const author = document.createElement("span");
        author.className = "msn-author";
        author.style.color = msg.color || "#003399";
        author.textContent = msg.author || "Anónimo";
        authorWrap.appendChild(author);

        const says = document.createElement("span");
        says.className = "msn-says";
        says.textContent = "dice:";
        authorWrap.appendChild(says);

        const userRow = document.createElement("span");
        userRow.className = "wolfy-chat-user-row";
        userRow.appendChild(authorWrap);

        if (msg.time) {
            const time = document.createElement("span");
            time.className = "msn-time wolfy-chat-time";
            time.textContent = msg.time;
            userRow.appendChild(time);
        }

        header.appendChild(badgesWrap);
        header.appendChild(userRow);

        const body = document.createElement("div");
        body.className = "msn-msg-body";
        renderTextWithEmotes(body, msg.text || "", msg.emotes || "");

        item.appendChild(header);
        item.appendChild(body);
        dom.messages.appendChild(item);
    }

    while (dom.messages.children.length > CONFIG.maxDomMessages) {
        dom.messages.removeChild(dom.messages.firstChild);
    }

    dom.messages.scrollTop = dom.messages.scrollHeight;
    dom.lastActivity.textContent = msg.isNudge
        ? `¡Zumbido recibido a las ${msg.time || "--:--"}!`
        : `Último mensaje a las ${msg.time || "--:--"}`;
}
async function pollChat() {
    if (state.isPolling) return;
    state.isPolling = true;
    try {
        const res = await fetch(`${CONFIG.baseUrl}/chat/messages?since=${state.lastId}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();

        if (data.state) applyConfig(data.state);

        if (typeof data.lastId === "number" && data.lastId === 0 && state.lastId > 0) {
            dom.messages.innerHTML = "";
            state.lastId = 0;
        }

        const list = Array.isArray(data.messages) ? data.messages : [];
        let gotNormal = false;
        let gotNudge = false;

        for (const rawMsg of list) {
            const msg = normalizeMessage(rawMsg);
            if (msg && msg.id > state.lastId) {
                appendMessage(msg);
                state.lastId = msg.id;
                if (msg.isNudge) gotNudge = true;
                else gotNormal = true;
            }
        }

        if (state.initialized) {
            if (gotNudge) {
                triggerNudgeVisual();
                playMsnNudgeSound();
            } else if (gotNormal) {
                playNotificationSound();
            }
        }

        if (!state.initialized) {
            state.initialized = true;
        }
    } catch {
        dom.statusText.textContent = "Puente desconectado";
    } finally {
        state.isPolling = false;
    }
}

fetchThirdPartyEmotes();
pollChat();
setInterval(pollChat, CONFIG.pollIntervalMs);