// SonidoSticker Studio - Motor de procesamiento multimedia local
// Usa APIs nativas del navegador: <video>, ImageDecoder, OffscreenCanvas, WebAudio y WebCodecs (AudioEncoder).

(() => {
  const root = (typeof window !== "undefined" ? window : globalThis);
  const App = (root.__SonidoStickerApp__ = root.__SonidoStickerApp__ || {});
  if (App.engine) return;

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

  function rankCombination(dim, fps) {
    return (FPS_WEIGHTS[fps] || 0) + (40 * dim) / 512 - (dim < 192 ? (192 - dim) / 3 : 0);
  }

  function pickCaptureFps(durationSec) {
    if (durationSec <= 10) return 30;
    if (durationSec <= 20) return 25;
    if (durationSec <= 40) return 20;
    if (durationSec <= 80) return 15;
    return 12;
  }

  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function ensureNotAborted(signal) {
    if (signal && signal.aborted) {
      throw new DOMException("Operación cancelada por el usuario.", "AbortError");
    }
  }

  // ------------------------------------------------------------------ renderizado de cuadros y encuadre
  const sourceWidth = (src) => src.videoWidth || src.displayWidth || src.width;
  const sourceHeight = (src) => src.videoHeight || src.displayHeight || src.height;

  // framing: "ajustar" (bordes transparentes) | "rellenar" (recorte cuadrado) | "circulo" (sticker redondo)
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

  // ------------------------------------------------------------------ lectura y captura de video
  function openVideoElement(file) {
    return new Promise((resolve, reject) => {
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      const objectUrl = URL.createObjectURL(file);

      const loadTimeout = setTimeout(() => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error("Se agotó el tiempo de espera al cargar el video."));
      }, 30000);

      video.onloadeddata = async () => {
        clearTimeout(loadTimeout);
        video._ssOffset = Number.isFinite(video.currentTime) ? video.currentTime : 0;
        if (video.readyState < 4) {
          await new Promise((done) => {
            const t = setTimeout(done, 5000);
            video.addEventListener("canplaythrough", () => { clearTimeout(t); done(); }, { once: true });
          });
        }
        // Algunos MP4/WebM ajustan la duración real al saltar cerca del final.
        const seekSafe = (timeSec) => new Promise((done) => {
          const t = setTimeout(done, 3000);
          video.addEventListener("seeked", () => { clearTimeout(t); done(); }, { once: true });
          video.currentTime = timeSec;
        });
        for (let i = 0; i < 8 && Number.isFinite(video.duration); i++) {
          const prevDur = video.duration;
          await seekSafe(Math.max(0, prevDur - 0.01));
          await delay(40);
          if (!(video.duration > prevDur + 0.01)) break;
        }
        await seekSafe(video._ssOffset);
        video._ssBlobUrl = objectUrl;
        resolve(video);
      };

      video.onerror = () => {
        clearTimeout(loadTimeout);
        URL.revokeObjectURL(objectUrl);
        const err = video.error;
        reject(new Error("El navegador no pudo leer el video" + (err ? ` (código ${err.code}: ${err.message || "formato no compatible"})` : "")));
      };

      video.src = objectUrl;
    });
  }

  function seekVideoTo(video, targetSec) {
    return new Promise((resolve, reject) => {
      if (Math.abs(video.currentTime - targetSec) < 0.0005 && video.readyState >= 2) {
        resolve();
        return;
      }
      const timer = setTimeout(() => {
        video.removeEventListener("seeked", onSeeked);
        reject(new Error(`Tiempo agotado al buscar el segundo ${targetSec.toFixed(2)}.`));
      }, 8000);
      function onSeeked() {
        clearTimeout(timer);
        resolve();
      }
      video.addEventListener("seeked", onSeeked, { once: true });
      video.currentTime = targetSec;
    });
  }

  async function inspectVideo(file) {
    const video = await openVideoElement(file);
    try {
      const offset = video._ssOffset || 0;
      const duration = Math.max(0, video.duration - offset);
      return { duration, offset, width: video.videoWidth, height: video.videoHeight };
    } finally {
      URL.revokeObjectURL(video._ssBlobUrl);
      video.removeAttribute("src");
      video.load();
    }
  }

  async function captureVideoBySeek(video, startAbs, durationSec, fps, dim, framing, onProgress, signal) {
    const totalFrames = Math.max(1, Math.round(durationSec * fps));
    const grab = createFrameGrabber(dim, framing);
    const maxSec = Math.max(0, video.duration - 0.001);
    const slots = [];

    for (let i = 0; i < totalFrames; i++) {
      ensureNotAborted(signal);
      // Tomar cada cuadro en el punto medio del intervalo evita saltos al cuadro previo.
      const sampleTime = Math.min(startAbs + (i + 0.5) / fps, maxSec);
      await seekVideoTo(video, sampleTime);
      const item = grab(video);
      item.retained = true;
      slots.push(item);
      if (onProgress && (i % 5 === 0 || i === totalFrames - 1)) {
        onProgress(`Extrayendo cuadros ${i + 1}/${totalFrames}…`, (i + 1) / totalFrames);
      }
    }
    return slots;
  }

  function captureVideoByPlayback(video, startAbs, durationSec, fps, dim, framing, onProgress, signal) {
    return new Promise((resolve, reject) => {
      if (typeof video.requestVideoFrameCallback !== "function") {
        reject(new Error("El navegador no soporta requestVideoFrameCallback."));
        return;
      }
      const totalFrames = Math.max(1, Math.round(durationSec * fps));
      const targets = Array.from({ length: totalFrames }, (_, idx) => startAbs + (idx + 0.5) / fps);
      const endAbs = startAbs + durationSec;
      const slots = new Array(totalFrames);
      const grab = createFrameGrabber(dim, framing);

      let cursor = 0;
      let latest = null;
      let leadCount = 0;
      let finished = false;
      let frameTicks = 0;

      video.style.cssText = "position:fixed;right:0;bottom:0;width:4px;height:4px;opacity:0.01;pointer-events:none;z-index:-1";
      document.body.appendChild(video);

      let watchdog = setTimeout(() => complete(new Error("La reproducción no produjo cuadros.")), 4500);

      function complete(err) {
        if (finished) return;
        finished = true;
        clearTimeout(watchdog);
        video.pause();
        video.remove();
        if (err) {
          const all = new Set(slots.filter(Boolean).concat(latest ? [latest] : []));
          for (const item of all) item.bitmapPromise.then((bmp) => bmp.close()).catch(() => {});
          reject(err);
          return;
        }
        while (cursor < totalFrames && latest) slots[cursor++] = latest;
        if (latest) latest.retained = true;
        resolve(slots);
      }

      function onFrame(_now, meta) {
        if (finished) return;
        if (signal && signal.aborted) {
          complete(new DOMException("Operación cancelada por el usuario.", "AbortError"));
          return;
        }
        clearTimeout(watchdog);
        watchdog = setTimeout(() => complete(new Error("La reproducción del video se detuvo.")), 4500);
        frameTicks++;
        const mediaTime = meta.mediaTime;
        while (cursor < totalFrames && targets[cursor] < mediaTime - 1e-4) {
          if (latest) {
            slots[cursor++] = latest;
            latest.retained = true;
          } else {
            leadCount++;
            cursor++;
          }
        }
        if (latest && !latest.retained) {
          latest.bitmapPromise.then((bmp) => bmp.close()).catch(() => {});
        }
        latest = grab(video);
        if (leadCount > 0) {
          for (let j = 0; j < leadCount; j++) slots[j] = latest;
          latest.retained = true;
          leadCount = 0;
        }
        if (onProgress && frameTicks % 10 === 0) {
          onProgress(`Extrayendo cuadros ${cursor}/${totalFrames}…`, cursor / totalFrames);
        }
        if (cursor >= totalFrames || mediaTime >= endAbs || video.ended) {
          complete();
          return;
        }
        video.requestVideoFrameCallback(onFrame);
      }

      video.addEventListener("ended", () => complete(), { once: true });
      seekVideoTo(video, startAbs)
        .then(() => {
          video.requestVideoFrameCallback(onFrame);
          video.playbackRate = 1;
          return video.play();
        })
        .catch((err) => complete(err));
    });
  }

  async function captureVideoFrames(file, startSec, durationSec, fps, dim, framing, onProgress, signal) {
    let video = await openVideoElement(file);
    try {
      if (!video.videoWidth || !video.videoHeight) {
        throw new Error("El archivo no contiene pista de video visible.");
      }
      const offset = video._ssOffset || 0;
      let slots;
      try {
        slots = await captureVideoBySeek(video, offset + startSec, durationSec, fps, dim, framing, onProgress, signal);
      } catch (seekErr) {
        if (seekErr && seekErr.name === "AbortError") throw seekErr;
        URL.revokeObjectURL(video._ssBlobUrl);
        video.removeAttribute("src");
        video.load();
        video = await openVideoElement(file);
        slots = await captureVideoByPlayback(video, offset + startSec, durationSec, fps, dim, framing, onProgress, signal);
      }

      const resolvedCache = new Map();
      const frames = [];
      for (const slot of slots) {
        if (!resolvedCache.has(slot)) {
          resolvedCache.set(slot, { bitmap: await slot.bitmapPromise, signature: slot.signature });
        }
        frames.push(resolvedCache.get(slot));
      }
      return frames;
    } finally {
      URL.revokeObjectURL(video._ssBlobUrl);
      video.removeAttribute("src");
      video.load();
    }
  }

  // ------------------------------------------------------------------ lectura de GIF / WebP animado / APNG e imágenes
  const animatedMetaCache = new WeakMap();

  function looksAnimatedFormat(file) {
    return /^image\/(gif|webp|png|apng)$/i.test(file.type || "") || /\.(gif|webp|png|apng)$/i.test(file.name || "");
  }

  function guessImageMime(file) {
    if (file.type && file.type.startsWith("image/")) return file.type;
    const ext = (file.name || "").split(".").pop().toLowerCase();
    const map = { gif: "image/gif", webp: "image/webp", png: "image/png", apng: "image/apng", jpg: "image/jpeg", jpeg: "image/jpeg" };
    return map[ext] || "image/gif";
  }

  async function createDecoderForFile(file) {
    if (typeof ImageDecoder === "undefined") {
      throw new Error("Este navegador no soporta ImageDecoder para leer GIFs o animaciones. Usa Chrome o Edge actualizado.");
    }
    const mime = guessImageMime(file);
    if (!(await ImageDecoder.isTypeSupported(mime))) {
      throw new Error(`El navegador no puede decodificar imágenes de tipo ${mime}.`);
    }
    const decoder = new ImageDecoder({ data: await file.arrayBuffer(), type: mime });
    await decoder.completed;
    await decoder.tracks.ready;
    return decoder;
  }

  async function inspectAnimation(file) {
    if (animatedMetaCache.has(file)) return animatedMetaCache.get(file);
    const decoder = await createDecoderForFile(file);
    try {
      const track = decoder.tracks.selectedTrack;
      const frameCount = track ? track.frameCount : 1;
      const durationsMs = [];
      let width = 0;
      let height = 0;
      for (let i = 0; i < frameCount; i++) {
        const { image } = await decoder.decode({ frameIndex: i });
        if (i === 0) {
          width = image.displayWidth;
          height = image.displayHeight;
        }
        const rawMs = image.duration != null ? image.duration / 1000 : 0;
        // Los navegadores muestran en 100 ms cuadros GIF con retraso <= 10 ms.
        durationsMs.push(rawMs > 10 ? rawMs : 100);
        image.close();
      }
      const totalMs = durationsMs.reduce((acc, v) => acc + v, 0);
      const meta = {
        frames: frameCount,
        durationsMs,
        duration: frameCount > 1 ? totalMs / 1000 : 0,
        width,
        height,
        animated: frameCount > 1,
      };
      animatedMetaCache.set(file, meta);
      return meta;
    } finally {
      decoder.close();
    }
  }

  async function captureAnimatedImageFrames(file, durationSec, fps, dim, framing, onProgress, signal) {
    const info = await inspectAnimation(file);
    const cumMs = [];
    let running = 0;
    for (const ms of info.durationsMs) {
      running += ms;
      cumMs.push(running);
    }
    const cycleMs = running || 1;
    const totalSlots = Math.max(1, Math.round(durationSec * fps));
    const slotIndices = [];
    for (let i = 0; i < totalSlots; i++) {
      const sampleMs = (((i + 0.5) * 1000) / fps) % cycleMs;
      let frameIdx = 0;
      while (frameIdx < cumMs.length - 1 && cumMs[frameIdx] <= sampleMs) frameIdx++;
      slotIndices.push(frameIdx);
    }

    const uniqueIndices = [...new Set(slotIndices)].sort((a, b) => a - b);
    const grab = createFrameGrabber(dim, framing);
    const decodedMap = new Map();
    const decoder = await createDecoderForFile(file);

    try {
      for (let j = 0; j < uniqueIndices.length; j++) {
        ensureNotAborted(signal);
        const targetIdx = uniqueIndices[j];
        const { image } = await decoder.decode({ frameIndex: targetIdx });
        const snap = grab(image);
        image.close();
        decodedMap.set(targetIdx, { bitmap: await snap.bitmapPromise, signature: snap.signature });
        if (onProgress && (j % 5 === 0 || j === uniqueIndices.length - 1)) {
          onProgress(`Leyendo cuadros de animación ${j + 1}/${uniqueIndices.length}…`, (j + 1) / uniqueIndices.length);
        }
      }
    } catch (err) {
      for (const entry of decodedMap.values()) {
        try { entry.bitmap.close(); } catch (_e) {}
      }
      throw err;
    } finally {
      decoder.close();
    }

    return slotIndices.map((idx) => decodedMap.get(idx));
  }

  async function inspectImage(file) {
    let bmp;
    try {
      bmp = await createImageBitmap(file);
    } catch (err) {
      throw new Error("No se pudo abrir la imagen (" + (err && err.message ? err.message : err) + ").");
    }
    const result = { width: bmp.width, height: bmp.height, animated: false, frames: 1, duration: 0 };
    bmp.close();
    if (looksAnimatedFormat(file) && typeof ImageDecoder !== "undefined") {
      try {
        const anim = await inspectAnimation(file);
        if (anim.animated) {
          result.animated = true;
          result.frames = anim.frames;
          result.duration = anim.duration;
        }
      } catch (_e) { /* se procesará como fija */ }
    }
    return result;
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

  // ------------------------------------------------------------------ línea de tiempo y codificación WebP
  function stretchOrTrimFrames(capturedFrames, capturedDur, targetDur, fps, fitMode) {
    const count = Math.max(1, Math.round(targetDur * fps));
    if (count === capturedFrames.length) return capturedFrames;
    const output = new Array(count);
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / fps;
      const mapped = fitMode === "repetir" ? t % capturedDur : Math.min(t, capturedDur);
      const srcIdx = Math.max(0, Math.min(capturedFrames.length - 1, Math.floor(mapped * fps)));
      output[i] = capturedFrames[srcIdx];
    }
    return output;
  }

  function scheduleOutputFrames(capturedCount, durationSec, targetFps, captureFps) {
    const totalMs = Math.round(durationSec * 1000);
    const count = Math.max(1, Math.round(durationSec * targetFps));
    const plan = [];
    for (let k = 0; k < count; k++) {
      const tStart = Math.round((k * 1000) / targetFps);
      const tEnd = k === count - 1 ? totalMs : Math.min(totalMs, Math.round(((k + 1) * 1000) / targetFps));
      const frameIndex = Math.min(capturedCount - 1, Math.round((k * captureFps) / targetFps));
      plan.push({ frameIndex, durationMs: Math.max(App.codecs.MIN_ANIM_FRAME_MS, tEnd - tStart) });
    }
    return plan;
  }

  async function encodeCanvasFrameToWebp(bitmap, quality, canvas, ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await canvas.convertToBlob({ type: "image/webp", quality });
    if (blob.type !== "image/webp") {
      throw new Error(`El navegador no codifica en WebP (devolvió ${blob.type}). Usa Chrome, Brave o Edge.`);
    }
    const rawBytes = new Uint8Array(await blob.arrayBuffer());
    return App.codecs.extractWebpFrameBitstream(rawBytes);
  }

  function interpolateSampleBytes(analysis, dim, quality) {
    const table = analysis.sampleSizes && analysis.sampleSizes[dim];
    if (!table) return 0;
    if (table[quality] != null) return table[quality];
    const keys = Object.keys(table).map(Number).sort((a, b) => a - b);
    if (quality <= keys[0]) return table[keys[0]];
    if (quality >= keys[keys.length - 1]) return table[keys[keys.length - 1]];
    for (let i = 0; i < keys.length - 1; i++) {
      if (quality >= keys[i] && quality <= keys[i + 1]) {
        const frac = (quality - keys[i]) / (keys[i + 1] - keys[i]);
        return table[keys[i]] + frac * (table[keys[i + 1]] - table[keys[i]]);
      }
    }
    return 0;
  }

  async function encodeStickerWebp(analysis, dim, fps, exifMeta, { onProgress, signal, syncOffsetMs = 0, still = false }) {
    const { frames, duration, captureFps } = analysis;
    const canvas = new OffscreenCanvas(dim, dim);
    const ctx = canvas.getContext("2d");
    const timeline = scheduleOutputFrames(frames.length, duration, fps, captureFps);
    const qStart = DEFAULT_QUALITY_BY_DIM[dim] || 0.5;

    const qualityLevels = [];
    for (let q = qStart; q >= MIN_QUALITY - 1e-9; q -= 0.1) qualityLevels.push(+q.toFixed(2));
    if (qualityLevels[qualityLevels.length - 1] > MIN_QUALITY) qualityLevels.push(MIN_QUALITY);

    const exifBytes = App.codecs.buildStickerExif(exifMeta);
    let candidate = null;

    for (let qi = 0; qi < qualityLevels.length; qi++) {
      const q = qualityLevels[qi];
      if (candidate && analysis.sampleSizes && qi < qualityLevels.length - 1) {
        const ratio = interpolateSampleBytes(analysis, dim, q) / interpolateSampleBytes(analysis, dim, candidate.quality);
        if (ratio > 0 && candidate.bytes.length * ratio > MAX_STICKER_BYTES * 0.98) {
          continue;
        }
      }

      const frameCache = new Map();
      const compiledFrames = [];
      let prevSrcFrame = null;

      for (let k = 0; k < timeline.length; k++) {
        ensureNotAborted(signal);
        const srcFrame = frames[timeline[k].frameIndex];
        const prevOut = compiledFrames[compiledFrames.length - 1];

        if (prevOut && prevSrcFrame && (srcFrame === prevSrcFrame || App.codecs.bytesEqual(srcFrame.signature, prevSrcFrame.signature))) {
          prevOut.durationMs += timeline[k].durationMs;
          continue;
        }

        let encoded = frameCache.get(srcFrame);
        if (!encoded) {
          encoded = await encodeCanvasFrameToWebp(srcFrame.bitmap, q, canvas, ctx);
          frameCache.set(srcFrame, encoded);
        }
        prevSrcFrame = srcFrame;

        if (prevOut && App.codecs.bytesEqual(prevOut.bitstream, encoded.bitstream)) {
          prevOut.durationMs += timeline[k].durationMs;
        } else {
          compiledFrames.push({
            bitstream: encoded.bitstream,
            hasAlpha: encoded.hasAlpha,
            durationMs: timeline[k].durationMs,
          });
        }

        if (onProgress && k % 10 === 0) {
          onProgress(`Codificando sticker (${dim} px · ${fps} fps · calidad ${Math.round(q * 100)}%) ${k + 1}/${timeline.length}`, (k + 1) / timeline.length);
        }
      }

      if (syncOffsetMs > 0 && !still && compiledFrames.length > 0) {
        compiledFrames[0] = { ...compiledFrames[0], durationMs: compiledFrames[0].durationMs + syncOffsetMs };
      }

      const bytes = still
        ? App.codecs.assembleStillWebp(compiledFrames[0], exifBytes, dim)
        : App.codecs.assembleAnimatedWebp(compiledFrames, exifBytes, dim);

      candidate = { bytes, dim, fps, quality: q, frameCount: compiledFrames.length };
      if (bytes.length <= MAX_STICKER_BYTES) break;
    }

    if (!candidate || candidate.bytes.length > MAX_STICKER_BYTES) {
      const kb = candidate ? Math.round(candidate.bytes.length / 1000) : ">1000";
      throw new Error(`El sticker pesa ${kb} KB incluso con calidad mínima (límite 1 MB). Reduce la resolución, los FPS o la duración.`);
    }
    return candidate;
  }

  // ------------------------------------------------------------------ audio: decodificación, forma de onda y Opus
  const decodedAudioCache = new WeakMap();

  function decodeAudioSource(file) {
    if (!decodedAudioCache.has(file)) {
      const promise = (async () => {
        const buffer = await file.arrayBuffer();
        try {
          const ctx = new OfflineAudioContext(1, SAMPLE_RATE, SAMPLE_RATE);
          return await ctx.decodeAudioData(buffer);
        } catch (err) {
          throw new Error("No se pudo decodificar el audio. Verifica que el archivo tenga sonido (" + (err && err.message ? err.message : err) + ").");
        }
      })();
      promise.catch(() => decodedAudioCache.delete(file));
      decodedAudioCache.set(file, promise);
    }
    return decodedAudioCache.get(file);
  }

  async function inspectAudio(file, bucketCount = 1200) {
    const audioBuffer = await decodeAudioSource(file);
    const channels = Array.from({ length: audioBuffer.numberOfChannels }, (_, c) => audioBuffer.getChannelData(c));
    const samplesPerBucket = Math.max(1, Math.floor(audioBuffer.length / bucketCount));
    const peaks = new Float32Array(Math.ceil(audioBuffer.length / samplesPerBucket));
    let globalPeak = 0;

    for (let b = 0; b < peaks.length; b++) {
      let localMax = 0;
      const limit = Math.min(audioBuffer.length, (b + 1) * samplesPerBucket);
      for (const ch of channels) {
        for (let i = b * samplesPerBucket; i < limit; i += 4) {
          const mag = Math.abs(ch[i]);
          if (mag > localMax) localMax = mag;
        }
      }
      peaks[b] = localMax;
      if (localMax > globalPeak) globalPeak = localMax;
    }

    return {
      duration: audioBuffer.duration,
      channels: audioBuffer.numberOfChannels,
      peaks,
      peakMax: globalPeak,
    };
  }

  async function renderAudioSegment(file, startSec, durationSec, { fadeEdgeMs = 0, normalize = false } = {}) {
    const decoded = await decodeAudioSource(file);
    if (decoded.duration < startSec + 0.05) {
      throw new Error(`El audio dura ${decoded.duration.toFixed(2)} s y el recorte inicia en ${startSec.toFixed(2)} s.`);
    }
    const sampleCount = Math.max(1, Math.round(durationSec * SAMPLE_RATE));
    const offline = new OfflineAudioContext(1, sampleCount, SAMPLE_RATE);
    const sourceNode = offline.createBufferSource();
    sourceNode.buffer = decoded;
    sourceNode.connect(offline.destination);
    sourceNode.start(0, startSec, durationSec);

    const rendered = await offline.startRendering();
    const pcm = new Float32Array(rendered.getChannelData(0));

    // Normalización opcional segura (objetivo -1 dB ≈ 0.89 sin amplificar ruido puro)
    if (normalize) {
      let maxAmp = 0;
      for (let i = 0; i < pcm.length; i++) {
        const a = Math.abs(pcm[i]);
        if (a > maxAmp) maxAmp = a;
      }
      if (maxAmp > 0.005 && maxAmp < 0.88) {
        const gain = Math.min(8, 0.89 / maxAmp);
        for (let i = 0; i < pcm.length; i++) {
          pcm[i] = Math.max(-0.99, Math.min(0.99, pcm[i] * gain));
        }
      }
    }

    // Suavizado en los bordes para evitar chasquidos al cortar
    if (fadeEdgeMs > 0) {
      const fadeSamples = Math.min(Math.floor(pcm.length / 2), Math.round((fadeEdgeMs / 1000) * SAMPLE_RATE));
      for (let i = 0; i < fadeSamples; i++) {
        const weight = i / fadeSamples;
        pcm[i] *= weight;
        pcm[pcm.length - 1 - i] *= weight;
      }
    }

    return pcm;
  }

  async function encodePcmToOpus(pcmFloat32, bitrate = 32000) {
    if (typeof AudioEncoder === "undefined") {
      throw new Error("Este navegador no dispone de WebCodecs (AudioEncoder). Usa Chrome, Brave o Edge actualizado.");
    }

    const baseCfg = { codec: "opus", sampleRate: SAMPLE_RATE, numberOfChannels: 1, bitrate };
    const profiles = [
      { ...baseCfg, bitrateMode: "variable", opus: { frameDuration: 20000, complexity: 10, application: "voip", signal: "voice" } },
      { ...baseCfg, bitrateMode: "variable", opus: { frameDuration: 20000 } },
      baseCfg,
    ];

    let chosenCfg = null;
    for (const cfg of profiles) {
      try {
        const support = await AudioEncoder.isConfigSupported(cfg);
        if (support && support.supported) {
          chosenCfg = cfg;
          break;
        }
      } catch (_e) { /* probar siguiente */ }
    }
    if (!chosenCfg) throw new Error("El navegador no puede codificar audio en formato Opus.");

    const packets = [];
    let codecDesc = null;
    let fatalError = null;

    const encoder = new AudioEncoder({
      output: (chunk, metadata) => {
        const pkt = new Uint8Array(chunk.byteLength);
        chunk.copyTo(pkt);
        packets.push(pkt);
        if (!codecDesc && metadata && metadata.decoderConfig && metadata.decoderConfig.description) {
          const d = metadata.decoderConfig.description;
          codecDesc = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
        }
      },
      error: (err) => {
        fatalError = err;
      },
    });

    encoder.configure(chosenCfg);
    const CHUNK_SAMPLES = 960 * 50;
    for (let offset = 0; offset < pcmFloat32.length; offset += CHUNK_SAMPLES) {
      const length = Math.min(CHUNK_SAMPLES, pcmFloat32.length - offset);
      const slice = new Float32Array(pcmFloat32.subarray(offset, offset + length));
      const audioData = new AudioData({
        format: "f32-planar",
        sampleRate: SAMPLE_RATE,
        numberOfFrames: length,
        numberOfChannels: 1,
        timestamp: Math.round((offset / SAMPLE_RATE) * 1e6),
        data: slice,
      });
      encoder.encode(audioData);
      audioData.close();
    }

    await encoder.flush();
    encoder.close();
    if (fatalError) throw fatalError;

    let preSkip = 312;
    if (codecDesc && codecDesc.length >= 12 && String.fromCharCode(...codecDesc.subarray(0, 8)) === "OpusHead") {
      preSkip = codecDesc[10] | (codecDesc[11] << 8);
    }
    return { packets, preSkip };
  }

  async function verifyOggPlayable(oggBytes) {
    try {
      const ctx = new OfflineAudioContext(1, SAMPLE_RATE, SAMPLE_RATE);
      const buf = await ctx.decodeAudioData(oggBytes.slice().buffer);
      return { ok: true, duration: +buf.duration.toFixed(3) };
    } catch (err) {
      return { ok: false, error: String(err && err.message ? err.message : err) };
    }
  }

  // ------------------------------------------------------------------ grabador de micrófono opcional
  async function startMicRecording() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("Tu navegador no permite grabar audio desde el micrófono aquí.");
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mimeCandidates = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/webm", ""];
    const chosenMime = mimeCandidates.find((m) => !m || (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m))) || "";
    const recorder = chosenMime ? new MediaRecorder(stream, { mimeType: chosenMime }) : new MediaRecorder(stream);
    const chunks = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const stop = () => new Promise((resolve, reject) => {
      recorder.onerror = (ev) => {
        stream.getTracks().forEach((tr) => tr.stop());
        reject(ev.error || new Error("Error durante la grabación de voz."));
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const type = recorder.mimeType || chosenMime || "audio/webm";
        const ext = type.includes("ogg") ? "ogg" : "webm";
        const blob = new Blob(chunks, { type });
        const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(11, 19);
        const file = new File([blob], `grabacion-voz-${stamp}.${ext}`, { type });
        resolve(file);
      };
      if (recorder.state !== "inactive") recorder.stop();
      else {
        stream.getTracks().forEach((tr) => tr.stop());
        reject(new Error("La grabación ya estaba detenida."));
      }
    });

    const cancel = () => {
      try { if (recorder.state !== "inactive") recorder.stop(); } catch (_e) {}
      stream.getTracks().forEach((tr) => tr.stop());
    };

    recorder.start(150);
    return { stop, cancel };
  }

  // ------------------------------------------------------------------ API principal: analizar y construir
  function releaseAnalysis(analysis) {
    if (!analysis || !analysis.frames) return;
    for (const frame of new Set(analysis.frames)) {
      try { frame.bitmap.close(); } catch (_e) {}
    }
    analysis.frames = null;
  }

  async function analyzeMedia({ visual, audio, framing = "ajustar", fit = "repetir", onProgress, signal }) {
    const progress = onProgress || (() => {});
    const startedAt = performance.now();
    const visualDur = visual.kind === "image" ? audio.dur : visual.dur;
    const stickerDur = visual.kind === "image" || fit !== "independiente" ? audio.dur : visualDur;
    const captureDur = Math.min(visualDur, stickerDur);

    const baseInfo = { visual, audio, framing, fit, duration: stickerDur, visualDuration: visualDur };

    if (visual.kind === "image") {
      progress("Procesando imagen…", 0.35);
      const singleFrame = await captureStillImage(visual.file, MAX_DIMENSION, framing);
      const cells = DIMENSIONS.map((dim) => ({ dim, fps: 1, status: "ok", rank: dim }));
      progress("Imagen lista", 1);
      return {
        ...baseInfo,
        frames: [singleFrame],
        captureFps: 1,
        captureDim: MAX_DIMENSION,
        cells,
        recommended: cells[0],
        elapsedMs: Math.round(performance.now() - startedAt),
      };
    }

    const captureFps = pickCaptureFps(stickerDur);
    const estSlotCount = Math.max(1, Math.ceil(captureDur * captureFps));
    const captureDim = Math.max(64, Math.min(MAX_DIMENSION, Math.floor(Math.sqrt(CAPTURE_RAM_BUDGET / (4 * estSlotCount)))));

    const rawFrames = visual.kind === "gif"
      ? await captureAnimatedImageFrames(visual.file, captureDur, captureFps, captureDim, framing, (txt, p) => progress(txt, p * 0.78), signal)
      : await captureVideoFrames(visual.file, visual.start || 0, captureDur, captureFps, captureDim, framing, (txt, p) => progress(txt, p * 0.78), signal);

    const frames = stretchOrTrimFrames(rawFrames, captureDur, stickerDur, captureFps, fit);

    try {
      const allowedDims = DIMENSIONS.filter((d) => d <= captureDim);
      const allowedFps = FPS_OPTIONS.filter((f) => f <= captureFps);

      const distinctCounts = {};
      for (const fpsVal of allowedFps) {
        const plan = scheduleOutputFrames(frames.length, stickerDur, fpsVal, captureFps);
        let unique = 0;
        for (let k = 0; k < plan.length; k++) {
          const cur = frames[plan[k].frameIndex];
          const prev = k > 0 ? frames[plan[k - 1].frameIndex] : null;
          if (!prev || (cur !== prev && !App.codecs.bytesEqual(cur.signature, prev.signature))) unique++;
        }
        distinctCounts[fpsVal] = unique;
      }

      const uniqueFrames = [];
      for (let i = 0; i < frames.length; i++) {
        if (i === 0 || (frames[i] !== frames[i - 1] && !App.codecs.bytesEqual(frames[i].signature, frames[i - 1].signature))) {
          uniqueFrames.push(frames[i]);
        }
      }

      const sampleCount = Math.min(24, uniqueFrames.length);
      const sampleSet = Array.from({ length: sampleCount }, (_, idx) => {
        const pos = Math.floor(((idx + ((idx * 0.6180339) % 1)) * uniqueFrames.length) / sampleCount);
        return uniqueFrames[Math.min(uniqueFrames.length - 1, pos)];
      });

      const sampleSizes = {};
      let completedDims = 0;
      for (const dim of allowedDims) {
        const canvas = new OffscreenCanvas(dim, dim);
        const ctx = canvas.getContext("2d");
        sampleSizes[dim] = {};
        for (const q of [DEFAULT_QUALITY_BY_DIM[dim], 0.35, MIN_QUALITY]) {
          if (sampleSizes[dim][q] != null) continue;
          let sum = 0;
          for (const frame of sampleSet) {
            ensureNotAborted(signal);
            sum += (await encodeCanvasFrameToWebp(frame.bitmap, q, canvas, ctx)).bitstream.length;
          }
          sampleSizes[dim][q] = sum / Math.max(1, sampleSet.length);
        }
        completedDims++;
        progress("Estimando combinaciones de tamaño…", 0.78 + (0.22 * completedDims) / allowedDims.length);
      }

      const ANMF_OVERHEAD = 32;
      const cells = [];
      for (const dim of DIMENSIONS) {
        for (const fpsVal of FPS_OPTIONS) {
          if (!sampleSizes[dim] || distinctCounts[fpsVal] == null) {
            cells.push({ dim, fps: fpsVal, status: "unavailable" });
            continue;
          }
          const nUnique = distinctCounts[fpsVal];
          const estNormal = (sampleSizes[dim][DEFAULT_QUALITY_BY_DIM[dim]] + ANMF_OVERHEAD) * nUnique + 420;
          const estLowest = (sampleSizes[dim][MIN_QUALITY] + ANMF_OVERHEAD) * nUnique + 420;
          const status = estNormal <= SAFE_ESTIMATE_BYTES ? "ok" : estLowest <= SAFE_ESTIMATE_BYTES ? "low" : "over";
          cells.push({
            dim,
            fps: fpsVal,
            estBytes: Math.round(estNormal),
            estMinBytes: Math.round(estLowest),
            status,
            rank: rankCombination(dim, fpsVal),
          });
        }
      }

      const pickBest = (st) => cells.filter((c) => c.status === st).sort((a, b) => b.rank - a.rank)[0];
      const recommended = pickBest("ok") || pickBest("low") || null;

      progress("Opciones listas", 1);
      return {
        ...baseInfo,
        frames,
        captureFps,
        captureDim,
        sampleSizes,
        distinctCounts,
        cells,
        recommended,
        elapsedMs: Math.round(performance.now() - startedAt),
      };
    } catch (err) {
      releaseAnalysis({ frames });
      throw err;
    }
  }

  async function buildAudioSticker(analysis, {
    dim,
    fps,
    audio = null,
    syncOffsetMs = 0,
    still = false,
    normalizeAudio = false,
    packName = "",
    publisher = "",
    emojis = ["🔊"],
    onProgress,
    signal,
  }) {
    if (!analysis || !analysis.frames) {
      throw new Error("Primero calcula las opciones del recorte.");
    }
    const progress = onProgress || (() => {});
    const startedAt = performance.now();
    const clampedSync = Math.max(0, Math.min(1000, Math.round(+syncOffsetMs || 0)));
    const useStill = !!still && analysis.visual.kind === "image";
    const audioSpec = audio || analysis.audio;

    if (analysis.visual.kind === "image" || analysis.fit !== "independiente") {
      if (Math.abs(audioSpec.dur - analysis.audio.dur) > 0.002) {
        throw new Error("La duración del audio cambió: vuelve a calcular las opciones.");
      }
    }

    const bitrate = Math.max(12000, Math.min(32000, Math.floor((0.9 * MAX_AUDIO_BYTES * 8) / audioSpec.dur)));
    if ((bitrate / 8) * audioSpec.dur > 0.97 * MAX_AUDIO_BYTES) {
      const maxMin = Math.floor((0.9 * MAX_AUDIO_BYTES * 8) / 12000 / 60);
      throw new Error(`Con ${Math.round(audioSpec.dur)} s el audio supera el límite de 1 MB de WhatsApp (máx. aprox. ${maxMin} minutos).`);
    }

    progress("Extrayendo pista de audio…", 0.04);
    const fadeEdgeMs = audioSpec.file !== analysis.visual.file ? 8 : 0;
    const pcm = await renderAudioSegment(audioSpec.file, audioSpec.start, audioSpec.dur, {
      fadeEdgeMs,
      normalize: !!normalizeAudio,
    });
    ensureNotAborted(signal);

    progress("Codificando audio Opus…", 0.12);
    const { packets, preSkip } = await encodePcmToOpus(pcm, bitrate);
    const oggBytes = App.codecs.assembleOggOpus(packets, preSkip, pcm.length);
    if (oggBytes.length > MAX_AUDIO_BYTES) {
      throw new Error(`El audio generado pesa ${Math.round(oggBytes.length / 1000)} KB (el máximo es 1000 KB).`);
    }

    const audioCheck = await verifyOggPlayable(oggBytes);
    if (!audioCheck.ok) {
      throw new Error("El audio Ogg/Opus generado no es reproducible: " + audioCheck.error);
    }

    const soundSha256 = await App.codecs.sha256Base64(oggBytes);
    const exifMeta = await App.codecs.createStickerMetadata({ packName, publisher, emojis, soundSha256 });

    const webpResult = await encodeStickerWebp(analysis, dim, fps, exifMeta, {
      onProgress: (txt, frac) => progress(txt, 0.18 + frac * 0.8),
      signal,
      syncOffsetMs: clampedSync,
      still: useStill,
    });

    const cell = analysis.cells.find((c) => c.dim === dim && c.fps === fps);
    const info = {
      kind: analysis.visual.kind,
      fit: analysis.fit,
      duration: analysis.duration,
      audioDuration: audioSpec.dur,
      audioSeconds: Math.max(1, Math.round(audioSpec.dur)),
      fps: analysis.visual.kind === "image" ? null : webpResult.fps,
      quality: webpResult.quality,
      dimension: webpResult.dim,
      frameCount: webpResult.frameCount,
      isAnimated: !useStill,
      syncOffsetMs: clampedSync,
      webpBytes: webpResult.bytes.length,
      estimatedBytes: cell ? cell.estBytes : null,
      oggBytes: oggBytes.length,
      audioKbps: Math.round(bitrate / 1000),
      soundSha256,
      packName: exifMeta["sticker-pack-name"] || "",
      publisher: exifMeta["sticker-pack-publisher"] || "",
      emojis: exifMeta.emojis,
      elapsedMs: Math.round(performance.now() - startedAt),
    };

    progress("Sticker listo", 1);
    return {
      webpBlob: new Blob([webpResult.bytes], { type: "image/webp" }),
      oggBlob: new Blob([oggBytes], { type: "audio/ogg; codecs=opus" }),
      info,
    };
  }

  async function checkBrowserCapabilities() {
    const caps = {
      offscreenCanvas: typeof OffscreenCanvas !== "undefined",
      imageDecoder: typeof ImageDecoder !== "undefined",
      webCodecsAudio: typeof AudioEncoder !== "undefined",
      microphone: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && typeof MediaRecorder !== "undefined"),
      webpEncoding: false,
      opusEncoding: false,
    };
    try {
      const c = new OffscreenCanvas(8, 8);
      c.getContext("2d").fillRect(0, 0, 4, 4);
      const b = await c.convertToBlob({ type: "image/webp", quality: 0.6 });
      caps.webpEncoding = b.type === "image/webp";
    } catch (_e) {
      caps.webpEncoding = false;
    }
    if (caps.webCodecsAudio) {
      try {
        const res = await AudioEncoder.isConfigSupported({ codec: "opus", sampleRate: SAMPLE_RATE, numberOfChannels: 1, bitrate: 32000 });
        caps.opusEncoding = !!(res && res.supported);
      } catch (_e) {
        caps.opusEncoding = false;
      }
    }
    return caps;
  }

  App.engine = {
    LIMITS: { MAX_DIMENSION, MAX_STICKER_BYTES, MAX_AUDIO_BYTES, DIMENSIONS, FPS_OPTIONS },
    looksAnimatedFormat,
    inspectVideo,
    inspectAnimation,
    inspectImage,
    inspectAudio,
    startMicRecording,
    analyzeMedia,
    buildAudioSticker,
    releaseAnalysis,
    checkBrowserCapabilities,
  };
})();
