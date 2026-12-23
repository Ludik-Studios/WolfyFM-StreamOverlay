# Wolfy FM — Retro Stream Overlays

Suite local de overlays retro estilo Windows 98 y sistemas operativos clásicos para **OBS Studio** y **Streamlabs Desktop**, respaldada por un puente local ligero en **C# (.NET 8)** que corre en la bandeja del sistema con sincronización en tiempo real (**SSE**) y soporte para plugins externos.

---

## Características principales

### Panel de Control y Perfiles Unificados
* **Wolfy Control Panel (`overlay/index.html`):** Panel centralizado accesible desde la bandeja del sistema (o con la tecla `Esc` dentro de un perfil en modo edición) para gestionar skins, estilos de ventana, prioridad de audio, metas, chat, marco de juego, perfiles y plugins.
* **Perfiles de layout unificados (`overlay/profiles/*.html`):** Arma toda tu escena en una sola Fuente de navegador para OBS/Streamlabs. Permite arrastrar y redimensionar widgets en vivo, menús contextuales por panel, dock de capas (orden, fijado y ocultar/mostrar en OBS), renombrado, duplicado, reordenamiento y respaldo completo en **JSON (exportar/importar)**.

### Widgets incluidos
* **Reproductor de música (`Wolfy FM` — `overlay/player.html`):**
    * Lectura en tiempo real por **Windows SMTC** compatible con Spotify y YouTube/navegador, con prioridad intercambiable.
    * Metadatos y carátulas limpias: detecta múltiples colaboradores en Spotify (ventana + Deezer/iTunes) y recorta automáticamente el marco negro inferior de las carátulas de Spotify.
    * Controles integrados (reproducir/pausar, siguiente, anterior, barra de progreso), formatos **Normal**, **Cuadrado** (con ajuste automático de alto entre Spotify/YouTube) y **Compacto**, además de marquesina configurable en modo (`Auto`, `Siempre`, `Apagado`) y dirección (`Izquierda`, `Derecha`, `Loop`).
* **Contador y Metas (`Wolfy Stats` — `overlay/counter.html`):**
    * Sincronización oficial con **Twitch API** (metas activas *Creator Goals*, seguidores reales y último seguidor por OAuth con renovación automática) y **Streamlabs Socket API** para sumar follows y subs al instante.
    * Selección independiente entre **Vincular con Twitch** o **Personalizado** para seguidores y suscriptores, botones rápidos `+`/`-`, auto-avance local de metas, texto inferior con soporte `{nombre}` y modos Normal, Compacto y Vertical.
* **Marco de Juego (`Wolfy Game Frame` — `overlay/frame.html`):**
    * Presets de resolución agrupados por relación de aspecto (`16:9`, `4:3`, `16:10`, `21:9`, `1:1`), resolución personalizada y redimensionado libre.
    * Cuatro modos de interior: **Negro + Reloj de arena**, **Transparente (Tema)**, **Vacío** y **Chroma Key** con selector de color personalizado y atajos rápidos (Verde, Azul, Magenta).
* **Chat MSN Messenger (`overlay/chat.html`):**
    * Chat en vivo unificado para **Twitch** y **Kick** con soporte para emotes de **7TV** y **BTTV**, además de endpoint local `POST /chat/push` para otras plataformas.
    * Comando de chat `!zumbido` / `!nudge`, timbre MSN clásico o sonido local personalizable con volumen y cooldown anti-spam, avatar virtual/personalizado/del canal y modo compacto modular (oculta o muestra cada barra por separado).
* **Expositor de imágenes (`overlay/expositor.html`):**
    * Muestra imágenes en vivo subiendo archivos, arrastrándolos o pegando directo desde el portapapeles (imagen o enlace).
    * Ajuste automático a escala con límites máximos configurables, título flexible (archivo, personalizado, genérico o sin texto), fondo por tema o color plano/chroma y botón rápido para mostrar u ocultar en OBS.

### Apariencia y sistema de Plugins
* **Skins y estilos de Sistema Operativo sincronizados:** Paletas retro (`Clásico Gris`, `Lavanda`, `Rosa Pastel`, `Azul Pizarra`, `Oxidado`, `Holográfico`, `Frutiger Aero`, `Vista Classic`, `Windows 7`, entre otras) combinables con estilos de ventana clásicos (`Win98`, `MSN Gloss`, `WinXP`, `Vista Aero`, `Vista Basic`, `Win7`, `Win10`, `Win11`, `macOS 9`, `macOS X Aqua`, `Win 3.1`).
* **Preferencias visuales globales e individuales:** Control de tamaño de fuente (`75%`–`150%`), transparencia de bordes (`0%`–`100%`) y grosor del marco, aplicables globalmente o de forma independiente por widget.
* **Sistema de plugins (`.zip`, `.rar`, `.7z`):** Arrastra un paquete a la pestaña **Plugins** para añadir nuevos widgets, skins y estilos de ventana, con recarga en caliente y desinstalación segura.
    * Plugin oficial disponible: **[Wolfy FM — PokéPlugin](https://github.com/Ludik-Studios/wolfy-fm-pokeplugin)** (widgets de Equipo Pokémon y Medallas de Gimnasio de Kanto a Paldea + skins y estilos retro).

---

## Requisitos

* **Windows 10 / 11 (x64)**
* **.NET 8 Desktop Runtime (x64)** para Windows
* **OBS Studio** o **Streamlabs Desktop**

---

## Instalación rápida (Release)

1. Descarga `WolfyFM-v2.0.0-win-x64.zip` desde la sección **Releases** y descomprímelo en una carpeta fija de tu PC.
2. Ejecuta `StreamMediaBridge.exe` (corre en segundo plano en `http://localhost:5123` junto al reloj de Windows).
3. Haz **doble clic** en el ícono de la bandeja del sistema (o abre `overlay/index.html` en tu navegador) para abrir **Wolfy Control Panel**.
4. **Uso recomendado con Perfiles (una sola fuente en OBS/Streamlabs):**
    * En la pestaña **Perfiles**, pulsa **+ Perfil nuevo** y luego **Editar perfil**.
    * Haz clic derecho sobre el lienzo vacío para añadir widgets, acomódalos a tu gusto y usa clic derecho sobre cualquier panel para sus opciones avanzadas (o pulsa `Esc` para abrir el Panel de Control integrado).
    * Pulsa **Copiar ruta OBS** y agrega una **Fuente de navegador (Browser Source)** con **Archivo local** usando el tamaño de tu lienzo (por defecto `1920 × 1080`).
5. **Uso individual (opcional):** También puedes cargar cada widget por separado como Fuente de navegador local (`overlay/player.html`, `overlay/counter.html`, `overlay/frame.html`, `overlay/chat.html`).

> **Tip para Chroma Key en el Marco de Juego:** Coloca la fuente de tu perfil por encima de la captura del juego en OBS/Streamlabs, selecciona **Chroma Key** desde el clic derecho del marco y aplica un filtro de **Clave de color (Color Key)** o **Clave cromática (Chroma Key)** con similitud baja (`10`–`80`) sobre tu Fuente de navegador.

---

## Configurar Twitch y Streamlabs (Opcional)

Desde la pestaña **General y Skins** de `overlay/index.html`:

* **Streamlabs:** En tu panel de Streamlabs ve a *Configuración de API* → *Tokens de API*, copia **Su Token API Socket** (empieza con `eyJ...`), pégalo en Wolfy Control Panel y pulsa **Guardar token**.
* **Twitch (Metas de Creador y seguidores reales):**
    1. Crea una aplicación en [dev.twitch.tv/console/apps](https://dev.twitch.tv/console/apps) con URL de redireccionamiento `http://localhost:5123/twitch/callback`.
    2. Pega tu **Client ID** y **Client Secret**, guarda las credenciales y pulsa **Autorizar en Twitch**.

> **Privacidad:** Tus tokens, estado local y perfiles se guardan únicamente en tu equipo (`wolfy_secrets.json`, `wolfy_state.json`, `wolfy_profiles.json`) junto al ejecutable. Nunca se envían a servidores externos fuera de las APIs oficiales que conectes.

---

## Compilar desde el código fuente

Requiere el **.NET 8 SDK**:

```bat
dotnet publish -c Release -r win-x64 --self-contained false -p:PublishSingleFile=true -o App
xcopy /E /I /Y overlay App\overlay
```

Luego inicia `App\StreamMediaBridge.exe`.

---

## Licencia

Distribuido bajo la licencia **MIT**. Consulta el archivo [LICENSE](LICENSE) para más detalles.