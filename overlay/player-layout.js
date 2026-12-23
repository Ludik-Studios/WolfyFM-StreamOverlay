(function initWolfyPlayerLayout() {
    const playerWin = document.getElementById("win98-window");
    const coverImg = document.getElementById("cover-img");
    if (!playerWin || !coverImg) return;

    const embed = window.WolfyEmbed;
    const isEmbedded = !!embed?.isEmbedded;
    const postToParent = (payload) => embed?.post?.(payload);

    const songTitle = document.getElementById("song-title");
    const songArtist = document.getElementById("song-artist");
    const trackMeta = document.getElementById("track-meta");
    const timerBox = document.getElementById("timer-box");
    const volumeTrack = document.getElementById("volume-track");
    const playBtn = document.getElementById("play-status-btn");
    const btnExpand = document.getElementById("btn-expand");
    const winBody = playerWin.querySelector(".window-body");

    function findLCA(a, b) {
        if (!a || !b) return null;
        const seen = new Set();
        let cur = a;
        while (cur) {
            seen.add(cur);
            cur = cur.parentElement;
        }
        cur = b;
        while (cur) {
            if (seen.has(cur)) return cur;
            cur = cur.parentElement;
        }
        return null;
    }

    function getDirectChildOf(ancestor, node) {
        if (!ancestor || !node || !ancestor.contains(node)) return null;
        let cur = node;
        while (cur && cur.parentElement !== ancestor) {
            cur = cur.parentElement;
        }
        return cur;
    }

    if (coverImg.parentElement && coverImg.parentElement !== winBody) {
        coverImg.parentElement.classList.add("wolfy-cover-wrap");
    }
    if (timerBox && timerBox.parentElement && timerBox.parentElement !== trackMeta) {
        timerBox.parentElement.classList.add("wolfy-timer-row");
    }
    if (volumeTrack && volumeTrack.parentElement) {
        if (volumeTrack.parentElement !== timerBox?.parentElement) {
            volumeTrack.parentElement.classList.add("wolfy-vol-wrap");
        } else {
            volumeTrack.classList.add("wolfy-vol-wrap");
            if (volumeTrack.nextElementSibling && volumeTrack.nextElementSibling.tagName.toLowerCase() === "svg") {
                volumeTrack.nextElementSibling.classList.add("wolfy-vol-wrap");
            }
        }
    }
    if (playBtn && playBtn.parentElement) {
        playBtn.parentElement.classList.add("wolfy-controls-row");
    }

    const compactBtnEls = [
        document.getElementById("compact-refresh-btn"),
        document.getElementById("compact-prev-btn"),
        document.getElementById("compact-play-btn"),
        document.getElementById("compact-next-btn"),
        document.getElementById("compact-priority-btn")
    ].filter(Boolean);

    let compactCtrlEl = compactBtnEls[0] || null;
    for (let i = 1; i < compactBtnEls.length; i++) {
        compactCtrlEl = findLCA(compactCtrlEl, compactBtnEls[i]);
    }
    if (compactCtrlEl) compactCtrlEl.classList.add("wolfy-ctrl-inner");

    const infoLCA = (songTitle && songArtist) ? findLCA(songTitle, songArtist) : (songTitle || trackMeta);
    let compactHost = winBody;
    if (infoLCA && compactCtrlEl && winBody) {
        const lcaAll = findLCA(findLCA(coverImg, infoLCA), compactCtrlEl);
        if (lcaAll && winBody.contains(lcaAll)) {
            compactHost = lcaAll;
        }
    }

    if (compactHost) {
        compactHost.classList.add("wolfy-compact-host");
        let p = compactHost.parentElement;
        while (p && winBody && winBody.contains(p)) {
            p.classList.add("wolfy-compact-pass");
            if (p === winBody) break;
            p = p.parentElement;
        }

        const coverChild = getDirectChildOf(compactHost, coverImg);
        const infoChild = getDirectChildOf(compactHost, infoLCA);
        const ctrlChild = getDirectChildOf(compactHost, compactCtrlEl);

        if (coverChild && infoChild && ctrlChild) {
            if (coverChild !== infoChild && coverChild !== ctrlChild && infoChild !== ctrlChild) {
                coverChild.classList.add("wolfy-cover-slot");
                infoChild.classList.add("wolfy-info-slot");
                ctrlChild.classList.add("wolfy-ctrl-slot");
            } else if (coverChild === infoChild && coverChild !== ctrlChild) {
                coverChild.classList.add("wolfy-promote-group");
                const cSub = getDirectChildOf(coverChild, coverImg);
                const iSub = getDirectChildOf(coverChild, infoLCA);
                if (cSub && cSub !== iSub) cSub.classList.add("wolfy-cover-slot");
                else coverImg.classList.add("wolfy-cover-slot");
                if (iSub && iSub !== cSub) iSub.classList.add("wolfy-info-slot");
                else if (infoLCA) infoLCA.classList.add("wolfy-info-slot");
                ctrlChild.classList.add("wolfy-ctrl-slot");
            } else if (infoChild === ctrlChild && infoChild !== coverChild) {
                coverChild.classList.add("wolfy-cover-slot");
                infoChild.classList.add("wolfy-promote-group");
                const cSub = getDirectChildOf(infoChild, compactCtrlEl);
                const tSub = getDirectChildOf(infoChild, songTitle);
                const aSub = getDirectChildOf(infoChild, songArtist);
                if (cSub) cSub.classList.add("wolfy-ctrl-slot");
                if (tSub && tSub === aSub && tSub !== cSub) {
                    tSub.classList.add("wolfy-info-slot");
                } else if (tSub && tSub !== cSub) {
                    const wrap = document.createElement("div");
                    wrap.className = "wolfy-info-slot wolfy-info-synthetic";
                    infoChild.insertBefore(wrap, tSub);
                    wrap.appendChild(tSub);
                    if (aSub && aSub !== tSub && aSub !== cSub) wrap.appendChild(aSub);
                }
            }
        }
    }

    function syncSquarePlayIcon() {
        if (!playBtn) return;
        const txt = (playBtn.textContent || "").trim().toLowerCase();
        const isPlaying = txt === "pausar" || txt === "❚❚" || txt === "⏸";
        playBtn.setAttribute("data-square-icon", isPlaying ? "❚❚" : "▶");
    }
    syncSquarePlayIcon();

    if (playBtn && typeof MutationObserver !== "undefined") {
        new MutationObserver(syncSquarePlayIcon).observe(playBtn, {
            childList: true,
            characterData: true,
            subtree: true
        });
    }

    const btnSquareMode = document.getElementById("btn-square-mode");
    const SQUARE_ICON_SVG = `
        <svg width="13" height="13" viewBox="0 0 12 12" shape-rendering="crispEdges">
            <path d="M1,1 H11 V11 H1 Z M2,2 V10 H10 V2 Z" fill-rule="evenodd" fill="var(--icon-accent)"/>
            <rect x="4" y="4" width="4" height="4" fill="var(--icon-accent)"/>
        </svg>`;
    const WIDE_ICON_SVG = `
        <svg width="13" height="13" viewBox="0 0 12 12" shape-rendering="crispEdges">
            <path d="M1,3 H11 V9 H1 Z M2,4 V8 H10 V4 Z" fill-rule="evenodd" fill="var(--icon-accent)"/>
            <rect x="3" y="5" width="6" height="2" fill="var(--icon-accent)"/>
        </svg>`;

    function syncSquareBtnUI() {
        if (!btnSquareMode) return;
        const isSq = playerWin.classList.contains("square-mode");
        btnSquareMode.innerHTML = isSq ? WIDE_ICON_SVG : SQUARE_ICON_SVG;
        btnSquareMode.title = isSq ? "Volver a formato normal" : "Cambiar a formato cuadrado";
        btnSquareMode.setAttribute("aria-pressed", String(isSq));
    }

    function setPlayerSquareMode(nextSquare, notifyParent = true) {
        const wasCompact = playerWin.classList.contains("compact");
        if (wasCompact) {
            playerWin.dataset.wolfySkipCompact = "1";
            playerWin.classList.remove("compact", "compact-stacked", "compact-card");
            if (btnExpand) {
                btnExpand.textContent = "□";
                btnExpand.title = "Alternar modo compacto";
            }
        }
        playerWin.classList.toggle("square-mode", !!nextSquare);
        syncSquareBtnUI();
        if (notifyParent) {
            postToParent({ type: "playerSquareToggled", square: !!nextSquare });
        }
        requestAnimationFrame(updatePlayerResponsive);
    }

    if (btnSquareMode) {
        syncSquareBtnUI();
        btnSquareMode.addEventListener("click", (e) => {
            e.stopPropagation();
            setPlayerSquareMode(!playerWin.classList.contains("square-mode"), true);
        });
    }

    if (btnExpand) {
        btnExpand.title = "Alternar modo compacto";
        btnExpand.addEventListener("click", () => {
            playerWin.classList.remove("square-mode");
            syncSquareBtnUI();
            requestAnimationFrame(updatePlayerResponsive);
        });
    }

    embed?.onMessage?.("setPlayerSquare", (msg) => setPlayerSquareMode(!!msg.square, false));
    embed?.registerResetHandler?.(() => syncSquareBtnUI());

    let lastNotifiedPriority = document.documentElement.getAttribute("data-priority") || "spotify";

    function updatePlayerResponsive() {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const isCompact = playerWin.classList.contains("compact");
        const curPriority = document.documentElement.getAttribute("data-priority") || "spotify";
        const isYoutube = curPriority === "youtube";

        if (curPriority !== lastNotifiedPriority) {
            lastNotifiedPriority = curPriority;
            postToParent({ type: "priorityChanged", priority: curPriority });
        }

        if (isEmbedded && !isCompact && vw > 0 && vh > 0) {
            const isSquareNow = playerWin.classList.contains("square-mode");
            if (!isSquareNow && vh >= 245 && vh >= vw * 0.56) {
                playerWin.classList.add("square-mode");
                syncSquareBtnUI();
                postToParent({ type: "layoutModeSync", mode: "square" });
            } else if (isSquareNow && vw >= 430 && vh <= vw * 0.50) {
                playerWin.classList.remove("square-mode");
                syncSquareBtnUI();
                postToParent({ type: "layoutModeSync", mode: "normal" });
            }
        }

        const bodyEl = playerWin.querySelector(".window-body");
        const bw = bodyEl ? bodyEl.clientWidth : vw;
        const bh = bodyEl ? bodyEl.clientHeight : vh;
        const isSquare = playerWin.classList.contains("square-mode");

        if (isCompact) {
            const wasCard = playerWin.classList.contains("compact-card");
            const wasStacked = playerWin.classList.contains("compact-stacked");

            let compactTier = "row";
            if (wasCard) {
                if (bh >= 180 && bh >= bw * 0.52) compactTier = "card";
                else if (bh >= 95 && bh >= bw * 0.28) compactTier = "stacked";
            } else if (wasStacked) {
                if (bh >= 195 && bh >= bw * 0.56) compactTier = "card";
                else if (bh >= 95 && bh >= bw * 0.28) compactTier = "stacked";
            } else {
                if (bh >= 195 && bh >= bw * 0.56) compactTier = "card";
                else if (bh >= 105 && bh >= bw * 0.32) compactTier = "stacked";
            }

            playerWin.classList.toggle("compact-stacked", compactTier === "stacked");
            playerWin.classList.toggle("compact-card", compactTier === "card");

            if (compactTier === "card") {
                const refH = isYoutube ? 205 : 260;
                const sc = Math.max(0.75, Math.min(2.6, Math.min((bw - 20) / 220, (bh - 16) / refH)));
                const pad = Math.round(10 * sc);
                const btnSize = Math.round(30 * sc);
                const infoH = Math.round(46 * sc);
                const baseGap = Math.round(8 * sc);

                const availW = Math.max(88, Math.floor(bw - pad * 2));
                const availH = Math.max(64, Math.floor(bh - (pad * 2 + infoH + btnSize + baseGap * 2)));

                let coverW, coverH;
                if (isYoutube) {
                    coverW = availW;
                    coverH = Math.round(coverW * 9 / 16);
                    if (coverH > availH) {
                        coverH = availH;
                        coverW = Math.round(coverH * 16 / 9);
                    }
                } else {
                    const side = Math.floor(Math.min(availW, availH));
                    coverW = side;
                    coverH = side;
                }

                const usedH = coverH + infoH + btnSize + pad * 2;
                const maxSafeGap = Math.max(4, Math.floor((bh - usedH - 4) / 2));
                const extraH = Math.max(0, bh - usedH - baseGap * 2);
                const gradualGap = Math.min(maxSafeGap, Math.min(Math.round(32 * sc), baseGap + Math.round(extraH / 5)));

                document.documentElement.style.setProperty("--ui-scale", sc.toFixed(3));
                document.documentElement.style.setProperty("--card-cover-w", `${coverW}px`);
                document.documentElement.style.setProperty("--card-cover-h", `${coverH}px`);
                document.documentElement.style.setProperty("--card-gap", `${gradualGap}px`);
            } else if (compactTier === "stacked") {
                const sc = Math.max(0.75, Math.min(2.6, Math.min((bw - 20) / 215, (bh - 16) / 112)));
                const pad = Math.round(10 * sc);
                const btnSize = Math.round(30 * sc);
                const minGap = Math.round(8 * sc);

                const maxCoverHByH = Math.max(36, Math.floor(bh - btnSize - pad * 2 - minGap));
                const maxCoverWByW = Math.max(56, Math.floor((bw - pad * 2) * 0.42));

                let coverW, coverH;
                if (isYoutube) {
                    coverW = Math.min(maxCoverWByW, Math.round(maxCoverHByH * 16 / 9));
                    coverH = Math.round(coverW * 9 / 16);
                } else {
                    const side = Math.min(maxCoverWByW, maxCoverHByH);
                    coverW = side;
                    coverH = side;
                }

                const usedH = Math.max(coverH, Math.round(44 * sc)) + btnSize + pad * 2;
                const maxSafeGap = Math.max(4, bh - usedH - 4);
                const extraH = Math.max(0, bh - usedH - minGap);
                const gradualGap = Math.min(maxSafeGap, Math.min(Math.round(30 * sc), minGap + Math.round(extraH / 4)));

                document.documentElement.style.setProperty("--ui-scale", sc.toFixed(3));
                document.documentElement.style.setProperty("--compact-cover-w", `${coverW}px`);
                document.documentElement.style.setProperty("--compact-cover-h", `${coverH}px`);
                document.documentElement.style.setProperty("--card-gap", `${gradualGap}px`);
            } else {
                const refW = isYoutube ? 405 : 365;
                const sc = Math.max(0.75, Math.min(2.5, Math.min(bw / refW, bh / 50)));
                const maxCoverW = Math.max(36, Math.floor(bw * 0.28));
                let coverH = Math.max(24, Math.min(Math.floor(bh - 10), Math.round(38 * sc)));
                let coverW = isYoutube ? Math.round(coverH * 16 / 9) : coverH;
                if (coverW > maxCoverW) {
                    coverW = maxCoverW;
                    coverH = isYoutube ? Math.max(20, Math.round(coverW * 9 / 16)) : coverW;
                }

                document.documentElement.style.setProperty("--ui-scale", sc.toFixed(3));
                document.documentElement.style.setProperty("--compact-cover-w", `${coverW}px`);
                document.documentElement.style.setProperty("--compact-cover-h", `${coverH}px`);
            }
        } else {
            playerWin.classList.remove("compact-stacked", "compact-card");

            if (isSquare) {
                const refH = isYoutube ? 235 : 300;
                const sc = Math.max(0.8, Math.min(2.6, Math.min((bw - 20) / 250, (bh - 16) / refH)));
                const pad = Math.round(10 * sc);
                const baseGap = Math.round(9 * sc);
                const nonCoverH = Math.round(118 * sc) + pad * 2;
                const availW = Math.max(96, Math.floor(bw - pad * 2));
                const availH = Math.max(76, Math.floor(bh - nonCoverH - baseGap * 3));

                let coverW, coverH;
                if (isYoutube) {
                    coverW = availW;
                    coverH = Math.round(coverW * 9 / 16);
                    if (coverH > availH) {
                        coverH = availH;
                        coverW = Math.round(coverH * 16 / 9);
                    }
                } else {
                    const side = Math.floor(Math.min(availW, availH));
                    coverW = side;
                    coverH = side;
                }

                const usedH = coverH + nonCoverH;
                const maxSafeGap = Math.max(4, Math.floor((bh - usedH - 6) / 3));
                const extraH = Math.max(0, bh - usedH - baseGap * 3);
                const gradualGap = Math.min(maxSafeGap, Math.min(Math.round(32 * sc), baseGap + Math.round(extraH / 5)));

                document.documentElement.style.setProperty("--ui-scale", sc.toFixed(3));
                document.documentElement.style.setProperty("--card-cover-w", `${coverW}px`);
                document.documentElement.style.setProperty("--card-cover-h", `${coverH}px`);
                document.documentElement.style.setProperty("--card-gap", `${gradualGap}px`);
            } else {
                const sc = Math.max(1, Math.min(3.5, Math.min(bw / 436, bh / 132)));
                document.documentElement.style.setProperty("--ui-scale", sc.toFixed(3));
            }
        }
    }

    if (typeof MutationObserver !== "undefined") {
        new MutationObserver(updatePlayerResponsive).observe(document.documentElement, {
            attributes: true,
            attributeFilter: ["data-priority"]
        });
    }

    window.addEventListener("resize", updatePlayerResponsive);
    if (typeof ResizeObserver !== "undefined") {
        new ResizeObserver(updatePlayerResponsive).observe(playerWin);
    }
    requestAnimationFrame(updatePlayerResponsive);
})();