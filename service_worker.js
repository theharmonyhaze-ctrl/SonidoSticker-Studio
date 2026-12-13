// SonidoSticker Studio - Service Worker (Manifest V3)
// 1) Gestiona el botón de la barra para abrir/alternar el estudio en WhatsApp Web.
// 2) Descarga medios públicos de TikTok (video+audio o solo audio) y sonidos de MyInstants
//    únicamente cuando el usuario pega un enlace y lo solicita de forma explícita.

const WHATSAPP_ORIGIN = "https://web.whatsapp.com/";
const PRO_API_URL = "https://techbuytoday.com/apps/api_license.php";
const PRO_RECHECK_MS = 24 * 60 * 60 * 1000;
const PRO_DEFAULT_CONFIG = {
  paywall_enabled: false,
  free_quota: 20,
  max_devices: 3,
  gateway: "gumroad",
  plans: {
    monthly: {
      id: "monthly",
      label: "PRO Mensual",
      price: "1.99",
      currency: "USD",
      interval: "mes",
      badge: "Flexible",
      subtitle: "Cancela cuando quieras",
      checkout_url: "",
    },
    annual: {
      id: "annual",
      label: "PRO Anual",
      price: "12.99",
      currency: "USD",
      interval: "año",
      badge: "Ahorra 45%",
      subtitle: "Equivale a $1.08 USD / mes",
      checkout_url: "",
    },
  },
};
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

// ------------------------------------------------------------------ gestión de cuota gratuita (20 stickers) y licencias PRO
async function storageRead(keys) {
  if (!chrome.storage || !chrome.storage.local) return {};
  return await chrome.storage.local.get(keys);
}

async function storageWrite(obj) {
  if (!chrome.storage || !chrome.storage.local) return;
  await chrome.storage.local.set(obj);
}

async function getOrCreateDeviceId() {
  const data = await storageRead(["ss_device_id"]);
  if (typeof data.ss_device_id === "string" && /^[A-Za-z0-9_\-]{8,64}$/.test(data.ss_device_id)) {
    return data.ss_device_id;
  }
  const bytes = new Uint8Array(12);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  const id = "ext-" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  await storageWrite({ ss_device_id: id });
  return id;
}

function computeIsPro(license) {
  if (!license || !license.active || !license.licenseKey) return false;
  if (license.endsAt) {
    const ts = Date.parse(license.endsAt);
    if (Number.isFinite(ts) && ts <= Date.now()) return false;
  }
  return true;
}

function buildProSnapshot(cfg, usageCount, license) {
  const safeCfg = cfg || PRO_DEFAULT_CONFIG;
  const freeQuota = Math.max(1, Number(safeCfg.free_quota) || 20);
  const used = Math.max(0, Number(usageCount) || 0);
  const isPro = computeIsPro(license);
  return {
    paywallEnabled: !!safeCfg.paywall_enabled,
    freeQuota,
    used,
    remaining: Math.max(0, freeQuota - used),
    isPro,
    planLabel: (license && license.planLabel) || "PRO",
    emailMasked: (license && license.emailMasked) || "",
    devicesUsed: (license && license.devicesUsed) || 1,
    maxDevices: Math.max(1, Number(safeCfg.max_devices) || 3),
    cancelled: !!(license && license.cancelled),
    endsAt: (license && license.endsAt) || null,
    plans: safeCfg.plans || PRO_DEFAULT_CONFIG.plans,
  };
}

async function fetchRemoteProConfig(cachedCfg) {
  try {
    const resp = await fetchWithTimeout(PRO_API_URL + "?action=config", { cache: "no-store" }, 10000);
    if (!resp.ok) return cachedCfg || PRO_DEFAULT_CONFIG;
    const data = await resp.json();
    if (data && data.ok) {
      const cfg = {
        paywall_enabled: !!data.paywall_enabled,
        free_quota: Math.max(1, Number(data.free_quota) || 20),
        max_devices: Math.max(1, Number(data.max_devices) || 3),
        gateway: data.gateway || "gumroad",
        plans: data.plans || PRO_DEFAULT_CONFIG.plans,
        fetchedAt: Date.now(),
      };
      await storageWrite({ ss_pro_config: cfg });
      return cfg;
    }
  } catch (_e) {}
  return cachedCfg || PRO_DEFAULT_CONFIG;
}

async function verifyLicenseRemote(rawKey, { silent = false } = {}) {
  const cleanKey = String(rawKey || "").trim();
  if (!cleanKey) throw new Error("Ingresa tu clave de licencia PRO.");
  const deviceId = await getOrCreateDeviceId();
  const resp = await fetchWithTimeout(
    PRO_API_URL,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "verify", license_key: cleanKey, device_id: deviceId }),
    },
    15000
  );
  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data || !data.ok || !data.active) {
    const msg = (data && data.error) || `No se pudo verificar la licencia (HTTP ${resp.status}).`;
    if (silent && resp.status >= 400 && resp.status < 500) {
      await storageWrite({ ss_pro_license: null });
    }
    throw new Error(msg);
  }
  const license = {
    active: true,
    licenseKey: cleanKey,
    plan: data.plan || "pro",
    planLabel: data.plan_label || "PRO",
    cancelled: !!data.cancelled,
    endsAt: data.ends_at || null,
    emailMasked: data.email_masked || "",
    devicesUsed: Number(data.devices_used) || 1,
    checkedAt: Date.now(),
  };
  await storageWrite({ ss_pro_license: license });
  return license;
}

async function handleProRequest(op, payload) {
  const stored = await storageRead(["ss_pro_config", "ss_usage_count", "ss_pro_license"]);
  let cfg = stored.ss_pro_config || PRO_DEFAULT_CONFIG;
  let usage = Math.max(0, Number(stored.ss_usage_count) || 0);
  let license = stored.ss_pro_license || null;

  if (op === "getState") {
    const cfgAge = Date.now() - (Number(cfg.fetchedAt) || 0);
    if (cfgAge > 5 * 60 * 1000) {
      cfg = await fetchRemoteProConfig(cfg);
    }
    if (license && license.licenseKey) {
      const licAge = Date.now() - (Number(license.checkedAt) || 0);
      if (licAge >= PRO_RECHECK_MS) {
        try {
          license = await verifyLicenseRemote(license.licenseKey, { silent: true });
        } catch (_e) {
          const fresh = await storageRead(["ss_pro_license"]);
          license = fresh.ss_pro_license || null;
        }
      }
    }
    return { ok: true, state: buildProSnapshot(cfg, usage, license) };
  }

  if (op === "recordUsage") {
    if (!computeIsPro(license)) {
      usage += 1;
      await storageWrite({ ss_usage_count: usage });
    }
    return { ok: true, state: buildProSnapshot(cfg, usage, license) };
  }

  if (op === "activate") {
    cfg = await fetchRemoteProConfig(cfg);
    license = await verifyLicenseRemote(payload && payload.licenseKey, { silent: false });
    return { ok: true, state: buildProSnapshot(cfg, usage, license) };
  }

  if (op === "deactivate") {
    const oldKey = license && license.licenseKey;
    license = null;
    await storageWrite({ ss_pro_license: null });
    if (oldKey) {
      try {
        const deviceId = await getOrCreateDeviceId();
        await fetchWithTimeout(
          PRO_API_URL,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "deactivate", license_key: oldKey, device_id: deviceId }),
          },
          10000
        );
      } catch (_e) {}
    }
    return { ok: true, state: buildProSnapshot(cfg, usage, license) };
  }

  return { ok: false, error: "Operación PRO no reconocida." };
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

  if (message.sonidoStickerAction === "proRequest") {
    handleProRequest(message.op, message)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({
        ok: false,
        error: String((err && err.message) || err || "Error verificando licencia PRO."),
      }));
    return true;
  }

  return false;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  pendingOpenTabs.delete(tabId);
});
