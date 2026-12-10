# Wolfy FM & Wolfy Stats — Retro Stream Overlays

Conjunto de overlays retro estilo Windows 98 para OBS Studio y Streamlabs Desktop, respaldados por un puente local ligero en C# (.NET 8) que corre en la bandeja del sistema de Windows.

## Características principales

- **Wolfy Control Panel (`panel.html`):** panel centralizado estilo Windows 98 (accesible con doble clic en el ícono de la bandeja) para gestionar skins, prioridad de audio, metas del contador y credenciales de Twitch/Streamlabs.
- **Marquesina personalizable:** configuración independiente para título, artista y barra del contador con modos (`Auto`, `Siempre`, `Apagado`) y dirección (`Izquierda`, `Derecha`, `Loop` ida y vuelta).

### Reproductor de música (`Wolfy FM` — `overlay/index.html`)
* **Lectura en tiempo real por Windows SMTC:** Compatible con Spotify y YouTube/navegador, con prioridad intercambiable desde la bandeja del sistema.
* **Metadatos y carátulas limpias:** Detecta múltiples colaboradores en Spotify (ventana + Deezer/iTunes) y recorta automáticamente el marco negro inferior de las carátulas de Spotify.
* **Controles integrados:** Reproducir/pausar, siguiente, anterior, barra de progreso interactiva y modo compacto.

### Contador en vivo (`Wolfy Stats` — `overlay/counter.html`)
* **Sincronización oficial con Twitch:** Lee directamente tus metas activas (*Creator Goals*), el total exacto de seguidores y el último seguidor mediante OAuth con renovación automática de token.
* **Alertas en vivo con Streamlabs:** Conexión por WebSocket (Socket API) para sumar seguidores y suscriptores al instante y actualizar la marquesina inferior.
* **Control manual y personalización:** Botones rápidos `+` / `-`, panel de edición de metas, auto-avance local de metas opcional y texto personalizado con soporte para `{nombre}`.
- **Modo compacto mejorado:** al minimizar **Wolfy Stats**, la barra inferior del último follower/sub permanece visible.

### Apariencia y utilidades
* **9 skins retro sincronizadas:** Cambiar la skin en *Wolfy FM* o *Wolfy Stats* actualiza ambas ventanas al mismo tiempo (`Clásico Gris`, `Lavanda`, `Rosa Pastel`, `Azul Pizarra`, `Oxidado`, `Holográfico`, `Frutiger Aero`, `Classic` y `Windows 7`).
* **Bandeja del sistema (*System Tray*):** Corre en segundo plano sin ventana de consola. Doble clic abre el reproductor; clic derecho permite cambiar prioridad, abrir ambos overlays y sincronizar Twitch al instante.

---

## Instalación rápida (Release)

1. Descarga el archivo `WolfyFM-StreamOverlay-v1.1.0.zip` desde la sección **Releases** y descomprímelo en una carpeta fija.
2. Asegúrate de tener instalado el **.NET 8 Desktop Runtime (x64)** para Windows.

### Uso / Configuración Panel de Control (`Wolfy Control Panel`)
1. Ejecuta `StreamMediaBridge.exe`.
2. Haz **doble clic** en el ícono retro junto al reloj de Windows para abrir `panel.html` en tu navegador.
3. Desde ahí puedes:
    - Cambiar entre las **9 skins retro** (sincronizadas al instante en reproductor, contador y panel).
    - Alternar la fuente prioritaria entre **Spotify** y **YouTube / Navegador**.
    - Ajustar el modo y dirección de la **marquesina** de forma independiente para título, artista y contador.
    - Modificar seguidores, suscriptores, metas y configurar tus credenciales de **Twitch** y **Streamlabs**.
4. En **OBS Studio** o **Streamlabs Desktop**, agrega dos fuentes de navegador (*Browser Source*) marcando **Archivo local**:
    * **Reproductor:** `overlay/index.html`
    * **Contador:** `overlay/counter.html`

---

## Configurar Streamlabs y Twitch (Opcional)

Abre `overlay/counter.html` en tu navegador (clic derecho en el ícono de la bandeja → **Abrir contador en navegador**) y haz clic en **Editar**:

* **Streamlabs:** Ve a tu panel de Streamlabs → *Configuración de API* → *Tokens de API*, copia **Su Token API Socket**, pégalo en el campo *Streamlabs Token* y pulsa **Guardar**.
* **Twitch (Metas de Creador y seguidores reales):**
    1. Crea una app en [dev.twitch.tv/console/apps](https://dev.twitch.tv/console/apps) con URL de redireccionamiento `http://localhost:5123/twitch/callback`.
    2. Pega tu **Client ID** y **Client Secret** en la sección *Twitch Metas* y pulsa **Conectar** para autorizar en tu navegador.

> **Privacidad:** Tus tokens y credenciales se guardan únicamente de forma local en `wolfy_secrets.json` (y tu estado en `wolfy_state.json`) junto al ejecutable. Nunca se envían a servidores externos de terceros.

---

## Compilar desde el código fuente

```bat
dotnet publish -c Release -r win-x64 --self-contained false -p:PublishSingleFile=true -o App
xcopy /E /I /Y overlay App\overlay