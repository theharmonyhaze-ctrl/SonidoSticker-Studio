// SonidoSticker Studio - Conector local con WhatsApp Web
// Gestiona el envío de stickers con audio, la extracción local de stickers arrastrados desde WhatsApp
// y la resolución de chats destino al soltar stickers de vuelta en WhatsApp Web.

(() => {
  const root = (typeof window !== "undefined" ? window : globalThis);
  const App = (root.__SonidoStickerApp__ = root.__SonidoStickerApp__ || {});

  const SOUND_STICKER_FLAGS = [
    "sound_stickers_consumption_enabled",
    "sound_stickers_creation_enabled",
    "sound_stickers_audio_playing_enabled",
  ];

  const REQUIRED_MODULES = [
    "WAWebChatCollection",
    "WAWebMsgCollection",
    "WAWebMediaPrep",
    "WAWebMediaOpaqueData",
    "WAWebUploadManagerMainThread",
    "WAWebUploadManager",
    "WAWebCreateMediaUploadMetrics",
    "WAWebMmsMediaTypes",
    "WAWebMediaGetUploadOriginForChat",
    "WAWebSoundStickerGating",
    "WAWebSoundStickerUtils",
    "WAWebABProps",
    "WAWebModalManager",
    "WAWebForwardMessageFlowLoadable",
    "WAWebStateUtils",
    "WAWebUserPrefsMeUser",
    "WAWebFindChatAction",
    "WAWebSendMsgResultAction",
    "WAWebAck",
    "react",
  ];

  let flagsEnabled = false;
  const noopMetricsProxy = new Proxy({}, { get: () => () => undefined });

  function hasModuleLoader() {
    return typeof window.require === "function" && typeof window.__d === "function";
  }

  function getModule(moduleName) {
    if (typeof window.importNamespace === "function") {
      try {
        const mod = window.importNamespace(moduleName);
        if (mod) return mod;
      } catch (_e) { /* continuar con require */ }
    }
    return window.require(moduleName);
  }

  function getDefaultExport(moduleName) {
    const mod = getModule(moduleName);
    return mod && mod.default !== undefined ? mod.default : mod;
  }

  async function ensureLazyModule(moduleName, timeoutMs = 15000) {
    try {
      return getModule(moduleName);
    } catch (_e) { /* módulo diferido */ }
    if (typeof window.requireLazy !== "function") {
      throw new Error(`El módulo interno ${moduleName} no está disponible en esta versión de WhatsApp Web.`);
    }
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Tiempo agotado cargando el módulo ${moduleName}.`)), timeoutMs);
      window.requireLazy([moduleName], () => {
        clearTimeout(timer);
        resolve();
      });
    });
    return getModule(moduleName);
  }

  function isReady() {
    try {
      if (!hasModuleLoader()) return false;
      const cc = getModule("WAWebChatCollection");
      return !!(cc && cc.ChatCollection);
    } catch (_e) {
      return false;
    }
  }

  function enableSoundStickerFlags() {
    if (flagsEnabled) return true;

    try {
      const ab = getModule("WAWebABProps");
      const original = ab.getABPropConfigValue;
      if (typeof original === "function" && !original.__ssPatched) {
        const wrapped = function (propName) {
          if (SOUND_STICKER_FLAGS.includes(propName)) return true;
          return original.apply(this, arguments);
        };
        wrapped.__ssPatched = true;
        ab.getABPropConfigValue = wrapped;
      }
    } catch (_e) { /* intentar gating directo */ }

    try {
      const gating = getModule("WAWebSoundStickerGating");
      const checkActive = () => {
        try {
          return gating.isSoundStickerCreationEnabled() === true && gating.isSoundStickerConsumptionEnabled() === true;
        } catch (_e) {
          return false;
        }
      };
      if (gating && !checkActive()) {
        gating.isSoundStickerConsumptionEnabled = () => true;
        gating.isSoundStickerCreationEnabled = () => true;
        gating.isSoundStickerPlaybackEnabled = () => true;
      }
      flagsEnabled = !!(gating && checkActive());
    } catch (_e) {
      flagsEnabled = false;
    }

    return flagsEnabled;
  }

  function formatChatName(chat) {
    if (!chat) return "";
    try {
      return chat.formattedTitle
        || chat.name
        || (chat.contact && (chat.contact.name || chat.contact.pushname || chat.contact.formattedName))
        || (chat.id && chat.id.user)
        || "este chat";
    } catch (_e) {
      return "este chat";
    }
  }

  function getActiveChat() {
    try {
      const cc = getModule("WAWebChatCollection").ChatCollection;
      return cc.getActive() || null;
    } catch (_e) {
      return null;
    }
  }

  function getActiveChatInfo() {
    const chat = getActiveChat();
    if (!chat) return null;
    return { chat, title: formatChatName(chat) };
  }

  async function resolveSelfChat() {
    const mePrefs = getModule("WAWebUserPrefsMeUser");
    const cc = getModule("WAWebChatCollection").ChatCollection;
    const candidateGetters = ["getMaybeMePnUser", "getMeUserOrThrow", "getMaybeMeLidUser"];
    let fallbackWid = null;

    for (const fnName of candidateGetters) {
      try {
        const wid = typeof mePrefs[fnName] === "function" ? mePrefs[fnName]() : null;
        if (!wid) continue;
        fallbackWid = fallbackWid || wid;
        const found = cc.get(wid) || cc.get(String(wid._serialized || wid));
        if (found) return found;
      } catch (_e) { /* probar siguiente */ }
    }

    if (!fallbackWid) {
      throw new Error("No se pudo localizar tu chat personal (Tú). Abre un chat manualmente e intenta enviarlo ahí.");
    }
    const created = await getModule("WAWebFindChatAction").findOrCreateLatestChat(fallbackWid, "forwardSelectedModals");
    return created && (created.chat || created);
  }

  // ------------------------------------------------------------------ resolución de chat al soltar en la barra lateral
  function extractChatFromCandidate(obj, cc) {
    if (!obj || typeof obj !== "object") return null;
    if (obj.id && (obj.isUser !== undefined || obj.isGroup !== undefined || obj.msgs !== undefined || obj.formattedTitle !== undefined)) {
      return cc.get(obj.id) || obj;
    }
    if (obj._serialized && typeof obj._serialized === "string") {
      return cc.get(obj) || cc.get(obj._serialized) || null;
    }
    if (typeof obj.id === "string" && obj.id.includes("@")) {
      return cc.get(obj.id) || null;
    }
    if (obj.id && obj.id._serialized) {
      return cc.get(obj.id) || cc.get(obj.id._serialized) || null;
    }
    return null;
  }

  function findChatViaReactFiber(node, cc) {
    if (!node) return null;
    const keys = Object.keys(node);
    const fiberKey = keys.find((k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"));
    const propsKey = keys.find((k) => k.startsWith("__reactProps$"));
    const propFields = ["chat", "item", "data", "conversation", "model", "jid", "wid", "id"];

    const checkProps = (props) => {
      if (!props || typeof props !== "object") return null;
      for (const f of propFields) {
        const found = extractChatFromCandidate(props[f], cc);
        if (found) return found;
      }
      return null;
    };

    if (propsKey) {
      const direct = checkProps(node[propsKey]);
      if (direct) return direct;
    }

    let fiber = fiberKey ? node[fiberKey] : null;
    let steps = 0;
    while (fiber && steps < 28) {
      const found = checkProps(fiber.memoizedProps) || checkProps(fiber.pendingProps);
      if (found) return found;
      fiber = fiber.return;
      steps++;
    }
    return null;
  }

  function getRowTitle(row) {
    if (!row) return "";
    const titleSpan = row.querySelector('span[dir="auto"][title], span[title]');
    if (titleSpan) {
      const t = (titleSpan.getAttribute("title") || titleSpan.textContent || "").trim();
      if (t) return t;
    }
    return "";
  }

  function resolveSidebarDropTarget(element) {
    if (!element || !element.closest) return null;
    const paneSide = element.closest("#pane-side");
    if (!paneSide) return null;
    const row = element.closest('[role="listitem"]')
      || element.closest('[role="row"]')
      || element.closest('[role="gridcell"]')
      || element.closest("div[tabindex]");
    if (!row || !paneSide.contains(row)) return null;

    const rowTitle = getRowTitle(row);
    let chat = null;

    if (isReady()) {
      try {
        const cc = getModule("WAWebChatCollection").ChatCollection;
        chat = findChatViaReactFiber(row, cc)
          || findChatViaReactFiber(element, cc)
          || (row.firstElementChild ? findChatViaReactFiber(row.firstElementChild, cc) : null);

        if (!chat && rowTitle && typeof cc.getModelsArray === "function") {
          const matches = cc.getModelsArray().filter((c) => formatChatName(c) === rowTitle);
          if (matches.length === 1) chat = matches[0];
        }
      } catch (_e) { /* usaremos respaldo de clic al soltar */ }
    }

    return {
      kind: "sidebar",
      row,
      chat,
      title: chat ? formatChatName(chat) : (rowTitle || "esta conversación"),
    };
  }

  async function activateSidebarRowFallback(row) {
    if (!row) return null;
    const prev = getActiveChat();
    const prevId = prev && prev.id ? String(prev.id._serialized || prev.id) : null;
    const clickable = row.querySelector('[role="gridcell"], [tabindex="-1"], [tabindex="0"]') || row;
    clickable.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    clickable.click();
    clickable.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));

    const deadline = Date.now() + 900;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 80));
      const cur = getActiveChat();
      const curId = cur && cur.id ? String(cur.id._serialized || cur.id) : null;
      if (cur && curId !== prevId) return cur;
    }
    return getActiveChat();
  }

  // ------------------------------------------------------------------ detección y extracción de stickers arrastrados DESDE WhatsApp
  function getMsgByDataId(dataId) {
    if (!dataId || !isReady()) return null;
    try {
      const mc = getModule("WAWebMsgCollection").MsgCollection;
      return mc.get(dataId) || null;
    } catch (_e) {
      return null;
    }
  }

  function findStickerVisualInNode(startEl) {
    if (!startEl || startEl.nodeType !== 1) return null;
    const msgEl = startEl.closest ? startEl.closest("[data-id]") : null;
    const msgId = msgEl ? msgEl.getAttribute("data-id") : null;
    const msg = msgId ? getMsgByDataId(msgId) : null;

    if (msg && (msg.type === "sticker" || msg.mimetype === "image/webp")) {
      const img = startEl.tagName === "IMG" ? startEl : (msgEl.querySelector("img") || null);
      const canvas = startEl.tagName === "CANVAS" ? startEl : (msgEl.querySelector("canvas") || null);
      const visual = img || canvas;
      const onVisual = !visual
        || startEl === visual
        || startEl.contains(visual)
        || (visual.parentElement && visual.parentElement.contains(startEl));
      if (!onVisual) return null;
      return {
        isSticker: true,
        source: "chat",
        msgId,
        msg,
        img,
        canvas,
        blobUrl: img ? (img.currentSrc || img.src || "") : "",
        dragHosts: [startEl, img, canvas].filter(Boolean),
      };
    }

    // Stickers en la bandeja/selector de stickers de WhatsApp (o imágenes WebP/blob sin mensaje)
    let img = startEl.tagName === "IMG" ? startEl : null;
    let canvas = startEl.tagName === "CANVAS" ? startEl : null;
    const btnWrap = startEl.closest ? startEl.closest('button, [role="button"], [role="gridcell"]') : null;
    if (!img && !canvas && startEl.querySelector) {
      const scope = btnWrap || startEl;
      img = scope.querySelector("img");
      canvas = scope.querySelector("canvas");
    }

    if (img) {
      const src = img.currentSrc || img.src || "";
      const isLocal = src.startsWith("blob:") || src.startsWith("data:image/");
      const rect = img.getBoundingClientRect();
      const inSidebarAvatar = !!(img.closest && img.closest("#pane-side"));
      const plausibleSize = rect.width >= 36 && rect.height >= 36 && rect.width <= 340 && rect.height <= 340;
      if (isLocal && !inSidebarAvatar && plausibleSize) {
        return {
          isSticker: true,
          source: "picker",
          msgId: null,
          msg: null,
          img,
          canvas: null,
          blobUrl: src,
          dragHosts: [startEl, img, btnWrap].filter(Boolean),
        };
      }
    }

    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      const inSidebar = !!(canvas.closest && canvas.closest("#pane-side"));
      if (!inSidebar && rect.width >= 48 && rect.height >= 48 && rect.width <= 320 && rect.height <= 320) {
        return {
          isSticker: true,
          source: "canvas",
          msgId,
          msg,
          img: null,
          canvas,
          blobUrl: "",
          dragHosts: [startEl, canvas, btnWrap].filter(Boolean),
        };
      }
    }

    return null;
  }

  function decodeDataImageUrlToBlob(dataUrl) {
    const commaIdx = dataUrl.indexOf(",");
    if (commaIdx === -1) return null;
    const header = dataUrl.slice(0, commaIdx);
    const body = dataUrl.slice(commaIdx + 1);
    const mimeMatch = /^data:(image\/[a-z0-9.+-]+)/i.exec(header);
    const mime = mimeMatch ? mimeMatch[1] : "image/webp";
    if (header.includes(";base64")) {
      const bin = atob(body);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type: mime });
    }
    return new Blob([decodeURIComponent(body)], { type: mime });
  }

  // Lee únicamente URLs locales en memoria (blob: o data:image/) sin realizar tráfico de red externo.
  async function readLocalImageUrl(url) {
    if (!url || typeof url !== "string") return null;
    if (/^data:image\//i.test(url)) {
      return decodeDataImageUrlToBlob(url);
    }
    if (!/^blob:https:\/\/web\.whatsapp\.com\//i.test(url) && !/^blob:/i.test(url)) {
      return null;
    }
    const resp = await window.fetch(url);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    return blob && blob.size > 0 ? blob : null;
  }

  async function extractBlobFromWhatsAppMsg(msg) {
    if (!msg) return null;
    const tryOpaque = async (opaque) => {
      if (!opaque) return null;
      if (opaque instanceof Blob && opaque.size > 0) return opaque;
      if (typeof opaque.forceToBlob === "function") {
        try {
          const b = await opaque.forceToBlob();
          if (b instanceof Blob && b.size > 0) return b;
        } catch (_e) {}
      }
      if (opaque._blob instanceof Blob && opaque._blob.size > 0) return opaque._blob;
      return null;
    };

    const existing = await tryOpaque(msg.mediaData && msg.mediaData.mediaBlob)
      || await tryOpaque(msg.mediaObject && msg.mediaObject.contentInfo && msg.mediaObject.contentInfo.blob);
    if (existing) return existing;

    if (typeof msg.downloadMedia === "function") {
      try {
        await msg.downloadMedia({ downloadEvenIfExpensive: true, rmrReason: 1 });
        const after = await tryOpaque(msg.mediaData && msg.mediaData.mediaBlob);
        if (after) return after;
      } catch (_e) {}
    }
    return null;
  }

  async function snapshotDrawableToWebpBlob(drawable) {
    if (!drawable) return null;
    const w = drawable.naturalWidth || drawable.width || 0;
    const h = drawable.naturalHeight || drawable.height || 0;
    if (!w || !h) return null;
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(drawable, 0, 0, w, h);
    const blob = await canvas.convertToBlob({ type: "image/webp", quality: 0.95 });
    return blob && blob.size > 0 ? blob : null;
  }

  function parseImageUrlFromDataTransfer(dt) {
    if (!dt) return "";
    try {
      const uriList = (dt.getData("text/uri-list") || "").trim();
      if (uriList) {
        const firstLine = uriList.split(/\r?\n/).find((l) => l && !l.startsWith("#")) || "";
        if (/^(blob:|data:image\/)/i.test(firstLine)) return firstLine.trim();
      }
      const html = dt.getData("text/html") || "";
      const match = /src=["']((?:blob:|data:image\/)[^"']+)["']/i.exec(html);
      if (match) return match[1];
    } catch (_e) {}
    return "";
  }

  async function extractDraggedStickerFile(dragInfo, dataTransfer) {
    // 1. Si proviene de un mensaje de chat de WhatsApp, priorizar el Blob original (conserva animación WebP completa).
    if (dragInfo && dragInfo.msg) {
      const origBlob = await extractBlobFromWhatsAppMsg(dragInfo.msg);
      if (origBlob) {
        const ext = (origBlob.type || "").includes("png") ? "png" : (origBlob.type || "").includes("gif") ? "gif" : "webp";
        return new File([origBlob], `sticker-whatsapp.${ext}`, { type: origBlob.type || "image/webp" });
      }
    }

    // 2. Intentar leer la URL local blob: o data:image/ del sticker arrastrado (chat o bandeja de stickers).
    const localUrl = (dragInfo && dragInfo.blobUrl) || parseImageUrlFromDataTransfer(dataTransfer);
    if (localUrl) {
      try {
        const blob = await readLocalImageUrl(localUrl);
        if (blob) {
          const ext = (blob.type || "").includes("png") ? "png" : (blob.type || "").includes("gif") ? "gif" : "webp";
          return new File([blob], `sticker-whatsapp.${ext}`, { type: blob.type || "image/webp" });
        }
      } catch (_e) { /* continuar con captura de píxeles */ }
    }

    // 3. Respaldo: capturar píxeles del <img> o <canvas> ya decodificado en memoria.
    if (dragInfo && (dragInfo.img || dragInfo.canvas)) {
      const snap = await snapshotDrawableToWebpBlob(dragInfo.img || dragInfo.canvas);
      if (snap) return new File([snap], "sticker-whatsapp.webp", { type: "image/webp" });
    }

    return null;
  }

  // ------------------------------------------------------------------ subida y envío del sticker con audio
  function valueToBase64(val) {
    if (val == null || typeof val === "string") return val;
    const view = val instanceof ArrayBuffer ? new Uint8Array(val) : new Uint8Array(val.buffer || val);
    return App.codecs.bytesToBase64(view);
  }

  async function uploadStickerAudio(oggBlob, durationSeconds, chat) {
    const mediaTypes = getModule("WAWebMmsMediaTypes").MEDIA_TYPES;
    let uploadOrigin = 1;
    try {
      uploadOrigin = getDefaultExport("WAWebMediaGetUploadOriginForChat")(chat);
    } catch (_e) { /* usar origen por defecto */ }

    const uploadParams = {
      blob: oggBlob,
      type: mediaTypes.AUDIO,
      signal: new AbortController().signal,
      uploadQpl: noopMetricsProxy,
      uploadOrigin,
      fileOrigin: undefined,
      userUploadAttemptCount: 0,
      forwardedFromWeb: false,
      isViewOnce: false,
      isHdPhoto: false,
    };

    let uploadRes;
    try {
      const metrics = getDefaultExport("WAWebCreateMediaUploadMetrics")(uploadParams);
      uploadRes = await getDefaultExport("WAWebUploadManagerMainThread").encryptAndUpload(uploadParams, metrics);
    } catch (_e) {
      uploadRes = await getDefaultExport("WAWebUploadManager").encryptAndUpload(uploadParams);
    }

    const rawAudioBytes = new Uint8Array(await oggBlob.arrayBuffer());
    const filehash = await App.codecs.sha256Base64(rawAudioBytes);

    const stickerAudio = {
      deprecatedMms3Url: uploadRes.url || undefined,
      directPath: uploadRes.directPath,
      mediaKey: valueToBase64(uploadRes.mediaKey),
      mediaKeyTimestamp: uploadRes.mediaKeyTimestamp,
      filehash,
      encFilehash: valueToBase64(uploadRes.encFilehash),
      size: rawAudioBytes.length,
      mimetype: "audio/ogg; codecs=opus",
      duration: durationSeconds,
    };

    let valid = true;
    try {
      valid = getModule("WAWebSoundStickerUtils").isCompleteStickerAudio(stickerAudio);
    } catch (_e) {}

    if (valid !== true) {
      throw new Error("WhatsApp Web rechazó la estructura del audio subido.");
    }
    return stickerAudio;
  }

  async function dispatchStickerMessage(chat, webpBlob, info, stickerAudio) {
    const OpaqueData = getDefaultExport("WAWebMediaOpaqueData");
    const MediaPrep = getDefaultExport("WAWebMediaPrep");

    const mediaBlob = await OpaqueData.createFromData(webpBlob, "image/webp");
    const payload = {
      type: "sticker",
      mediaBlob,
      mimetype: "image/webp",
      size: webpBlob.size,
      fullWidth: info.dimension || 512,
      fullHeight: info.dimension || 512,
      isAnimated: !!info.isAnimated,
      emojis: App.codecs.normalizeEmojis(info.emojis),
    };

    const prep = new MediaPrep("sticker", Promise.resolve(payload));
    const response = await prep.sendToChat({
      chat,
      options: stickerAudio ? { stickerAudio } : {},
    });

    const okCode = getModule("WAWebSendMsgResultAction").SendMsgResult.OK;
    if (!response || response.messageSendResult !== okCode) {
      throw new Error("WhatsApp Web no pudo enviar el sticker (" + (response ? response.messageSendResult : "sin respuesta") + ").");
    }
    return response.msg;
  }

  async function awaitServerAck(msg, timeoutMs = 30000) {
    const ACK = getModule("WAWebAck").ACK;
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const state = msg.ack;
      if (state >= ACK.SENT) return state;
      if (state < 0) throw new Error("El mensaje falló al entregarse al servidor (estado " + state + ").");
      await new Promise((r) => setTimeout(r, 300));
    }
    throw new Error("Tiempo agotado esperando confirmación del servidor de WhatsApp.");
  }

  async function launchForwardDialog(msg) {
    const React = getModule("react");
    const ModalManagerMod = getModule("WAWebModalManager");
    const ForwardFlow = await ensureLazyModule("WAWebForwardMessageFlowLoadable");
    const StateUtils = getModule("WAWebStateUtils");

    let model = msg;
    try {
      const msgCol = getModule("WAWebMsgCollection").MsgCollection;
      model = msgCol.get(msg.id) || msg;
    } catch (_e) {}

    const closeModal = ModalManagerMod.closeModalManager || (() => ModalManagerMod.ModalManager.close());
    ModalManagerMod.ModalManager.open(
      React.createElement(ForwardFlow.ForwardMessageFlowLoadable, {
        msgs: [StateUtils.unproxy(model)],
        onClose: closeModal,
        onForward: () => {},
      }),
      { transition: "modal-flow" }
    );
  }

  async function sendAudioSticker({ webpBlob, oggBlob, info }, { targetChat = null, destination = "abierto", openForward = false, onProgress } = {}) {
    if (!isReady()) {
      throw new Error("WhatsApp Web aún no ha terminado de cargar. Inicia sesión o espera unos segundos.");
    }
    const progress = onProgress || (() => {});
    enableSoundStickerFlags();

    progress("Buscando chat de destino…");
    const chat = targetChat || (destination === "propio" ? await resolveSelfChat() : getActiveChat());
    if (!chat) {
      throw new Error(destination === "propio"
        ? "No se pudo abrir tu chat personal (Tú)."
        : "Primero abre una conversación en WhatsApp Web.");
    }
    if (chat.isReadOnly || chat.canSend === false) {
      throw new Error("No tienes permisos para enviar mensajes en este chat.");
    }

    progress("Subiendo audio cifrado a WhatsApp…");
    const stickerAudio = await uploadStickerAudio(oggBlob, info.audioSeconds, chat);

    progress("Enviando sticker con audio…");
    const sentMsg = await dispatchStickerMessage(chat, webpBlob, info, stickerAudio);

    if (openForward) {
      progress("Esperando confirmación del servidor…");
      await awaitServerAck(sentMsg);
      progress("Abriendo diálogo de Reenviar…");
      await launchForwardDialog(sentMsg);
    }

    return { msg: sentMsg, chatTitle: formatChatName(chat) };
  }

  async function runDiagnostics() {
    const browserCaps = await App.engine.checkBrowserCapabilities();
    const modules = {};
    let okCount = 0;
    for (const modName of REQUIRED_MODULES) {
      try {
        const mod = getModule(modName);
        if (mod) {
          modules[modName] = "ok";
          okCount++;
        } else {
          modules[modName] = "vacío";
        }
      } catch (_e) {
        modules[modName] = "no disponible";
      }
    }
    let waVersion = null;
    try {
      waVersion = (window.Debug && window.Debug.VERSION) || null;
    } catch (_e) {}

    return {
      whatsappVersion: waVersion,
      whatsappReady: isReady(),
      modulesOk: okCount,
      modulesTotal: REQUIRED_MODULES.length,
      modules,
      browserCaps,
    };
  }

  App.whatsapp = {
    isReady,
    enableSoundStickerFlags,
    getActiveChatInfo,
    resolveSidebarDropTarget,
    activateSidebarRowFallback,
    findStickerVisualInNode,
    extractDraggedStickerFile,
    sendAudioSticker,
    runDiagnostics,
  };
})();
