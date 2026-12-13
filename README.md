# SonidoSticker Studio 🔊✨

Extensión de navegador para **Chrome, Brave y Edge** que permite crear, editar y enviar **stickers con audio en WhatsApp Web** de forma rápida y sencilla.

Arrastra stickers directamente desde WhatsApp Web para agregarles sonido, extrae audios desde enlaces de **TikTok**, graba tu propia voz o convierte videos, imágenes y GIFs — y **arrastra el sticker resultante de vuelta a cualquier chat para enviarlo como sticker con audio**.

> **[🌐 Probar App Web en vivo](https://theharmonyhaze-ctrl.github.io/SonidoSticker-Studio/)** · **[⬇️ Descargar Extensión (`SonidoSticker_Studio.zip`)](https://github.com/theharmonyhaze-ctrl/SonidoSticker-Studio/releases/latest/download/SonidoSticker_Studio.zip)** · **[🔒 Privacidad](https://theharmonyhaze-ctrl.github.io/SonidoSticker-Studio/privacidad.html)**

---

## Características principales

- **Panel lateral acoplable (sin bloquear WhatsApp Web)**: se fija a la derecha o izquierda en tamaño compacto o amplio para que puedas usar WhatsApp normalmente al mismo tiempo.
- **Arrastrar y soltar bidireccional con WhatsApp Web**:
  - **WhatsApp → Studio**: arrastra cualquier sticker (fijo o animado) desde un chat o desde la bandeja de stickers hacia el panel para cargarlo al instante.
  - **Studio → WhatsApp**: arrastra tu sticker ya creado desde la vista previa o desde la bandeja de sesión directamente sobre el chat abierto o sobre cualquier conversación de la lista lateral para enviarlo **como sticker real con sonido** (no como imagen adjunta).
- **Importación desde TikTok (video + audio) y MyInstants**:
  - En **`🎬 Video / TikTok`** pega cualquier enlace público de TikTok (`tiktok.com`, `vm.tiktok.com`, `vt.tiktok.com`) para cargar el **video completo junto con su audio** y recortar el fragmento exacto.
  - En los paneles de audio pega enlaces de **TikTok** o **MyInstants** (`myinstants.com`) para extraer cualquier efecto o sonido en 1 clic.
- **Tres modos de creación**:
  1. **🧩 Sticker / Imagen + Audio**: stickers de WhatsApp (fijos o animados automáticamente), fotos, memes o GIFs + archivo de audio, link de **TikTok** o **MyInstants**, o **grabación de voz con micrófono**.
  2. **🎬 Video / TikTok**: recorta cualquier video local (`MP4`, `WebM`, `MOV`, `MKV`) o **video de TikTok** manteniendo video y audio sincronizados.
  3. **🎞️ Video + Otro audio**: combina un video local o de TikTok con otro audio, un botón de **MyInstants** o tu voz.
- **Encuadre y personalización**:
  - Encuadre **Ajustar** (bordes transparentes), **Rellenar** (cuadrado completo) o **Círculo** (sticker redondo).
  - Selector de **emoji**, **nombre del paquete**, **autor**, **normalización de volumen** y matriz inteligente de resolución × FPS optimizada para respetar el límite de **1 MB** de WhatsApp.
- **Plan Gratuito + SonidoSticker PRO**:
  - Incluye **20 stickers con audio gratis** para probar todas las funciones.
  - Con **SonidoSticker PRO** ($1.99 USD/mes o $12.99 USD/año, gestionado de forma segura mediante Gumroad) obtienes stickers ilimitados hasta en 3 navegadores y navegación sin anuncios en la App Web.
- **Procesamiento local y privacidad**:
  - Toda la conversión multimedia (WebP animado/estático, codificación Opus/Ogg, recorte y envío) ocurre **100% en tu navegador**, sin rastreadores ni registro de chats.
  - La extensión **no contiene publicidad**. Solo se consulta red cuando pegas manualmente un enlace de TikTok/MyInstants o al verificar una clave de licencia PRO.

---

## Tutorial paso a paso

### Paso 1: Instalar la extensión

1. Descarga el archivo **[`SonidoSticker_Studio.zip`](https://github.com/theharmonyhaze-ctrl/SonidoSticker-Studio/releases/latest/download/SonidoSticker_Studio.zip)** desde la sección de [Releases](https://github.com/theharmonyhaze-ctrl/SonidoSticker-Studio/releases).
2. Descomprime el `.zip` en una carpeta fija de tu computadora (por ejemplo, en Documentos) para no borrarla accidentalmente.
3. Abre la página de extensiones de tu navegador:
   - **Google Chrome**: escribe `chrome://extensions` en la barra de direcciones.
   - **Brave**: escribe `brave://extensions`.
   - **Microsoft Edge**: escribe `edge://extensions`.
4. Activa el interruptor **Modo de desarrollador** (*Developer mode*) en la esquina superior derecha.
5. Haz clic en **Cargar extensión sin empaquetar** (*Load unpacked*).
6. Selecciona la carpeta **`SonidoSticker_Studio`** (la que contiene el archivo `manifest.json`).
7. Abre o recarga [https://web.whatsapp.com](https://web.whatsapp.com) y fija el ícono de **SonidoSticker Studio** en la barra de extensiones.

---

### Paso 2: Ponerle audio a un sticker de WhatsApp (flujo más rápido)

1. Con WhatsApp Web abierto, haz clic en el ícono de **SonidoSticker Studio** en tu navegador para desplegar el panel lateral.
2. En la pestaña **`🧩 Sticker / Imagen + Audio`**, **arrastra cualquier sticker** desde una conversación o desde la bandeja de stickers de WhatsApp y **suéltalo sobre el panel**.
   - El panel detectará automáticamente si el sticker es **fijo** o **animado**.
3. Elige el sonido en el paso 2 usando cualquiera de estas 3 opciones:
   - **Archivo local**: arrastra o selecciona un `MP3`, `WAV`, `OGG`, `M4A` o incluso un video para extraer su audio.
   - **Enlace de TikTok**: pega el link de un video público de TikTok en el campo de TikTok y pulsa **`🎵 Extraer audio`** (o **Enter**).
   - **Micrófono**: pulsa **`🎙️ Grabar voz`**, graba tu audio y pulsa **Detener**.
4. Recorta el tramo exacto moviendo los tiradores en la **forma de onda** y usa **`▶ Tramo`** para escucharlo.
5. *(Opcional)* Ajusta el encuadre (**Ajustar / Rellenar / Círculo**), activa **Normalizar volumen** si el audio suena bajo, o personaliza el **emoji, paquete y autor**.
6. Pulsa **`Crear sticker con audio`**.
7. **Arrastra la vista previa del sticker de vuelta** sobre el chat abierto o sobre cualquier contacto/grupo de la lista lateral de WhatsApp Web y suéltalo: se enviará al instante **como sticker real con sonido**.
   - También puedes pulsar **`Enviar como sticker`**, abrir el diálogo nativo de **Reenviar** o descargar los archivos `.webp` y `.ogg`.

---

### Paso 3: Crear un sticker con audio desde un video

1. Cambia a la pestaña **`🎬 Video con sonido`** (o **`🎞️ Video + Otro audio`** si quieres cambiarle el audio).
2. Arrastra o selecciona un video (`MP4`, `WebM`, `MOV`, `MKV`).
3. Mueve los tiradores de **Inicio** y **Fin** (o usa los botones `-` / `+` para mover cuadro por cuadro).
4. *(Opcional)* Pulsa **Calcular tabla de resolución/FPS** para elegir manualmente la resolución y fluidez en KB, o pulsa directo **`Crear sticker con audio`** para que elija automáticamente la mejor combinación bajo **1 MB**.
5. Revisa la vista previa con **`▶ Probar juntos`** y arrástralo al chat de WhatsApp o pulsa **`Enviar como sticker`**.

---

## Consejos y solución de problemas

- **Límite de 1 MB de WhatsApp**: tanto el sticker `.webp` como el audio `.ogg` deben pesar menos de 1 MB. Si un video largo excede el límite, acorta unos segundos el recorte o elige una celda con menos FPS/resolución en la tabla.
- **Bandeja de sesión**: cada sticker que creas queda disponible temporalmente en la barra inferior del panel para que puedas arrastrarlo a varios chats seguidos sin volver a generarlo.
- **Actualizar la extensión**: si descargas una versión nueva, reemplaza los archivos de la carpeta, entra a `chrome://extensions`, pulsa **Recargar (`↻`)** y refresca WhatsApp Web.
- **Compatibilidad**: requiere Chrome, Brave o Edge actualizado (con soporte de WebCodecs y OffscreenCanvas). Puedes comprobarlo en cualquier momento desde el desplegable **Diagnóstico técnico** al final del panel.

---

## Apoyar el proyecto 💛

Si **SonidoSticker Studio** te ahorra tiempo o te saca unas risas en tus chats, puedes apoyar el desarrollo con un aporte voluntario por PayPal directamente desde el botón **💛 Apoyar** integrado en la extensión.

---

*Proyecto independiente y no oficial. No está afiliado, patrocinado ni respaldado por WhatsApp, Meta ni TikTok.*
