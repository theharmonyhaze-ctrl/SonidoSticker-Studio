// SonidoSticker Studio - Punto de entrada en WhatsApp Web
// Monta la interfaz del estudio sin realizar sondeos automáticos ni guardar historiales.

(() => {
  const root = (typeof window !== "undefined" ? window : globalThis);
  const App = root.__SonidoStickerApp__;
  if (!App || App._booted) return;
  App._booted = true;

  function start() {
    try {
      if (typeof App.mountStudio === "function") {
        App.mountStudio();
      }
    } catch (err) {
      console.debug("[SonidoSticker] Error al montar la interfaz:", err);
    }
  }

  if (document.body) {
    start();
  } else {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  }
})();
