(function initWolfyDockHost() {
    const RT = window.WolfyRuntime = window.WolfyRuntime || {};

    const panels = new Map();
    const refs = {
        isEdit: false,
        sideDock: null,
        layersDock: null,
        layersList: null,
        layersCount: null,
        expositorsDock: null,
        pluginsDock: null
    };

    function init(stageEl, isEdit) {
        refs.isEdit = !!isEdit;
        if (!refs.isEdit || !stageEl) return refs;

        document.documentElement.classList.add("is-edit-mode");
        document.body.classList.add("is-edit-mode");

        const sideDock = document.createElement("div");
        sideDock.className = "profile-side-dock";
        sideDock.id = "profile-side-dock";

        const dock = document.createElement("aside");
        dock.className = "profile-layers-dock win98-window";
        dock.id = "profile-layers-dock";
        dock.innerHTML = `
      <div class="title-bar">
        <div class="title-bar-left">
          <span class="title-bar-text">Capas (<span id="layers-count">0</span>)</span>
        </div>
      </div>
      <div class="layers-body">
        <div class="layers-hint">Arrastra para reordenar • Clic derecho para opciones</div>
        <div class="layers-list" id="layers-list"></div>
      </div>
    `;

        const expDock = document.createElement("div");
        expDock.className = "profile-expositors-dock";
        expDock.id = "profile-expositors-dock";

        const pluginsDock = document.createElement("div");
        pluginsDock.className = "profile-plugins-dock";
        pluginsDock.id = "profile-plugins-dock";

        sideDock.appendChild(dock);
        sideDock.appendChild(expDock);
        sideDock.appendChild(pluginsDock);
        stageEl.insertAdjacentElement("afterend", sideDock);

        refs.sideDock = sideDock;
        refs.layersDock = dock;
        refs.layersList = dock.querySelector("#layers-list");
        refs.layersCount = dock.querySelector("#layers-count");
        refs.expositorsDock = expDock;
        refs.pluginsDock = pluginsDock;

        return refs;
    }

    function registerPanel(id, config) {
        if (!id || !config || typeof config.render !== "function") return;
        panels.set(String(id), {
            id: String(id),
            title: String(config.title || id),
            order: Number(config.order ?? 100),
            shouldShow: typeof config.shouldShow === "function" ? config.shouldShow : () => true,
            render: config.render
        });
    }

    function unregisterPanel(id) {
        const cleanId = String(id || "");
        panels.delete(cleanId);
        if (refs.pluginsDock) {
            const existing = refs.pluginsDock.querySelector(`[data-plugin-panel="${cleanId}"]`);
            if (existing) existing.remove();
        }
    }

    function refreshPanels(ctx) {
        if (!refs.isEdit || !refs.pluginsDock || panels.size === 0) return;

        const ordered = Array.from(panels.values()).sort((a, b) => a.order - b.order);

        for (const panel of ordered) {
            let section = refs.pluginsDock.querySelector(`[data-plugin-panel="${panel.id}"]`);
            const visible = !!panel.shouldShow(ctx);

            if (!visible) {
                if (section) section.remove();
                continue;
            }

            if (!section) {
                section = document.createElement("section");
                section.className = "exp-loader-win plugin-dock-win win98-window";
                section.dataset.pluginPanel = panel.id;
                section.innerHTML = `
          <div class="title-bar">
            <div class="title-bar-left">
              <span class="title-bar-text"></span>
            </div>
            <div class="title-bar-controls"></div>
          </div>
          <div class="exp-loader-body plugin-dock-body"></div>
        `;
                refs.pluginsDock.appendChild(section);
            }

            const titleSpan = section.querySelector(".title-bar-text");
            if (titleSpan && titleSpan.textContent !== panel.title) {
                titleSpan.textContent = panel.title;
            }

            const bodyEl = section.querySelector(".plugin-dock-body");
            const controlsEl = section.querySelector(".title-bar-controls");
            try {
                panel.render({
                    section,
                    bodyEl,
                    controlsEl,
                    ...ctx
                });
            } catch { }
        }
    }

    RT.dock = {
        refs,
        init,
        registerPanel,
        unregisterPanel,
        refreshPanels
    };
})();