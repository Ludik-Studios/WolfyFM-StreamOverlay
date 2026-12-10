# Wolfy FM - Stream Media Overlay

Widget de reproducción musical estilo Windows 95/98, Vista, Windows 7 y Frutiger Aero para OBS Studio, conectado directamente a los controles multimedia nativos de Windows (SMTC).

## Características
- Lectura en tiempo real de título, artista, duración, barra de progreso y carátula.
- Botón de prioridad para alternar entre **Spotify** y **YouTube**.
- **9 skins incluidas:** Clásico Gris, Lavanda, Rosa Pastel, Azul Pizarra, Oxidado, Holográfico, Frutiger Aero, Classic (Vista) y Windows 7.
- Modo ventana completa y modo compacto/delgado.
- Ícono en la bandeja del sistema (System Tray) sin ventana de consola.

## Instalación rápida (Sin compilar)
1. Descarga el archivo `.zip` desde la sección **[Releases](../../releases)** de este repositorio.
2. Extrae la carpeta donde prefieras y ejecuta `StreamMediaBridge.exe` (aparecerá un ícono en la bandeja inferior derecha de Windows).
3. En **OBS Studio**, agrega una fuente de **Navegador**, marca **Archivo local** y selecciona `overlay/index.html`.
4. Configura el ancho en `468` y el alto en `206`.

## Personalización
- **Nombre e ícono de ventana:** Edita `CONFIG.windowTitle` y `CONFIG.customIconFile` al inicio de `overlay/app.js`.
- **Nuevas skins:** Añade una paleta en `overlay/skins.css` y regístrala en `overlay/skins.js`.
- **Compilar desde código:** Requiere .NET 8 SDK (`dotnet publish -c Release -r win-x64 --self-contained false -p:PublishSingleFile=true`).