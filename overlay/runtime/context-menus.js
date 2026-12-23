(function initWolfyContextMenus() {
    const RT = window.WolfyRuntime = window.WolfyRuntime || {};

    function create(deps) {
        const {
            state,
            dom,
            getWidgetByUid,
            addWidgetAt,
            removeWidget,
            updateHoverVisual,
            updateStageSize,
            clampAllWidgetsToStage,
            renderWidgets,
            getEffectiveChromeSize,
            getEffectiveFontScale,
            getEffectiveBorderTransparency,
            formatChromeLabel,
            syncChromeToAllWidgets,
            linkAllWidgetsChromeToGlobal,
            linkAllWidgetsPrefsToGlobal,
            getFrameChromeOffsets,
            applyFrameResolutionToWidget,
            applyWidgetNodeGeometry,
            sendToWidgetIframe,
            enforceChatMinSizes,
            resetWidgetToDefaultSize,
            inferWidgetMode,
            transitionWidgetMode,
            computePlayerPriorityDeltaH,
            bringToFront,
            sendToBack,
            togglePin,
            renderLayersPanel,
            isExpositorEmpty,
            toggleExpositorVisibility,
            pasteClipboardToExpositor,
            clearExpositorImage,
            pushExpositorDataToIframe,
            getExpositorGenericName,
            applyExpositorSizing,
            normalizeExpositorBgMode,
            normalizeExpositorBgColor,
            normalizeExpositorTitleMode,
            saveProfileToBridge,
            sendBridgeGet,
            getRuntimeApi
        } = deps;

        const WidgetRegistry = RT.widgets;
        const WIDGET_META = WidgetRegistry.map;
        const RES_PRESETS = RT.RES_PRESETS;
        const { PIN_SVG, LINK_SVG, EYE_OPEN_SVG, EYE_OFF_SVG } = RT.icons;

        function closeContextMenu() {
            dom.ctxMenu.classList.remove("open");
            updateHoverVisual();
        }

        function positionContextMenu(clientX, clientY) {
            dom.ctxMenu.classList.add("open");
            const rect = dom.ctxMenu.getBoundingClientRect();
            const maxLeft = Math.max(6, window.innerWidth - rect.width - 8);
            const maxTop = Math.max(6, window.innerHeight - rect.height - 8);
            dom.ctxMenu.style.left = `${Math.max(6, Math.min(clientX, maxLeft))}px`;
            dom.ctxMenu.style.top = `${Math.max(6, Math.min(clientY, maxTop))}px`;
            updateHoverVisual();
        }

        function createChromeStepperRow(label, getVal, isInheritedFn, onChange, onReset) {
            const row = document.createElement("div");
            row.className = "profile-ctx-stepper";

            const lbl = document.createElement("span");
            lbl.textContent = label;

            const ctrl = document.createElement("div");
            ctrl.className = "profile-stepper-controls";

            const btnMinus = document.createElement("button");
            btnMinus.type = "button";
            btnMinus.className = "win98-btn profile-stepper-btn";
            btnMinus.textContent = "−";
            btnMinus.title = "Hacer marco más delgado";

            const valEl = document.createElement("span");
            valEl.className = "profile-stepper-val";

            const btnPlus = document.createElement("button");
            btnPlus.type = "button";
            btnPlus.className = "win98-btn profile-stepper-btn";
            btnPlus.textContent = "+";
            btnPlus.title = "Hacer marco más ancho";

            const refresh = () => {
                valEl.textContent = formatChromeLabel(getVal(), isInheritedFn ? isInheritedFn() : false);
            };
            refresh();

            btnMinus.addEventListener("click", (e) => {
                e.stopPropagation();
                onChange(Math.max(-4, getVal() - 1));
                refresh();
            });

            btnPlus.addEventListener("click", (e) => {
                e.stopPropagation();
                onChange(Math.min(10, getVal() + 1));
                refresh();
            });

            ctrl.appendChild(btnMinus);
            ctrl.appendChild(valEl);
            ctrl.appendChild(btnPlus);

            if (onReset) {
                const btnReset = document.createElement("button");
                btnReset.type = "button";
                btnReset.className = "win98-btn profile-stepper-btn";
                btnReset.textContent = "↺";
                btnReset.title = "Usar tamaño global del lienzo";
                btnReset.addEventListener("click", (e) => {
                    e.stopPropagation();
                    onReset();
                    refresh();
                });
                ctrl.appendChild(btnReset);
            }

            row.appendChild(lbl);
            row.appendChild(ctrl);
            return row;
        }

        function appendStandardWidgetFooter(uid) {
            const sep = document.createElement("div");
            sep.className = "profile-ctx-sep";
            dom.ctxMenu.appendChild(sep);

            if (getWidgetByUid(uid)?.type !== "expositor") {
                const rowVis = document.createElement("div");
                rowVis.className = "profile-ctx-actions-row";

                const btnVis = document.createElement("button");
                btnVis.type = "button";
                btnVis.className = "win98-btn";
                const syncVisBtn = () => {
                    const live = getWidgetByUid(uid);
                    const isHidden = live?.expositorVisible === false;
                    btnVis.classList.toggle("is-active", !isHidden);
                    btnVis.innerHTML = isHidden
                        ? `${EYE_OPEN_SVG}<span>Mostrar en OBS (Restaurar)</span>`
                        : `${EYE_OFF_SVG}<span>Ocultar en OBS (Minimizar)</span>`;
                };
                syncVisBtn();
                btnVis.addEventListener("click", (e) => {
                    e.stopPropagation();
                    toggleExpositorVisibility(uid);
                    syncVisBtn();
                });
                rowVis.appendChild(btnVis);
                dom.ctxMenu.appendChild(rowVis);
            }

            dom.ctxMenu.appendChild(createChromeStepperRow(
                "Marco individual:",
                () => getEffectiveChromeSize(getWidgetByUid(uid)),
                () => typeof getWidgetByUid(uid)?.chromeSize !== "number",
                (nextVal) => {
                    const live = getWidgetByUid(uid);
                    if (!live) return;
                    live.chromeSize = nextVal;
                    const el = dom.widgetsLayer.querySelector(`[data-uid="${uid}"]`);
                    if (el) applyWidgetNodeGeometry(el, live, true);
                    renderLayersPanel();
                    void saveProfileToBridge();
                },
                () => {
                    const live = getWidgetByUid(uid);
                    if (!live) return;
                    live.chromeSize = null;
                    const el = dom.widgetsLayer.querySelector(`[data-uid="${uid}"]`);
                    if (el) applyWidgetNodeGeometry(el, live, true);
                    renderLayersPanel();
                    void saveProfileToBridge();
                }
            ));

            const curItem = getWidgetByUid(uid);
            if (curItem) {
                const isFontInherited = typeof curItem.fontScale !== "number";
                const curFont = getEffectiveFontScale(curItem);
                const isBorderInherited = typeof curItem.borderTransparency !== "number";
                const curBorder = getEffectiveBorderTransparency(curItem);

                const prefsGroup = document.createElement("div");
                prefsGroup.className = "profile-ctx-group";
                prefsGroup.innerHTML = `
                    <div class="profile-ctx-row" style="flex-direction:column;align-items:stretch;gap:4px;">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                            <strong>Fuente: <span id="ctx-font-val">${curFont}%${isFontInherited ? " (Global)" : ""}</span></strong>
                            <button type="button" class="win98-btn" id="ctx-font-global" ${isFontInherited ? "disabled" : ""}>Global</button>
                        </div>
                        <input type="range" id="ctx-font-range" min="75" max="150" step="5" value="${curFont}" />
                    </div>
                    <div class="profile-ctx-row" style="flex-direction:column;align-items:stretch;gap:4px;">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                            <strong>Transp. borde: <span id="ctx-border-val">${curBorder}%${isBorderInherited ? " (Global)" : ""}</span></strong>
                            <button type="button" class="win98-btn" id="ctx-border-global" ${isBorderInherited ? "disabled" : ""}>Global</button>
                        </div>
                        <input type="range" id="ctx-border-range" min="0" max="100" step="5" value="${curBorder}" />
                    </div>
                `;

                const fontRange = prefsGroup.querySelector("#ctx-font-range");
                const fontVal = prefsGroup.querySelector("#ctx-font-val");
                const btnFontGlobal = prefsGroup.querySelector("#ctx-font-global");
                const borderRange = prefsGroup.querySelector("#ctx-border-range");
                const borderVal = prefsGroup.querySelector("#ctx-border-val");
                const btnBorderGlobal = prefsGroup.querySelector("#ctx-border-global");

                const pushLocalPrefs = (persist = false) => {
                    const live = getWidgetByUid(uid);
                    if (!live) return;
                    const widgetEl = dom.widgetsLayer.querySelector(`[data-uid="${uid}"]`);
                    if (widgetEl) {
                        sendToWidgetIframe(widgetEl, {
                            type: "setPreferences",
                            fontScale: getEffectiveFontScale(live),
                            borderTransparency: getEffectiveBorderTransparency(live)
                        });
                    }
                    if (persist) void saveProfileToBridge();
                };

                fontRange.addEventListener("input", (e) => {
                    e.stopPropagation();
                    const live = getWidgetByUid(uid);
                    if (!live) return;
                    live.fontScale = Number(fontRange.value);
                    fontVal.textContent = `${live.fontScale}%`;
                    btnFontGlobal.disabled = false;
                    pushLocalPrefs(false);
                });
                fontRange.addEventListener("change", () => pushLocalPrefs(true));

                btnFontGlobal.addEventListener("click", (e) => {
                    e.stopPropagation();
                    const live = getWidgetByUid(uid);
                    if (!live) return;
                    live.fontScale = null;
                    const eff = getEffectiveFontScale(live);
                    fontRange.value = String(eff);
                    fontVal.textContent = `${eff}% (Global)`;
                    btnFontGlobal.disabled = true;
                    pushLocalPrefs(true);
                });

                borderRange.addEventListener("input", (e) => {
                    e.stopPropagation();
                    const live = getWidgetByUid(uid);
                    if (!live) return;
                    live.borderTransparency = Number(borderRange.value);
                    borderVal.textContent = `${live.borderTransparency}%`;
                    btnBorderGlobal.disabled = false;
                    pushLocalPrefs(false);
                });
                borderRange.addEventListener("change", () => pushLocalPrefs(true));

                btnBorderGlobal.addEventListener("click", (e) => {
                    e.stopPropagation();
                    const live = getWidgetByUid(uid);
                    if (!live) return;
                    live.borderTransparency = null;
                    const eff = getEffectiveBorderTransparency(live);
                    borderRange.value = String(eff);
                    borderVal.textContent = `${eff}% (Global)`;
                    btnBorderGlobal.disabled = true;
                    pushLocalPrefs(true);
                });

                dom.ctxMenu.appendChild(prefsGroup);
            }

            const rowOrder = document.createElement("div");
            rowOrder.className = "profile-ctx-actions-row";

            const btnFront = document.createElement("button");
            btnFront.type = "button";
            btnFront.className = "win98-btn";
            btnFront.textContent = "Traer al frente";
            btnFront.addEventListener("click", () => {
                bringToFront(uid, true);
                closeContextMenu();
            });

            const btnBack = document.createElement("button");
            btnBack.type = "button";
            btnBack.className = "win98-btn";
            btnBack.textContent = "Traer al fondo";
            btnBack.addEventListener("click", () => {
                sendToBack(uid, true);
                closeContextMenu();
            });

            rowOrder.appendChild(btnFront);
            rowOrder.appendChild(btnBack);
            dom.ctxMenu.appendChild(rowOrder);

            const rowSizePin = document.createElement("div");
            rowSizePin.className = "profile-ctx-actions-row";

            const btnDefaultSize = document.createElement("button");
            btnDefaultSize.type = "button";
            btnDefaultSize.className = "win98-btn";
            btnDefaultSize.textContent = "Tamaño default";
            btnDefaultSize.title = "Restaurar el tamaño del panel y restablecer sus botones al tamaño global";
            btnDefaultSize.addEventListener("click", async () => {
                closeContextMenu();
                await resetWidgetToDefaultSize(uid);
            });

            const btnPin = document.createElement("button");
            btnPin.type = "button";
            btnPin.className = "win98-btn";
            const syncPinBtn = () => {
                const live = getWidgetByUid(uid);
                const isPinned = !!live?.pinned;
                btnPin.classList.toggle("is-active", isPinned);
                btnPin.innerHTML = `${PIN_SVG}<span>${isPinned ? "Fijado" : "Fijar"}</span>`;
                btnPin.title = isPinned ? "Quitar fijado (volver a capa normal)" : "Fijar siempre por encima de otros paneles";
            };
            syncPinBtn();
            btnPin.addEventListener("click", (e) => {
                e.stopPropagation();
                togglePin(uid);
                syncPinBtn();
            });

            rowSizePin.appendChild(btnDefaultSize);
            rowSizePin.appendChild(btnPin);
            dom.ctxMenu.appendChild(rowSizePin);

            const rowDelete = document.createElement("div");
            rowDelete.className = "profile-ctx-actions-row";

            const btnRemove = document.createElement("button");
            btnRemove.type = "button";
            btnRemove.className = "win98-btn";
            btnRemove.textContent = "Eliminar panel";
            btnRemove.addEventListener("click", () => {
                closeContextMenu();
                removeWidget(uid);
            });

            rowDelete.appendChild(btnRemove);
            dom.ctxMenu.appendChild(rowDelete);
        }

        function detectAspect(w, h) {
            for (const [k, grp] of Object.entries(RES_PRESETS)) {
                if (grp.resolutions.some(([rw, rh]) => rw === w && rh === h)) return k;
            }
            return "16:9";
        }

        function closeResolutionModal() {
            dom.resModal.classList.remove("open");
            updateHoverVisual();
        }

        function openResolutionModal() {
            const curW = state.profile.width || 1920;
            const curH = state.profile.height || 1080;
            const curAspect = detectAspect(curW, curH);

            dom.resModal.innerHTML = `
        <div class="title-bar">
          <div class="title-bar-left">
            <span class="title-bar-text">Resolución del perfil — ${state.profile.name}</span>
          </div>
          <div class="title-bar-controls">
            <button type="button" class="win-btn-small" id="btn-res-close-x">×</button>
          </div>
        </div>
        <div class="profile-res-body">
          <div class="profile-res-grid">
            <label class="profile-res-field">
              <span>Relación de aspecto:</span>
              <select class="profile-res-select" id="prof-aspect-select"></select>
            </label>
            <label class="profile-res-field">
              <span>Resolución prehecha:</span>
              <select class="profile-res-select" id="prof-res-select"></select>
            </label>
          </div>
          <div class="profile-res-grid">
            <label class="profile-res-field">
              <span>Ancho personalizado (px):</span>
              <input type="number" class="profile-res-input" id="prof-custom-w" min="320" max="3840" value="${curW}" />
            </label>
            <label class="profile-res-field">
              <span>Alto personalizado (px):</span>
              <input type="number" class="profile-res-input" id="prof-custom-h" min="240" max="2160" value="${curH}" />
            </label>
          </div>
          <div class="profile-res-actions">
            <button type="button" class="win98-btn" id="btn-prof-res-cancel">Cancelar</button>
            <button type="button" class="win98-btn" id="btn-prof-res-apply">Aplicar resolución</button>
          </div>
        </div>
      `;

            const selAspect = dom.resModal.querySelector("#prof-aspect-select");
            const selRes = dom.resModal.querySelector("#prof-res-select");
            const inW = dom.resModal.querySelector("#prof-custom-w");
            const inH = dom.resModal.querySelector("#prof-custom-h");

            selAspect.innerHTML = Object.entries(RES_PRESETS)
                .map(([k, grp]) => `<option value="${k}" ${k === curAspect ? "selected" : ""}>${grp.label}</option>`)
                .join("");

            function fillResOptions(aspectKey) {
                const list = RES_PRESETS[aspectKey]?.resolutions || [];
                selRes.innerHTML = list
                    .map(([rw, rh]) => `<option value="${rw}x${rh}" ${rw === parseInt(inW.value, 10) && rh === parseInt(inH.value, 10) ? "selected" : ""}>${rw} × ${rh}</option>`)
                    .join("");
            }
            fillResOptions(curAspect);

            selAspect.addEventListener("change", () => {
                fillResOptions(selAspect.value);
                const first = RES_PRESETS[selAspect.value]?.resolutions?.[0];
                if (first) {
                    inW.value = String(first[0]);
                    inH.value = String(first[1]);
                }
            });

            selRes.addEventListener("change", () => {
                const [rw, rh] = selRes.value.split("x").map(Number);
                if (rw && rh) {
                    inW.value = String(rw);
                    inH.value = String(rh);
                }
            });

            dom.resModal.querySelector("#btn-res-close-x").addEventListener("click", closeResolutionModal);
            dom.resModal.querySelector("#btn-prof-res-cancel").addEventListener("click", closeResolutionModal);
            dom.resModal.querySelector("#btn-prof-res-apply").addEventListener("click", () => {
                const newW = Math.max(320, Math.min(3840, parseInt(inW.value, 10) || 1920));
                const newH = Math.max(240, Math.min(2160, parseInt(inH.value, 10) || 1080));
                state.profile.width = newW;
                state.profile.height = newH;
                updateStageSize();
                clampAllWidgetsToStage();
                renderWidgets();
                void saveProfileToBridge();
                closeResolutionModal();
            });

            dom.resModal.classList.add("open");
            updateHoverVisual();
        }

        // A) Menú exclusivo del LIENZO
        function openCanvasContextMenu(clientX, clientY) {
            dom.ctxMenu.innerHTML = "";
            dom.ctxMenu.style.width = "255px";

            const title = document.createElement("div");
            title.className = "profile-ctx-title";
            title.textContent = `Lienzo — ${state.profile.name}`;
            dom.ctxMenu.appendChild(title);

            const addItem = (label, onClick) => {
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = "profile-ctx-item";
                btn.textContent = label;
                btn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    closeContextMenu();
                    onClick();
                });
                dom.ctxMenu.appendChild(btn);
            };

            const addSep = () => {
                const sep = document.createElement("div");
                sep.className = "profile-ctx-sep";
                dom.ctxMenu.appendChild(sep);
            };

            for (const wMeta of WidgetRegistry.list()) {
                addItem(wMeta.addLabel, () => addWidgetAt(wMeta.type, state.menuClickPos.x, state.menuClickPos.y));
            }
            addSep();

            dom.ctxMenu.appendChild(createChromeStepperRow(
                "Tamaño de marcos:",
                () => state.profile.chromeSize || 0,
                null,
                (nextVal) => {
                    state.profile.chromeSize = nextVal;
                    syncChromeToAllWidgets();
                    void saveProfileToBridge();
                },
                null
            ));

            const rowLinkAll = document.createElement("div");
            rowLinkAll.className = "profile-ctx-actions-row";

            const btnLinkAll = document.createElement("button");
            btnLinkAll.type = "button";
            btnLinkAll.className = "win98-btn";
            btnLinkAll.title = "Vincula todos los paneles al tamaño global de marcos y botones";

            const syncLinkAllBtn = () => {
                const unlinkedCount = state.profile.widgets.filter(w => typeof w.chromeSize === "number").length;
                const allLinked = state.profile.widgets.length > 0 && unlinkedCount === 0;
                btnLinkAll.classList.toggle("is-active", allLinked);
                if (unlinkedCount > 0) {
                    btnLinkAll.innerHTML = `${LINK_SVG}<span>Vincular todos (${unlinkedCount})</span>`;
                } else if (allLinked) {
                    btnLinkAll.innerHTML = `${LINK_SVG}<span>Todos vinculados</span>`;
                } else {
                    btnLinkAll.innerHTML = `${LINK_SVG}<span>Vincular todos los paneles</span>`;
                }
            };
            syncLinkAllBtn();

            btnLinkAll.addEventListener("click", (e) => {
                e.stopPropagation();
                linkAllWidgetsChromeToGlobal();
                syncLinkAllBtn();
            });

            rowLinkAll.appendChild(btnLinkAll);
            dom.ctxMenu.appendChild(rowLinkAll);

            const rowLinkPrefs = document.createElement("div");
            rowLinkPrefs.className = "profile-ctx-actions-row";

            const btnLinkPrefs = document.createElement("button");
            btnLinkPrefs.type = "button";
            btnLinkPrefs.className = "win98-btn";
            btnLinkPrefs.title = "Restablece la fuente y transparencia de bordes de todos los paneles al valor global";

            const syncLinkPrefsBtn = () => {
                const customCount = state.profile.widgets.filter(w =>
                    typeof w.fontScale === "number" || typeof w.borderTransparency === "number"
                ).length;
                const allGlobal = state.profile.widgets.length > 0 && customCount === 0;
                btnLinkPrefs.classList.toggle("is-active", allGlobal);
                if (customCount > 0) {
                    btnLinkPrefs.innerHTML = `${LINK_SVG}<span>Fuente/Bordes a Global (${customCount})</span>`;
                } else if (allGlobal) {
                    btnLinkPrefs.innerHTML = `${LINK_SVG}<span>Fuente/Bordes: Global</span>`;
                } else {
                    btnLinkPrefs.innerHTML = `${LINK_SVG}<span>Restablecer Fuente/Bordes</span>`;
                }
            };
            syncLinkPrefsBtn();

            btnLinkPrefs.addEventListener("click", (e) => {
                e.stopPropagation();
                linkAllWidgetsPrefsToGlobal();
                syncLinkPrefsBtn();
            });

            rowLinkPrefs.appendChild(btnLinkPrefs);
            dom.ctxMenu.appendChild(rowLinkPrefs);

            addSep();
            addItem("Cambiar resolución...", () => openResolutionModal());

            positionContextMenu(clientX, clientY);
        }

        // B) Menú exclusivo de MARCO DE JUEGO
        function openFrameContextMenu(clientX, clientY, uid) {
            const item = getWidgetByUid(uid);
            if (!item) return;

            dom.ctxMenu.innerHTML = "";
            dom.ctxMenu.style.width = "385px";

            const curW = state.bridgeState.frameWidth || 1280;
            const curH = state.bridgeState.frameHeight || 720;
            const curAspect = detectAspect(curW, curH);

            const title = document.createElement("div");
            title.className = "profile-ctx-title";
            title.textContent = "Marco de Juego — Opciones";
            dom.ctxMenu.appendChild(title);

            const grpRes = document.createElement("div");
            grpRes.className = "profile-ctx-group";
            grpRes.innerHTML = `
        <div class="profile-ctx-group-label">Resolución y escala del marco</div>
        <div class="profile-ctx-row">
          <strong>Resolución libre (deformar):</strong>
          <div class="profile-ctx-btn-group">
            <button type="button" class="win98-btn" id="ctx-frame-free-on">Activada</button>
            <button type="button" class="win98-btn" id="ctx-frame-free-off">Desactivada (Solo escala)</button>
          </div>
        </div>
        <div class="profile-ctx-grid-2">
          <label class="profile-ctx-field">
            <span>Relación de aspecto:</span>
            <select class="profile-res-select" id="ctx-frame-aspect"></select>
          </label>
          <label class="profile-ctx-field">
            <span>Resolución:</span>
            <select class="profile-res-select" id="ctx-frame-res"></select>
          </label>
        </div>
        <div class="profile-ctx-grid-2">
          <label class="profile-ctx-field">
            <span>Ancho (px):</span>
            <input type="number" class="profile-res-input" id="ctx-frame-w" min="160" max="3840" value="${curW}" />
          </label>
          <label class="profile-ctx-field">
            <span>Alto (px):</span>
            <input type="number" class="profile-res-input" id="ctx-frame-h" min="120" max="2160" value="${curH}" />
          </label>
        </div>
        <div class="profile-ctx-row" style="justify-content:flex-end;">
          <button type="button" class="win98-btn profile-ctx-inline-btn" id="ctx-frame-apply-custom">Aplicar personalizada</button>
        </div>
      `;
            dom.ctxMenu.appendChild(grpRes);

            const normalizeChroma = (c) => {
                const clean = String(c || "").trim().toLowerCase();
                return /^#[0-9a-f]{6}$/.test(clean) ? clean : "#00b140";
            };
            const curChromaColor = normalizeChroma(state.bridgeState.frameChromaColor);

            const grpApp = document.createElement("div");
            grpApp.className = "profile-ctx-group";
            grpApp.innerHTML = `
        <div class="profile-ctx-group-label">Apariencia e interior del marco</div>
        <label class="profile-ctx-field">
          <span>Título en la barra del marco:</span>
          <div style="display:flex;gap:5px;">
            <input type="text" class="profile-res-input" id="ctx-frame-title" value="${(state.bridgeState.frameTitle || "Wolfy Game.exe").replace(/"/g, "&quot;")}" />
            <button type="button" class="win98-btn profile-ctx-inline-btn" id="ctx-frame-save-title">Guardar</button>
          </div>
        </label>
        <div class="profile-ctx-row">
          <strong>Interior:</strong>
          <div class="profile-ctx-btn-group">
            <button type="button" class="win98-btn" id="ctx-frame-bg-standby">Negro + Reloj</button>
            <button type="button" class="win98-btn" id="ctx-frame-bg-tinted">Transparente (Tema)</button>
            <button type="button" class="win98-btn" id="ctx-frame-bg-empty">Vacío (Juego debajo)</button>
            <button type="button" class="win98-btn" id="ctx-frame-bg-chroma">Chroma Key</button>
          </div>
        </div>
        <div class="profile-ctx-row" id="ctx-frame-chroma-row">
          <div style="display:flex;align-items:center;gap:6px;">
            <input type="color" id="ctx-frame-chroma-color" value="${curChromaColor}" style="width:32px;height:22px;padding:0;border:1px solid #808080;cursor:pointer;" title="Elegir color de Chroma Key" />
            <span id="ctx-frame-chroma-hex" style="font-family:monospace;font-size:11px;">${curChromaColor}</span>
          </div>
          <div class="profile-ctx-btn-group">
            <button type="button" class="win98-btn" data-chroma-preset="#00b140" title="Verde chroma">Verde</button>
            <button type="button" class="win98-btn" data-chroma-preset="#0047bb" title="Azul chroma">Azul</button>
            <button type="button" class="win98-btn" data-chroma-preset="#ff00ff" title="Magenta chroma">Magenta</button>
          </div>
        </div>
      `;
            dom.ctxMenu.appendChild(grpApp);

            const btnFreeOn = grpRes.querySelector("#ctx-frame-free-on");
            const btnFreeOff = grpRes.querySelector("#ctx-frame-free-off");
            const selAspect = grpRes.querySelector("#ctx-frame-aspect");
            const selRes = grpRes.querySelector("#ctx-frame-res");
            const inW = grpRes.querySelector("#ctx-frame-w");
            const inH = grpRes.querySelector("#ctx-frame-h");
            const btnBgStandby = grpApp.querySelector("#ctx-frame-bg-standby");
            const btnBgTinted = grpApp.querySelector("#ctx-frame-bg-tinted");
            const btnBgEmpty = grpApp.querySelector("#ctx-frame-bg-empty");
            const btnBgChroma = grpApp.querySelector("#ctx-frame-bg-chroma");
            const inChromaColor = grpApp.querySelector("#ctx-frame-chroma-color");
            const chromaHexLabel = grpApp.querySelector("#ctx-frame-chroma-hex");
            const chromaPresetBtns = Array.from(grpApp.querySelectorAll("[data-chroma-preset]"));

            function refreshFrameButtons() {
                const live = getWidgetByUid(uid);
                btnFreeOn.classList.toggle("is-active", !!live?.freeResize);
                btnFreeOff.classList.toggle("is-active", !live?.freeResize);
                const bg = state.bridgeState.frameBgMode || "standby";
                const col = normalizeChroma(state.bridgeState.frameChromaColor);
                btnBgStandby.classList.toggle("is-active", bg === "standby");
                btnBgTinted.classList.toggle("is-active", bg === "tinted");
                btnBgEmpty.classList.toggle("is-active", bg === "empty");
                btnBgChroma.classList.toggle("is-active", bg === "chroma");
                inChromaColor.value = col;
                chromaHexLabel.textContent = col;
            }

            async function applyFixedFrameSize(w, h) {
                const live = getWidgetByUid(uid);
                if (!live) return;

                const prevW = state.bridgeState.frameWidth || 1280;
                const prevH = state.bridgeState.frameHeight || 720;

                state.ignoreFrameSyncUntil = Date.now() + 2500;
                state.bridgeState.frameWidth = w;
                state.bridgeState.frameHeight = h;

                applyFrameResolutionToWidget(live, w, h, prevW, prevH);
                for (const other of state.profile.widgets) {
                    if (other.uid !== uid && other.type === "frame" && !other.freeResize) {
                        applyFrameResolutionToWidget(other, w, h, prevW, prevH);
                    }
                }

                refreshFrameButtons();
                renderLayersPanel();

                await sendBridgeGet(`/frame?width=${w}&height=${h}`);
                await saveProfileToBridge();
            }

            async function setFrameBg(mode, chromaColor = null, persist = true) {
                state.bridgeState.frameBgMode = mode;
                state.bridgeState.frameStandby = mode === "standby";
                if (chromaColor !== null) {
                    state.bridgeState.frameChromaColor = normalizeChroma(chromaColor);
                }
                const col = normalizeChroma(state.bridgeState.frameChromaColor);
                dom.widgetsLayer.querySelectorAll(".profile-widget").forEach(el => {
                    const w = getWidgetByUid(el.dataset.uid);
                    if (w && w.type === "frame") {
                        sendToWidgetIframe(el, { type: "setFrameBgMode", mode, chromaColor: col });
                    }
                });
                refreshFrameButtons();
                if (persist) {
                    await sendBridgeGet(`/frame?bgMode=${encodeURIComponent(mode)}&standby=${mode === "standby"}&chromaColor=${encodeURIComponent(col)}`);
                }
            }

            selAspect.innerHTML = Object.entries(RES_PRESETS)
                .map(([k, g]) => `<option value="${k}" ${k === curAspect ? "selected" : ""}>${g.label}</option>`)
                .join("");

            function fillRes(aspectKey) {
                const list = RES_PRESETS[aspectKey]?.resolutions || [];
                selRes.innerHTML = list
                    .map(([rw, rh]) => `<option value="${rw}x${rh}" ${rw === parseInt(inW.value, 10) && rh === parseInt(inH.value, 10) ? "selected" : ""}>${rw} × ${rh}</option>`)
                    .join("");
            }
            fillRes(curAspect);

            selAspect.addEventListener("change", () => {
                fillRes(selAspect.value);
                const first = RES_PRESETS[selAspect.value]?.resolutions?.[0];
                if (first) {
                    inW.value = String(first[0]);
                    inH.value = String(first[1]);
                    void applyFixedFrameSize(first[0], first[1]);
                }
            });

            selRes.addEventListener("change", () => {
                const [rw, rh] = selRes.value.split("x").map(Number);
                if (rw && rh) {
                    inW.value = String(rw);
                    inH.value = String(rh);
                    void applyFixedFrameSize(rw, rh);
                }
            });

            grpRes.querySelector("#ctx-frame-apply-custom").addEventListener("click", () => {
                const w = Math.max(160, Math.min(3840, parseInt(inW.value, 10) || 1280));
                const h = Math.max(120, Math.min(2160, parseInt(inH.value, 10) || 720));
                inW.value = String(w);
                inH.value = String(h);
                void applyFixedFrameSize(w, h);
            });

            btnFreeOn.addEventListener("click", () => {
                const live = getWidgetByUid(uid);
                if (!live) return;
                live.freeResize = true;
                const el = dom.widgetsLayer.querySelector(`[data-uid="${uid}"]`);
                if (el) applyWidgetNodeGeometry(el, live, true);
                refreshFrameButtons();
                void saveProfileToBridge();
            });

            btnFreeOff.addEventListener("click", () => {
                const live = getWidgetByUid(uid);
                if (!live) return;
                const refW = Math.max(160, state.bridgeState.frameWidth || 1280);
                const refH = Math.max(120, state.bridgeState.frameHeight || 720);

                applyFrameResolutionToWidget(live, refW, refH, refW, refH);
                refreshFrameButtons();
                renderLayersPanel();
                void saveProfileToBridge();
            });

            grpApp.querySelector("#ctx-frame-save-title").addEventListener("click", async () => {
                const nextTitle = grpApp.querySelector("#ctx-frame-title").value.trim() || "Wolfy Game.exe";
                await sendBridgeGet(`/frame?title=${encodeURIComponent(nextTitle)}`);
            });

            btnBgStandby.addEventListener("click", () => { void setFrameBg("standby"); });
            btnBgTinted.addEventListener("click", () => { void setFrameBg("tinted"); });
            btnBgEmpty.addEventListener("click", () => { void setFrameBg("empty"); });
            btnBgChroma.addEventListener("click", () => { void setFrameBg("chroma"); });

            inChromaColor.addEventListener("input", () => {
                void setFrameBg("chroma", inChromaColor.value, false);
            });

            inChromaColor.addEventListener("change", () => {
                void setFrameBg("chroma", inChromaColor.value, true);
            });

            chromaPresetBtns.forEach(btn => {
                btn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    void setFrameBg("chroma", btn.dataset.chromaPreset, true);
                });
            });

            refreshFrameButtons();
            appendStandardWidgetFooter(uid);
            positionContextMenu(clientX, clientY);
        }

        // C) Menú exclusivo de CHAT MSN
        function openChatContextMenu(clientX, clientY, uid) {
            dom.ctxMenu.innerHTML = "";
            dom.ctxMenu.style.width = "375px";

            const title = document.createElement("div");
            title.className = "profile-ctx-title";
            title.textContent = "Chat MSN — Elementos visibles y Perfil";
            dom.ctxMenu.appendChild(title);

            const grp = document.createElement("div");
            grp.className = "profile-ctx-group";
            grp.innerHTML = `
        <div class="profile-ctx-row">
          <strong>Ajuste rápido:</strong>
          <div class="profile-ctx-btn-group">
            <button type="button" class="win98-btn" id="ctx-chat-hide-all">Ocultar todo</button>
            <button type="button" class="win98-btn" id="ctx-chat-only-img">Solo imagen</button>
            <button type="button" class="win98-btn" id="ctx-chat-show-all">Mostrar todo</button>
          </div>
        </div>
        <div class="profile-ctx-toggle-list" id="ctx-chat-toggles"></div>
        <div class="profile-ctx-row">
          <strong>Imagen de perfil:</strong>
          <div class="profile-ctx-btn-group">
            <button type="button" class="win98-btn" id="ctx-chat-av-default">Virtual MSN (Verde)</button>
            <button type="button" class="win98-btn" id="ctx-chat-av-channel">Automático del canal</button>
          </div>
        </div>
      `;
            dom.ctxMenu.appendChild(grp);

            const togglesSpec = [
                { key: "showMenuBar",      stateKey: "chatShowMenuBar",      label: "1. Barra de menú:" },
                { key: "showToolBar",      stateKey: "chatShowToolBar",      label: "2. Barra de herramientas:" },
                { key: "showContactBar",   stateKey: "chatShowContactBar",   label: "3. Barra de contacto:" },
                { key: "showNoticeBanner", stateKey: "chatShowNoticeBanner", label: "4. Aviso de seguridad:" },
                { key: "showCompose",      stateKey: "chatShowCompose",      label: "5. Caja de escritura baja:" },
                { key: "showAvatar",       stateKey: "chatShowAvatar",       label: "6. Ícono de perfil:" }
            ];

            const togglesWrap = grp.querySelector("#ctx-chat-toggles");
            const toggleButtons = [];

            for (const t of togglesSpec) {
                const row = document.createElement("div");
                row.className = "profile-ctx-toggle-row";

                const lbl = document.createElement("span");
                lbl.textContent = t.label;

                const bgrp = document.createElement("div");
                bgrp.className = "profile-ctx-btn-group";

                const bShow = document.createElement("button");
                bShow.type = "button";
                bShow.className = "win98-btn";
                bShow.textContent = "Mostrar";

                const bHide = document.createElement("button");
                bHide.type = "button";
                bHide.className = "win98-btn";
                bHide.textContent = "Ocultar";

                bShow.addEventListener("click", async () => {
                    await sendBridgeGet(`/chat/config?${t.key}=true`);
                    enforceChatMinSizes(true);
                    refreshChatMenuStates();
                });

                bHide.addEventListener("click", async () => {
                    await sendBridgeGet(`/chat/config?${t.key}=false`);
                    enforceChatMinSizes(true);
                    refreshChatMenuStates();
                });

                bgrp.appendChild(bShow);
                bgrp.appendChild(bHide);
                row.appendChild(lbl);
                row.appendChild(bgrp);
                togglesWrap.appendChild(row);
                toggleButtons.push({ stateKey: t.stateKey, bShow, bHide });
            }

            const btnHideAll = grp.querySelector("#ctx-chat-hide-all");
            const btnOnlyImg = grp.querySelector("#ctx-chat-only-img");
            const btnShowAll = grp.querySelector("#ctx-chat-show-all");
            const btnAvDef = grp.querySelector("#ctx-chat-av-default");
            const btnAvCh = grp.querySelector("#ctx-chat-av-channel");

            function refreshChatMenuStates() {
                const bs = state.bridgeState;
                for (const tb of toggleButtons) {
                    const val = bs[tb.stateKey] !== false;
                    tb.bShow.classList.toggle("is-active", val);
                    tb.bHide.classList.toggle("is-active", !val);
                }

                const panelsHidden = !bs.chatShowMenuBar && !bs.chatShowToolBar && !bs.chatShowContactBar && !bs.chatShowNoticeBanner && !bs.chatShowCompose;
                const allShown = bs.chatShowMenuBar && bs.chatShowToolBar && bs.chatShowContactBar && bs.chatShowNoticeBanner && bs.chatShowCompose && bs.chatShowAvatar;

                btnHideAll.classList.toggle("is-active", panelsHidden && !bs.chatShowAvatar);
                btnOnlyImg.classList.toggle("is-active", panelsHidden && bs.chatShowAvatar);
                btnShowAll.classList.toggle("is-active", allShown);

                const mode = bs.chatAvatarMode || "default";
                btnAvDef.classList.toggle("is-active", mode === "default");
                btnAvCh.classList.toggle("is-active", mode === "channel");
            }

            btnHideAll.addEventListener("click", async () => {
                await sendBridgeGet("/chat/config?showMenuBar=false&showToolBar=false&showContactBar=false&showNoticeBanner=false&showCompose=false&showAvatar=false");
                enforceChatMinSizes(true);
                refreshChatMenuStates();
            });

            btnOnlyImg.addEventListener("click", async () => {
                await sendBridgeGet("/chat/config?showMenuBar=false&showToolBar=false&showContactBar=false&showNoticeBanner=false&showCompose=false&showAvatar=true");
                enforceChatMinSizes(true);
                refreshChatMenuStates();
            });

            btnShowAll.addEventListener("click", async () => {
                await sendBridgeGet("/chat/config?showMenuBar=true&showToolBar=true&showContactBar=true&showNoticeBanner=true&showCompose=true&showAvatar=true");
                enforceChatMinSizes(true);
                refreshChatMenuStates();
            });

            btnAvDef.addEventListener("click", async () => {
                await sendBridgeGet("/chat/config?avatarMode=default&showAvatar=true");
                enforceChatMinSizes(true);
                refreshChatMenuStates();
            });

            btnAvCh.addEventListener("click", async () => {
                await sendBridgeGet("/chat/config?avatarMode=channel&showAvatar=true");
                enforceChatMinSizes(true);
                refreshChatMenuStates();
            });

            refreshChatMenuStates();
            appendStandardWidgetFooter(uid);
            positionContextMenu(clientX, clientY);
        }

        // D) Menú exclusivo de EXPOSITOR
        function openExpositorContextMenu(clientX, clientY, uid) {
            const item = getWidgetByUid(uid);
            if (!item) return;

            dom.ctxMenu.innerHTML = "";
            dom.ctxMenu.style.width = "350px";

            const title = document.createElement("div");
            title.className = "profile-ctx-title";
            title.textContent = "Expositor — Opciones";
            dom.ctxMenu.appendChild(title);

            const rowVis = document.createElement("div");
            rowVis.className = "profile-ctx-actions-row";

            const btnVis = document.createElement("button");
            btnVis.type = "button";
            btnVis.className = "win98-btn";
            const syncVisBtn = () => {
                const live = getWidgetByUid(uid);
                const isEmpty = isExpositorEmpty(live);
                const isHidden = isEmpty || live?.expositorVisible === false;
                btnVis.disabled = isEmpty;
                btnVis.classList.toggle("is-active", !isHidden);
                if (isEmpty) {
                    btnVis.innerHTML = `${EYE_OFF_SVG}<span>Oculto automáticamente (sin imagen)</span>`;
                } else {
                    btnVis.innerHTML = isHidden
                        ? `${EYE_OPEN_SVG}<span>Mostrar en OBS (Restaurar)</span>`
                        : `${EYE_OFF_SVG}<span>Ocultar en OBS (Minimizar)</span>`;
                }
            };
            syncVisBtn();
            btnVis.addEventListener("click", (e) => {
                e.stopPropagation();
                toggleExpositorVisibility(uid);
                syncVisBtn();
            });
            rowVis.appendChild(btnVis);
            dom.ctxMenu.appendChild(rowVis);

            const btnPick = document.createElement("button");
            btnPick.type = "button";
            btnPick.className = "profile-ctx-item";
            btnPick.textContent = item.expositorVersion > 0 ? "Cambiar imagen..." : "Seleccionar imagen...";
            btnPick.addEventListener("click", () => {
                const el = dom.widgetsLayer.querySelector(`[data-uid="${uid}"]`);
                if (el) sendToWidgetIframe(el, { type: "openFilePicker" });
                closeContextMenu();
            });
            dom.ctxMenu.appendChild(btnPick);

            const btnPaste = document.createElement("button");
            btnPaste.type = "button";
            btnPaste.className = "profile-ctx-item";
            btnPaste.textContent = "Pegar desde portapapeles (foto o link)";
            btnPaste.addEventListener("click", () => {
                closeContextMenu();
                void pasteClipboardToExpositor(uid);
            });
            dom.ctxMenu.appendChild(btnPaste);

            if (item.expositorVersion > 0) {
                const btnClear = document.createElement("button");
                btnClear.type = "button";
                btnClear.className = "profile-ctx-item";
                btnClear.textContent = "Quitar imagen";
                btnClear.addEventListener("click", () => {
                    closeContextMenu();
                    void clearExpositorImage(uid);
                });
                dom.ctxMenu.appendChild(btnClear);
            }

            const curBgColor = normalizeExpositorBgColor(item.expositorBgColor);
            const grpBg = document.createElement("div");
            grpBg.className = "profile-ctx-group";
            grpBg.innerHTML = `
        <div class="profile-ctx-group-label">Fondo del expositor</div>
        <div class="profile-ctx-row">
          <strong>Modo:</strong>
          <div class="profile-ctx-btn-group">
            <button type="button" class="win98-btn" data-bgmode="theme">Tema (Skin)</button>
            <button type="button" class="win98-btn" data-bgmode="flat">Color plano</button>
          </div>
        </div>
        <div class="profile-ctx-row" id="ctx-exp-color-row">
          <div style="display:flex;align-items:center;gap:6px;">
            <input type="color" id="ctx-exp-bg-color" value="${curBgColor}" style="width:32px;height:22px;padding:0;border:1px solid #808080;cursor:pointer;" title="Elegir color plano" />
            <span id="ctx-exp-bg-hex" style="font-family:monospace;font-size:11px;">${curBgColor}</span>
          </div>
          <div class="profile-ctx-btn-group">
            <button type="button" class="win98-btn" data-preset="#ffffff" title="Blanco">Blanco</button>
            <button type="button" class="win98-btn" data-preset="#000000" title="Negro">Negro</button>
            <button type="button" class="win98-btn" data-preset="#00b140" title="Verde chroma">Chroma</button>
          </div>
        </div>
      `;
            dom.ctxMenu.appendChild(grpBg);

            const bgModeBtns = Array.from(grpBg.querySelectorAll("[data-bgmode]"));
            const inBgColor = grpBg.querySelector("#ctx-exp-bg-color");
            const hexLabel = grpBg.querySelector("#ctx-exp-bg-hex");
            const presetBtns = Array.from(grpBg.querySelectorAll("[data-preset]"));

            function refreshBgUi() {
                const live = getWidgetByUid(uid);
                if (!live) return;
                const mode = normalizeExpositorBgMode(live.expositorBgMode);
                const col = normalizeExpositorBgColor(live.expositorBgColor);
                bgModeBtns.forEach(b => b.classList.toggle("is-active", b.dataset.bgmode === mode));
                inBgColor.value = col;
                hexLabel.textContent = col;
            }

            bgModeBtns.forEach(btn => {
                btn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    const live = getWidgetByUid(uid);
                    if (!live) return;
                    live.expositorBgMode = normalizeExpositorBgMode(btn.dataset.bgmode);
                    const el = dom.widgetsLayer.querySelector(`[data-uid="${uid}"]`);
                    if (el) pushExpositorDataToIframe(el, live);
                    refreshBgUi();
                    void saveProfileToBridge();
                });
            });

            inBgColor.addEventListener("input", () => {
                const live = getWidgetByUid(uid);
                if (!live) return;
                live.expositorBgMode = "flat";
                live.expositorBgColor = normalizeExpositorBgColor(inBgColor.value);
                const el = dom.widgetsLayer.querySelector(`[data-uid="${uid}"]`);
                if (el) pushExpositorDataToIframe(el, live);
                refreshBgUi();
            });

            inBgColor.addEventListener("change", () => {
                void saveProfileToBridge();
            });

            presetBtns.forEach(btn => {
                btn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    const live = getWidgetByUid(uid);
                    if (!live) return;
                    live.expositorBgMode = "flat";
                    live.expositorBgColor = normalizeExpositorBgColor(btn.dataset.preset);
                    const el = dom.widgetsLayer.querySelector(`[data-uid="${uid}"]`);
                    if (el) pushExpositorDataToIframe(el, live);
                    refreshBgUi();
                    void saveProfileToBridge();
                });
            });

            const genericLabel = getExpositorGenericName(item);
            const safeCustomVal = (item.expositorCustomTitle || "").replace(/"/g, "&quot;");

            const grpTitle = document.createElement("div");
            grpTitle.className = "profile-ctx-group";
            grpTitle.innerHTML = `
        <div class="profile-ctx-group-label">Título de la ventana</div>
        <div class="profile-ctx-btn-group">
          <button type="button" class="win98-btn" data-tmode="file">Archivo</button>
          <button type="button" class="win98-btn" data-tmode="custom">Personalizado</button>
          <button type="button" class="win98-btn" data-tmode="generic">${genericLabel}</button>
          <button type="button" class="win98-btn" data-tmode="none">Sin texto</button>
        </div>
        <div style="display:flex;gap:5px;">
          <input type="text" class="profile-res-input" id="ctx-exp-custom-title" placeholder="Escribe un título personalizado..." value="${safeCustomVal}" />
          <button type="button" class="win98-btn profile-ctx-inline-btn" id="ctx-exp-save-title">Guardar</button>
        </div>
      `;
            dom.ctxMenu.appendChild(grpTitle);

            const titleModeBtns = Array.from(grpTitle.querySelectorAll("[data-tmode]"));
            const inCustomTitle = grpTitle.querySelector("#ctx-exp-custom-title");
            const btnSaveTitle = grpTitle.querySelector("#ctx-exp-save-title");

            function refreshTitleUi() {
                const live = getWidgetByUid(uid);
                if (!live) return;
                const mode = normalizeExpositorTitleMode(live.expositorTitleMode);
                titleModeBtns.forEach(b => b.classList.toggle("is-active", b.dataset.tmode === mode));
            }

            function applyTitleChange(nextMode, customText = null) {
                const live = getWidgetByUid(uid);
                if (!live) return;
                live.expositorTitleMode = normalizeExpositorTitleMode(nextMode);
                if (customText !== null) {
                    live.expositorCustomTitle = customText;
                }
                const el = dom.widgetsLayer.querySelector(`[data-uid="${uid}"]`);
                if (el) pushExpositorDataToIframe(el, live);
                refreshTitleUi();
                renderLayersPanel();
                void saveProfileToBridge();
            }

            titleModeBtns.forEach(btn => {
                btn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    const mode = btn.dataset.tmode;
                    if (mode === "custom") {
                        applyTitleChange("custom", inCustomTitle.value.trim());
                        inCustomTitle.focus();
                    } else {
                        applyTitleChange(mode);
                    }
                });
            });

            btnSaveTitle.addEventListener("click", (e) => {
                e.stopPropagation();
                applyTitleChange("custom", inCustomTitle.value.trim());
            });

            inCustomTitle.addEventListener("keydown", (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    applyTitleChange("custom", inCustomTitle.value.trim());
                }
            });

            const curMaxW = Math.max(160, Number(item.expositorMaxW) || 600);
            const curMaxH = Math.max(140, Number(item.expositorMaxH) || 500);

            const grpSize = document.createElement("div");
            grpSize.className = "profile-ctx-group";
            grpSize.innerHTML = `
        <div class="profile-ctx-group-label">Tamaño y límite a escala</div>
        <div class="profile-ctx-row">
          <strong>Al subir imagen:</strong>
          <div class="profile-ctx-btn-group">
            <button type="button" class="win98-btn" id="ctx-exp-auto-on">Auto (imagen)</button>
            <button type="button" class="win98-btn" id="ctx-exp-auto-off">Mantener tamaño</button>
          </div>
        </div>
        <label class="profile-ctx-checkbox" style="padding:2px 0;">
          <input type="checkbox" id="ctx-exp-limit-chk" ${item.expositorLimitEnabled !== false ? "checked" : ""} />
          <span>Limitar tamaño máximo (a escala)</span>
        </label>
        <div class="profile-ctx-grid-2">
          <label class="profile-ctx-field">
            <span>Ancho máx (px):</span>
            <input type="number" class="profile-res-input" id="ctx-exp-max-w" min="160" max="3840" value="${curMaxW}" />
          </label>
          <label class="profile-ctx-field">
            <span>Alto máx (px):</span>
            <input type="number" class="profile-res-input" id="ctx-exp-max-h" min="140" max="2160" value="${curMaxH}" />
          </label>
        </div>
        <div class="profile-ctx-row" style="justify-content:flex-end;">
          <button type="button" class="win98-btn profile-ctx-inline-btn" id="ctx-exp-apply-limit">Aplicar límite</button>
        </div>
      `;
            dom.ctxMenu.appendChild(grpSize);

            const btnAutoOn = grpSize.querySelector("#ctx-exp-auto-on");
            const btnAutoOff = grpSize.querySelector("#ctx-exp-auto-off");
            const chkLimit = grpSize.querySelector("#ctx-exp-limit-chk");
            const inMaxW = grpSize.querySelector("#ctx-exp-max-w");
            const inMaxH = grpSize.querySelector("#ctx-exp-max-h");
            const btnApplyLimit = grpSize.querySelector("#ctx-exp-apply-limit");

            function refreshExpUi() {
                const live = getWidgetByUid(uid);
                if (!live) return;
                const isAuto = live.expositorAutoSize !== false;
                const isLimit = live.expositorLimitEnabled !== false;
                btnAutoOn.classList.toggle("is-active", isAuto);
                btnAutoOff.classList.toggle("is-active", !isAuto);
                chkLimit.checked = isLimit;
                inMaxW.disabled = !isLimit;
                inMaxH.disabled = !isLimit;
            }

            function commitLimitInputs() {
                const live = getWidgetByUid(uid);
                if (!live) return;
                const mw = Math.max(160, Math.min(3840, parseInt(inMaxW.value, 10) || 600));
                const mh = Math.max(140, Math.min(2160, parseInt(inMaxH.value, 10) || 500));
                inMaxW.value = String(mw);
                inMaxH.value = String(mh);
                live.expositorMaxW = mw;
                live.expositorMaxH = mh;
                applyExpositorSizing(uid, { forceLimitClamp: true, persist: false });
                void saveProfileToBridge();
            }

            btnAutoOn.addEventListener("click", (e) => {
                e.stopPropagation();
                const live = getWidgetByUid(uid);
                if (!live) return;
                live.expositorAutoSize = true;
                refreshExpUi();
                applyExpositorSizing(uid, { forceLimitClamp: true, persist: false });
                void saveProfileToBridge();
            });

            btnAutoOff.addEventListener("click", (e) => {
                e.stopPropagation();
                const live = getWidgetByUid(uid);
                if (!live) return;
                live.expositorAutoSize = false;
                refreshExpUi();
                void saveProfileToBridge();
            });

            chkLimit.addEventListener("change", () => {
                const live = getWidgetByUid(uid);
                if (!live) return;
                live.expositorLimitEnabled = chkLimit.checked;
                refreshExpUi();
                applyExpositorSizing(uid, { forceLimitClamp: chkLimit.checked, persist: false });
                void saveProfileToBridge();
            });

            btnApplyLimit.addEventListener("click", (e) => {
                e.stopPropagation();
                commitLimitInputs();
            });

            [inMaxW, inMaxH].forEach(inp => {
                inp.addEventListener("keydown", (e) => {
                    if (e.key === "Enter") {
                        e.preventDefault();
                        commitLimitInputs();
                    }
                });
            });

            refreshBgUi();
            refreshTitleUi();
            refreshExpUi();
            appendStandardWidgetFooter(uid);
            positionContextMenu(clientX, clientY);
        }

        // E) Menú exclusivo de REPRODUCTOR o CONTADOR (y fallback para widgets simples)
        function openSimpleWidgetContextMenu(clientX, clientY, uid) {
            const item = getWidgetByUid(uid);
            if (!item) return;

            dom.ctxMenu.innerHTML = "";
            dom.ctxMenu.style.width = item.type === "player" ? "295px" : "250px";

            const meta = WIDGET_META[item.type] || { label: item.type };
            const title = document.createElement("div");
            title.className = "profile-ctx-title";
            title.textContent = meta.label;
            dom.ctxMenu.appendChild(title);

            if (item.type === "player") {
                const grpFmt = document.createElement("div");
                grpFmt.className = "profile-ctx-group";
                grpFmt.innerHTML = `
          <div class="profile-ctx-row">
            <strong>Formato:</strong>
            <div class="profile-ctx-btn-group">
              <button type="button" class="win98-btn" id="ctx-player-fmt-normal">Normal</button>
              <button type="button" class="win98-btn" id="ctx-player-fmt-square">Cuadrado</button>
            </div>
          </div>
        `;
                dom.ctxMenu.appendChild(grpFmt);

                const btnFmtNormal = grpFmt.querySelector("#ctx-player-fmt-normal");
                const btnFmtSquare = grpFmt.querySelector("#ctx-player-fmt-square");

                const refreshPlayerFmtBtns = () => {
                    const live = getWidgetByUid(uid);
                    if (!live) return;
                    const mode = inferWidgetMode(live);
                    btnFmtNormal.classList.toggle("is-active", mode === "normal");
                    btnFmtSquare.classList.toggle("is-active", mode === "square");
                };
                refreshPlayerFmtBtns();

                const applyPlayerFormat = (wantSquare) => {
                    const live = getWidgetByUid(uid);
                    const el = dom.widgetsLayer.querySelector(`[data-uid="${uid}"]`);
                    if (!live || !el) return;
                    sendToWidgetIframe(el, { type: "setPlayerSquare", square: wantSquare });
                    transitionWidgetMode(uid, el, live, wantSquare ? "square" : "normal");
                    refreshPlayerFmtBtns();
                };

                btnFmtNormal.addEventListener("click", (e) => {
                    e.stopPropagation();
                    applyPlayerFormat(false);
                });

                btnFmtSquare.addEventListener("click", (e) => {
                    e.stopPropagation();
                    applyPlayerFormat(true);
                });

                const chkLabel = document.createElement("label");
                chkLabel.className = "profile-ctx-checkbox";

                const chk = document.createElement("input");
                chk.type = "checkbox";
                chk.checked = item.autoPriorityHeight !== false;

                const txt = document.createElement("span");
                txt.textContent = "Ajustar alto al cambiar Spotify / YouTube";

                chk.addEventListener("change", () => {
                    const live = getWidgetByUid(uid);
                    if (!live) return;
                    const enabled = chk.checked;
                    live.autoPriorityHeight = enabled;

                    if (inferWidgetMode(live) === "square" && state.bridgeState.priority === "youtube") {
                        const el = dom.widgetsLayer.querySelector(`[data-uid="${uid}"]`);
                        const deltaH = computePlayerPriorityDeltaH(live);
                        if (enabled) {
                            state.playerSpotifyHeights.set(uid, live.height);
                            live.height = Math.max(210, live.height - deltaH);
                        } else {
                            const savedH = state.playerSpotifyHeights.get(uid);
                            live.height = Math.min(state.profile.height, savedH ? savedH : live.height + deltaH);
                        }
                        if (el) applyWidgetNodeGeometry(el, live, true);
                    }

                    renderLayersPanel();
                    void saveProfileToBridge();
                });

                chkLabel.appendChild(chk);
                chkLabel.appendChild(txt);
                dom.ctxMenu.appendChild(chkLabel);
            }

            appendStandardWidgetFooter(uid);
            positionContextMenu(clientX, clientY);
        }

        function openWidgetContextMenu(clientX, clientY, uid) {
            const item = getWidgetByUid(uid);
            if (!item) return;
            if (item.type === "frame") openFrameContextMenu(clientX, clientY, uid);
            else if (item.type === "chat") openChatContextMenu(clientX, clientY, uid);
            else if (item.type === "expositor") openExpositorContextMenu(clientX, clientY, uid);
            else {
                const customBuilder = WidgetRegistry.getContextMenu(item.type);
                if (customBuilder) {
                    dom.ctxMenu.innerHTML = "";
                    customBuilder({
                        uid,
                        item,
                        menuEl: dom.ctxMenu,
                        appendStandardFooter: () => appendStandardWidgetFooter(uid),
                        positionMenu: () => positionContextMenu(clientX, clientY),
                        closeMenu: closeContextMenu,
                        api: getRuntimeApi()
                    });
                } else {
                    openSimpleWidgetContextMenu(clientX, clientY, uid);
                }
            }
        }

        return {
            closeContextMenu,
            closeResolutionModal,
            openCanvasContextMenu,
            openWidgetContextMenu,
            openResolutionModal
        };
    }

    RT.menus = { create };
})();