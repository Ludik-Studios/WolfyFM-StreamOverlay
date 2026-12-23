(function initWolfyDragResize() {
    const RT = window.WolfyRuntime = window.WolfyRuntime || {};

    function create(deps) {
        const {
            state,
            dom,
            sync,
            getWidgetByUid,
            closeContextMenu,
            bringToFront,
            updateHoverVisual,
            applyWidgetNodeGeometry,
            sendToWidgetIframe,
            getFrameChromeOffsets,
            getMinConstraintsFor,
            inferWidgetMode,
            renderLayersPanel
        } = deps;

        const WIDGET_META = RT.widgets.map;

        // Calibración automática de escala pantalla -> CSS (DPI / zoom de navegador)
        let lastParentMouse = null;
        window.addEventListener("mousemove", (ev) => {
            if (lastParentMouse) {
                const ds = Math.abs(ev.screenX - lastParentMouse.sx);
                const dc = Math.abs(ev.clientX - lastParentMouse.cx);
                if (ds >= 12 && dc > 0) {
                    const ratio = dc / ds;
                    if (ratio >= 0.2 && ratio <= 5) {
                        state.screenToCssScale = ratio;
                    }
                }
            }
            lastParentMouse = { sx: ev.screenX, cx: ev.clientX };
        }, true);

        function hideDragOverlay() {
            dom.dragOverlay.classList.remove("open");
            dom.dragOverlay.style.cursor = "";
        }

        function showDragOverlay(cursorType) {
            dom.dragOverlay.style.cursor = cursorType;
            dom.dragOverlay.classList.add("open");
        }

        function updateActiveDragPosition(screenX, screenY) {
            const drag = state.activeDrag;
            if (!drag) return;
            const live = getWidgetByUid(drag.uid);
            if (!live) return;

            const dx = (screenX - drag.startScreenX) * state.screenToCssScale;
            const dy = (screenY - drag.startScreenY) * state.screenToCssScale;

            if (!drag.moved && Math.hypot(dx, dy) >= 4) {
                drag.moved = true;
            }

            if (drag.mode === "hold" && !drag.moved) return;

            live.x = Math.max(0, Math.min(Math.max(0, state.profile.width - live.width), Math.round(drag.origX + dx)));
            live.y = Math.max(0, Math.min(Math.max(0, state.profile.height - live.height), Math.round(drag.origY + dy)));
            applyWidgetNodeGeometry(drag.el, live, false);
            sync.pushLiveWidgetGeometry(live);
        }

        function onParentDragMove(ev) {
            const drag = state.activeDrag;
            if (!drag) return;
            drag.pendingSX = ev.screenX;
            drag.pendingSY = ev.screenY;
            if (!drag.rafId) {
                drag.rafId = requestAnimationFrame(() => {
                    if (!state.activeDrag) return;
                    state.activeDrag.rafId = 0;
                    updateActiveDragPosition(state.activeDrag.pendingSX, state.activeDrag.pendingSY);
                });
            }
        }

        function onParentHoldMouseUp(ev) {
            if (state.activeDrag && state.activeDrag.mode === "hold") {
                handleHoldDragEnd(ev.screenX, ev.screenY);
            }
        }

        function endActiveDrag(commit = true) {
            const drag = state.activeDrag;
            if (!drag) return;

            sync.cancelPendingLiveSync();
            window.removeEventListener("mousemove", onParentDragMove);
            window.removeEventListener("mouseup", onParentHoldMouseUp);
            hideDragOverlay();

            if (drag.rafId) cancelAnimationFrame(drag.rafId);

            const live = getWidgetByUid(drag.uid);
            if (live && !commit) {
                live.x = drag.origX;
                live.y = drag.origY;
                applyWidgetNodeGeometry(drag.el, live, false);
                sync.flushLiveWidgetGeometry(live);
            }

            drag.el.classList.remove("is-active-drag");
            state.activeDrag = null;
            state.isManipulating = false;
            document.body.classList.remove("is-manipulating");
            updateHoverVisual();

            if (commit && live) {
                void sync.saveProfileToBridge();
            }
        }

        function startDraggingWidget(uid, el, startScreenX, startScreenY) {
            if (state.activeDrag) {
                endActiveDrag(true);
            }

            const item = getWidgetByUid(uid);
            if (!item) return;

            closeContextMenu();
            bringToFront(uid, false);

            state.isManipulating = true;
            state.mutationVersion++;
            el.classList.add("is-active-drag");
            updateHoverVisual();

            state.activeDrag = {
                uid,
                el,
                mode: "hold",
                origX: item.x,
                origY: item.y,
                startScreenX,
                startScreenY,
                moved: false,
                rafId: 0,
                pendingSX: startScreenX,
                pendingSY: startScreenY
            };

            window.addEventListener("mousemove", onParentDragMove);
            window.addEventListener("mouseup", onParentHoldMouseUp);
        }

        function handleHoldDragEnd(endScreenX, endScreenY) {
            const drag = state.activeDrag;
            if (!drag || drag.mode !== "hold") return;

            if (drag.rafId) {
                cancelAnimationFrame(drag.rafId);
                drag.rafId = 0;
            }

            updateActiveDragPosition(endScreenX, endScreenY);

            if (drag.moved) {
                endActiveDrag(true);
                return;
            }

            window.removeEventListener("mouseup", onParentHoldMouseUp);
            const live = getWidgetByUid(drag.uid);
            drag.mode = "sticky";
            drag.origX = live ? live.x : drag.origX;
            drag.origY = live ? live.y : drag.origY;
            drag.startScreenX = endScreenX;
            drag.startScreenY = endScreenY;
            document.body.classList.add("is-manipulating");
            showDragOverlay("grabbing");
        }

        dom.dragOverlay.addEventListener("mousedown", (e) => {
            if (!state.activeDrag || state.activeDrag.mode !== "sticky") return;
            e.preventDefault();
            e.stopPropagation();
            if (e.button === 0) {
                endActiveDrag(true);
            } else {
                endActiveDrag(false);
            }
        });

        dom.dragOverlay.addEventListener("contextmenu", (e) => {
            if (state.activeDrag && state.activeDrag.mode === "sticky") {
                e.preventDefault();
                endActiveDrag(false);
            }
        });

        function attachResizeHandle(resizeHandle, wrap, uid) {
            resizeHandle.addEventListener("mousedown", (e) => {
                if (state.activeDrag) endActiveDrag(true);
                const live = getWidgetByUid(uid);
                if (!live || e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                closeContextMenu();
                bringToFront(uid, false);

                state.isManipulating = true;
                state.mutationVersion++;
                document.body.classList.add("is-manipulating");
                wrap.classList.add("is-active-drag");
                showDragOverlay("nwse-resize");
                sendToWidgetIframe(wrap, { type: "resizing", active: true });
                updateHoverVisual();

                const startX = e.clientX;
                const startY = e.clientY;
                const origW = live.width;
                const origH = live.height;

                let resizeRaf = 0;
                let latestCX = startX;
                let latestCY = startY;

                function applyResizeNow(cx, cy) {
                    const cur = getWidgetByUid(uid);
                    if (!cur) return;
                    const dx = cx - startX;
                    const dy = cy - startY;

                    if (cur.type === "frame" && !cur.freeResize) {
                        const refW = Math.max(160, state.bridgeState.frameWidth || 1280);
                        const refH = Math.max(120, state.bridgeState.frameHeight || 720);
                        const { chromeW, chromeH } = getFrameChromeOffsets(cur);
                        const maxInnerW = Math.max(160, (state.profile.width - cur.x) - chromeW);
                        const maxInnerH = Math.max(120, (state.profile.height - cur.y) - chromeH);
                        const origInnerW = Math.max(160, origW - chromeW);

                        const origScale = origInnerW / refW;
                        const deltaScale = (dx * refW + dy * refH) / (refW * refW + refH * refH);
                        const minScale = Math.max((WIDGET_META.frame.minW - chromeW) / refW, (WIDGET_META.frame.minH - chromeH) / refH);
                        const maxScale = Math.max(minScale, Math.min(maxInnerW / refW, maxInnerH / refH));
                        const finalScale = Math.max(minScale, Math.min(maxScale, origScale + deltaScale));

                        cur.width = Math.min(state.profile.width - cur.x, Math.round(refW * finalScale + chromeW));
                        cur.height = Math.min(state.profile.height - cur.y, Math.round(refH * finalScale + chromeH));
                        applyWidgetNodeGeometry(wrap, cur, false);
                        sync.pushLiveWidgetGeometry(cur);
                        return;
                    }

                    const rawW = Math.round(origW + dx);
                    const rawH = Math.round(origH + dy);
                    const { minW, minH } = getMinConstraintsFor(cur, rawW, rawH);
                    const maxW = Math.max(minW, state.profile.width - cur.x);
                    const maxH = Math.max(minH, state.profile.height - cur.y);

                    cur.width = Math.max(minW, Math.min(maxW, rawW));
                    cur.height = Math.max(minH, Math.min(maxH, rawH));

                    if (cur.type === "player" && inferWidgetMode(cur) !== "compact") {
                        if (cur.height >= 245 && cur.height >= cur.width * 0.56) {
                            state.widgetModes.set(uid, "square");
                        } else if (cur.width >= 440 && cur.height <= cur.width * 0.50) {
                            state.widgetModes.set(uid, "normal");
                        }
                        if (inferWidgetMode(cur) === "square" && state.bridgeState.priority !== "youtube") {
                            state.playerSpotifyHeights.set(uid, cur.height);
                        }
                    } else if (cur.type === "counter" && inferWidgetMode(cur) !== "compact") {
                        if (cur.height >= 220 && cur.height > cur.width * 1.06) {
                            state.widgetModes.set(uid, "vertical");
                        } else {
                            state.widgetModes.set(uid, "normal");
                        }
                    }

                    applyWidgetNodeGeometry(wrap, cur, false);
                    sync.pushLiveWidgetGeometry(cur);
                }

                function onMove(ev) {
                    latestCX = ev.clientX;
                    latestCY = ev.clientY;
                    if (!resizeRaf) {
                        resizeRaf = requestAnimationFrame(() => {
                            resizeRaf = 0;
                            applyResizeNow(latestCX, latestCY);
                        });
                    }
                }

                function onUp(ev) {
                    window.removeEventListener("mousemove", onMove);
                    window.removeEventListener("mouseup", onUp);
                    if (resizeRaf) {
                        cancelAnimationFrame(resizeRaf);
                        resizeRaf = 0;
                    }
                    applyResizeNow(ev.clientX, ev.clientY);

                    state.isManipulating = false;
                    document.body.classList.remove("is-manipulating");
                    wrap.classList.remove("is-active-drag");
                    hideDragOverlay();
                    sendToWidgetIframe(wrap, { type: "resizing", active: false });
                    updateHoverVisual();

                    const cur = getWidgetByUid(uid);
                    if (cur) applyWidgetNodeGeometry(wrap, cur, true);
                    renderLayersPanel();
                    void sync.saveProfileToBridge();
                }

                window.addEventListener("mousemove", onMove);
                window.addEventListener("mouseup", onUp);
            });
        }

        return {
            startDraggingWidget,
            updateActiveDragPosition,
            handleHoldDragEnd,
            endActiveDrag,
            attachResizeHandle
        };
    }

    RT.dragResize = { create };
})();