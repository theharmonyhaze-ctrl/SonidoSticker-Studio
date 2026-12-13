// SonidoSticker Studio - Puente de mensajes (mundo aislado)
// Transmite señales entre el service worker y la interfaz del estudio en WhatsApp Web.

(() => {
  if (window.__sonidoStickerRelayActive) return;
  window.__sonidoStickerRelayActive = true;

  const CHANNEL = "__sonidoStickerMsg";

  function base64ToUint8Array(b64) {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message && message.sonidoStickerAction === "toggleStudio") {
      window.postMessage({ [CHANNEL]: "toggleStudio" }, window.location.origin);
    }
  });

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const payload = event.data;
    if (!payload || typeof payload !== "object") return;

    if (payload[CHANNEL] === "studioMounted") {
      chrome.runtime.sendMessage({ sonidoStickerAction: "studioReady" }).catch(() => {});
      return;
    }

    if ((payload[CHANNEL] === "extractExternalMedia" || payload[CHANNEL] === "extractTikTokAudio") && payload.reqId) {
      const reqId = payload.reqId;
      const replyType = payload[CHANNEL] === "extractExternalMedia" ? "externalMediaResult" : "tikTokAudioResult";
      chrome.runtime.sendMessage(
        {
          sonidoStickerAction: "extractExternalMedia",
          url: payload.url,
          mode: payload.mode === "video" ? "video" : "audio",
          preferMusicOnly: !!payload.preferMusicOnly,
        },
        (response) => {
          const runtimeErr = chrome.runtime.lastError;
          if (runtimeErr) {
            window.postMessage(
              { [CHANNEL]: replyType, reqId, ok: false, error: runtimeErr.message || "No se pudo comunicar con la extensión." },
              window.location.origin
            );
            return;
          }
          if (!response || !response.ok || !response.base64) {
            window.postMessage(
              { [CHANNEL]: replyType, reqId, ok: false, error: (response && response.error) || "No se pudo descargar el medio." },
              window.location.origin
            );
            return;
          }
          try {
            const bytes = base64ToUint8Array(response.base64);
            const buffer = bytes.buffer;
            window.postMessage(
              {
                [CHANNEL]: replyType,
                reqId,
                ok: true,
                provider: response.provider || "tiktok",
                mediaKind: response.mediaKind || "audio",
                buffer,
                mimeType: response.mimeType,
                filename: response.filename,
                title: response.title,
                author: response.author,
                trackKind: response.trackKind,
              },
              window.location.origin,
              [buffer]
            );
          } catch (err) {
            window.postMessage(
              { [CHANNEL]: replyType, reqId, ok: false, error: "Error procesando los datos descargados: " + err.message },
              window.location.origin
            );
          }
        }
      );
      return;
    }

    if (payload[CHANNEL] === "proRequest" && payload.reqId) {
      const reqId = payload.reqId;
      chrome.runtime.sendMessage(
        {
          sonidoStickerAction: "proRequest",
          op: payload.op,
          licenseKey: payload.licenseKey || "",
        },
        (response) => {
          const runtimeErr = chrome.runtime.lastError;
          if (runtimeErr) {
            window.postMessage(
              { [CHANNEL]: "proResult", reqId, ok: false, error: runtimeErr.message || "Error comunicando con la extensión." },
              window.location.origin
            );
            return;
          }
          window.postMessage(
            {
              [CHANNEL]: "proResult",
              reqId,
              ok: !!(response && response.ok),
              state: response && response.state ? response.state : null,
              error: (response && response.error) || "",
            },
            window.location.origin
          );
        }
      );
    }
  });
})();
