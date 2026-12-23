(function initWolfyExpositorController() {
    const RT = window.WolfyRuntime = window.WolfyRuntime || {};

    function normalizeTitleMode(mode) {
        return (mode === "custom" || mode === "none" || mode === "generic") ? mode : "file";
    }

    function normalizeBgMode(mode) {
        return mode === "flat" ? "flat" : "theme";
    }

    function normalizeBgColor(color) {
        const clean = String(color || "").trim();
        return /^#[0-9a-fA-F]{6}$/.test(clean) ? clean.toLowerCase() : "#ffffff";
    }

    function create(deps) {
        const {
            baseUrl,
            isEdit,
            state,
            dom,
            getWidgetByUid,
            sendToWidgetIframe,
            applyWidgetNodeGeometry,
            getExpositorChromeOffsets,
            getMinConstraintsFor,
            bringToFront,
            pulseWidgetHighlight,
            renderLayersPanel,
            openWidgetContextMenu,
            saveProfileToBridge,
            getRuntimeApi
        } = deps;

        const DockHost = RT.dock;
        const { EYE_OPEN_SVG, EYE_OFF_SVG, DROP_UPLOAD_SVG, TRASH_SVG, FOLDER_SVG } = RT.icons;

        function getNextExpositorIndex() {
            let maxIdx = 0;
            let count = 0;
            for (const w of state.profile.widgets) {
                if (w.type !== "expositor") continue;
                count++;
                if (Number(w.expositorIndex) > maxIdx) maxIdx = Number(w.expositorIndex);
            }
            return Math.max(maxIdx, count) + 1;
        }

        function ensureExpositorIndices() {
            const used = new Set();
            for (const w of state.profile.widgets) {
                if (w.type === "expositor" && Number(w.expositorIndex) > 0) {
                    used.add(Number(w.expositorIndex));
                }
            }
            let next = 1;
            for (const w of state.profile.widgets) {
                if (w.type !== "expositor") continue;
                if (!(Number(w.expositorIndex) > 0)) {
                    while (used.has(next)) next++;
                    w.expositorIndex = next;
                    used.add(next);
                }
            }
        }

        function getExpositorGenericName(item) {
            const idx = Number(item?.expositorIndex) || 1;
            return idx <= 1 ? "Imagen" : `Imagen ${idx}`;
        }

        function resolveExpositorWindowTitle(item) {
            if (!item) return "Expositor";
            const mode = normalizeTitleMode(item.expositorTitleMode);
            if (mode === "none") return "";
            if (mode === "generic") return getExpositorGenericName(item);
            if (mode === "custom") return (item.expositorCustomTitle || "").trim();
            return (item.expositorTitle || "").trim() || getExpositorGenericName(item);
        }

        function resolveExpositorLayerLabel(item) {
            const mode = normalizeTitleMode(item?.expositorTitleMode);
            const generic = getExpositorGenericName(item);
            if (mode === "none") return `${generic} (Sin título)`;
            const title = resolveExpositorWindowTitle(item);
            return title || generic;
        }

        function pushExpositorDataToIframe(el, item) {
            if (!el || !item || item.type !== "expositor") return;
            sendToWidgetIframe(el, {
                type: "setTheme",
                skin: state.bridgeState.skin,
                windowStyle: state.bridgeState.windowStyle
            });
            sendToWidgetIframe(el, {
                type: "setExpositorData",
                title: resolveExpositorWindowTitle(item),
                titleMode: normalizeTitleMode(item.expositorTitleMode),
                bgMode: normalizeBgMode(item.expositorBgMode),
                bgColor: normalizeBgColor(item.expositorBgColor),
                version: item.expositorVersion || 0
            });
        }

        function probeRemoteImageSize(url) {
            return new Promise((resolve) => {
                const probe = new Image();
                probe.onload = () => resolve({ w: probe.naturalWidth || 0, h: probe.naturalHeight || 0 });
                probe.onerror = () => resolve({ w: 0, h: 0 });
                probe.src = url;
            });
        }

        function setExpositorLoaderStatus(uid, text, kind = "") {
            state.expositorStatusMsgs.set(uid, { text, kind });
            if (!dom.expositorsDock) return;
            const statusEl = dom.expositorsDock.querySelector(`.exp-loader-win[data-uid="${uid}"] .exp-loader-status`);
            if (statusEl) {
                statusEl.textContent = text;
                statusEl.classList.toggle("is-error", kind === "error");
                statusEl.classList.toggle("is-ok", kind === "ok");
            }
        }

        function isExpositorEmpty(item) {
            return !!item && item.type === "expositor" && !(Number(item.expositorVersion) > 0);
        }

        function syncExpositorVisibility(el, item, forceAnimate = false) {
            if (!el || !item) return;

            if (isExpositorEmpty(item)) {
                item.expositorVisible = false;
            }

            const nextVisible = item.expositorVisible !== false;
            const hasPrev = state.expositorVisState.has(item.uid);
            const prevVisible = state.expositorVisState.get(item.uid);

            const dropY = Math.max(90, Math.min(460, Math.round(state.profile.height - (item.y + item.height * 0.65))));
            el.style.setProperty("--win-min-y", `${dropY}px`);

            if (!hasPrev && !forceAnimate) {
                state.expositorVisState.set(item.uid, nextVisible);
                el.classList.remove("is-exp-minimizing", "is-exp-restoring");
                el.classList.toggle("is-exp-hidden", !nextVisible);
                return;
            }

            if (prevVisible === nextVisible && !forceAnimate) return;

            state.expositorVisState.set(item.uid, nextVisible);

            const prevTimer = state.expositorAnimTimers.get(item.uid);
            if (prevTimer) {
                clearTimeout(prevTimer);
                state.expositorAnimTimers.delete(item.uid);
            }

            el.classList.remove("is-exp-minimizing", "is-exp-restoring", "is-exp-hidden");
            void el.offsetWidth;

            if (!nextVisible) {
                el.classList.add("is-exp-minimizing");
                const t = setTimeout(() => {
                    state.expositorAnimTimers.delete(item.uid);
                    el.classList.remove("is-exp-minimizing");
                    if (state.expositorVisState.get(item.uid) === false) {
                        el.classList.add("is-exp-hidden");
                    }
                }, 280);
                state.expositorAnimTimers.set(item.uid, t);
            } else {
                el.classList.add("is-exp-restoring");
                const t = setTimeout(() => {
                    state.expositorAnimTimers.delete(item.uid);
                    el.classList.remove("is-exp-restoring");
                }, 290);
                state.expositorAnimTimers.set(item.uid, t);
            }
        }

        function toggleExpositorVisibility(uid) {
            const live = getWidgetByUid(uid);
            if (!live) return;

            if (isExpositorEmpty(live)) {
                live.expositorVisible = false;
                const el = dom.widgetsLayer.querySelector(`[data-uid="${uid}"]`);
                if (el) syncExpositorVisibility(el, live, false);
                setExpositorLoaderStatus(uid, "Sube una imagen para mostrar el expositor.", "");
                renderLayersPanel();
                return;
            }

            live.expositorVisible = live.expositorVisible === false;
            const el = dom.widgetsLayer.querySelector(`[data-uid="${uid}"]`);
            if (el) syncExpositorVisibility(el, live, true);
            renderLayersPanel();
            void saveProfileToBridge();
        }

        function applyExpositorSizing(uid, { forceLimitClamp = false, persist = true } = {}) {
            const live = getWidgetByUid(uid);
            const el = dom.widgetsLayer.querySelector(`[data-uid="${uid}"]`);
            if (!live || live.type !== "expositor" || !el) return;

            const { chromeW, chromeH } = getExpositorChromeOffsets(live);
            const { minW, minH } = getMinConstraintsFor(live);
            const limitOn = live.expositorLimitEnabled !== false;
            const capW = Math.min(state.profile.width, limitOn ? Math.max(minW, Number(live.expositorMaxW) || 600) : state.profile.width);
            const capH = Math.min(state.profile.height, limitOn ? Math.max(minH, Number(live.expositorMaxH) || 500) : state.profile.height);

            const cx = live.x + live.width / 2;
            const cy = live.y + live.height / 2;

            if (live.expositorAutoSize !== false && live.expositorImgW > 0 && live.expositorImgH > 0) {
                const imgW = live.expositorImgW;
                const imgH = live.expositorImgH;
                const maxInnerW = Math.max(40, capW - chromeW);
                const maxInnerH = Math.max(40, capH - chromeH);
                const scale = Math.min(1, maxInnerW / imgW, maxInnerH / imgH);

                live.width = Math.max(minW, Math.min(capW, Math.round(imgW * scale + chromeW)));
                live.height = Math.max(minH, Math.min(capH, Math.round(imgH * scale + chromeH)));
                live.x = Math.max(0, Math.min(Math.max(0, state.profile.width - live.width), Math.round(cx - live.width / 2)));
                live.y = Math.max(0, Math.min(Math.max(0, state.profile.height - live.height), Math.round(cy - live.height / 2)));

                applyWidgetNodeGeometry(el, live, true);
                renderLayersPanel();
                if (persist) void saveProfileToBridge();
                return;
            }

            if (forceLimitClamp && limitOn && (live.width > capW || live.height > capH)) {
                const curInnerW = Math.max(40, live.width - chromeW);
                const curInnerH = Math.max(40, live.height - chromeH);
                const maxInnerW = Math.max(40, capW - chromeW);
                const maxInnerH = Math.max(40, capH - chromeH);
                const scale = Math.min(1, maxInnerW / curInnerW, maxInnerH / curInnerH);

                live.width = Math.max(minW, Math.min(capW, Math.round(curInnerW * scale + chromeW)));
                live.height = Math.max(minH, Math.min(capH, Math.round(curInnerH * scale + chromeH)));
                live.x = Math.max(0, Math.min(Math.max(0, state.profile.width - live.width), Math.round(cx - live.width / 2)));
                live.y = Math.max(0, Math.min(Math.max(0, state.profile.height - live.height), Math.round(cy - live.height / 2)));

                applyWidgetNodeGeometry(el, live, true);
                renderLayersPanel();
                if (persist) void saveProfileToBridge();
            }
        }

        async function finalizeExpositorImageUpdate(uid, title, version, widthHint, heightHint) {
            const live = getWidgetByUid(uid);
            const el = dom.widgetsLayer.querySelector(`[data-uid="${uid}"]`);
            if (!live || !el) return;

            live.expositorTitle = title || "";
            live.expositorVersion = Number(version || Date.now());
            live.expositorVisible = true;

            let nw = Number(widthHint || 0);
            let nh = Number(heightHint || 0);
            if (!(nw > 0 && nh > 0)) {
                const dims = await probeRemoteImageSize(`${baseUrl}/expositor/image?uid=${encodeURIComponent(uid)}&v=${live.expositorVersion}`);
                nw = dims.w;
                nh = dims.h;
            }

            if (nw > 0 && nh > 0) {
                live.expositorImgW = nw;
                live.expositorImgH = nh;
            }

            pushExpositorDataToIframe(el, live);

            if (live.expositorAutoSize !== false && live.expositorImgW > 0 && live.expositorImgH > 0) {
                applyExpositorSizing(uid, { forceLimitClamp: true, persist: false });
                await saveProfileToBridge();
            } else {
                syncExpositorVisibility(el, live, false);
                renderLayersPanel();
                await saveProfileToBridge();
            }
        }

        async function uploadFileFromDockToExpositor(uid, file) {
            if (!file || !uid) return;
            const isImg = (file.type && file.type.startsWith("image/")) ||
                /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(file.name || "");
            if (!isImg) {
                setExpositorLoaderStatus(uid, "Solo se admiten imágenes o GIFs.", "error");
                return;
            }
            if (file.size > 20 * 1024 * 1024) {
                setExpositorLoaderStatus(uid, "El archivo supera el máximo de 20 MB.", "error");
                return;
            }

            setExpositorLoaderStatus(uid, `Cargando ${file.name || "imagen"}...`, "");

            const localUrl = URL.createObjectURL(file);
            const localDims = await probeRemoteImageSize(localUrl);
            URL.revokeObjectURL(localUrl);

            try {
                const res = await fetch(
                    `${baseUrl}/expositor/upload?uid=${encodeURIComponent(uid)}&name=${encodeURIComponent(file.name || "imagen.png")}`,
                    {
                        method: "POST",
                        headers: { "Content-Type": file.type || "image/png" },
                        body: file
                    }
                );
                if (!res.ok) {
                    setExpositorLoaderStatus(uid, "Error al subir (verifica StreamMediaBridge.exe).", "error");
                    return;
                }
                const data = await res.json();
                if (!data || !data.ok) {
                    setExpositorLoaderStatus(uid, "Error al subir (verifica StreamMediaBridge.exe).", "error");
                    return;
                }

                setExpositorLoaderStatus(uid, `Cargado: ${data.title || file.name}`, "ok");
                await finalizeExpositorImageUpdate(uid, data.title || file.name || "", data.version, localDims.w, localDims.h);
            } catch {
                setExpositorLoaderStatus(uid, "Error al subir (verifica StreamMediaBridge.exe).", "error");
            }
        }

        async function uploadUrlFromDockToExpositor(uid, url) {
            if (!url || !uid) return;
            setExpositorLoaderStatus(uid, "Descargando imagen del enlace...", "");
            try {
                const res = await fetch(
                    `${baseUrl}/expositor/from-url?uid=${encodeURIComponent(uid)}&url=${encodeURIComponent(url)}`,
                    { method: "POST" }
                );
                if (!res.ok) {
                    setExpositorLoaderStatus(uid, "Error al descargar el enlace.", "error");
                    return;
                }
                const data = await res.json();
                if (!data || !data.ok) {
                    setExpositorLoaderStatus(uid, data?.error || "No se pudo cargar el enlace.", "error");
                    return;
                }

                setExpositorLoaderStatus(uid, `Cargado: ${data.title || "imagen"}`, "ok");
                await finalizeExpositorImageUpdate(uid, data.title || "", data.version, data.width, data.height);
            } catch {
                setExpositorLoaderStatus(uid, "Error al descargar el enlace.", "error");
            }
        }

        async function pasteClipboardToExpositor(uid) {
            if (!uid) return;
            setExpositorLoaderStatus(uid, "Leyendo portapapeles...", "");
            try {
                const res = await fetch(`${baseUrl}/expositor/from-clipboard?uid=${encodeURIComponent(uid)}`, { method: "POST" });
                if (!res.ok) {
                    setExpositorLoaderStatus(uid, "Error al leer portapapeles (recompila el puente).", "error");
                    return;
                }
                const data = await res.json();
                if (!data || !data.ok) {
                    setExpositorLoaderStatus(uid, data?.error || "No hay imagen ni enlace en el portapapeles.", "error");
                    return;
                }

                setExpositorLoaderStatus(uid, `Pegado: ${data.title || "portapapeles"}`, "ok");
                await finalizeExpositorImageUpdate(uid, data.title || "", data.version, data.width, data.height);
            } catch {
                setExpositorLoaderStatus(uid, "Error al leer portapapeles (recompila el puente).", "error");
            }
        }

        async function clearExpositorImage(uid) {
            const live = getWidgetByUid(uid);
            if (!live || live.type !== "expositor" || !(Number(live.expositorVersion) > 0)) return;

            live.expositorTitle = "";
            live.expositorVersion = 0;
            live.expositorImgW = 0;
            live.expositorImgH = 0;
            live.expositorVisible = false;
            state.expositorStatusMsgs.delete(uid);

            const el = dom.widgetsLayer.querySelector(`[data-uid="${uid}"]`);
            if (el) {
                pushExpositorDataToIframe(el, live);
                syncExpositorVisibility(el, live, false);
            }

            await fetch(`${baseUrl}/expositor/clear?uid=${encodeURIComponent(uid)}`, { method: "POST" }).catch(() => {});
            renderLayersPanel();
            await saveProfileToBridge();
        }

        function cleanupExpositorState(uid) {
            const t = state.expositorAnimTimers.get(uid);
            if (t) clearTimeout(t);
            state.expositorAnimTimers.delete(uid);
            state.expositorVisState.delete(uid);
            state.expositorStatusMsgs.delete(uid);
        }

        function renderExpositorsDock(forceRebuild = false) {
            if (!isEdit || !dom.expositorsDock) return;

            const expositors = state.profile.widgets
                .filter(w => w.type === "expositor")
                .sort((a, b) => (Number(a.expositorIndex) || 0) - (Number(b.expositorIndex) || 0));

            const sig = JSON.stringify(expositors.map(w => [
                w.uid,
                resolveExpositorLayerLabel(w),
                w.expositorVisible !== false,
                Number(w.expositorVersion || 0),
                w.expositorTitle || ""
            ]));

            if (forceRebuild || sig !== state.lastExpDockSig) {
                state.lastExpDockSig = sig;
                dom.expositorsDock.innerHTML = "";

                for (const item of expositors) {
                    const uid = item.uid;
                    const hasImage = Number(item.expositorVersion) > 0;
                    const isHidden = !hasImage || item.expositorVisible === false;
                    const label = resolveExpositorLayerLabel(item);
                    const savedStatus = state.expositorStatusMsgs.get(uid);
                    const defaultStatus = hasImage
                        ? `Actual: ${item.expositorTitle || label}`
                        : "Sin imagen cargada";

                    const win = document.createElement("section");
                    win.className = "exp-loader-win win98-window";
                    win.dataset.uid = uid;

                    const fileInput = document.createElement("input");
                    fileInput.type = "file";
                    fileInput.accept = "image/*";
                    fileInput.style.display = "none";
                    fileInput.addEventListener("change", () => {
                        const file = fileInput.files && fileInput.files[0];
                        fileInput.value = "";
                        if (file) void uploadFileFromDockToExpositor(uid, file);
                    });

                    const tb = document.createElement("div");
                    tb.className = "title-bar";
                    tb.title = "Clic para resaltar • Clic derecho para opciones";

                    const tbLeft = document.createElement("div");
                    tbLeft.className = "title-bar-left";
                    const tbText = document.createElement("span");
                    tbText.className = "title-bar-text";
                    tbText.textContent = label;
                    tbLeft.appendChild(tbText);

                    const tbControls = document.createElement("div");
                    tbControls.className = "title-bar-controls";

                    const btnBrowse = document.createElement("button");
                    btnBrowse.type = "button";
                    btnBrowse.className = "win-btn-small exp-loader-ctl-btn";
                    btnBrowse.title = hasImage ? "Cambiar imagen desde archivo..." : "Seleccionar imagen desde archivo...";
                    btnBrowse.innerHTML = FOLDER_SVG;
                    btnBrowse.addEventListener("click", (e) => {
                        e.stopPropagation();
                        fileInput.value = "";
                        fileInput.click();
                    });

                    const btnClear = document.createElement("button");
                    btnClear.type = "button";
                    btnClear.className = `win-btn-small exp-loader-ctl-btn${hasImage ? "" : " is-off"}`;
                    btnClear.disabled = !hasImage;
                    btnClear.title = hasImage ? "Quitar imagen y ocultar en OBS" : "Sin imagen cargada";
                    btnClear.innerHTML = TRASH_SVG;
                    btnClear.addEventListener("click", (e) => {
                        e.stopPropagation();
                        void clearExpositorImage(uid);
                    });

                    const btnVis = document.createElement("button");
                    btnVis.type = "button";
                    btnVis.className = `win-btn-small exp-loader-ctl-btn${isHidden ? " is-off" : ""}`;
                    btnVis.disabled = !hasImage;
                    btnVis.title = !hasImage
                        ? "Sube una imagen para mostrar el expositor"
                        : (isHidden ? "Mostrar expositor (animación restaurar)" : "Ocultar expositor (animación minimizar)");
                    btnVis.innerHTML = isHidden ? EYE_OFF_SVG : EYE_OPEN_SVG;
                    btnVis.addEventListener("click", (e) => {
                        e.stopPropagation();
                        toggleExpositorVisibility(uid);
                    });

                    tbControls.appendChild(btnBrowse);
                    tbControls.appendChild(btnClear);
                    tbControls.appendChild(btnVis);
                    tb.appendChild(tbLeft);
                    tb.appendChild(tbControls);

                    tb.addEventListener("click", () => {
                        bringToFront(uid, true);
                        pulseWidgetHighlight(uid);
                    });

                    const body = document.createElement("div");
                    body.className = "exp-loader-body";

                    const dropBox = document.createElement("div");
                    dropBox.className = "exp-drop-box";
                    dropBox.title = "Arrastra una imagen/GIF aquí o haz clic para pegar del portapapeles";
                    dropBox.innerHTML = `
            ${DROP_UPLOAD_SVG}
            <div class="exp-drop-title">Arrastra imagen o GIF</div>
            <div class="exp-drop-sub">Clic para pegar portapapeles (foto o link)</div>
          `;

                    let dragDepth = 0;

                    dropBox.addEventListener("click", (e) => {
                        e.stopPropagation();
                        void pasteClipboardToExpositor(uid);
                    });

                    dropBox.addEventListener("dragenter", (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        dragDepth++;
                        dropBox.classList.add("is-drag-over");
                    });

                    dropBox.addEventListener("dragover", (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
                    });

                    dropBox.addEventListener("dragleave", (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        dragDepth = Math.max(0, dragDepth - 1);
                        if (dragDepth === 0) dropBox.classList.remove("is-drag-over");
                    });

                    dropBox.addEventListener("drop", (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        dragDepth = 0;
                        dropBox.classList.remove("is-drag-over");

                        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
                        if (file) {
                            void uploadFileFromDockToExpositor(uid, file);
                            return;
                        }

                        const uriList = e.dataTransfer ? (e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain") || "") : "";
                        const firstUrl = uriList.split(/\r?\n/).map(s => s.trim()).find(s => /^https?:\/\//i.test(s));
                        if (firstUrl) {
                            void uploadUrlFromDockToExpositor(uid, firstUrl);
                        }
                    });

                    const statusEl = document.createElement("div");
                    statusEl.className = "exp-loader-status";
                    if (savedStatus) {
                        statusEl.textContent = savedStatus.text;
                        statusEl.classList.toggle("is-error", savedStatus.kind === "error");
                        statusEl.classList.toggle("is-ok", savedStatus.kind === "ok");
                    } else {
                        statusEl.textContent = defaultStatus;
                    }

                    body.appendChild(dropBox);
                    body.appendChild(statusEl);

                    win.appendChild(fileInput);
                    win.appendChild(tb);
                    win.appendChild(body);

                    win.addEventListener("contextmenu", (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        openWidgetContextMenu(e.clientX, e.clientY, uid);
                    });

                    dom.expositorsDock.appendChild(win);
                }
            }

            DockHost.refreshPanels(getRuntimeApi());
        }

        return {
            normalizeTitleMode,
            normalizeBgMode,
            normalizeBgColor,
            getNextExpositorIndex,
            ensureExpositorIndices,
            getExpositorGenericName,
            resolveExpositorWindowTitle,
            resolveExpositorLayerLabel,
            pushExpositorDataToIframe,
            setExpositorLoaderStatus,
            isExpositorEmpty,
            syncExpositorVisibility,
            toggleExpositorVisibility,
            applyExpositorSizing,
            pasteClipboardToExpositor,
            clearExpositorImage,
            cleanupExpositorState,
            renderExpositorsDock
        };
    }

    RT.expositor = {
        normalizeTitleMode,
        normalizeBgMode,
        normalizeBgColor,
        create
    };
})();