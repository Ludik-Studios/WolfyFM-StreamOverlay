const SKINS_CATALOG = [
    { id: "classic_gray",  name: "Clásico Gris",  swatch: "#c0c0c0" },
    { id: "lavender",      name: "Lavanda",       swatch: "#b2b2e6" },
    { id: "pastel_pink",   name: "Rosa Pastel",   swatch: "#cbb0b6" },
    { id: "slate_blue",    name: "Azul Pizarra",  swatch: "#a6bccb" },
    { id: "rusted",        name: "Oxidado",       swatch: "#8c4420" },
    { id: "holographic",   name: "Holográfico",   swatch: "#1aff66" },
    { id: "frutiger_aero", name: "Frutiger Aero", swatch: "linear-gradient(135deg, #48cae4, #80ed99)" },
    { id: "vista_classic", name: "Classic",       swatch: "linear-gradient(180deg, #4b657a, #11181f)" },
    { id: "windows_7",     name: "Windows 7",     swatch: "linear-gradient(135deg, #bfe3fc, #5ca8e6)" }
];

function initSkinsMenu(onSkinChanged, baseUrl = "http://localhost:5123") {
    const storageKey = "wolfy_fm_skin";
    const menuBtn = document.getElementById("menu-skins");
    const dropdown = document.getElementById("skins-dropdown");

    let currentSkinId = localStorage.getItem(storageKey) || "classic_gray";
    if (!SKINS_CATALOG.some(s => s.id === currentSkinId)) {
        currentSkinId = "classic_gray";
    }

    let ignoreSyncUntil = 0;

    function applySkin(skinId, notify, pushToServer) {
        const skin = SKINS_CATALOG.find(s => s.id === skinId) || SKINS_CATALOG[0];
        currentSkinId = skin.id;
        document.documentElement.setAttribute("data-skin", skin.id);
        localStorage.setItem(storageKey, skin.id);
        renderDropdown();

        if (pushToServer) {
            ignoreSyncUntil = Date.now() + 1200;
            fetch(`${baseUrl}/skin?id=${encodeURIComponent(skin.id)}`, { cache: "no-store" }).catch(() => {});
        }

        if (notify && typeof onSkinChanged === "function") {
            onSkinChanged(skin.name);
        }
    }

    function syncFromServer(skinId) {
        if (Date.now() < ignoreSyncUntil) return;
        if (!skinId || skinId === currentSkinId) return;
        if (!SKINS_CATALOG.some(s => s.id === skinId)) return;
        applySkin(skinId, false, false);
    }

    function renderDropdown() {
        if (!dropdown) return;
        dropdown.innerHTML = SKINS_CATALOG.map(skin => `
      <div class="skin-option" data-skin="${skin.id}">
        <div class="skin-option-left">
          <span class="skin-swatch" style="background:${skin.swatch};"></span>
          <span>${skin.name}</span>
        </div>
        <span class="skin-check">${skin.id === currentSkinId ? "✓" : ""}</span>
      </div>
    `).join("");

        dropdown.querySelectorAll(".skin-option").forEach(el => {
            el.addEventListener("click", (e) => {
                e.stopPropagation();
                applySkin(el.dataset.skin, true, true);
                closeDropdown();
            });
        });
    }

    function closeDropdown() {
        if (!dropdown || !menuBtn) return;
        dropdown.classList.remove("open");
        menuBtn.classList.remove("active");
    }

    if (menuBtn && dropdown) {
        menuBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const isOpen = dropdown.classList.toggle("open");
            menuBtn.classList.toggle("active", isOpen);
        });

        document.addEventListener("click", closeDropdown);
    }

    applySkin(currentSkinId, false, false);
    return { closeDropdown, syncFromServer };
}