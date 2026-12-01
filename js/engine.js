// SonidoSticker Web - Motor multimedia local + extractor de audio desde TikTok (CORS nativo)

(() => {
  const App = (window.SonidoStickerWeb = window.SonidoStickerWeb || {});

  const MAX_DIMENSION = 512;
  const MAX_STICKER_BYTES = 1_000_000;
  const SAFE_ESTIMATE_BYTES = 900_000;
  const MAX_AUDIO_BYTES = 1_000_000;
  const SAMPLE_RATE = 48000;
  const CAPTURE_RAM_BUDGET = 320e6;
  const DIMENSIONS = [512, 448, 384, 320, 256, 224, 192, 160, 128, 96, 64];
  const FPS_OPTIONS = [30, 25, 20, 15, 12, 10, 8, 6, 5];
  const MIN_QUALITY = 0.15;

  const DEFAULT_QUALITY_BY_DIM = {
    512: 0.75, 448: 0.70, 384: 0.65, 320: 0.60,
    256: 0.55, 224: 0.55, 192: 0.50, 160: 0.50,
    128: 0.45, 96: 0.45, 64: 0.40,
  };
  const FPS_WEIGHTS = { 30: 101, 25: 100.5, 20: 100, 15: 80, 12: 55, 10: 40, 8: 25, 6: 12, 5: 5 };

  const ALLOWED_TIKTOK_HOSTS = new Set(["tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com", "t.tiktok.com"]);
  const ALLOWED_MYINSTANTS_HOSTS = new Set(["myinstants.com", "www.myinstants.com"]);
  const ALLOWED_CDN_SUFFIXES = ["tikwm.com", "tiktokcdn.com", "tiktokcdn-us.com", "tiktokcdn-eu.com", "tiktokcdn-in.com", "muscdn.com", "tiktokv.com", "byteoversea.com"];
  const MAX_TIKTOK_BYTES = 40 * 1024 * 1024;
  const MYINSTANTS_FALLBACK_API = "https://techbuytoday.com/apps/api_myinstants.php";

  function rankCombination(dim, fps) {
    return (FPS_WEIGHTS[fps] || 0) + (40 * dim) / 512 - (dim < 192 ? (192 - dim) / 3 : 0);
  }

  function pickCaptureFps(dur) {
    return dur <= 10 ? 30 : dur <= 20 ? 25 : dur <= 40 ? 20 : dur <= 80 ? 15 : 12;
  }

  const delay = (ms) => new Promise((r) => setTimeout(r, ms));
  function ensureNotAborted(signal) {
    if (signal && signal.aborted) throw new DOMException("Operación cancelada por el usuario.", "AbortError");
  }

  // ------------------------------------------------------------------ encuadre y renderizado
  const sourceWidth = (s) => s.videoWidth || s.displayWidth || s.width;
  const sourceHeight = (s) => s.videoHeight || s.displayHeight || s.height;

  function renderFramedSource(ctx, source, framing, size) {
    const sw = sourceWidth(source);
    const sh = sourceHeight(source);
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    if (framing === "circulo") {
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
    }
    const cover = framing === "rellenar" || framing === "circulo";
    const scale = cover ? Math.max(size / sw, size / sh) : Math.min(size / sw, size / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    ctx.drawImage(source, (size - dw) / 2, (size - dh) / 2, dw, dh);
    ctx.restore();
  }

  function createFrameGrabber(size, framing) {
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext("2d");
    const thumbCanvas = new OffscreenCanvas(32, 32);
    const thumbCtx = thumbCanvas.getContext("2d", { willReadFrequently: true });
    return (drawable) => {
      renderFramedSource(ctx, drawable, framing, size);
      thumbCtx.clearRect(0, 0, 32, 32);
      thumbCtx.drawImage(canvas, 0, 0, 32, 32);
      const signature = thumbCtx.getImageData(0, 0, 32, 32).data;
      return { bitmapPromise: createImageBitmap(canvas), signature, retained: false };
    };
  }

  // ------------------------------------------------------------------ video
  function openVideoElement(file) {
    return new Promise((resolve, reject) => {
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      const url = URL.createObjectURL(file);
      const timer = setTimeout(() => { URL.revokeObjectURL(url); reject(new Error("Tiempo agotado al cargar el video.")); }, 30000);
      video.onloadeddata = async () => {
        clearTimeout(timer);
        video._ssOffset = Number.isFinite(video.currentTime) ? video.currentTime : 0;
        if (video.readyState < 4) {
          await new Promise((done) => {
            const t = setTimeout(done, 5000);
            video.addEventListener("canplaythrough", () => { clearTimeout(t); done(); }, { once: true });
          });
        }
        const seekSafe = (sec) => new Promise((done) => {
          const t = setTimeout(done, 3000);
          video.addEventListener("seeked", () => { clearTimeout(t); done(); }, { once: true });
          video.currentTime = sec;
        });
        for (let i = 0; i < 8 && Number.isFinite(video.duration); i++) {
          const d = video.duration;
          await seekSafe(Math.max(0, d - 0.01));
          await delay(40);
          if (!(video.duration > d + 0.01)) break;
        }
        await seekSafe(video._ssOffset);
        video._ssBlobUrl = url;
        resolve(video);
      };
      video.onerror = () => {
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        reject(new Error("El navegador no pudo leer el video."));
      };
      video.src = url;
    });
  }

  function seekVideoTo(video, sec) {
    return new Promise((resolve, reject) => {
      if (Math.abs(video.currentTime - sec) < 0.0005 && video.readyState >= 2) { resolve(); return; }
      const t = setTimeout(() => { video.removeEventListener("seeked", done); reject(new Error(`Tiempo agotado en ${sec.toFixed(2)} s.`)); }, 8000);
      function done() { clearTimeout(t); resolve(); }
      video.addEventListener("seeked", done, { once: true });
      video.currentTime = sec;
    });
  }

  async function inspectVideo(file) {
    const video = await openVideoElement(file);
    try {
      const offset = video._ssOffset || 0;
      return { duration: Math.max(0, video.duration - offset), offset, width: video.videoWidth, height: video.videoHeight };
    } finally {
      URL.revokeObjectURL(video._ssBlobUrl);
      video.removeAttribute("src");
      video.load();
    }
  }

  async function captureVideoFrames(file, startSec, durationSec, fps, dim, framing, onProgress, signal) {
    const video = await openVideoElement(file);
    try {
      if (!video.videoWidth || !video.videoHeight) throw new Error("El archivo no tiene pista de video visible.");
      const offset = video._ssOffset || 0;
      const totalFrames = Math.max(1, Math.round(durationSec * fps));
      const grab = createFrameGrabber(dim, framing);
      const maxSec = Math.max(0, video.duration - 0.001);
      const slots = [];
      for (let i = 0; i < totalFrames; i++) {
        ensureNotAborted(signal);
        await seekVideoTo(video, Math.min(offset + startSec + (i + 0.5) / fps, maxSec));
        slots.push(grab(video));
        if (onProgress && (i % 5 === 0 || i === totalFrames - 1)) {
          onProgress(`Extrayendo cuadros ${i + 1}/${totalFrames}…`, (i + 1) / totalFrames);
        }
      }
      const frames = [];
      for (const s of slots) frames.push({ bitmap: await s.bitmapPromise, signature: s.signature });
      return frames;
    } finally {
      URL.revokeObjectURL(video._ssBlobUrl);
      video.removeAttribute("src");
      video.load();
    }
  }

  // ------------------------------------------------------------------ GIF / WebP animado / imágenes
  const animCache = new WeakMap();
  const looksAnimatedFormat = (f) => /^image\/(gif|webp|png|apng)$/i.test(f.type || "") || /\.(gif|webp|png|apng)$/i.test(f.name || "");
  function guessImageMime(file) {
    if (file.type && file.type.startsWith("image/")) return file.type;
    const ext = (file.name || "").split(".").pop().toLowerCase();
    return { gif: "image/gif", webp: "image/webp", png: "image/png", apng: "image/apng", jpg: "image/jpeg", jpeg: "image/jpeg" }[ext] || "image/gif";
  }

  async function openDecoder(file) {
    if (typeof ImageDecoder === "undefined") throw new Error("Tu navegador no soporta ImageDecoder (usa Chrome, Brave o Edge actualizado).");
    const type = guessImageMime(file);
    if (!(await ImageDecoder.isTypeSupported(type))) throw new Error(`Tipo no soportado: ${type}`);
    const dec = new ImageDecoder({ data: await file.arrayBuffer(), type });
    await dec.completed;
    await dec.tracks.ready;
    return dec;
  }

  async function inspectAnimation(file) {
    if (animCache.has(file)) return animCache.get(file);
    const dec = await openDecoder(file);
    try {
      const track = dec.tracks.selectedTrack;
      const n = track ? track.frameCount : 1;
      const durationsMs = [];
      let width = 0, height = 0;
      for (let i = 0; i < n; i++) {
        const { image } = await dec.decode({ frameIndex: i });
        if (!i) { width = image.displayWidth; height = image.displayHeight; }
        const ms = image.duration != null ? image.duration / 1000 : 0;
        durationsMs.push(ms > 10 ? ms : 100);
        image.close();
      }
      const meta = { frames: n, durationsMs, duration: n > 1 ? durationsMs.reduce((a, b) => a + b, 0) / 1000 : 0, width, height, animated: n > 1 };
      animCache.set(file, meta);
      return meta;
    } finally {
      dec.close();
    }
  }

  async function captureAnimatedImageFrames(file, durationSec, fps, dim, framing, onProgress, signal) {
    const info = await inspectAnimation(file);
    const cumMs = [];
    let acc = 0;
    for (const d of info.durationsMs) { acc += d; cumMs.push(acc); }
    const total = acc || 1;
    const n = Math.max(1, Math.round(durationSec * fps));
    const want = [];
    for (let i = 0; i < n; i++) {
      const t = (((i + 0.5) * 1000) / fps) % total;
      let k = 0;
      while (k < cumMs.length - 1 && cumMs[k] <= t) k++;
      want.push(k);
    }
    const needed = [...new Set(want)].sort((a, b) => a - b);
    const grab = createFrameGrabber(dim, framing);
    const map = new Map();
    const dec = await openDecoder(file);
    try {
      for (let j = 0; j < needed.length; j++) {
        ensureNotAborted(signal);
        const { image } = await dec.decode({ frameIndex: needed[j] });
        const snap = grab(image);
        image.close();
        map.set(needed[j], { bitmap: await snap.bitmapPromise, signature: snap.signature });
        if (onProgress && (j % 5 === 0 || j === needed.length - 1)) {
          onProgress(`Leyendo animación ${j + 1}/${needed.length}…`, (j + 1) / needed.length);
        }
      }
    } catch (err) {
      for (const e of map.values()) { try { e.bitmap.close(); } catch (_e) {} }
      throw err;
    } finally {
      dec.close();
    }
    return want.map((k) => map.get(k));
  }

  async function inspectImage(file) {
    let bmp;
    try { bmp = await createImageBitmap(file); } catch (e) { throw new Error("No se pudo abrir la imagen."); }
    const out = { width: bmp.width, height: bmp.height, animated: false, frames: 1, duration: 0 };
    bmp.close();
    if (looksAnimatedFormat(file) && typeof ImageDecoder !== "undefined") {
      try {
        const a = await inspectAnimation(file);
        if (a.animated) { out.animated = true; out.frames = a.frames; out.duration = a.duration; }
      } catch (_e) {}
    }
    return out;
  }

  async function captureStillImage(file, dim, framing) {
    const bmp = await createImageBitmap(file);
    try {
      const snap = createFrameGrabber(dim, framing)(bmp);
      return { bitmap: await snap.bitmapPromise, signature: snap.signature };
    } finally {
      bmp.close();
    }
  }

  // ------------------------------------------------------------------ audio + micrófono + TikTok
  const audioCache = new WeakMap();
  function decodeAudioSource(file) {
    if (!audioCache.has(file)) {
      const p = (async () => {
        const buf = await file.arrayBuffer();
        try {
          const ctx = new OfflineAudioContext(1, SAMPLE_RATE, SAMPLE_RATE);
          return await ctx.decodeAudioData(buf);
        } catch (err) {
          throw new Error("No se pudo decodificar el audio. Verifica que el archivo tenga sonido.");
        }
      })();
      p.catch(() => audioCache.delete(file));
      audioCache.set(file, p);
    }
    return audioCache.get(file);
  }

  async function inspectAudio(file, buckets = 1200) {
    const buf = await decodeAudioSource(file);
    const chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
    const step = Math.max(1, Math.floor(buf.length / buckets));
    const peaks = new Float32Array(Math.ceil(buf.length / step));
    let peakMax = 0;
    for (let b = 0; b < peaks.length; b++) {
      let local = 0;
      const end = Math.min(buf.length, (b + 1) * step);
      for (const ch of chans) for (let i = b * step; i < end; i += 4) { const a = Math.abs(ch[i]); if (a > local) local = a; }
      peaks[b] = local;
      if (local > peakMax) peakMax = local;
    }
    return { duration: buf.duration, channels: buf.numberOfChannels, peaks, peakMax };
  }

  async function renderAudioSegment(file, startSec, durationSec, { fadeEdgeMs = 0, normalize = false } = {}) {
    const decoded = await decodeAudioSource(file);
    if (decoded.duration < startSec + 0.05) throw new Error("El recorte excede la duración del audio.");
    const len = Math.max(1, Math.round(durationSec * SAMPLE_RATE));
    const octx = new OfflineAudioContext(1, len, SAMPLE_RATE);
    const src = octx.createBufferSource();
    src.buffer = decoded;
    src.connect(octx.destination);
    src.start(0, startSec, durationSec);
    const rendered = await octx.startRendering();
    const pcm = new Float32Array(rendered.getChannelData(0));

    if (normalize) {
      let maxAmp = 0;
      for (let i = 0; i < pcm.length; i++) { const a = Math.abs(pcm[i]); if (a > maxAmp) maxAmp = a; }
      if (maxAmp > 0.005 && maxAmp < 0.88) {
        const gain = Math.min(8, 0.89 / maxAmp);
        for (let i = 0; i < pcm.length; i++) pcm[i] = Math.max(-0.99, Math.min(0.99, pcm[i] * gain));
      }
    }
    if (fadeEdgeMs > 0) {
      const f = Math.min(Math.floor(pcm.length / 2), Math.round((fadeEdgeMs / 1000) * SAMPLE_RATE));
      for (let i = 0; i < f; i++) { const g = i / f; pcm[i] *= g; pcm[pcm.length - 1 - i] *= g; }
    }
    return pcm;
  }

  async function encodePcmToOpus(pcm, bitrate = 32000) {
    if (typeof AudioEncoder === "undefined") throw new Error("Este navegador no soporta WebCodecs (AudioEncoder). Usa Chrome, Brave o Edge.");
    const base = { codec: "opus", sampleRate: SAMPLE_RATE, numberOfChannels: 1, bitrate };
    const candidates = [
      { ...base, bitrateMode: "variable", opus: { frameDuration: 20000, complexity: 10, application: "voip", signal: "voice" } },
      { ...base, bitrateMode: "variable", opus: { frameDuration: 20000 } },
      base,
    ];
    let cfg = null;
    for (const c of candidates) {
      try { if ((await AudioEncoder.isConfigSupported(c)).supported) { cfg = c; break; } } catch (_e) {}
    }
    if (!cfg) throw new Error("El navegador no puede codificar Opus.");
    const packets = [];
    let desc = null;
    let encErr = null;
    const enc = new AudioEncoder({
      output: (ch, meta) => {
        const b = new Uint8Array(ch.byteLength);
        ch.copyTo(b);
        packets.push(b);
        if (!desc && meta && meta.decoderConfig && meta.decoderConfig.description) {
          const d = meta.decoderConfig.description;
          desc = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
        }
      },
      error: (e) => { encErr = e; },
    });
    enc.configure(cfg);
    const BLOCK = 960 * 50;
    for (let i = 0; i < pcm.length; i += BLOCK) {
      const n = Math.min(BLOCK, pcm.length - i);
      const ad = new AudioData({
        format: "f32-planar", sampleRate: SAMPLE_RATE, numberOfFrames: n, numberOfChannels: 1,
        timestamp: Math.round((i / SAMPLE_RATE) * 1e6), data: new Float32Array(pcm.subarray(i, i + n)),
      });
      enc.encode(ad);
      ad.close();
    }
    await enc.flush();
    enc.close();
    if (encErr) throw encErr;
    let preSkip = 312;
    if (desc && desc.length >= 12 && String.fromCharCode(...desc.subarray(0, 8)) === "OpusHead") {
      preSkip = desc[10] | (desc[11] << 8);
    }
    return { packets, preSkip };
  }

  async function verifyOggPlayable(oggBytes) {
    try {
      const ctx = new OfflineAudioContext(1, SAMPLE_RATE, SAMPLE_RATE);
      const b = await ctx.decodeAudioData(oggBytes.slice().buffer);
      return { ok: true, duration: +b.duration.toFixed(3) };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  }

  async function startMicRecording() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("El navegador no permite acceder al micrófono (abre la app en HTTPS o localhost).");
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/webm", ""]
      .find((m) => !m || (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m))) || "";
    const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    const chunks = [];
    rec.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };
    const stop = () => new Promise((resolve, reject) => {
      rec.onerror = (ev) => { stream.getTracks().forEach((t) => t.stop()); reject(ev.error || new Error("Error grabando.")); };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = rec.mimeType || mime || "audio/webm";
        const ext = type.includes("ogg") ? "ogg" : "webm";
        const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(11, 19);
        resolve(new File([new Blob(chunks, { type })], `grabacion-voz-${stamp}.${ext}`, { type }));
      };
      if (rec.state !== "inactive") rec.stop();
      else { stream.getTracks().forEach((t) => t.stop()); reject(new Error("Grabación ya detenida.")); }
    });
    const cancel = () => { try { if (rec.state !== "inactive") rec.stop(); } catch (_e) {} stream.getTracks().forEach((t) => t.stop()); };
    rec.start(150);
    return { stop, cancel };
  }

  // ------------------------------------------------------------------ extractor de TikTok (video+audio o solo audio) y MyInstants
  function classifyLink(rawInput) {
    const text = String(rawInput || "").trim();
    if (!text) return null;
    const match = text.match(/https?:\/\/[^\s"'<>]+/i)
      || text.match(/(?:www\.|m\.|vm\.|vt\.|t\.)?(?:tiktok|myinstants)\.com\/[^\s"'<>]+/i);
    if (!match) return null;
    let candidate = match[0].replace(/[),.;!?]+$/, "");
    if (!/^https?:\/\//i.test(candidate)) candidate = "https://" + candidate;
    try {
      const u = new URL(candidate);
      if (u.protocol !== "https:" && u.protocol !== "http:") return null;
      u.protocol = "https:";
      const h = u.hostname.toLowerCase();
      if (ALLOWED_TIKTOK_HOSTS.has(h)) return { provider: "tiktok", url: u.toString() };
      if (ALLOWED_MYINSTANTS_HOSTS.has(h)) return { provider: "myinstants", url: u.toString() };
      return null;
    } catch (_e) { return null; }
  }

  function isAllowedCdn(rawUrl) {
    try {
      const u = new URL(rawUrl);
      if (u.protocol !== "https:") return false;
      const h = u.hostname.toLowerCase();
      return ALLOWED_CDN_SUFFIXES.some((s) => h === s || h.endsWith("." + s));
    } catch (_e) { return false; }
  }

  function normalizeMediaUrl(u) {
    if (!u || typeof u !== "string") return "";
    const t = u.trim();
    return t.startsWith("/") ? "https://www.tikwm.com" + t : t;
  }

  function sanitizeSlug(txt, fallback = "media") {
    return String(txt || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 42) || fallback;
  }

  async function fetchMyInstantsAudio(cleanUrl) {
    const isSameHost = typeof location !== "undefined" && /techbuytoday\.com$/i.test(location.hostname || "");
    const endpoints = isSameHost
      ? ["./api_myinstants.php?url=" + encodeURIComponent(cleanUrl)]
      : [MYINSTANTS_FALLBACK_API + "?url=" + encodeURIComponent(cleanUrl)];

    let lastErr = null;
    for (const ep of endpoints) {
      try {
        const resp = await fetch(ep, { credentials: "omit" });
        if (!resp.ok) {
          let errMsg = `No se pudo descargar de MyInstants (HTTP ${resp.status}).`;
          try { const j = await resp.json(); if (j && j.error) errMsg = j.error; } catch (_e) {}
          throw new Error(errMsg);
        }
        const buf = await resp.arrayBuffer();
        if (!buf.byteLength) throw new Error("El sonido descargado está vacío.");
        const ct = (resp.headers.get("content-type") || "audio/mpeg").split(";")[0].trim().toLowerCase();
        const rawTitle = resp.headers.get("x-media-title") || "";
        const title = rawTitle ? decodeURIComponent(rawTitle) : "Sonido MyInstants";
        const filename = resp.headers.get("x-media-filename") || `${sanitizeSlug(title, "myinstants")}.mp3`;
        return {
          provider: "myinstants",
          mediaKind: "audio",
          file: new File([buf], filename, { type: ct.startsWith("audio/") ? ct : "audio/mpeg" }),
          title,
          trackKind: "music",
        };
      } catch (err) { lastErr = err; }
    }
    throw lastErr || new Error("No se pudo cargar el enlace de MyInstants.");
  }

  async function fetchTikTokMedia(cleanUrl, { mode = "audio", preferMusicOnly = false } = {}) {
    let data = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const resp = await fetch("https://www.tikwm.com/api/?url=" + encodeURIComponent(cleanUrl), { credentials: "omit" });
      if (!resp.ok) throw new Error(`Error consultando TikTok (HTTP ${resp.status}).`);
      const json = await resp.json();
      if (json && json.code === 0 && json.data) { data = json.data; break; }
      const msg = String((json && json.msg) || "");
      if (attempt === 0 && /limit|second|too many/i.test(msg)) { await delay(1200); continue; }
      throw new Error(msg ? `TikTok no devolvió el video: ${msg}` : "Verifica que el TikTok sea público.");
    }

    const musicInfo = data.music_info || {};
    const musicUrl = normalizeMediaUrl(data.music || musicInfo.play || "");
    const videoUrl = normalizeMediaUrl(data.play || "");
    const wmVideoUrl = normalizeMediaUrl(data.wmplay || "");
    const isOriginal = musicInfo.original === true;

    const candidates = [];
    if (mode === "video") {
      if (videoUrl) candidates.push({ url: videoUrl, kind: "video" });
      if (wmVideoUrl && wmVideoUrl !== videoUrl) candidates.push({ url: wmVideoUrl, kind: "video" });
      if (!candidates.length) {
        throw new Error("Este enlace de TikTok parece ser un carrusel de fotos sin video MP4. Úsalo en la pestaña «Sticker / Imagen / GIF + Audio» para extraer su sonido.");
      }
    } else {
      if (preferMusicOnly || isOriginal || !videoUrl) {
        if (musicUrl) candidates.push({ url: musicUrl, kind: "music" });
        if (videoUrl) candidates.push({ url: videoUrl, kind: "video" });
      } else {
        if (videoUrl) candidates.push({ url: videoUrl, kind: "video" });
        if (musicUrl) candidates.push({ url: musicUrl, kind: "music" });
      }
      if (!candidates.length) throw new Error("Este enlace de TikTok no contiene audio descargable.");
    }

    let blob = null, kind = "", lastErr = null;
    for (const c of candidates) {
      try {
        if (!isAllowedCdn(c.url)) throw new Error("Origen de medios no permitido.");
        const r = await fetch(c.url, { credentials: "omit" });
        if (!r.ok) throw new Error(`Error descargando medio (HTTP ${r.status}).`);
        const buf = await r.arrayBuffer();
        if (!buf.byteLength || buf.byteLength > MAX_TIKTOK_BYTES) throw new Error("Tamaño fuera de rango (máx. 40 MB).");
        const ct = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        const mime = (ct.startsWith("audio/") || ct.startsWith("video/")) ? ct : (c.kind === "video" ? "video/mp4" : "audio/mpeg");
        blob = new Blob([buf], { type: mime });
        kind = c.kind;
        break;
      } catch (e) { lastErr = e; }
    }
    if (!blob) throw lastErr || new Error("No se pudo descargar el contenido de TikTok.");

    const title = String((mode === "video" ? (data.title || musicInfo.title) : (musicInfo.title || data.title)) || "tiktok").slice(0, 90);
    const ext = blob.type.includes("mp4") ? "mp4" : blob.type.includes("ogg") ? "ogg" : "mp3";
    return {
      provider: "tiktok",
      mediaKind: mode === "video" ? "video" : "audio",
      file: new File([blob], `${sanitizeSlug(title, mode === "video" ? "tiktok-video" : "tiktok-audio")}.${ext}`, { type: blob.type }),
      title,
      trackKind: kind,
    };
  }

  async function fetchExternalMedia(rawInput, { mode = "audio", preferMusicOnly = false } = {}) {
    const info = classifyLink(rawInput);
    if (!info) {
      throw new Error(
        mode === "video"
          ? "Pega un enlace válido de TikTok (tiktok.com, vm.tiktok.com o vt.tiktok.com)."
          : "Pega un enlace válido de TikTok o MyInstants (tiktok.com, vm.tiktok.com o myinstants.com)."
      );
    }
    if (info.provider === "myinstants") {
      if (mode === "video") {
        throw new Error("Los enlaces de MyInstants son solo de audio. Pégalo en la sección de Audio.");
      }
      return await fetchMyInstantsAudio(info.url);
    }
    return await fetchTikTokMedia(info.url, { mode, preferMusicOnly });
  }

  // ------------------------------------------------------------------ análisis y construcción del sticker
  function stretchOrTrimFrames(captured, capDur, targetDur, fps, fit) {
    const n = Math.max(1, Math.round(targetDur * fps));
    if (n === captured.length) return captured;
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / fps;
      const mapped = fit === "repetir" ? t % capDur : Math.min(t, capDur);
      out[i] = captured[Math.max(0, Math.min(captured.length - 1, Math.floor(mapped * fps)))];
    }
    return out;
  }

  function scheduleFrames(nCaptured, dur, targetFps, captureFps) {
    const totalMs = Math.round(dur * 1000);
    const count = Math.max(1, Math.round(dur * targetFps));
    const plan = [];
    for (let k = 0; k < count; k++) {
      const a = Math.round((k * 1000) / targetFps);
      const b = k === count - 1 ? totalMs : Math.min(totalMs, Math.round(((k + 1) * 1000) / targetFps));
      plan.push({ frameIndex: Math.min(nCaptured - 1, Math.round((k * captureFps) / targetFps)), durationMs: Math.max(App.codecs.MIN_ANIM_FRAME_MS, b - a) });
    }
    return plan;
  }

  async function encodeCanvasFrameToWebp(bitmap, quality, canvas, ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await canvas.convertToBlob({ type: "image/webp", quality });
    if (blob.type !== "image/webp") throw new Error("Tu navegador no codifica WebP. Usa Chrome, Brave o Edge.");
    return App.codecs.extractWebpFrameBitstream(new Uint8Array(await blob.arrayBuffer()));
  }

  function releaseAnalysis(an) {
    if (!an || !an.frames) return;
    for (const f of new Set(an.frames)) { try { f.bitmap.close(); } catch (_e) {} }
    an.frames = null;
  }

  async function analyzeMedia({ visual, audio, framing = "ajustar", fit = "repetir", onProgress, signal }) {
    const prog = onProgress || (() => {});
    const t0 = performance.now();
    const vDur = visual.kind === "image" ? audio.dur : visual.dur;
    const dur = visual.kind === "image" || fit !== "independiente" ? audio.dur : vDur;
    const capDur = Math.min(vDur, dur);
    const base = { visual, audio, framing, fit, duration: dur, visualDuration: vDur };

    if (visual.kind === "image") {
      prog("Procesando imagen…", 0.4);
      const f = await captureStillImage(visual.file, MAX_DIMENSION, framing);
      const cells = DIMENSIONS.map((dim) => ({ dim, fps: 1, status: "ok", rank: dim }));
      prog("Imagen lista", 1);
      return { ...base, frames: [f], captureFps: 1, captureDim: MAX_DIMENSION, cells, recommended: cells[0], elapsedMs: Math.round(performance.now() - t0) };
    }

    const captureFps = pickCaptureFps(dur);
    const slots = Math.max(1, Math.ceil(capDur * captureFps));
    const captureDim = Math.max(64, Math.min(MAX_DIMENSION, Math.floor(Math.sqrt(CAPTURE_RAM_BUDGET / (4 * slots)))));
    const raw = visual.kind === "gif"
      ? await captureAnimatedImageFrames(visual.file, capDur, captureFps, captureDim, framing, (t, p) => prog(t, p * 0.78), signal)
      : await captureVideoFrames(visual.file, visual.start || 0, capDur, captureFps, captureDim, framing, (t, p) => prog(t, p * 0.78), signal);
    const frames = stretchOrTrimFrames(raw, capDur, dur, captureFps, fit);

    try {
      const allowedDims = DIMENSIONS.filter((d) => d <= captureDim);
      const allowedFps = FPS_OPTIONS.filter((f) => f <= captureFps);
      const distinct = {};
      for (const fv of allowedFps) {
        const p = scheduleFrames(frames.length, dur, fv, captureFps);
        let u = 0;
        for (let k = 0; k < p.length; k++) {
          const cur = frames[p[k].frameIndex], prev = k ? frames[p[k - 1].frameIndex] : null;
          if (!prev || (cur !== prev && !App.codecs.bytesEqual(cur.signature, prev.signature))) u++;
        }
        distinct[fv] = u;
      }
      const uniq = [];
      for (let i = 0; i < frames.length; i++) if (!i || (frames[i] !== frames[i - 1] && !App.codecs.bytesEqual(frames[i].signature, frames[i - 1].signature))) uniq.push(frames[i]);
      const M = Math.min(24, uniq.length);
      const sample = Array.from({ length: M }, (_, i) => uniq[Math.min(uniq.length - 1, Math.floor(((i + ((i * 0.6180339) % 1)) * uniq.length) / M))]);
      const sampleSizes = {};
      let done = 0;
      for (const dim of allowedDims) {
        const canvas = new OffscreenCanvas(dim, dim), ctx = canvas.getContext("2d");
        sampleSizes[dim] = {};
        for (const q of [DEFAULT_QUALITY_BY_DIM[dim], 0.35, MIN_QUALITY]) {
          if (sampleSizes[dim][q] != null) continue;
          let sum = 0;
          for (const fr of sample) { ensureNotAborted(signal); sum += (await encodeCanvasFrameToWebp(fr.bitmap, q, canvas, ctx)).bitstream.length; }
          sampleSizes[dim][q] = sum / Math.max(1, sample.length);
        }
        prog("Estimando combinaciones…", 0.78 + (0.22 * ++done) / allowedDims.length);
      }
      const cells = [];
      for (const dim of DIMENSIONS) for (const fv of FPS_OPTIONS) {
        if (!sampleSizes[dim] || distinct[fv] == null) { cells.push({ dim, fps: fv, status: "unavailable" }); continue; }
        const n = distinct[fv];
        const est = (sampleSizes[dim][DEFAULT_QUALITY_BY_DIM[dim]] + 32) * n + 420;
        const estMin = (sampleSizes[dim][MIN_QUALITY] + 32) * n + 420;
        cells.push({ dim, fps: fv, estBytes: Math.round(est), estMinBytes: Math.round(estMin), status: est <= SAFE_ESTIMATE_BYTES ? "ok" : estMin <= SAFE_ESTIMATE_BYTES ? "low" : "over", rank: rankCombination(dim, fv) });
      }
      const pick = (st) => cells.filter((c) => c.status === st).sort((a, b) => b.rank - a.rank)[0];
      prog("Opciones listas", 1);
      return { ...base, frames, captureFps, captureDim, sampleSizes, cells, recommended: pick("ok") || pick("low") || null, elapsedMs: Math.round(performance.now() - t0) };
    } catch (e) {
      releaseAnalysis({ frames });
      throw e;
    }
  }

  async function buildAudioSticker(an, { dim, fps, audio = null, still = false, normalizeAudio = false, packName = "", publisher = "", emojis = ["🔊"], onProgress, signal }) {
    const prog = onProgress || (() => {});
    const t0 = performance.now();
    const useStill = !!still && an.visual.kind === "image";
    const A = audio || an.audio;
    const bitrate = Math.max(12000, Math.min(32000, Math.floor((0.9 * MAX_AUDIO_BYTES * 8) / A.dur)));
    if ((bitrate / 8) * A.dur > 0.97 * MAX_AUDIO_BYTES) throw new Error("El audio excede el límite de 1 MB.");

    prog("Extrayendo audio…", 0.06);
    const pcm = await renderAudioSegment(A.file, A.start, A.dur, { fadeEdgeMs: A.file !== an.visual.file ? 8 : 0, normalize: !!normalizeAudio });
    ensureNotAborted(signal);
    prog("Codificando Opus…", 0.14);
    const { packets, preSkip } = await encodePcmToOpus(pcm, bitrate);
    const oggBytes = App.codecs.assembleOggOpus(packets, preSkip, pcm.length);
    if (oggBytes.length > MAX_AUDIO_BYTES) throw new Error("El audio supera 1 MB.");
    const check = await verifyOggPlayable(oggBytes);
    if (!check.ok) throw new Error("Audio generado no reproducible: " + check.error);

    const soundSha256 = await App.codecs.sha256Base64(oggBytes);
    const exifMeta = await App.codecs.createStickerMetadata({ packName, publisher, emojis, soundSha256 });
    const exifBytes = App.codecs.buildStickerExif(exifMeta);

    const canvas = new OffscreenCanvas(dim, dim), ctx = canvas.getContext("2d");
    const timeline = scheduleFrames(an.frames.length, an.duration, fps, an.captureFps);
    const qStart = DEFAULT_QUALITY_BY_DIM[dim] || 0.5;
    const qList = [];
    for (let q = qStart; q >= MIN_QUALITY - 1e-9; q -= 0.1) qList.push(+q.toFixed(2));
    if (qList[qList.length - 1] > MIN_QUALITY) qList.push(MIN_QUALITY);

    let best = null;
    for (const q of qList) {
      const cache = new Map(), compiled = [];
      let prevSrc = null;
      for (let k = 0; k < timeline.length; k++) {
        ensureNotAborted(signal);
        const fr = an.frames[timeline[k].frameIndex];
        const prevOut = compiled[compiled.length - 1];
        if (prevOut && prevSrc && (fr === prevSrc || App.codecs.bytesEqual(fr.signature, prevSrc.signature))) { prevOut.durationMs += timeline[k].durationMs; continue; }
        let enc = cache.get(fr);
        if (!enc) { enc = await encodeCanvasFrameToWebp(fr.bitmap, q, canvas, ctx); cache.set(fr, enc); }
        prevSrc = fr;
        if (prevOut && App.codecs.bytesEqual(prevOut.bitstream, enc.bitstream)) prevOut.durationMs += timeline[k].durationMs;
        else compiled.push({ bitstream: enc.bitstream, hasAlpha: enc.hasAlpha, durationMs: timeline[k].durationMs });
        if (prog && k % 10 === 0) prog(`Codificando WebP (${dim} px · ${Math.round(q * 100)}%) ${k + 1}/${timeline.length}`, 0.2 + 0.78 * ((k + 1) / timeline.length));
      }
      const bytes = useStill ? App.codecs.assembleStillWebp(compiled[0], exifBytes, dim) : App.codecs.assembleAnimatedWebp(compiled, exifBytes, dim);
      best = { bytes, dim, fps, quality: q, frameCount: compiled.length };
      if (bytes.length <= MAX_STICKER_BYTES) break;
    }
    if (!best || best.bytes.length > MAX_STICKER_BYTES) throw new Error("El sticker supera 1 MB incluso en calidad mínima. Acorta el clip o baja resolución/FPS.");

    prog("¡Sticker listo!", 1);
    return {
      webpBytes: best.bytes,
      oggBytes,
      webpBlob: new Blob([best.bytes], { type: "image/webp" }),
      oggBlob: new Blob([oggBytes], { type: "audio/ogg; codecs=opus" }),
      info: {
        kind: an.visual.kind,
        duration: an.duration,
        audioDuration: A.dur,
        fps: an.visual.kind === "image" ? null : best.fps,
        quality: best.quality,
        dimension: best.dim,
        isAnimated: !useStill,
        webpBytes: best.bytes.length,
        oggBytes: oggBytes.length,
        audioKbps: Math.round(bitrate / 1000),
        soundSha256,
        emojis: exifMeta.emojis,
        packName: exifMeta["sticker-pack-name"] || "",
        publisher: exifMeta["sticker-pack-publisher"] || "",
        elapsedMs: Math.round(performance.now() - t0),
      },
    };
  }

  App.engine = {
    LIMITS: { MAX_DIMENSION, MAX_STICKER_BYTES, MAX_AUDIO_BYTES, DIMENSIONS, FPS_OPTIONS },
    inspectVideo,
    inspectImage,
    inspectAudio,
    startMicRecording,
    fetchExternalMedia,
    fetchTikTokAudio: (u, m) => fetchExternalMedia(u, { mode: "audio", preferMusicOnly: m }),
    analyzeMedia,
    buildAudioSticker,
    releaseAnalysis,
  };
})();
