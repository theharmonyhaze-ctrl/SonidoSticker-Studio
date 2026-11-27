// SonidoSticker Studio - Service Worker (Manifest V3)
// 1) Gestiona el botón de la barra para abrir/alternar el estudio en WhatsApp Web.
// 2) Extrae audio de enlaces públicos de TikTok únicamente cuando el usuario lo solicita de forma explícita.

const WHATSAPP_ORIGIN = "https://web.whatsapp.com/";
const pendingOpenTabs = new Set();

const MAX_DOWNLOAD_BYTES = 38 * 1024 * 1024; // 38 MB máximo de seguridad
const FETCH_TIMEOUT_MS = 25000;

const ALLOWED_TIKTOK_INPUT_HOSTS = new Set([
  "tiktok.com",
  "www.tiktok.com",
  "m.tiktok.com",
  "vm.tiktok.com",
  "vt.tiktok.com",
  "t.tiktok.com",
]);

const ALLOWED_CDN_SUFFIXES = [
  "tikwm.com",
  "tiktokcdn.com",
  "tiktokcdn-us.com",
  "tiktokcdn-eu.com",
  "tiktokcdn-in.com",
  "muscdn.com",
  "tiktokv.com",
  "byteoversea.com",
];

function extractTikTokUrl(rawInput) {
  const text = String(rawInput || "").trim();
  if (!text) return null;
  // Permite pegar texto completo de "Compartir" de TikTok y extraer solo la URL.
  const match = text.match(/https?:\/\/[^\s"'<>]+/i) || text.match(/(?:www\.|m\.|vm\.|vt\.)?tiktok\.com\/[^\s"'<>]+/i);
  if (!match) return null;
  let candidate = match[0].replace(/[),.;!?]+$/, "");
  if (!/^https?:\/\//i.test(candidate)) candidate = "https://" + candidate;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_TIKTOK_INPUT_HOSTS.has(host)) return null;
    parsed.protocol = "https:";
    return parsed.toString();
  } catch (_e) {
    return null;
  }
}

function isAllowedMediaUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_CDN_SUFFIXES.some((sfx) => host === sfx || host.endsWith("." + sfx));
  } catch (_e) {
    return false;
  }
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function fetchWithTimeout(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal, credentials: "omit" });
  } finally {
    clearTimeout(timer);
  }
}

async function downloadMediaBytes(mediaUrl) {
  if (!isAllowedMediaUrl(mediaUrl)) {
    throw new Error("El origen del archivo de audio no pertenece a un CDN permitido de TikTok.");
  }
  const resp = await fetchWithTimeout(mediaUrl, { method: "GET" });
  if (!resp.ok) {
    throw new Error(`No se pudo descargar el audio (HTTP ${resp.status}).`);
  }
  const contentLength = Number(resp.headers.get("content-length") || 0);
  if (contentLength > MAX_DOWNLOAD_BYTES) {
    throw new Error("El archivo de TikTok supera el límite de 38 MB.");
  }
  const buf = await resp.arrayBuffer();
  if (!buf || buf.byteLength === 0) {
    throw new Error("El audio descargado está vacío.");
  }
  if (buf.byteLength > MAX_DOWNLOAD_BYTES) {
    throw new Error("El archivo de TikTok supera el límite de 38 MB.");
  }
  const contentType = (resp.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  return { bytes: new Uint8Array(buf), contentType };
}

function sanitizeFileSlug(text) {
  const clean = String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 42);
  return clean || "tiktok-audio";
}

function normalizeMediaUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith("/")) return "https://www.tikwm.com" + trimmed;
  return trimmed;
}

async function queryTikWmApi(cleanUrl) {
  const apiEndpoint = "https://www.tikwm.com/api/?url=" + encodeURIComponent(cleanUrl);
  for (let attempt = 0; attempt < 2; attempt++) {
    const apiResp = await fetchWithTimeout(apiEndpoint, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    if (!apiResp.ok) {
      throw new Error(`No se pudo consultar el enlace de TikTok (HTTP ${apiResp.status}).`);
    }
    const payload = await apiResp.json();
    if (payload && payload.code === 0 && payload.data) return payload.data;
    const msg = String((payload && payload.msg) || "");
    if (attempt === 0 && /limit|second|too many/i.test(msg)) {
      await new Promise((r) => setTimeout(r, 1200));
      continue;
    }
    throw new Error(
      msg
        ? `TikTok no devolvió el video: ${msg}`
        : "No se pudo obtener el audio. Verifica que el TikTok sea público."
    );
  }
  throw new Error("No se pudo obtener el audio de TikTok.");
}

async function resolveAndDownloadTikTokAudio(rawUrl, preferMusicOnly = false) {
  const cleanUrl = extractTikTokUrl(rawUrl);
  if (!cleanUrl) {
    throw new Error("Pega un enlace válido de TikTok (tiktok.com, vm.tiktok.com o vt.tiktok.com).");
  }

  const data = await queryTikWmApi(cleanUrl);
  const musicInfo = data.music_info || {};
  const musicUrl = normalizeMediaUrl(data.music || musicInfo.play || "");
  const videoUrl = normalizeMediaUrl(data.play || data.wmplay || "");
  const isOriginalSound = musicInfo.original === true;

  // Orden inteligente:
  // - Si el usuario pidió "solo música", o si el sonido es original (MP3 ligero y completo), o no hay video (carrusel de fotos): prioriza musicUrl.
  // - Si el video usa una canción añadida (original === false), prioriza videoUrl para conservar también la voz del creador.
  const candidates = [];
  if (preferMusicOnly || isOriginalSound || !videoUrl) {
    if (musicUrl) candidates.push({ url: musicUrl, kind: "music" });
    if (videoUrl) candidates.push({ url: videoUrl, kind: "video" });
  } else {
    if (videoUrl) candidates.push({ url: videoUrl, kind: "video" });
    if (musicUrl) candidates.push({ url: musicUrl, kind: "music" });
  }

  if (candidates.length === 0) {
    throw new Error("Este enlace de TikTok no contiene una pista de audio descargable.");
  }

  let downloaded = null;
  let usedKind = "";
  let lastError = null;
  for (const item of candidates) {
    try {
      downloaded = await downloadMediaBytes(item.url);
      usedKind = item.kind;
      break;
    } catch (err) {
      lastError = err;
    }
  }

  if (!downloaded) {
    throw lastError || new Error("No se pudo descargar el audio desde los servidores de TikTok.");
  }

  const mimeType = downloaded.contentType && (downloaded.contentType.startsWith("audio/") || downloaded.contentType.startsWith("video/"))
    ? downloaded.contentType
    : (usedKind === "video" ? "video/mp4" : "audio/mpeg");
  const ext = mimeType.includes("mp4") ? "mp4" : mimeType.includes("ogg") ? "ogg" : mimeType.includes("webm") ? "webm" : "mp3";
  const label = musicInfo.title || data.title || "tiktok-audio";
  const author = (data.author && (data.author.unique_id || data.author.nickname)) || musicInfo.author || "";

  return {
    ok: true,
    base64: bytesToBase64(downloaded.bytes),
    mimeType,
    filename: `${sanitizeFileSlug(label)}.${ext}`,
    title: String(label).slice(0, 90),
    author: String(author).slice(0, 50),
    trackKind: usedKind,
  };
}

// ------------------------------------------------------------------ control del botón y mensajes
async function requestStudioToggle(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { sonidoStickerAction: "toggleStudio" });
  } catch (_err) {
    pendingOpenTabs.add(tabId);
    await chrome.tabs.reload(tabId);
  }
}

chrome.action.onClicked.addListener(async (activeTab) => {
  try {
    if (activeTab && typeof activeTab.url === "string" && activeTab.url.startsWith(WHATSAPP_ORIGIN)) {
      await requestStudioToggle(activeTab.id);
      return;
    }
    const existingTabs = await chrome.tabs.query({ url: WHATSAPP_ORIGIN + "*" });
    if (existingTabs.length > 0) {
      const target = existingTabs[0];
      await chrome.tabs.update(target.id, { active: true });
      await chrome.windows.update(target.windowId, { focused: true });
      await requestStudioToggle(target.id);
      return;
    }
    const createdTab = await chrome.tabs.create({ url: WHATSAPP_ORIGIN });
    if (createdTab && createdTab.id != null) {
      pendingOpenTabs.add(createdTab.id);
    }
  } catch (err) {
    console.debug("[SonidoSticker] Error al activar la extensión:", err);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== "object") return false;

  if (message.sonidoStickerAction === "studioReady" && sender.tab && pendingOpenTabs.has(sender.tab.id)) {
    pendingOpenTabs.delete(sender.tab.id);
    chrome.tabs.sendMessage(sender.tab.id, { sonidoStickerAction: "toggleStudio" }).catch(() => {});
    return false;
  }

  if (message.sonidoStickerAction === "extractTikTokAudio") {
    resolveAndDownloadTikTokAudio(message.url, !!message.preferMusicOnly)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({
        ok: false,
        error: err && err.name === "AbortError"
          ? "Tiempo de espera agotado al descargar el audio de TikTok."
          : String((err && err.message) || err || "Error desconocido al leer el enlace de TikTok."),
      }));
    return true; // respuesta asíncrona
  }

  return false;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  pendingOpenTabs.delete(tabId);
});
