// SonidoSticker Web - Controlador de interfaz de la aplicación web standalone
// Incluye vista previa interactiva estilo WhatsApp, extractor de TikTok, grabador de voz y apoyo PayPal por POST (sin mostrar correo).

(() => {
  const App = window.SonidoStickerWeb;
  if (!App || !App.codecs || !App.engine) return;

  const FRAME_STEP = 1 / 30;
  const MIN_CLIP_SEC = 0.3;
  const DEFAULT_CLIP_SEC = 10;
  const SUPPORT_REMINDER_MS = 60 * 1000; // cada 1 minuto
  const EMOJI_PRESETS = ["🔊", "😂", "🎵", "🔥", "💀", "🗣️", "❤️"];

  // Receptor PayPal codificado para no exponer el correo en texto visible ni en tooltips/URLs.
  const PAYPAL_RECEIVER_B64 = "d29sZmZtdXNpaWtlcjkzQGdtYWlsLmNvbQ==";
  function submitPayPalSupportForm(amountUsd) {
    const val = Math.max(1, Number(amountUsd) || 5).toFixed(2);
    const form = document.createElement("form");
    form.method = "POST";
    form.action = "https://www.paypal.com/cgi-bin/webscr";
    form.target = "_blank";
    form.rel = "noopener noreferrer";
    form.style.display = "none";
    const fields = {
      cmd: "_xclick",
      business: atob(PAYPAL_RECEIVER_B64),
      item_name: "Apoyo voluntario - SonidoSticker Studio",
      amount: val,
      currency_code: "USD",
      no_shipping: "1",
      no_note: "0",
    };
    for (const [k, v] of Object.entries(fields)) {
      const inp = document.createElement("input");
      inp.type = "hidden";
      inp.name = k;
      inp.value = v;
      form.appendChild(inp);
    }
    document.body.appendChild(form);
    form.submit();
    setTimeout(() => form.remove(), 1000);
  }

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v === undefined || v === null) continue;
        if (k === "class") node.className = v;
        else if (k === "style") node.style.cssText = v;
        else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
        else if (k in node) node[k] = v;
        else node.setAttribute(k, String(v));
      }
    }
    for (const c of children.flat()) {
      if (c != null && c !== false) node.append(c.nodeType ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  const fmtTime = (s) => (s >= 60 ? `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, "0")}` : `${s.toFixed(2)} s`);
  const fmtBytes = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(2)} MB` : `${Math.round(b / 1000)} KB`);
  const stripExt = (f) => (f && f.name ? f.name.replace(/\.[^.]+$/, "") : "sonidosticker");

  const prefs = {
    read(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_e) { return d; } },
    write(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_e) {} },
  };

  function triggerDownload(blob, name) {
    const a = el("a", { href: URL.createObjectURL(blob), download: name });
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }

  // ------------------------------------------------------------ tema, toast y guía
  const toastEl = document.getElementById("toast");
  let toastTimer = 0;
  function showToast(msg, isError = false) {
    clearTimeout(toastTimer);
    toastEl.textContent = msg;
    toastEl.className = "toast show" + (isError ? " error" : "");
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 3400);
  }

  const btnTheme = document.getElementById("btnTheme");
  function applyTheme(isLight) {
    document.body.classList.toggle("light", isLight);
    btnTheme.textContent = isLight ? "☀️" : "🌙";
    prefs.write("ssweb_light_mode", isLight);
  }
  applyTheme(prefs.read("ssweb_light_mode", false));
  btnTheme.addEventListener("click", () => applyTheme(!document.body.classList.contains("light")));

  document.getElementById("btnToggleGuide").addEventListener("click", () => {
    document.getElementById("installGuide").classList.toggle("hidden");
  });

  // ------------------------------------------------------------ popup de apoyo PayPal (POST sin mostrar correo)
  const supportPopup = document.getElementById("supportPopup");
  const supportCloseBtn = document.getElementById("supportCloseBtn");
  const supportPayBtn = document.getElementById("supportPayBtn");
  const customAmtInput = document.getElementById("customAmountInput");
  const amtChips = Array.from(document.querySelectorAll("#supportAmounts .amt-chip"));

  let chosenAmt = 5;
  let supportTimer = 0;
  let supportHover = false;
  let pendingSupport = false;

  function setSupportAmount(val) {
    const clean = Math.max(1, Number(val) || 5);
    chosenAmt = clean;
    amtChips.forEach((b) => b.classList.toggle("active", !customAmtInput.value && Number(b.dataset.amt) === clean));
    const txt = Number.isInteger(clean) ? String(clean) : clean.toFixed(2);
    supportPayBtn.textContent = `💛 Apoyar $${txt} USD en PayPal`;
  }

  amtChips.forEach((btn) => btn.addEventListener("click", () => {
    customAmtInput.value = "";
    setSupportAmount(Number(btn.dataset.amt));
  }));
  customAmtInput.addEventListener("input", () => {
    const v = parseFloat(customAmtInput.value);
    if (v >= 1) setSupportAmount(v);
    else amtChips.forEach((b) => b.classList.remove("active"));
  });

  function hideSupport() {
    clearTimeout(supportTimer);
    supportPopup.classList.remove("show");
  }
  function scheduleSupportHide() {
    clearTimeout(supportTimer);
    supportTimer = setTimeout(() => {
      if (!supportHover && document.activeElement !== customAmtInput) supportPopup.classList.remove("show");
    }, 18000);
  }
  function openSupport(autoHide = false) {
    if (App.pro && App.pro.getState().isPro) { hideSupport(); return; }
    if (autoHide && document.visibilityState !== "visible") { pendingSupport = true; return; }
    pendingSupport = false;
    supportPopup.classList.add("show");
    if (autoHide) scheduleSupportHide();
    else clearTimeout(supportTimer);
  }

  document.getElementById("btnSupport").addEventListener("click", () => openSupport(false));
  supportCloseBtn.addEventListener("click", hideSupport);
  supportPayBtn.addEventListener("click", () => {
    submitPayPalSupportForm(chosenAmt);
    hideSupport();
  });
  supportPopup.addEventListener("mouseenter", () => { supportHover = true; clearTimeout(supportTimer); });
  supportPopup.addEventListener("mouseleave", () => { supportHover = false; if (supportPopup.classList.contains("show")) scheduleSupportHide(); });

  setInterval(() => openSupport(true), SUPPORT_REMINDER_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && pendingSupport) openSupport(true);
  });

  // ------------------------------------------------------------ SonidoSticker PRO + cuota gratuita (20 stickers) + AdSense
  const btnPro = document.getElementById("btnPro");
  const proBackdrop = document.getElementById("proBackdrop");
  const proCloseBtn = document.getElementById("proCloseBtn");
  const proModalTitle = document.getElementById("proModalTitle");
  const proModalDesc = document.getElementById("proModalDesc");
  const proActiveBox = document.getElementById("proActiveBox");
  const proActiveTitle = document.getElementById("proActiveTitle");
  const proActiveMeta = document.getElementById("proActiveMeta");
  const proDeactivateBtn = document.getElementById("proDeactivateBtn");
  const proPlansSection = document.getElementById("proPlansSection");
  const proPlansGrid = document.getElementById("proPlansGrid");
  const proKeyInput = document.getElementById("proKeyInput");
  const proActivateBtn = document.getElementById("proActivateBtn");
  const proStatusMsg = document.getElementById("proStatusMsg");

  function openProModal(customReason = null) {
    renderProUi(App.pro ? App.pro.getState() : null);
    if (customReason) {
      proModalTitle.textContent = "Límite gratuito alcanzado";
      proModalDesc.textContent = customReason;
    } else if (App.pro && App.pro.getState().isPro) {
      proModalTitle.textContent = "Tu cuenta SonidoSticker PRO";
      proModalDesc.textContent = "Disfrutas stickers ilimitados y navegación sin publicidad.";
    } else {
      const st = App.pro ? App.pro.getState() : { freeQuota: 20, remaining: 20 };
      proModalTitle.textContent = "Crea stickers con audio sin límites";
      proModalDesc.textContent = `Plan gratuito: te quedan ${st.remaining} de ${st.freeQuota} stickers. Actualiza a PRO para crear sin límite y quitar la publicidad de la App Web.`;
    }
    proStatusMsg.textContent = "";
    proStatusMsg.className = "pro-status";
    proBackdrop.classList.remove("hidden");
  }

  function closeProModal() {
    proBackdrop.classList.add("hidden");
  }

  function renderProUi(st) {
    if (!st) return;
    if (st.isPro) {
      btnPro.textContent = `⭐ ${st.planLabel || "PRO"}`;
      btnPro.className = "btn-pro is-pro";
      hideSupport();
    } else if (st.paywallEnabled) {
      btnPro.textContent = `⚡ Gratis: ${st.remaining}/${st.freeQuota}`;
      btnPro.className = "btn-pro" + (st.remaining <= 5 ? " is-low" : "");
    } else {
      btnPro.textContent = `⭐ PRO (${st.used}/${st.freeQuota})`;
      btnPro.className = "btn-pro";
    }

    if (window.SonidoStickerAds) {
      window.SonidoStickerAds.setPro(st.isPro, () => openProModal());
    }

    proActiveBox.classList.toggle("hidden", !st.isPro);
    proPlansSection.classList.toggle("hidden", st.isPro);
    if (st.isPro) {
      proActiveTitle.textContent = `✅ ${st.planLabel || "SonidoSticker PRO"} activo`;
      const parts = [`Dispositivos: ${st.devicesUsed}/${st.maxDevices}`];
      if (st.emailMasked) parts.push(st.emailMasked);
      if (st.cancelled && st.endsAt) parts.push(`Activo hasta ${new Date(st.endsAt).toLocaleDateString()}`);
      proActiveMeta.textContent = parts.join(" · ");
    }

    proPlansGrid.textContent = "";
    const ordered = [st.plans && st.plans.monthly, st.plans && st.plans.annual].filter(Boolean);
    for (const plan of ordered) {
      const isAnnual = plan.id === "annual";
      const hasUrl = !!(plan.checkout_url && /^https:\/\//i.test(plan.checkout_url));
      const cta = hasUrl
        ? el("a", {
            class: "pro-plan-btn" + (isAnnual ? "" : " secondary"),
            href: plan.checkout_url,
            target: "_blank",
            rel: "noopener noreferrer",
            textContent: isAnnual ? "Suscribirme anual" : "Suscribirme mensual",
          })
        : el("button", {
            class: "pro-plan-btn secondary disabled",
            type: "button",
            disabled: true,
            textContent: "Enlace de pago próximamente",
          });
      proPlansGrid.append(
        el("div", { class: "pro-plan-card" + (isAnnual ? " featured" : "") },
          el("span", { class: "pro-plan-tag" }, plan.badge || (isAnnual ? "Mejor valor" : "Mensual")),
          el("div", { class: "pro-plan-name" }, plan.label || (isAnnual ? "PRO Anual" : "PRO Mensual")),
          el("div", { class: "pro-plan-price" }, `$${plan.price}`, el("span", null, ` ${plan.currency || "USD"} / ${plan.interval}`)),
          el("div", { class: "pro-plan-sub" }, plan.subtitle || ""),
          cta)
      );
    }
  }

  btnPro.addEventListener("click", () => openProModal());
  proCloseBtn.addEventListener("click", closeProModal);
  proBackdrop.addEventListener("click", (ev) => { if (ev.target === proBackdrop) closeProModal(); });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !proBackdrop.classList.contains("hidden")) closeProModal(); });

  async function doActivateKey() {
    if (!App.pro) return;
    const raw = proKeyInput.value.trim();
    if (!raw) {
      proStatusMsg.textContent = "Pega tu clave de licencia primero.";
      proStatusMsg.className = "pro-status err";
      return;
    }
    proActivateBtn.disabled = true;
    proStatusMsg.textContent = "Verificando licencia…";
    proStatusMsg.className = "pro-status";
    try {
      await App.pro.activate(raw);
      proKeyInput.value = "";
      proStatusMsg.textContent = "¡Licencia PRO activada! Ya tienes stickers ilimitados y navegación sin anuncios.";
      proStatusMsg.className = "pro-status ok";
      showToast("⭐ SonidoSticker PRO activado.");
    } catch (err) {
      proStatusMsg.textContent = err.message || "No se pudo validar la licencia.";
      proStatusMsg.className = "pro-status err";
    } finally {
      proActivateBtn.disabled = false;
    }
  }
  proActivateBtn.addEventListener("click", doActivateKey);
  proKeyInput.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); doActivateKey(); } });
  proDeactivateBtn.addEventListener("click", async () => {
    if (!App.pro) return;
    proDeactivateBtn.disabled = true;
    await App.pro.deactivate();
    proDeactivateBtn.disabled = false;
    proStatusMsg.textContent = "Licencia desactivada en este navegador.";
    proStatusMsg.className = "pro-status";
    showToast("Licencia desactivada en este navegador.");
  });

  if (App.pro) {
    App.pro.onChange(renderProUi);
    App.pro.init().then((st) => {
      renderProUi(st);
      if (window.SonidoStickerAds) window.SonidoStickerAds.init(st.isPro, () => openProModal());
    });
  } else if (window.SonidoStickerAds) {
    window.SonidoStickerAds.init(false, () => openProModal());
  }

  // ------------------------------------------------------------ vista previa estilo WhatsApp + galería
  const waEmptyState = document.getElementById("waEmptyState");
  const waBubble = document.getElementById("waBubble");
  const waPreviewImg = document.getElementById("waPreviewImg");
  const waStickerTap = document.getElementById("waStickerTap");
  const waMetaLine = document.getElementById("waMetaLine");
  const resultControls = document.getElementById("resultControls");
  const resultAudio = document.getElementById("resultAudio");
  const resultStats = document.getElementById("resultStats");
  const galleryCard = document.getElementById("galleryCard");
  const galleryStrip = document.getElementById("galleryStrip");
  const galleryCount = document.getElementById("galleryCount");

  const gallery = [];
  let activeResult = null;

  function playStickerPreview() {
    if (!activeResult) return;
    const u = waPreviewImg.src;
    waPreviewImg.src = "";
    waPreviewImg.src = u;
    resultAudio.currentTime = 0;
    resultAudio.play().catch(() => {});
  }
  waStickerTap.addEventListener("click", playStickerPreview);

  function showBuiltSticker(artifact, baseName) {
    const imgUrl = URL.createObjectURL(artifact.webpBlob);
    const audUrl = URL.createObjectURL(artifact.oggBlob);
    const entry = { artifact, baseName, imgUrl, audUrl };
    gallery.unshift(entry);
    while (gallery.length > 8) {
      const old = gallery.pop();
      URL.revokeObjectURL(old.imgUrl);
      URL.revokeObjectURL(old.audUrl);
    }
    selectPreviewEntry(entry);
    renderGallery();
  }

  function selectPreviewEntry(entry) {
    activeResult = entry;
    waEmptyState.classList.add("hidden");
    waBubble.classList.remove("hidden");
    resultControls.classList.remove("hidden");
    waPreviewImg.src = entry.imgUrl;
    resultAudio.src = entry.audUrl;
    const now = new Date();
    waMetaLine.textContent = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")} ✓✓`;
    const i = entry.artifact.info;
    resultStats.textContent = `${fmtTime(i.duration)} · ${i.dimension} px${i.fps ? ` · ${i.fps} fps` : ""} · sticker ${fmtBytes(i.webpBytes)} · audio ${fmtBytes(i.oggBytes)} (${i.audioKbps} kbps)`;
  }

  function renderGallery() {
    galleryStrip.textContent = "";
    galleryCard.classList.toggle("hidden", gallery.length === 0);
    galleryCount.textContent = `${gallery.length} en sesión`;
    for (const item of gallery) {
      const tile = el("button", {
        type: "button",
        class: "gallery-tile",
        title: "Cargar en la vista previa y reproducir",
        onclick: () => { selectPreviewEntry(item); playStickerPreview(); },
      }, el("img", { src: item.imgUrl, alt: "Sticker" }), el("span", null, `🔊 ${fmtTime(item.artifact.info.audioDuration)}`));
      galleryStrip.append(tile);
    }
  }

  document.getElementById("btnDlWebp").addEventListener("click", () => {
    if (!activeResult) return;
    triggerDownload(activeResult.artifact.webpBlob, `${activeResult.baseName}.webp`);
  });
  document.getElementById("btnDlOgg").addEventListener("click", () => {
    if (!activeResult) return;
    triggerDownload(activeResult.artifact.oggBlob, `${activeResult.baseName}.ogg`);
  });
  document.getElementById("btnDlZip").addEventListener("click", () => {
    if (!activeResult) return;
    const zipBytes = App.codecs.buildZipArchive([
      { name: `${activeResult.baseName}.webp`, data: activeResult.artifact.webpBytes },
      { name: `${activeResult.baseName}.ogg`, data: activeResult.artifact.oggBytes },
    ]);
    triggerDownload(new Blob([zipBytes], { type: "application/zip" }), `${activeResult.baseName}-audio-sticker.zip`);
  });

  // ------------------------------------------------------------ estado compartido y componentes reutilizables
  const state = { busy: false, abortCtrl: null, tabs: [] };
  const tabBtns = Array.from(document.querySelectorAll("#tabNav .tab-btn"));

  function setBusy(b) {
    state.busy = b;
    state.tabs.forEach((t) => t.refresh());
    tabBtns.forEach((btn, i) => { btn.disabled = b && i !== activeTabIdx; });
  }

  async function runExclusive(fn) {
    const ac = new AbortController();
    state.abortCtrl = ac;
    setBusy(true);
    try { return await fn(ac.signal); } finally { state.abortCtrl = null; setBusy(false); }
  }

  function createDropPicker({ buttonLabel, accept, hint, extraButtons = [] }) {
    const input = el("input", { type: "file", accept, style: "display:none" });
    const btn = el("button", { class: "btn-primary", type: "button", textContent: buttonLabel });
    const info = el("span", { class: "muted grow" }, hint);
    const zone = el("div", { class: "dropzone" }, btn, ...extraButtons, info, input);
    let cb = () => {};
    btn.addEventListener("click", () => input.click());
    input.addEventListener("change", () => { const f = input.files && input.files[0]; input.value = ""; if (f) cb(f); });
    zone.addEventListener("dragover", (ev) => { ev.preventDefault(); if (!state.busy) zone.classList.add("dragover"); });
    zone.addEventListener("dragleave", () => zone.classList.remove("dragover"));
    zone.addEventListener("drop", (ev) => {
      ev.preventDefault(); zone.classList.remove("dragover");
      if (state.busy) return;
      const f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
      if (f) cb(f);
    });
    return { node: zone, btn, info, onFile: (fn) => { cb = fn; } };
  }

  function createTrimmer(kind, helper) {
    const isVideo = kind === "video";
    const media = isVideo ? el("video", { class: "preview-vid", playsInline: true, preload: "auto" }) : el("audio", { preload: "auto" });
    const wave = isVideo ? null : el("canvas");
    const sel = el("div", { class: "sel" });
    const hS = el("div", { class: "handle", title: "Inicio" });
    const hE = el("div", { class: "handle", title: "Fin" });
    const ph = el("div", { class: "playhead" });
    const track = el("div", { class: "track" + (isVideo ? "" : " wave-track") }, wave, sel, ph, hS, hE);
    const tL = el("span"), tR = el("span");
    const pSeg = el("button", { class: "btn-soft", type: "button", textContent: "▶ Tramo" });
    const pCur = el("button", { class: "btn-soft", type: "button", textContent: "▶ Desde cursor" });
    const pEnd = el("button", { class: "btn-soft", type: "button", textContent: "▶ Final" });
    const curLbl = el("span", { class: "muted grow", style: "text-align:right" });
    const sIn = el("input", { type: "number", min: 0, step: 0.01 });
    const eIn = el("input", { type: "number", min: 0, step: 0.01 });
    const sCur = el("button", { class: "btn-soft", type: "button", textContent: "⤓ Cursor" });
    const eCur = el("button", { class: "btn-soft", type: "button", textContent: "⤓ Cursor" });
    const lenLbl = el("span", { class: "muted" });

    const d = { start: 0, end: 0, cursor: 0, stopAt: null, dur: 0, offset: 0, url: null, peaks: null, peakMax: 1, muted: false };
    const listeners = new Set();
    const notify = () => listeners.forEach((f) => f());
    const mkStep = (txt, fn) => el("button", { class: "btn-soft btn-icon", type: "button", textContent: txt, onclick: fn });

    const node = el("div", null,
      isVideo ? media : null, track, el("div", { class: "track-times" }, tL, tR),
      el("div", { class: "row" }, pSeg, pCur, pEnd, curLbl),
      el("div", { class: "trim-grid" },
        el("span", null, "Inicio"), el("span", { class: "row", style: "margin:0" }, mkStep("−", () => setStart(d.start - FRAME_STEP)), sIn, mkStep("+", () => setStart(d.start + FRAME_STEP))), el("span", null, sCur),
        el("span", null, "Fin"), el("span", { class: "row", style: "margin:0" }, mkStep("−", () => setEnd(d.end - FRAME_STEP)), eIn, mkStep("+", () => setEnd(d.end + FRAME_STEP))), el("span", { class: "row", style: "margin:0" }, eCur, lenLbl)),
      helper ? el("div", { class: "muted", style: "margin-top:5px" }, helper) : null);

    function layout() {
      const dur = d.dur || 1;
      const pct = (x) => `${Math.max(0, Math.min(100, (x / dur) * 100))}%`;
      sel.style.left = pct(d.start);
      sel.style.width = `${Math.max(0, ((d.end - d.start) / dur) * 100)}%`;
      hS.style.left = pct(d.start);
      hE.style.left = pct(d.end);
      ph.style.left = pct(d.cursor);
      tL.textContent = "0 s";
      tR.textContent = fmtTime(d.dur);
      curLbl.textContent = `Cursor: ${fmtTime(d.cursor)}`;
      if (document.activeElement !== sIn) sIn.value = d.start.toFixed(2);
      if (document.activeElement !== eIn) eIn.value = d.end.toFixed(2);
      lenLbl.textContent = `Duración: ${fmtTime(d.end - d.start)}`;
    }

    function drawWave() {
      if (!wave) return;
      const w = track.clientWidth, hh = track.clientHeight;
      if (!w || !hh) return;
      const dpr = window.devicePixelRatio || 1;
      wave.width = Math.round(w * dpr); wave.height = Math.round(hh * dpr);
      const ctx = wave.getContext("2d");
      ctx.clearRect(0, 0, wave.width, wave.height);
      if (!d.peaks) return;
      ctx.fillStyle = getComputedStyle(document.body).getPropertyValue("--wave").trim() || "#38bdf8";
      const n = d.peaks.length, cols = wave.width, mid = wave.height / 2, norm = 1 / (d.peakMax || 1);
      for (let x = 0; x < cols; x++) {
        const a = Math.floor((x / cols) * n), b = Math.max(a + 1, Math.floor(((x + 1) / cols) * n));
        let p = 0;
        for (let i = a; i < b && i < n; i++) if (d.peaks[i] > p) p = d.peaks[i];
        const barH = Math.max(2, p * norm * (wave.height - 6));
        ctx.fillRect(x, mid - barH / 2, 1, barH);
      }
    }
    if (wave && typeof ResizeObserver !== "undefined") new ResizeObserver(drawWave).observe(track);

    let seeking = false, queued = null;
    function seekTo(x) { queued = x; if (!seeking) flushSeek(); }
    function flushSeek() {
      if (queued == null) return;
      const x = queued; queued = null; seeking = true; d.cursor = x; media.currentTime = d.offset + x; layout();
    }
    media.addEventListener("seeked", () => { seeking = false; if (queued != null) flushSeek(); });

    const changed = () => { layout(); notify(); };
    const setStart = (x, sk = true) => { if (!d.dur) return; d.start = Math.max(0, Math.min(x, d.end - MIN_CLIP_SEC)); changed(); if (sk) { stop(); seekTo(d.start); } };
    const setEnd = (x, sk = true) => { if (!d.dur) return; d.end = Math.min(d.dur, Math.max(x, d.start + MIN_CLIP_SEC)); changed(); if (sk) { stop(); seekTo(Math.max(d.start, d.end - FRAME_STEP)); } };

    let drag = null;
    const at = (ev) => { const r = track.getBoundingClientRect(); return Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * d.dur; };
    const applyDrag = (ev) => { const x = at(ev); if (drag === "s") setStart(x); else if (drag === "e") setEnd(x); else seekTo(x); };
    track.addEventListener("pointerdown", (ev) => { if (!d.dur || state.busy) return; drag = ev.target === hS ? "s" : ev.target === hE ? "e" : "p"; track.setPointerCapture(ev.pointerId); stop(); applyDrag(ev); });
    track.addEventListener("pointermove", (ev) => { if (drag) applyDrag(ev); });
    const endDrag = () => { drag = null; };
    track.addEventListener("pointerup", endDrag);
    track.addEventListener("pointercancel", endDrag);

    sIn.addEventListener("change", () => setStart(+sIn.value || 0));
    eIn.addEventListener("change", () => setEnd(+eIn.value || 0));
    sCur.addEventListener("click", () => setStart(d.cursor));
    eCur.addEventListener("click", () => setEnd(d.cursor));

    let raf = 0;
    const tick = () => {
      d.cursor = Math.max(0, media.currentTime - d.offset); layout();
      if (d.stopAt != null && media.currentTime >= d.offset + d.stopAt) { stop(); return; }
      if (!media.paused) raf = requestAnimationFrame(tick);
    };
    function stop() { cancelAnimationFrame(raf); if (!media.paused) media.pause(); d.stopAt = null; }
    function play(a, b, muted = d.muted) {
      stop(); d.stopAt = b; media.muted = muted; seeking = false; queued = null; media.currentTime = d.offset + a;
      return media.play().then(() => { raf = requestAnimationFrame(tick); }).catch(() => {});
    }
    const tog = (a, b) => (media.paused ? play(a, b) : stop());
    pSeg.addEventListener("click", () => tog(d.start, d.end));
    pCur.addEventListener("click", () => tog(d.cursor >= d.start && d.cursor < d.end - 0.1 ? d.cursor : d.start, d.end));
    pEnd.addEventListener("click", () => tog(Math.max(d.start, d.end - 2), d.end));

    function load(file, { duration, offset = 0, peaks = null, peakMax = 1 }) {
      stop();
      if (d.url) URL.revokeObjectURL(d.url);
      d.url = URL.createObjectURL(file);
      Object.assign(d, { dur: duration, offset, start: 0, end: Math.min(duration, DEFAULT_CLIP_SEC), cursor: 0, peaks, peakMax });
      media.addEventListener("loadeddata", () => seekTo(0), { once: true });
      media.src = d.url;
      changed();
      requestAnimationFrame(drawWave);
    }
    function clear() {
      stop();
      if (d.url) URL.revokeObjectURL(d.url);
      d.url = null; media.removeAttribute("src");
      Object.assign(d, { dur: 0, start: 0, end: 0, cursor: 0, peaks: null });
      changed(); drawWave();
    }
    layout();
    return {
      node, load, clear, stop, play, onChange: (fn) => listeners.add(fn), setMuted: (m) => { d.muted = m; media.muted = m; },
      get loaded() { return d.dur > 0; }, get start() { return d.start; }, get end() { return d.end; }, get len() { return d.end - d.start; },
    };
  }

  function createTikTokVideoBar(onVideoLoaded, helperText = "Pega un link de TikTok para cargar el video completo con su audio original.") {
    const ttIn = el("input", { type: "text", class: "tiktok-input", placeholder: "Pega un enlace de TikTok aquí (tiktok.com, vm.tiktok.com…)" });
    const ttBtn = el("button", { class: "btn-soft", type: "button", textContent: "🎬 Cargar video + audio" });
    const ttStatus = el("span", { class: "muted" }, helperText);
    const bar = el("div", { class: "tiktok-bar" },
      el("div", { class: "tiktok-row" }, ttIn, ttBtn),
      el("div", { class: "tiktok-opts" }, ttStatus));

    async function loadFromUrl(rawUrl) {
      const clean = String(rawUrl || "").trim();
      if (!clean || state.busy) return;
      ttBtn.disabled = true;
      ttStatus.textContent = "Descargando video y audio de TikTok…";
      let out = null;
      try {
        out = await runExclusive(() => App.engine.fetchExternalMedia(clean, { mode: "video" }));
      } catch (err) {
        ttStatus.textContent = "Error: " + err.message;
        showToast(err.message, true);
        ttBtn.disabled = false;
        return;
      }
      ttBtn.disabled = false;
      if (out && out.file) {
        ttIn.value = "";
        ttStatus.textContent = `Video cargado: «${out.title}»`;
        await onVideoLoaded(out.file, `TikTok · ${out.title}`);
        showToast("🎬 Video y audio de TikTok cargados. Recorta el tramo que quieras.");
      }
    }

    ttBtn.addEventListener("click", () => loadFromUrl(ttIn.value));
    ttIn.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); loadFromUrl(ttIn.value); } });
    return { node: bar, loadFromUrl };
  }

  function createAudioPanel(onChanged, { onUseFullTikTokVideo = null } = {}) {
    const micBtn = el("button", { class: "btn-soft", type: "button", textContent: "🎙️ Grabar voz" });
    const stopRecBtn = el("button", { class: "btn-danger", type: "button", style: "display:none" });
    const cancelRecBtn = el("button", { class: "btn-soft", type: "button", textContent: "Cancelar", style: "display:none" });
    const canMic = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && typeof MediaRecorder !== "undefined");
    if (!canMic) micBtn.style.display = "none";

    const picker = createDropPicker({
      buttonLabel: "Elegir audio…",
      accept: "audio/*,video/*,.mp3,.m4a,.aac,.ogg,.opus,.wav,.flac,.mp4,.mov,.webm",
      hint: "Arrastra MP3, WAV, OGG, M4A, un video o graba tu voz.",
      extraButtons: [micBtn, stopRecBtn, cancelRecBtn],
    });

    const ttIn = el("input", { type: "text", class: "tiktok-input", placeholder: "Pega un enlace de TikTok o MyInstants aquí…" });
    const ttBtn = el("button", { class: "btn-soft", type: "button", textContent: "🎵 Extraer audio" });
    const ttFullVidBtn = onUseFullTikTokVideo
      ? el("button", { class: "btn-soft", type: "button", textContent: "🎬 Video + audio", title: "Cargar el video completo de TikTok con su audio en la pestaña Video" })
      : null;
    const ttMusicChk = el("input", { type: "checkbox" });
    const ttStatus = el("span", { class: "muted" }, "Acepta enlaces de TikTok (voz + música) y MyInstants.");
    const tiktokBar = el("div", { class: "tiktok-bar" },
      el("div", { class: "tiktok-row" }, ttIn, ttBtn, ttFullVidBtn),
      el("div", { class: "tiktok-opts" },
        el("label", { class: "chk", style: "margin:0;font-size:12px" }, ttMusicChk, el("span", null, "Solo pista musical (TikTok)")),
        ttStatus));

    const trimmer = createTrimmer("audio", "Arrastra los tiradores para elegir el tramo exacto de audio.");
    const trimWrap = el("div", { style: "display:none" }, trimmer.node);
    const s = { file: null, recorder: null, recTimer: 0, recStart: 0 };

    async function ingest(file, label = null) {
      picker.info.textContent = `Analizando ${label || file.name}…`;
      await runExclusive(async () => {
        try {
          const a = await App.engine.inspectAudio(file);
          s.file = file;
          trimmer.load(file, a);
          trimWrap.style.display = "";
          picker.info.textContent = `${label || file.name} · ${fmtTime(a.duration)}`;
        } catch (err) {
          picker.info.textContent = "Error: " + err.message;
          s.file = null; trimmer.clear(); trimWrap.style.display = "none";
        }
      });
      onChanged();
    }

    picker.onFile((f) => ingest(f));

    async function doLinkExtract() {
      const raw = ttIn.value.trim();
      if (!raw || state.busy) return;
      ttBtn.disabled = true;
      if (ttFullVidBtn) ttFullVidBtn.disabled = true;
      const isMyInstants = /myinstants\.com/i.test(raw);
      ttStatus.textContent = isMyInstants ? "Descargando sonido de MyInstants…" : "Descargando audio de TikTok…";
      let out = null;
      try {
        out = await runExclusive(() => App.engine.fetchExternalMedia(raw, { mode: "audio", preferMusicOnly: ttMusicChk.checked }));
      } catch (err) {
        ttStatus.textContent = "Error: " + err.message;
        showToast(err.message, true);
        ttBtn.disabled = false;
        if (ttFullVidBtn) ttFullVidBtn.disabled = false;
        return;
      }
      ttBtn.disabled = false;
      if (ttFullVidBtn) ttFullVidBtn.disabled = false;
      if (out && out.file) {
        ttIn.value = "";
        const src = out.provider === "myinstants" ? "MyInstants" : "TikTok";
        const via = out.provider === "myinstants" ? "MyInstants" : (out.trackKind === "video" ? "audio completo" : "pista de sonido");
        ttStatus.textContent = `Cargado (${via}): «${out.title}»`;
        await ingest(out.file, `${src} · ${out.title}`);
        showToast(`🎵 Audio de ${src} cargado.`);
      }
    }
    ttBtn.addEventListener("click", doLinkExtract);
    if (ttFullVidBtn) {
      ttFullVidBtn.addEventListener("click", () => {
        const raw = ttIn.value.trim();
        if (!raw || state.busy) return;
        if (/myinstants\.com/i.test(raw)) { doLinkExtract(); return; }
        ttIn.value = "";
        onUseFullTikTokVideo(raw);
      });
    }
    ttIn.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); doLinkExtract(); } });

    function resetMic() {
      clearInterval(s.recTimer); s.recTimer = 0; s.recorder = null;
      micBtn.style.display = canMic ? "" : "none"; picker.btn.style.display = "";
      stopRecBtn.style.display = "none"; cancelRecBtn.style.display = "none";
    }
    function tickMic() {
      const sec = Math.floor((Date.now() - s.recStart) / 1000);
      stopRecBtn.textContent = "";
      stopRecBtn.append(el("span", { class: "rec-dot" }), ` ⏹ Detener (${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")})`);
    }
    micBtn.addEventListener("click", async () => {
      if (state.busy || s.recorder) return;
      try {
        trimmer.stop();
        s.recorder = await App.engine.startMicRecording();
        s.recStart = Date.now();
        micBtn.style.display = "none"; picker.btn.style.display = "none";
        stopRecBtn.style.display = ""; cancelRecBtn.style.display = "";
        tickMic(); s.recTimer = setInterval(tickMic, 250);
        picker.info.textContent = "Grabando desde tu micrófono…";
      } catch (err) {
        resetMic();
        picker.info.textContent = "Error de micrófono: " + err.message;
      }
    });
    stopRecBtn.addEventListener("click", async () => {
      const r = s.recorder; if (!r) return; resetMic();
      try { await ingest(await r.stop()); } catch (err) { picker.info.textContent = "Error: " + err.message; }
    });
    cancelRecBtn.addEventListener("click", () => { if (s.recorder) s.recorder.cancel(); resetMic(); picker.info.textContent = "Grabación cancelada."; });
    trimmer.onChange(onChanged);

    return {
      nodes: [picker.node, tiktokBar, trimWrap], trimmer,
      stopAll() { trimmer.stop(); if (s.recorder) { s.recorder.cancel(); resetMic(); } },
      get ready() { return !!s.file && trimmer.loaded; },
      get params() { return s.file ? { file: s.file, start: trimmer.start, dur: trimmer.len } : null; },
    };
  }

  function createFormatSection({ getParams, isGridApplicable = () => true, isStillAllowed = () => false, extraNodes = [] }) {
    const f = { framing: "ajustar", analysis: null, key: null, chosen: null };
    const bFit = el("button", { type: "button", textContent: "Ajustar", class: "active" });
    const bCrop = el("button", { type: "button", textContent: "Rellenar" });
    const bCirc = el("button", { type: "button", textContent: "Círculo" });
    const fBtns = [[bFit, "ajustar"], [bCrop, "rellenar"], [bCirc, "circulo"]];

    const normChk = el("input", { type: "checkbox", onchange: () => api.onUpdate() });
    const stillChk = el("input", { type: "checkbox", onchange: () => api.onUpdate() });
    const stillRow = el("label", { class: "chk" }, stillChk, el("span", null, "Exportar como WebP estático (en vez de 1 cuadro animado)"));

    const calcBtn = el("button", { class: "btn-soft", type: "button", textContent: "Calcular tabla resolución/FPS" });
    const calcInfo = el("span", { class: "muted" }, "Opcional: si creas directo se elige la mejor combinación automáticamente.");
    const staleLbl = el("div", { class: "warn-text", style: "display:none;margin-top:5px" }, "Cambiaron los datos: recalcula o pulsa Crear para auto-ajustar.");
    const barFill = el("div");
    const barWrap = el("div", { class: "progress", style: "display:none" }, barFill);
    const matWrap = el("div", { class: "matrix-wrap" });
    const chosenLbl = el("div", { class: "row", style: "font-weight:700" });
    const legend = el("div", { class: "legend" },
      el("span", null, el("i", { style: "background:var(--ok-bg);border:1px solid var(--ok)" }), "Óptimo"),
      el("span", null, el("i", { style: "background:var(--warn-bg);border:1px solid var(--warn)" }), "Menor calidad"),
      el("span", null, el("i", { style: "border:1px solid var(--line)" }), "✕ >1 MB"),
      el("span", null, "★ Recomendado (KB)"));
    const gridBox = el("div", null, el("div", { class: "row" }, calcBtn, calcInfo), barWrap, staleLbl, matWrap, chosenLbl, legend);

    const fSig = (x) => (x ? `${x.name}|${x.size}|${x.lastModified}` : "");
    const keyNow = () => {
      const p = getParams(); if (!p) return null;
      const v = p.visual; const follow = v.kind === "image" || p.fit !== "independiente";
      return JSON.stringify([v.kind, fSig(v.file), v.start, v.dur, follow ? p.fit : "", follow ? +p.audio.dur.toFixed(3) : "", f.framing]);
    };
    const isFresh = () => !!f.analysis && f.key === keyNow();
    const reset = () => { if (f.analysis) App.engine.releaseAnalysis(f.analysis); f.analysis = null; f.key = null; f.chosen = null; matWrap.textContent = ""; chosenLbl.textContent = ""; };

    function renderGrid() {
      matWrap.textContent = "";
      const an = f.analysis; if (!an) return;
      const { DIMENSIONS, FPS_OPTIONS } = App.engine.LIMITS;
      const thead = el("tr", null, el("th", null, "px\\fps"), FPS_OPTIONS.map((x) => el("th", null, String(x))));
      const rows = DIMENSIONS.map((dim) => el("tr", null, el("th", null, String(dim)), FPS_OPTIONS.map((fps) => {
        const c = an.cells.find((x) => x.dim === dim && x.fps === fps);
        const rec = an.recommended && an.recommended.dim === dim && an.recommended.fps === fps;
        const sel = f.chosen && f.chosen.dim === dim && f.chosen.fps === fps;
        const ok = !!c && (c.status === "ok" || c.status === "low");
        const txt = !c || c.status === "unavailable" ? "·" : c.status === "over" ? "✕" : `${rec ? "★" : ""}${Math.round(c.estBytes / 1000)}`;
        return el("td", null, el("button", {
          type: "button", class: (c ? c.status : "unavailable") + (sel ? " chosen" : ""), textContent: txt, disabled: !ok,
          onclick: () => { f.chosen = { dim, fps }; renderGrid(); api.onUpdate(); },
        }));
      })));
      matWrap.append(el("table", { class: "matrix" }, thead, rows));
      const c = f.chosen && an.cells.find((x) => x.dim === f.chosen.dim && x.fps === f.chosen.fps);
      chosenLbl.textContent = c ? `Selección: ${c.dim} px · ${c.fps} fps · ≈ ${fmtBytes(c.estBytes)}` : "Ninguna combinación cabe en 1 MB.";
    }

    for (const [b, m] of fBtns) b.addEventListener("click", () => { f.framing = m; api.onUpdate(); });
    calcBtn.addEventListener("click", async () => {
      const p = getParams(); if (!p) return;
      reset(); const k = keyNow(); api.onUpdate();
      try {
        const an = await runExclusive((signal) => App.engine.analyzeMedia({
          ...p, framing: f.framing, signal,
          onProgress: (t, fr) => { calcInfo.textContent = t; barWrap.style.display = fr > 0 ? "" : "none"; barFill.style.width = `${Math.round(fr * 100)}%`; },
        }));
        f.analysis = an; f.key = k; f.chosen = an.recommended ? { dim: an.recommended.dim, fps: an.recommended.fps } : null;
        calcInfo.textContent = `Calculado en ${(an.elapsedMs / 1000).toFixed(1)} s.`;
        renderGrid();
      } catch (e) { calcInfo.textContent = e.name === "AbortError" ? "Cancelado" : "Error: " + e.message; }
      barWrap.style.display = "none"; api.onUpdate();
    });

    const api = {
      body: [...extraNodes, el("div", { class: "row" }, el("span", null, "Encuadre"), el("span", { class: "seg" }, bFit, bCrop, bCirc)),
        el("label", { class: "chk" }, normChk, el("span", null, "Normalizar volumen del audio")), stillRow, gridBox],
      onUpdate: () => {},
      reset,
      refresh() {
        const showG = isGridApplicable();
        gridBox.style.display = showG ? "" : "none";
        stillRow.style.display = isStillAllowed() ? "" : "none";
        const stale = showG && !!f.analysis && !isFresh();
        staleLbl.style.display = stale ? "" : "none";
        matWrap.style.opacity = stale ? "0.35" : "";
        calcBtn.disabled = state.busy || !getParams();
        for (const [b, m] of fBtns) { b.disabled = state.busy; b.classList.toggle("active", f.framing === m); }
      },
      get ready() { return !!getParams(); },
      options: () => ({ still: isStillAllowed() && stillChk.checked, normalizeAudio: normChk.checked }),
      async prepareForBuild(signal, onProgress) {
        const p = getParams();
        if (isGridApplicable() && isFresh() && f.chosen) return { analysis: f.analysis, dim: f.chosen.dim, fps: f.chosen.fps, audio: p.audio, temp: false };
        const an = await App.engine.analyzeMedia({ ...p, framing: f.framing, signal, onProgress });
        if (!an.recommended) { App.engine.releaseAnalysis(an); throw new Error("Ninguna combinación cabe en 1 MB: acorta el clip."); }
        return { analysis: an, dim: an.recommended.dim, fps: an.recommended.fps, audio: p.audio, temp: true };
      },
    };
    return api;
  }

  function createBuildSection({ formatApi, getBase }) {
    const saved = prefs.read("ssweb_meta_v1", {}) || {};
    const packIn = el("input", { class: "meta-input", type: "text", maxLength: 128, placeholder: "Ej: Mis stickers con sonido", value: saved.pack || "" });
    const pubIn = el("input", { class: "meta-input", type: "text", maxLength: 128, placeholder: "Ej: Tu apodo", value: saved.pub || "" });
    const emIn = el("input", { class: "emoji-input", type: "text", maxLength: 8, value: saved.emoji || "🔊" });
    const emBtns = EMOJI_PRESETS.map((em) => el("button", { type: "button", class: "emoji-chip", textContent: em, onclick: () => { emIn.value = em; syncEm(); saveMeta(); } }));
    const syncEm = () => emBtns.forEach((b, i) => b.classList.toggle("active", EMOJI_PRESETS[i] === (emIn.value || "🔊").trim()));
    const saveMeta = () => prefs.write("ssweb_meta_v1", { pack: packIn.value.trim(), pub: pubIn.value.trim(), emoji: (emIn.value || "🔊").trim() || "🔊" });
    syncEm();
    packIn.addEventListener("change", saveMeta); pubIn.addEventListener("change", saveMeta); emIn.addEventListener("input", () => { syncEm(); saveMeta(); });

    const buildBtn = el("button", { class: "btn-primary", type: "button", textContent: "✨ Crear sticker con audio" });
    const cancelBtn = el("button", { class: "btn-soft", type: "button", textContent: "Cancelar", style: "display:none" });
    const barFill = el("div");
    const status = el("div", { class: "status" });

    const setStatus = (txt, frac, err = false) => {
      status.textContent = txt || "";
      status.className = "status" + (err ? " error" : "");
      if (frac != null) barFill.style.width = `${Math.round(frac * 100)}%`;
    };

    buildBtn.addEventListener("click", async () => {
      if (!formatApi.ready) return;
      if (App.pro && !App.pro.canCreateSticker()) {
        const st = App.pro.getState();
        openProModal(`Ya utilizaste tus ${st.freeQuota} stickers gratuitos. Suscríbete a SonidoSticker PRO ($1.99/mes o $12.99/año) o activa tu clave para crear stickers ilimitados.`);
        return;
      }
      saveMeta();
      try {
        const artifact = await runExclusive(async (signal) => {
          const prep = await formatApi.prepareForBuild(signal, (t, f) => setStatus(t, f * 0.35));
          try {
            return await App.engine.buildAudioSticker(prep.analysis, {
              dim: prep.dim, fps: prep.fps, audio: prep.audio, ...formatApi.options(),
              packName: packIn.value, publisher: pubIn.value, emojis: [(emIn.value || "🔊").trim() || "🔊"],
              onProgress: (t, f) => setStatus(t, 0.35 + f * 0.65), signal,
            });
          } finally { if (prep.temp) App.engine.releaseAnalysis(prep.analysis); }
        });
        if (App.pro) App.pro.recordStickerCreated();
        showBuiltSticker(artifact, getBase());
        setStatus("¡Sticker creado! Tócalo en la vista previa de la derecha o descárgalo.", 1, false);
        showToast("✨ Sticker con audio listo para probar y descargar.");
      } catch (e) {
        setStatus(e.name === "AbortError" ? "Cancelado." : "Error: " + e.message, 0, e.name !== "AbortError");
      }
    });
    cancelBtn.addEventListener("click", () => { if (state.abortCtrl) state.abortCtrl.abort(); });

    return {
      body: [
        el("details", null, el("summary", null, "Personalizar emoji, paquete y autor (opcional)"),
          el("div", { class: "meta-grid" },
            el("span", null, "Emoji"), el("div", { class: "emoji-bar" }, ...emBtns, emIn),
            el("span", null, "Paquete"), packIn,
            el("span", null, "Autor"), pubIn)),
        el("div", { class: "row" }, buildBtn, cancelBtn),
        el("div", { class: "progress" }, barFill),
        status,
      ],
      refresh() {
        buildBtn.disabled = state.busy || !formatApi.ready;
        cancelBtn.style.display = state.busy ? "" : "none";
      },
    };
  }

  function buildTab({ id, steps, formatApi, getBase, onStop }) {
    const builder = createBuildSection({ formatApi, getBase });
    let n = 0;
    const mkCard = (title, nodes) => el("section", { class: "card disabled" }, el("h3", { class: "card-title" }, el("span", { class: "step-badge" }, String(++n)), title), ...nodes);
    const sCards = steps.map((s) => mkCard(s.title, s.nodes));
    const fCard = mkCard("Formato y calidad", formatApi.body);
    const bCard = mkCard("Generar sticker con audio", builder.body);
    const node = el("div", { style: "display:none" }, ...sCards, fCard, bCard);
    const tab = {
      id, node, stop: onStop,
      refresh() {
        steps.forEach((s, i) => sCards[i].classList.toggle("disabled", state.busy || (s.enabled ? !s.enabled() : false)));
        fCard.classList.toggle("disabled", !steps.every((s) => s.ready()));
        bCard.classList.toggle("disabled", !formatApi.ready);
        formatApi.refresh(); builder.refresh();
      },
      show(on) { node.style.display = on ? "" : "none"; if (!on) onStop(); },
    };
    formatApi.onUpdate = () => tab.refresh();
    return tab;
  }

  // Tab 1: Sticker / Imagen / GIF + Audio
  function makeStickerTab() {
    const d = { file: null, animated: false, duration: 0, frames: 1, url: null };
    const thumb = el("img", { class: "thumb", alt: "Imagen", style: "display:none" });
    const badge = el("span", { class: "pill", style: "display:none" });
    const fitSel = el("select", null,
      el("option", { value: "independiente", textContent: "Mantener cada uno en su duración" }),
      el("option", { value: "repetir", textContent: "Repetir animación hasta el fin del audio" }),
      el("option", { value: "congelar", textContent: "Congelar último cuadro hasta el fin del audio" }));
    const animInfo = el("div", { class: "summary-box" });
    const animWrap = el("div", { style: "display:none" }, animInfo, el("div", { class: "row" }, el("span", null, "Si difieren duraciones"), fitSel));

    const updateAnim = () => {
      animWrap.style.display = d.animated ? "" : "none";
      if (!d.animated) return;
      animInfo.textContent = audio.ready
        ? `Animación ${fmtTime(d.duration)} · Audio ${fmtTime(audio.params.dur)}.`
        : `Animación detectada (${fmtTime(d.duration)} · ${d.frames} cuadros). Agrega un audio.`;
    };
    const onChg = () => { updateAnim(); tab.refresh(); };
    const audio = createAudioPanel(onChg, {
      onUseFullTikTokVideo: (rawUrl) => {
        activateTab(1);
        videoTab.loadTikTokVideoUrl(rawUrl);
      },
    });
    fitSel.addEventListener("change", onChg);

    const picker = createDropPicker({
      buttonLabel: "Elegir imagen, sticker o GIF…",
      accept: "image/*,.webp,.gif,.png,.jpg,.jpeg,.apng",
      hint: "Arrastra un .webp, GIF, PNG o JPG (fijo o animado).",
    });
    const fmt = createFormatSection({
      isGridApplicable: () => d.animated,
      isStillAllowed: () => !d.animated,
      extraNodes: [animWrap],
      getParams: () => (d.file && audio.ready ? {
        visual: d.animated ? { kind: "gif", file: d.file, start: 0, dur: d.duration } : { kind: "image", file: d.file },
        audio: audio.params, fit: d.animated ? fitSel.value : "repetir",
      } : null),
    });
    const tab = buildTab({
      id: "sticker",
      steps: [
        { title: "Imagen, sticker o GIF", nodes: [picker.node, el("div", { class: "row" }, thumb, badge)], ready: () => !!d.file },
        { title: "Audio, TikTok, MyInstants o micrófono", nodes: audio.nodes, ready: () => audio.ready },
      ],
      formatApi: fmt, getBase: () => stripExt(d.file), onStop: () => audio.stopAll(),
    });
    picker.onFile(async (file) => {
      fmt.reset(); picker.info.textContent = `Leyendo ${file.name}…`;
      await runExclusive(async () => {
        try {
          const meta = await App.engine.inspectImage(file);
          d.file = file; d.animated = meta.animated; d.duration = meta.duration; d.frames = meta.frames;
          if (d.url) URL.revokeObjectURL(d.url);
          d.url = URL.createObjectURL(file); thumb.src = d.url; thumb.style.display = "";
          badge.style.display = ""; badge.textContent = d.animated ? `Animado · ${d.frames} cuadros` : `Estático · ${meta.width}×${meta.height}`;
          picker.info.textContent = `${file.name} · ${meta.width}×${meta.height}`;
        } catch (e) { picker.info.textContent = "Error: " + e.message; d.file = null; thumb.style.display = "none"; badge.style.display = "none"; }
      });
      onChg();
    });
    return tab;
  }

  // Tab 2: Video con su sonido (local o link de TikTok completo)
  function makeVideoTab() {
    const picker = createDropPicker({ buttonLabel: "Elegir video…", accept: "video/*,.mp4,.webm,.mov,.mkv", hint: "Arrastra MP4/WebM/MOV/MKV o pega un enlace de TikTok abajo." });
    const trimmer = createTrimmer("video", "Ajusta el inicio y fin del clip.");
    const d = { file: null };
    const tiktokBar = createTikTokVideoBar((f, lbl) => loadVideo(f, lbl));
    const fmt = createFormatSection({
      getParams: () => (d.file && trimmer.loaded ? { visual: { kind: "video", file: d.file, start: trimmer.start, dur: trimmer.len }, audio: { file: d.file, start: trimmer.start, dur: trimmer.len }, fit: "repetir" } : null),
    });
    const tab = buildTab({
      id: "video",
      steps: [
        { title: "Video local o enlace de TikTok", nodes: [picker.node, tiktokBar.node], ready: () => !!d.file },
        { title: "Recortar fragmento", nodes: [trimmer.node], ready: () => trimmer.loaded, enabled: () => trimmer.loaded },
      ],
      formatApi: fmt, getBase: () => stripExt(d.file), onStop: () => trimmer.stop(),
    });
    async function loadVideo(file, label = null) {
      trimmer.stop(); fmt.reset(); picker.info.textContent = `Leyendo ${label || file.name}…`;
      await runExclusive(async () => {
        try { const m = await App.engine.inspectVideo(file); d.file = file; trimmer.load(file, m); picker.info.textContent = `${label || file.name} · ${fmtTime(m.duration)} · ${m.width}×${m.height}`; }
        catch (e) { picker.info.textContent = "Error: " + e.message; d.file = null; trimmer.clear(); }
      });
      tab.refresh();
    }
    picker.onFile((f) => loadVideo(f));
    trimmer.onChange(() => tab.refresh());
    tab.loadTikTokVideoUrl = (u) => tiktokBar.loadFromUrl(u);
    return tab;
  }

  // Tab 3: Video + Otro audio
  function makeMixTab() {
    const picker = createDropPicker({ buttonLabel: "Elegir video…", accept: "video/*,.mp4,.webm,.mov,.mkv", hint: "Video silenciado (o pega un link de TikTok abajo) para combinar con otro audio." });
    const vTrim = createTrimmer("video", "Selecciona el tramo de video.");
    vTrim.setMuted(true);
    const vWrap = el("div", { style: "display:none" }, vTrim.node);
    const tiktokBar = createTikTokVideoBar((f, lbl) => loadMixVideo(f, lbl), "Opcional: importa el video directamente desde un enlace de TikTok.");
    const fitSel = el("select", null,
      el("option", { value: "independiente", textContent: "Mantener cada uno en su duración" }),
      el("option", { value: "repetir", textContent: "Repetir video hasta el fin del audio" }),
      el("option", { value: "congelar", textContent: "Congelar último cuadro hasta el fin del audio" }));
    const d = { file: null };
    const onChg = () => tab.refresh();
    const audio = createAudioPanel(onChg);
    fitSel.addEventListener("change", onChg);
    const fmt = createFormatSection({
      extraNodes: [el("div", { class: "row" }, el("span", null, "Si difieren duraciones"), fitSel)],
      getParams: () => (d.file && audio.ready ? { visual: { kind: "video", file: d.file, start: vTrim.start, dur: vTrim.len }, audio: audio.params, fit: fitSel.value } : null),
    });
    const tab = buildTab({
      id: "mix",
      steps: [
        { title: "Video local o de TikTok", nodes: [picker.node, tiktokBar.node, vWrap], ready: () => !!d.file },
        { title: "Audio, TikTok, MyInstants o micrófono", nodes: audio.nodes, ready: () => audio.ready },
      ],
      formatApi: fmt, getBase: () => stripExt(d.file), onStop: () => { vTrim.stop(); audio.stopAll(); },
    });
    async function loadMixVideo(file, label = null) {
      vTrim.stop(); fmt.reset(); picker.info.textContent = `Leyendo ${label || file.name}…`;
      await runExclusive(async () => {
        try { const m = await App.engine.inspectVideo(file); d.file = file; vTrim.load(file, m); vWrap.style.display = ""; picker.info.textContent = `${label || file.name} · ${fmtTime(m.duration)}`; }
        catch (e) { picker.info.textContent = "Error: " + e.message; d.file = null; vTrim.clear(); vWrap.style.display = "none"; }
      });
      onChg();
    }
    picker.onFile((f) => loadMixVideo(f));
    vTrim.onChange(onChg);
    return tab;
  }

  // Montaje de pestañas
  const host = document.getElementById("editorHost");
  const stickerTab = makeStickerTab();
  const videoTab = makeVideoTab();
  const mixTab = makeMixTab();
  state.tabs = [stickerTab, videoTab, mixTab];
  state.tabs.forEach((t) => host.append(t.node));
  let activeTabIdx = 0;

  function activateTab(idx) {
    if (state.busy) return;
    activeTabIdx = idx;
    tabBtns.forEach((b, i) => b.classList.toggle("active", i === idx));
    state.tabs.forEach((t, i) => t.show(i === idx));
    state.tabs[idx].refresh();
  }
  tabBtns.forEach((b, i) => b.addEventListener("click", () => activateTab(i)));
  activateTab(0);
})();
