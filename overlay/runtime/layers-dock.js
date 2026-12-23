(function initWolfyLayersDock() {
    const RT = window.WolfyRuntime = window.WolfyRuntime || {};

    function create(deps) {
        const {
            isEdit,
            state,
            dom,
            getWidgetByUid,
            removeWidget,
            resolveExpositorLayerLabel,
            toggleExpositorVisibility,
            renderExpositorsDock,
            openWidgetContextMenu,
            saveProfileToBridge
        } = deps;

        const WIDGET_META = RT.widgets.map;
        const { PIN_SVG, EYE_OPEN_SVG, EYE_OFF_SVG } = RT.icons;

        function normalizeLayers() {
            const unpinned = state.profile.widgets
                .filter(w => !w.pinned)
                .sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1));
            const pinned = state.profile.widgets
                .filter(w => !!w.pinned)
                .sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1));

            unpinned.forEach((w, idx) => { w.zIndex = idx + 1; });
            pinned.forEach((w, idx) => { w.zIndex = 1001 + idx; });

            dom.widgetsLayer.querySelectorAll(".profile-widget").forEach(el => {
                const w = getWidgetByUid(el.dataset.uid);
                if (w) el.style.zIndex = String(w.zIndex);
            });

            renderLayersPanel();
        }

        function bringToFront(uid, persist = false) {
            const item = getWidgetByUid(uid);
            if (!item) return;

            const group = state.profile.widgets.filter(w => !!w.pinned === !!item.pinned);
            const maxInGroup = group.reduce((m, w) => Math.max(m, w.zIndex || 1), 0);
            if ((item.zIndex || 1) < maxInGroup || group.filter(w => w.zIndex === maxInGroup).length > 1) {
                item.zIndex = maxInGroup + 1;
                normalizeLayers();
                if (persist) void saveProfileToBridge();
            }
        }

        function sendToBack(uid, persist = true) {
            const item = getWidgetByUid(uid);
            if (!item) return;
            item.pinned = false;
            item.zIndex = 0;
            normalizeLayers();
            if (persist) void saveProfileToBridge();
        }

        function togglePin(uid) {
            const item = getWidgetByUid(uid);
            if (!item) return;
            item.pinned = !item.pinned;
            item.zIndex = item.pinned ? 9999 : 999;
            normalizeLayers();
            void saveProfileToBridge();
        }

        function moveLayerStep(uid, direction) {
            const item = getWidgetByUid(uid);
            if (!item) return;

            const group = state.profile.widgets
                .filter(w => !!w.pinned === !!item.pinned)
                .sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1));

            const idx = group.findIndex(w => w.uid === uid);
            if (idx < 0) return;

            const targetIdx = direction === "up" ? idx + 1 : idx - 1;
            if (targetIdx < 0 || targetIdx >= group.length) return;

            const tmp = group[idx].zIndex;
            group[idx].zIndex = group[targetIdx].zIndex;
            group[targetIdx].zIndex = tmp;

            normalizeLayers();
            void saveProfileToBridge();
        }

        function reorderLayerByDrop(dragUid, targetUid) {
            if (!dragUid || !targetUid || dragUid === targetUid) return;
            const dragged = getWidgetByUid(dragUid);
            const target = getWidgetByUid(targetUid);
            if (!dragged || !target) return;

            dragged.pinned = !!target.pinned;

            const groupDesc = state.profile.widgets
                .filter(w => !!w.pinned === !!dragged.pinned && w.uid !== dragUid)
                .sort((a, b) => (b.zIndex || 1) - (a.zIndex || 1));

            const targetPos = groupDesc.findIndex(w => w.uid === targetUid);
            if (targetPos < 0) groupDesc.push(dragged);
            else groupDesc.splice(targetPos, 0, dragged);

            const base = dragged.pinned ? 1001 : 1;
            for (let i = 0; i < groupDesc.length; i++) {
                groupDesc[i].zIndex = base + (groupDesc.length - 1 - i);
            }

            normalizeLayers();
            void saveProfileToBridge();
        }

        function pulseWidgetHighlight(uid) {
            const el = dom.widgetsLayer.querySelector(`[data-uid="${uid}"]`);
            if (!el) return;
            el.classList.add("is-layer-highlight");
            setTimeout(() => el.classList.remove("is-layer-highlight"), 700);
        }

        function renderLayersPanel() {
            if (!isEdit || !dom.layersList) return;
            const list = [...state.profile.widgets].sort((a, b) => (b.zIndex || 1) - (a.zIndex || 1));
            if (dom.layersCount) dom.layersCount.textContent = String(list.length);

            if (list.length === 0) {
                dom.layersList.innerHTML = `<div class="layers-empty">Sin paneles todavía.<br/>Clic derecho en el lienzo para añadir.</div>`;
                renderExpositorsDock();
                return;
            }

            const typeCounts = {};
            for (const w of state.profile.widgets) {
                typeCounts[w.type] = (typeCounts[w.type] || 0) + 1;
            }
            const typeSeen = {};

            dom.layersList.innerHTML = "";
            const hasPinned = list.some(w => !!w.pinned);
            const hasUnpinned = list.some(w => !w.pinned);
            let insertedPinnedHeader = false;
            let insertedNormalHeader = false;

            for (const item of list) {
                if (hasPinned && item.pinned && !insertedPinnedHeader) {
                    const hdr = document.createElement("div");
                    hdr.className = "layers-section-sep";
                    hdr.textContent = "Fijados arriba";
                    dom.layersList.appendChild(hdr);
                    insertedPinnedHeader = true;
                }
                if (hasPinned && hasUnpinned && !item.pinned && !insertedNormalHeader) {
                    const hdr = document.createElement("div");
                    hdr.className = "layers-section-sep";
                    hdr.textContent = "Capas normales";
                    dom.layersList.appendChild(hdr);
                    insertedNormalHeader = true;
                }

                const meta = WIDGET_META[item.type] || { shortLabel: item.type };
                typeSeen[item.type] = (typeSeen[item.type] || 0) + 1;
                const suffix = typeCounts[item.type] > 1 ? ` #${typeSeen[item.type]}` : "";
                const displayName = item.type === "expositor"
                    ? resolveExpositorLayerLabel(item)
                    : `${meta.shortLabel}${suffix}`;
                const isHidden = item.expositorVisible === false;

                const row = document.createElement("div");
                row.className = `layer-row${item.pinned ? " is-pinned" : ""}${isHidden ? " is-hidden-layer" : ""}`;
                row.draggable = true;
                row.dataset.uid = item.uid;

                const grip = document.createElement("span");
                grip.className = "layer-grip";
                grip.textContent = "⋮⋮";
                grip.title = "Arrastrar capa";

                const info = document.createElement("div");
                info.className = "layer-meta";
                const nameSpan = document.createElement("span");
                nameSpan.className = "layer-name";
                nameSpan.textContent = displayName;
                const subSpan = document.createElement("span");
                subSpan.className = "layer-sub";
                subSpan.textContent = `${Math.round(item.width)} × ${Math.round(item.height)}${item.pinned ? " • Fijado" : ""}${isHidden ? " • Oculto" : ""}`;
                info.appendChild(nameSpan);
                info.appendChild(subSpan);

                const btns = document.createElement("div");
                btns.className = "layer-btns";

                const btnVis = document.createElement("button");
                btnVis.type = "button";
                btnVis.className = `win98-btn layer-mini-btn${isHidden ? " is-hidden-toggle" : ""}`;
                btnVis.title = isHidden ? "Mostrar panel (animación restaurar)" : "Ocultar panel (animación minimizar)";
                btnVis.innerHTML = isHidden ? EYE_OFF_SVG : EYE_OPEN_SVG;
                btnVis.addEventListener("click", (e) => {
                    e.stopPropagation();
                    toggleExpositorVisibility(item.uid);
                });
                btns.appendChild(btnVis);

                const btnPin = document.createElement("button");
                btnPin.type = "button";
                btnPin.className = `win98-btn layer-mini-btn${item.pinned ? " is-active" : ""}`;
                btnPin.title = item.pinned ? "Desfijar capa" : "Fijar siempre arriba";
                btnPin.innerHTML = PIN_SVG;
                btnPin.addEventListener("click", (e) => {
                    e.stopPropagation();
                    togglePin(item.uid);
                });

                const btnUp = document.createElement("button");
                btnUp.type = "button";
                btnUp.className = "win98-btn layer-mini-btn";
                btnUp.textContent = "▲";
                btnUp.title = "Subir capa";
                btnUp.addEventListener("click", (e) => {
                    e.stopPropagation();
                    moveLayerStep(item.uid, "up");
                });

                const btnDown = document.createElement("button");
                btnDown.type = "button";
                btnDown.className = "win98-btn layer-mini-btn";
                btnDown.textContent = "▼";
                btnDown.title = "Bajar capa";
                btnDown.addEventListener("click", (e) => {
                    e.stopPropagation();
                    moveLayerStep(item.uid, "down");
                });

                const btnDel = document.createElement("button");
                btnDel.type = "button";
                btnDel.className = "win98-btn layer-mini-btn";
                btnDel.textContent = "×";
                btnDel.title = "Eliminar panel";
                btnDel.addEventListener("click", (e) => {
                    e.stopPropagation();
                    removeWidget(item.uid);
                });

                btns.appendChild(btnPin);
                btns.appendChild(btnUp);
                btns.appendChild(btnDown);
                btns.appendChild(btnDel);

                row.appendChild(grip);
                row.appendChild(info);
                row.appendChild(btns);

                row.addEventListener("click", () => {
                    bringToFront(item.uid, true);
                    pulseWidgetHighlight(item.uid);
                });

                row.addEventListener("contextmenu", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    openWidgetContextMenu(e.clientX, e.clientY, item.uid);
                });

                row.addEventListener("dragstart", (e) => {
                    state.draggedLayerUid = item.uid;
                    if (e.dataTransfer) {
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", item.uid);
                    }
                });

                row.addEventListener("dragover", (e) => {
                    e.preventDefault();
                    row.classList.add("is-drag-over");
                });

                row.addEventListener("dragleave", () => {
                    row.classList.remove("is-drag-over");
                });

                row.addEventListener("drop", (e) => {
                    e.preventDefault();
                    row.classList.remove("is-drag-over");
                    const fromUid = state.draggedLayerUid || (e.dataTransfer ? e.dataTransfer.getData("text/plain") : "");
                    state.draggedLayerUid = null;
                    reorderLayerByDrop(fromUid, item.uid);
                });

                row.addEventListener("dragend", () => {
                    state.draggedLayerUid = null;
                    dom.layersList.querySelectorAll(".is-drag-over").forEach(el => el.classList.remove("is-drag-over"));
                });

                dom.layersList.appendChild(row);
            }

            renderExpositorsDock();
        }

        return {
            normalizeLayers,
            bringToFront,
            sendToBack,
            togglePin,
            moveLayerStep,
            reorderLayerByDrop,
            pulseWidgetHighlight,
            renderLayersPanel
        };
    }

    RT.layers = { create };
})();