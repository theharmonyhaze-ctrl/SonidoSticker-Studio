// SonidoSticker Studio - Empaquetadores binarios puros (WebP animado/estático + EXIF TIFF + Ogg/Opus)
// Implementación 100% local sin dependencias externas, basada en las especificaciones RIFF/WebP, TIFF y RFC 3533/6716/7845.

(() => {
  const root = (typeof window !== "undefined" ? window : globalThis);
  const App = (root.__SonidoStickerApp__ = root.__SonidoStickerApp__ || {});
  if (App.codecs) return;

  const utf8 = new TextEncoder();
  const OPUS_RATE = 48000;
  const MIN_ANIM_FRAME_MS = 8;

  // ------------------------------------------------------------------ utilidades de bytes
  function joinBuffers(arrays) {
    let total = 0;
    for (const arr of arrays) total += arr.length;
    const merged = new Uint8Array(total);
    let pos = 0;
    for (const arr of arrays) {
      merged.set(arr, pos);
      pos += arr.length;
    }
    return merged;
  }

  function writeU24LE(target, offset, value) {
    target[offset] = value & 0xff;
    target[offset + 1] = (value >>> 8) & 0xff;
    target[offset + 2] = (value >>> 16) & 0xff;
  }

  function fourCCAt(bytes, offset) {
    return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
  }

  function bytesEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  function bytesToBase64(bytes) {
    const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let binary = "";
    const step = 0x8000;
    for (let i = 0; i < view.length; i += step) {
      binary += String.fromCharCode.apply(null, view.subarray(i, i + step));
    }
    return btoa(binary);
  }

  async function sha256Base64(bytes) {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return bytesToBase64(new Uint8Array(digest));
  }

  // ------------------------------------------------------------------ contenedor RIFF / WebP
  function makeRiffChunk(fourCC, payload) {
    const padding = payload.length & 1;
    const block = new Uint8Array(8 + payload.length + padding);
    block.set(utf8.encode(fourCC), 0);
    new DataView(block.buffer).setUint32(4, payload.length, true);
    block.set(payload, 8);
    return block;
  }

  function parseWebpChunks(bytes) {
    if (bytes.length < 12 || fourCCAt(bytes, 0) !== "RIFF" || fourCCAt(bytes, 8) !== "WEBP") {
      throw new Error("El contenedor generado no es un archivo WebP válido.");
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const list = [];
    let cursor = 12;
    while (cursor + 8 <= bytes.length) {
      const id = fourCCAt(bytes, cursor);
      const size = view.getUint32(cursor + 4, true);
      const end = cursor + 8 + size;
      if (end > bytes.length) break;
      list.push({ id, data: bytes.subarray(cursor + 8, end) });
      cursor = end + (size & 1);
    }
    return list;
  }

  function extractWebpFrameBitstream(webpBytes) {
    const imageChunks = parseWebpChunks(webpBytes).filter(
      (c) => c.id === "ALPH" || c.id === "VP8 " || c.id === "VP8L"
    );
    const hasCore = imageChunks.some((c) => c.id === "VP8 " || c.id === "VP8L");
    if (!hasCore) throw new Error("El cuadro WebP no contiene datos de imagen VP8/VP8L.");
    const bitstream = joinBuffers(imageChunks.map((c) => makeRiffChunk(c.id, c.data)));
    const hasAlpha = imageChunks.some((c) => c.id === "ALPH" || c.id === "VP8L");
    return { bitstream, hasAlpha };
  }

  function wrapRiffWebp(chunks) {
    const body = joinBuffers(chunks);
    const header = new Uint8Array(12);
    header.set(utf8.encode("RIFF"), 0);
    new DataView(header.buffer).setUint32(4, 4 + body.length, true);
    header.set(utf8.encode("WEBP"), 8);
    return joinBuffers([header, body]);
  }

  // Construye bloque EXIF en formato TIFF Big-Endian con etiqueta 0x5741 ("WA") para metadatos de sticker.
  function buildStickerExif(metadataObj) {
    const jsonBytes = utf8.encode(JSON.stringify(metadataObj));
    const exif = new Uint8Array(26 + jsonBytes.length);
    const view = new DataView(exif.buffer);
    // Cabecera TIFF Big-Endian ("MM", 42, primer IFD en offset 8)
    exif[0] = 0x4d;
    exif[1] = 0x4d;
    exif[2] = 0x00;
    exif[3] = 0x2a;
    view.setUint32(4, 8, false);
    // IFD: 1 entrada -> Tag 0x5741, Tipo 7 (UNDEFINED), Longitud, Offset 26
    view.setUint16(8, 1, false);
    view.setUint16(10, 0x5741, false);
    view.setUint16(12, 7, false);
    view.setUint32(14, jsonBytes.length, false);
    view.setUint32(18, 26, false);
    // Siguiente IFD = 0
    view.setUint32(22, 0, false);
    exif.set(jsonBytes, 26);
    return exif;
  }

  function assembleAnimatedWebp(frames, exifBytes, dimension = 512) {
    if (!frames || frames.length === 0) throw new Error("No hay cuadros para ensamblar el WebP animado.");
    const usesAlpha = frames.some((f) => f.hasAlpha);
    const vp8x = new Uint8Array(10);
    vp8x[0] = 0x02 | (usesAlpha ? 0x10 : 0) | (exifBytes ? 0x08 : 0);
    writeU24LE(vp8x, 4, dimension - 1);
    writeU24LE(vp8x, 7, dimension - 1);

    // ANIM: fondo transparente (BGRA 0,0,0,0) y bucle infinito (0)
    const anim = new Uint8Array(6);
    const sections = [makeRiffChunk("VP8X", vp8x), makeRiffChunk("ANIM", anim)];

    for (const frame of frames) {
      const anmfHeader = new Uint8Array(16);
      writeU24LE(anmfHeader, 0, 0);
      writeU24LE(anmfHeader, 3, 0);
      writeU24LE(anmfHeader, 6, dimension - 1);
      writeU24LE(anmfHeader, 9, dimension - 1);
      const clampedMs = Math.max(MIN_ANIM_FRAME_MS, Math.min(0xffffff, Math.round(frame.durationMs)));
      writeU24LE(anmfHeader, 12, clampedMs);
      // Bit 1 (0x02) = no mezclar alfa con cuadro previo; bit 0 = sin descarte
      anmfHeader[15] = 0x02;
      sections.push(makeRiffChunk("ANMF", joinBuffers([anmfHeader, frame.bitstream])));
    }

    if (exifBytes) sections.push(makeRiffChunk("EXIF", exifBytes));
    return wrapRiffWebp(sections);
  }

  function assembleStillWebp(frame, exifBytes, dimension = 512) {
    const vp8x = new Uint8Array(10);
    vp8x[0] = (frame.hasAlpha ? 0x10 : 0) | (exifBytes ? 0x08 : 0);
    writeU24LE(vp8x, 4, dimension - 1);
    writeU24LE(vp8x, 7, dimension - 1);

    const sections = [makeRiffChunk("VP8X", vp8x), frame.bitstream];
    if (exifBytes) sections.push(makeRiffChunk("EXIF", exifBytes));
    return wrapRiffWebp(sections);
  }

  async function computePackUuid(packName, publisher) {
    if (!packName && !publisher) return crypto.randomUUID();
    const seed = utf8.encode(`sonidosticker-studio|${packName}|${publisher}`);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", seed));
    const hex = Array.from(digest.subarray(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
  }

  function normalizeEmojis(raw) {
    if (Array.isArray(raw)) {
      const cleaned = raw.map((x) => String(x || "").trim()).filter(Boolean);
      return cleaned.length ? cleaned.slice(0, 3) : ["🔊"];
    }
    const txt = String(raw || "").trim();
    return txt ? [txt] : ["🔊"];
  }

  async function createStickerMetadata({ packName = "", publisher = "", emojis = ["🔊"], soundSha256 }) {
    const cleanPack = String(packName || "").trim().slice(0, 128);
    const cleanPub = String(publisher || "").trim().slice(0, 128);
    const meta = {
      "sticker-pack-id": await computePackUuid(cleanPack, cleanPub),
    };
    if (cleanPack) meta["sticker-pack-name"] = cleanPack;
    if (cleanPub) meta["sticker-pack-publisher"] = cleanPub;
    meta.emojis = normalizeEmojis(emojis);
    if (soundSha256) meta["sound-sha256"] = soundSha256;
    return meta;
  }

  async function replaceWebpMetadata(webpBlob, { packName = "", publisher = "", emojis = ["🔊"], soundSha256 }) {
    const raw = new Uint8Array(await webpBlob.arrayBuffer());
    const kept = parseWebpChunks(raw).filter((c) => c.id !== "EXIF");
    const vp8xChunk = kept.find((c) => c.id === "VP8X");
    if (vp8xChunk) {
      const copy = new Uint8Array(vp8xChunk.data);
      copy[0] |= 0x08;
      vp8xChunk.data = copy;
    }
    const meta = await createStickerMetadata({ packName, publisher, emojis, soundSha256 });
    const exifChunk = makeRiffChunk("EXIF", buildStickerExif(meta));
    const finalBytes = wrapRiffWebp([...kept.map((c) => makeRiffChunk(c.id, c.data)), exifChunk]);
    return new Blob([finalBytes], { type: "image/webp" });
  }

  // ------------------------------------------------------------------ contenedor Ogg / Opus (RFC 3533 + 6716 + 7845)
  const OGG_CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let crc = i << 24;
      for (let bit = 0; bit < 8; bit++) {
        crc = (crc & 0x80000000) !== 0 ? (crc << 1) ^ 0x04c11db7 : crc << 1;
      }
      table[i] = crc >>> 0;
    }
    return table;
  })();

  function computeOggCrc32(pageBytes) {
    let crc = 0;
    for (let i = 0; i < pageBytes.length; i++) {
      crc = ((crc << 8) ^ OGG_CRC_TABLE[((crc >>> 24) ^ pageBytes[i]) & 0xff]) >>> 0;
    }
    return crc >>> 0;
  }

  // Calcula muestras exactas a 48 kHz por paquete Opus leyendo su byte TOC (RFC 6716 §3.1).
  function opusPacketSamples48k(packet) {
    if (!packet || packet.length === 0) return 960;
    const toc = packet[0];
    const config = toc >>> 3;
    let frameSamples = 960;
    if (config < 12) {
      const silkTable = [480, 960, 1920, 2880];
      frameSamples = silkTable[config & 3];
    } else if (config < 16) {
      frameSamples = (config & 1) === 0 ? 480 : 960;
    } else {
      const celtTable = [120, 240, 480, 960];
      frameSamples = celtTable[config & 3];
    }
    const code = toc & 3;
    let frameCount = 1;
    if (code === 1 || code === 2) frameCount = 2;
    else if (code === 3 && packet.length >= 2) frameCount = packet[1] & 0x3f;
    return frameSamples * Math.max(1, frameCount);
  }

  function packetSegmentCount(packetLen) {
    return Math.floor(packetLen / 255) + 1;
  }

  function encodeOggPage(headerFlags, granulePos, serialNumber, seqNum, packets) {
    const segments = [];
    let payloadSize = 0;
    for (const pkt of packets) {
      payloadSize += pkt.length;
      let rem = pkt.length;
      while (rem >= 255) {
        segments.push(255);
        rem -= 255;
      }
      segments.push(rem);
    }
    if (segments.length > 255) {
      throw new Error("La página Ogg excede el límite de 255 segmentos.");
    }
    const page = new Uint8Array(27 + segments.length + payloadSize);
    const view = new DataView(page.buffer);
    page.set(utf8.encode("OggS"), 0);
    page[4] = 0; // versión del flujo
    page[5] = headerFlags;
    view.setBigInt64(6, BigInt(granulePos), true);
    view.setUint32(14, serialNumber >>> 0, true);
    view.setUint32(18, seqNum >>> 0, true);
    view.setUint32(22, 0, true); // espacio para CRC
    page[26] = segments.length;
    page.set(segments, 27);

    let offset = 27 + segments.length;
    for (const pkt of packets) {
      page.set(pkt, offset);
      offset += pkt.length;
    }
    view.setUint32(22, computeOggCrc32(page), true);
    return page;
  }

  function assembleOggOpus(packets, preSkipSamples, totalPcmSamples) {
    const serial = (Math.random() * 0xffffffff) >>> 0;

    // Cabecera de identificación OpusHead (19 bytes)
    const opusHead = new Uint8Array(19);
    const headView = new DataView(opusHead.buffer);
    opusHead.set(utf8.encode("OpusHead"), 0);
    opusHead[8] = 1; // versión
    opusHead[9] = 1; // 1 canal (mono)
    headView.setUint16(10, preSkipSamples & 0xffff, true);
    headView.setUint32(12, OPUS_RATE, true);
    headView.setInt16(16, 0, true); // ganancia de salida 0 dB
    opusHead[18] = 0; // familia de mapeo 0

    // Cabecera de comentarios OpusTags
    const vendorBytes = utf8.encode("SonidoStickerStudio");
    const opusTags = new Uint8Array(8 + 4 + vendorBytes.length + 4);
    const tagsView = new DataView(opusTags.buffer);
    opusTags.set(utf8.encode("OpusTags"), 0);
    tagsView.setUint32(8, vendorBytes.length, true);
    opusTags.set(vendorBytes, 12);
    tagsView.setUint32(12 + vendorBytes.length, 0, true);

    const pages = [
      encodeOggPage(0x02, 0, serial, 0, [opusHead]),
      encodeOggPage(0x00, 0, serial, 1, [opusTags]),
    ];

    const finalGranule = preSkipSamples + totalPcmSamples;
    const MAX_PACKETS_PER_PAGE = 50;
    const MAX_SEGMENTS_PER_PAGE = 240;

    let seq = 2;
    let cursor = 0;
    let runningGranule = 0;

    while (cursor < packets.length) {
      const batch = [];
      let segCount = 0;
      while (cursor < packets.length && batch.length < MAX_PACKETS_PER_PAGE) {
        const pkt = packets[cursor];
        const neededSegs = packetSegmentCount(pkt.length);
        if (batch.length > 0 && segCount + neededSegs > MAX_SEGMENTS_PER_PAGE) break;
        batch.push(pkt);
        segCount += neededSegs;
        runningGranule += opusPacketSamples48k(pkt);
        cursor++;
      }
      const isLast = cursor >= packets.length;
      const granule = isLast ? finalGranule : Math.min(finalGranule, runningGranule);
      pages.push(encodeOggPage(isLast ? 0x04 : 0x00, granule, serial, seq++, batch));
    }

    // Caso límite: 0 paquetes de audio (evita flujo sin EOS)
    if (packets.length === 0) {
      pages.push(encodeOggPage(0x04, finalGranule, serial, seq++, []));
    }

    return joinBuffers(pages);
  }

  App.codecs = {
    OPUS_RATE,
    MIN_ANIM_FRAME_MS,
    joinBuffers,
    bytesEqual,
    bytesToBase64,
    sha256Base64,
    parseWebpChunks,
    extractWebpFrameBitstream,
    buildStickerExif,
    assembleAnimatedWebp,
    assembleStillWebp,
    createStickerMetadata,
    replaceWebpMetadata,
    normalizeEmojis,
    computeOggCrc32,
    opusPacketSamples48k,
    assembleOggOpus,
  };
})();
