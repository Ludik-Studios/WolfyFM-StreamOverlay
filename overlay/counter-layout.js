(function initWolfyCounterLayout() {
    const counterWin = document.getElementById("counter-window");
    if (!counterWin) return;

    const embed = window.WolfyEmbed;
    const isEmbedded = !!embed?.isEmbedded;
    const postToParent = (payload) => embed?.post?.(payload);

    const followersFill = document.getElementById("followers-fill");
    const subsFill = document.getElementById("subs-fill");
    const btnExpandCounter = document.getElementById("btn-expand");

    function syncFillPct(el) {
        if (!el) return;
        const w = el.style.width || "0%";
        if (el.style.getPropertyValue("--fill-pct") !== w) {
            el.style.setProperty("--fill-pct", w);
        }
    }

    if (typeof MutationObserver !== "undefined") {
        const fillObs = new MutationObserver((records) => {
            for (const rec of records) syncFillPct(rec.target);
        });
        if (followersFill) {
            syncFillPct(followersFill);
            fillObs.observe(followersFill, { attributes: true, attributeFilter: ["style"] });
        }
        if (subsFill) {
            syncFillPct(subsFill);
            fillObs.observe(subsFill, { attributes: true, attributeFilter: ["style"] });
        }
    }

    function updateCounterResponsive() {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const isCompact = counterWin.classList.contains("compact");

        if (isEmbedded && vw > 0 && vh > 0) {
            const shouldBeVertical = vh >= 220 && vh > vw * 1.06;
            const wasVertical = counterWin.classList.contains("vertical-mode");
            if (shouldBeVertical !== wasVertical) {
                counterWin.classList.toggle("vertical-mode", shouldBeVertical);
                postToParent({ type: "layoutModeSync", mode: shouldBeVertical ? "vertical" : (isCompact ? "compact" : "normal") });
            }
        }

        const bodyEl = counterWin.querySelector(".counter-body");
        const bw = bodyEl ? bodyEl.clientWidth : vw;
        const bh = bodyEl ? bodyEl.clientHeight : vh;
        const isVertical = counterWin.classList.contains("vertical-mode");

        if (isVertical) {
            const sc = Math.max(0.9, Math.min(2.6, Math.min(bw / 155, bh / 200)));
            document.documentElement.style.setProperty("--ui-scale", sc.toFixed(3));
        } else if (isCompact) {
            const sc = Math.max(0.75, Math.min(2.8, Math.min(bw / 305, bh / 56)));
            document.documentElement.style.setProperty("--ui-scale", sc.toFixed(3));
        } else {
            const sc = Math.max(1, Math.min(3.0, Math.min(bw / 305, bh / 128)));
            document.documentElement.style.setProperty("--ui-scale", sc.toFixed(3));
        }
    }

    if (btnExpandCounter) {
        btnExpandCounter.title = "Alternar modo compacto";
        btnExpandCounter.addEventListener("click", () => {
            requestAnimationFrame(updateCounterResponsive);
        });
    }

    window.addEventListener("resize", updateCounterResponsive);
    if (typeof ResizeObserver !== "undefined") {
        new ResizeObserver(updateCounterResponsive).observe(counterWin);
    }
    requestAnimationFrame(updateCounterResponsive);
})();