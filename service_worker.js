// SonidoSticker Studio - Service Worker (Manifest V3)
// 1) Gestiona el botón de la barra para abrir/alternar el estudio en WhatsApp Web.
// 2) Descarga medios públicos de TikTok (video+audio o solo audio) y sonidos de MyInstants
//    únicamente cuando el usuario pega un enlace y lo solicita de forma explícita.

const WHATSAPP_ORIGIN = "https://web.whatsapp.com/";
const pendingOpenTabs = new Set();

const MAX_DOWNLOAD_BYTES = 40 * 1024 * 1024; // 40 MB máximo de seguridad
const FETCH_TIMEOUT_MS = 28000;

const ALLOWED_TIKTOK_INPUT_HOSTS = new Set([
  "tiktok.com",
  "www.tiktok.com",
  "m.tiktok.com",
  "vm.tiktok.com",
  "vt.tiktok.com",
  "t.tiktok.com",
]);

const ALLOWED_MYINSTANTS_HOSTS = new Set([
  "myinstants.com",
  "www.myinstants.com",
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
  "myinstants.com",
];

function extractCandidateUrl(rawInput) {
  const text = String(rawInput || "").trim();
  if (!text) return null;
  const match = text.match(/https?:\/\/[^\s"'<>]+/i)
    || text.match(/(?:www\.|m\.|vm\.|vt\.|t\.)?(?:tiktok|myinstants)\.com\/[^\s"'<>]+/i);
  if (!match) return null;
  let candidate = match[0].replace(/[),.;!?]+$/, "");
  if (!/^https?:\/\//i.test(candidate)) candidate = "https://" + candidate;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    parsed.protocol = "https:";
    return parsed;
  } catch (_e) {
    return null;
  }
}

function classifySupportedLink(rawInput) {
  const parsed = extractCandidateUrl(rawInput);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase();
  if (ALLOWED_TIKTOK_INPUT_HOSTS.has(host)) return { provider: "tiktok", url: parsed.toString() };
  if (ALLOWED_MYINSTANTS_HOSTS.has(host)) return { provider: "myinstants", url: parsed.toString() };
  return null;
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
    throw new Error("El origen del archivo no pertenece a un dominio permitido (TikTok o MyInstants).");
  }
  const resp = await fetchWithTimeout(mediaUrl, { method: "GET" });
  if (!resp.ok) {
    throw new Error(`No se pudo descargar el medio (HTTP ${resp.status}).`);
  }
  const contentLength = Number(resp.headers.get("content-length") || 0);
  if (contentLength > MAX_DOWNLOAD_BYTES) {
    throw new Error("El archivo supera el límite de 40 MB.");
  }
  const buf = await resp.arrayBuffer();
  if (!buf || buf.byteLength === 0) {
    throw new Error("El archivo descargado está vacío.");
  }
  if (buf.byteLength > MAX_DOWNLOAD_BYTES) {
    throw new Error("El archivo supera el límite de 40 MB.");
  }
  const contentType = (resp.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  return { bytes: new Uint8Array(buf), contentType };
}

function sanitizeFileSlug(text, fallback = "media") {
  const clean = String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 42);
  return clean || fallback;
}

function normalizeTikWmMediaUrl(rawUrl) {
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
        : "No se pudo obtener el video. Verifica que el TikTok sea público."
    );
  }
  throw new Error("No se pudo obtener el contenido de TikTok.");
}

function decodeHtmlEntities(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

async function resolveAndDownloadMyInstants(cleanUrl) {
  const parsed = new URL(cleanUrl);
  let audioUrl = "";
  let title = "myinstants";

  if (/\/media\/sounds\/[^?#]+\.(mp3|ogg|wav|m4a)$/i.test(parsed.pathname)) {
    audioUrl = parsed.toString();
    title = decodeURIComponent(parsed.pathname.split("/").pop() || "myinstants").replace(/\.[^.]+$/, "");
  } else {
    const pageResp = await fetchWithTimeout(cleanUrl, {
      method: "GET",
      headers: { Accept: "text/html,application/xhtml+xml" },
    });
    if (!pageResp.ok) {
      throw new Error(`No se pudo abrir el enlace de MyInstants (HTTP ${pageResp.status}).`);
    }
    const html = await pageResp.text();
    const mp3Match = html.match(/https?:\/\/(?:www\.)?myinstants\.com\/media\/sounds\/[^"'\s<>)]+\.(?:mp3|ogg|wav|m4a)/i)
      || html.match(/(\/media\/sounds\/[^"'\s<>)]+\.(?:mp3|ogg|wav|m4a))/i);
    if (!mp3Match) {
      throw new Error("No se encontró un botón de audio en ese enlace de MyInstants. Pega el link de un sonido específico.");
    }
    audioUrl = mp3Match[0].startsWith("http")
      ? mp3Match[0].replace(/^http:/i, "https:")
      : "https://www.myinstants.com" + mp3Match[1];

    const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const rawTitle = (h1Match && h1Match[1]) || (titleMatch && titleMatch[1]) || "";
    title = decodeHtmlEntities(rawTitle.replace(/<[^>]+>/g, "").replace(/\s*-\s*Sound Button.*$/i, "").replace(/\s*\|\s*Myinstants.*$/i, "")) || "myinstants";
  }

  const downloaded = await downloadMediaBytes(audioUrl);
  const mimeType = downloaded.contentType && downloaded.contentType.startsWith("audio/")
    ? downloaded.contentType
    : (audioUrl.toLowerCase().endsWith(".ogg") ? "audio/ogg" : audioUrl.toLowerCase().endsWith(".wav") ? "audio/wav" : "audio/mpeg");
  const ext = mimeType.includes("ogg") ? "ogg" : mimeType.includes("wav") ? "wav" : "mp3";

  return {
    ok: true,
    provider: "myinstants",
    mediaKind: "audio",
    base64: bytesToBase64(downloaded.bytes),
    mimeType,
    filename: `${sanitizeFileSlug(title, "myinstants")}.${ext}`,
    title: String(title).slice(0, 90),
    author: "MyInstants",
    trackKind: "music",
  };
}

async function resolveAndDownloadTikTok(cleanUrl, { mode = "audio", preferMusicOnly = false } = {}) {
  const data = await queryTikWmApi(cleanUrl);
  const musicInfo = data.music_info || {};
  const musicUrl = normalizeTikWmMediaUrl(data.music || musicInfo.play || "");
  const videoUrl = normalizeTikWmMediaUrl(data.play || "");
  const wmVideoUrl = normalizeTikWmMediaUrl(data.wmplay || "");
  const isOriginalSound = musicInfo.original === true;

  const candidates = [];
  if (mode === "video") {
    // Modo video + audio: exige archivo de video MP4 completo con su pista de sonido
    if (videoUrl) candidates.push({ url: videoUrl, kind: "video" });
    if (wmVideoUrl && wmVideoUrl !== videoUrl) candidates.push({ url: wmVideoUrl, kind: "video" });
    if (candidates.length === 0) {
      throw new Error("Este enlace de TikTok parece ser un carrusel de fotos sin video MP4. Úsalo en la pestaña «Sticker / Imagen + Audio» para extraer solo su audio.");
    }
  } else {
    // Modo solo audio (para poner sonido a un sticker/imagen/video existente)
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
    throw lastError || new Error("No se pudo descargar el archivo desde TikTok.");
  }

  const mimeType = downloaded.contentType && (downloaded.contentType.startsWith("audio/") || downloaded.contentType.startsWith("video/"))
    ? downloaded.contentType
    : (usedKind === "video" ? "video/mp4" : "audio/mpeg");
  const ext = mimeType.includes("mp4") ? "mp4" : mimeType.includes("ogg") ? "ogg" : mimeType.includes("webm") ? "webm" : "mp3";
  const label = (mode === "video" ? (data.title || musicInfo.title) : (musicInfo.title || data.title)) || "tiktok";
  const author = (data.author && (data.author.unique_id || data.author.nickname)) || musicInfo.author || "";

  return {
    ok: true,
    provider: "tiktok",
    mediaKind: mode === "video" ? "video" : "audio",
    base64: bytesToBase64(downloaded.bytes),
    mimeType,
    filename: `${sanitizeFileSlug(label, mode === "video" ? "tiktok-video" : "tiktok-audio")}.${ext}`,
    title: String(label).slice(0, 90),
    author: String(author).slice(0, 50),
    trackKind: usedKind,
  };
}

async function resolveExternalLink(rawUrl, { mode = "audio", preferMusicOnly = false } = {}) {
  const info = classifySupportedLink(rawUrl);
  if (!info) {
    throw new Error(
      mode === "video"
        ? "Pega un enlace válido de TikTok (tiktok.com, vm.tiktok.com o vt.tiktok.com)."
        : "Pega un enlace válido de TikTok o MyInstants (tiktok.com, vm.tiktok.com o myinstants.com)."
    );
  }
  if (info.provider === "myinstants") {
    if (mode === "video") {
      throw new Error("Los enlaces de MyInstants son solo de audio. Pégalo en la sección de Audio o en la pestaña «Sticker / Imagen + Audio».");
    }
    return await resolveAndDownloadMyInstants(info.url);
  }
  return await resolveAndDownloadTikTok(info.url, { mode, preferMusicOnly });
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

  if (message.sonidoStickerAction === "extractExternalMedia" || message.sonidoStickerAction === "extractTikTokAudio") {
    const mode = message.mode === "video" ? "video" : "audio";
    resolveExternalLink(message.url, { mode, preferMusicOnly: !!message.preferMusicOnly })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({
        ok: false,
        error: err && err.name === "AbortError"
          ? "Tiempo de espera agotado al descargar el medio."
          : String((err && err.message) || err || "Error desconocido al leer el enlace."),
      }));
    return true;
  }

  return false;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  pendingOpenTabs.delete(tabId);
});
