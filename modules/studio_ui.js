// SonidoSticker Studio - Panel lateral acoplable con arrastrar y soltar bidireccional con WhatsApp Web
// 100% compatible con Trusted Types (creación exclusiva de nodos DOM, sin plantillas HTML).

(() => {
  const root = (typeof window !== "undefined" ? window : globalThis);
  const App = (root.__SonidoStickerApp__ = root.__SonidoStickerApp__ || {});

  const CHANNEL = "__sonidoStickerMsg";
  const OUTBOUND_MIME = "application/x-sonidosticker-outbound";
  const INBOUND_MIME = "application/x-sonidosticker-inbound";
  const FRAME_STEP = 1 / 30;
  const MIN_CLIP_SEC = 0.3;
  const DEFAULT_CLIP_SEC = 10;
  const MAX_SHELF_ITEMS = 8;
  const EMOJI_PRESETS = ["🔊", "😂", "🎵", "🔥", "💀", "🗣️", "❤️"];
  const PAYPAL_RECEIVER_B64 = "d29sZmZtdXNpaWtlcjkzQGdtYWlsLmNvbQ==";
  const SUPPORT_AMOUNTS = [2, 5, 10];
  const SUPPORT_REMINDER_MS = 60 * 1000; // cada 1 minuto

  function submitPayPalCheckout(amountUsd) {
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

  const STUDIO_CSS = `
  :host { all: initial; }
  *, *::before, *::after { box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }

  .dock-shell {
    position: fixed; top: 10px; right: 10px; bottom: 10px; z-index: 2147482990;
    width: min(465px, 95vw); display: flex; flex-direction: column;
    transition: width 0.18s ease, left 0.18s ease, right 0.18s ease;
  }
  .dock-shell.wide { width: min(720px, 95vw); }
  .dock-shell.left { right: auto; left: 10px; }

  .studio {
    --bg: #fcfbff; --surface: #f3f0fa; --surface-2: #e8e2f6; --fg: #171429; --muted: #665f82;
    --line: #ddd5f0; --accent: #ec3368; --accent-2: #7c3aed; --accent-hover: #d82458; --accent-fg: #ffffff;
    --accent-grad: linear-gradient(135deg, #ff477e 0%, #7c3aed 100%);
    --accent-soft: rgba(236, 51, 104, 0.13); --accent-border: rgba(236, 51, 104, 0.38);
    --wave: #7c3aed;
    --ok: #0ea5a4; --ok-bg: rgba(14, 165, 164, 0.15);
    --warn: #d97706; --warn-bg: rgba(245, 158, 11, 0.20);
    --danger: #e11d48; --danger-bg: rgba(225, 29, 72, 0.14);
    --dim: #8f88a8;
    position: relative; height: 100%; display: flex; flex-direction: column;
    background: var(--bg); color: var(--fg); border-radius: 18px;
    border: 1px solid var(--line); box-shadow: 0 20px 55px rgba(15, 12, 36, 0.36);
    font-size: 13.5px; line-height: 1.4; overflow: hidden;
  }
  .studio.dark {
    --bg: #0e101c; --surface: #16192b; --surface-2: #212540; --fg: #f3f4fc; --muted: #989dbb;
    --line: #2a2f4d; --accent: #ff4d7d; --accent-2: #9b6bff; --accent-hover: #ff356b;
    --accent-grad: linear-gradient(135deg, #ff4d7d 0%, #8b5cf6 100%);
    --accent-soft: rgba(255, 77, 125, 0.16); --accent-border: rgba(155, 107, 255, 0.44);
    --wave: #38bdf8;
    --ok: #2dd4bf; --ok-bg: rgba(45, 212, 191, 0.19);
    --warn: #fbbf24; --warn-bg: rgba(251, 191, 36, 0.20);
    --danger: #fb7185; --danger-bg: rgba(251, 113, 133, 0.20);
    --dim: #757ba0;
  }

  .hdr {
    flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding: 12px 14px 10px; border-bottom: 1px solid var(--line);
    background: linear-gradient(180deg, var(--accent-soft) 0%, transparent 100%), var(--bg);
  }
  .brand { display: flex; align-items: center; gap: 9px; min-width: 0; }
  .brand-title {
    margin: 0; font-size: 16px; font-weight: 800; letter-spacing: -0.02em; white-space: nowrap;
    background: var(--accent-grad); -webkit-background-clip: text; background-clip: text; color: transparent;
  }
  .pill {
    display: inline-flex; align-items: center; font-size: 10.5px; font-weight: 700;
    padding: 2px 8px; border-radius: 999px; background: var(--accent-soft); color: var(--accent); white-space: nowrap;
  }
  .sub { font-size: 11.5px; color: var(--muted); margin-top: 1px; }
  .hdr-actions { display: flex; align-items: center; gap: 5px; flex: none; }
  .tool-btn {
    width: 30px; height: 30px; border-radius: 9px; border: 1px solid var(--line);
    background: var(--surface); color: var(--fg); font-size: 15px; line-height: 1;
    display: inline-flex; align-items: center; justify-content: center; cursor: pointer;
  }
  .tool-btn:hover { background: var(--surface-2); border-color: var(--accent-border); }
  .support-btn {
    display: inline-flex; align-items: center; gap: 5px; height: 30px; padding: 0 11px;
    border-radius: 999px; background: linear-gradient(135deg, #fff1c2 0%, #ffe08a 100%);
    border: 1px solid #eab308; color: #713f12;
    font-size: 12px; font-weight: 750; text-decoration: none; white-space: nowrap;
    transition: transform 0.12s ease, filter 0.14s ease;
  }
  .support-btn:hover { filter: brightness(0.97); transform: translateY(-1px); }
  .studio.dark .support-btn {
    background: linear-gradient(135deg, rgba(250, 204, 21, 0.22) 0%, rgba(245, 158, 11, 0.18) 100%);
    border-color: rgba(251, 191, 36, 0.52); color: #fde047;
  }
  .studio.dark .support-btn:hover { filter: brightness(1.12); }

  .scroll-body { flex: 1; overflow-y: auto; padding: 10px 14px 14px; }

  .hint-banner {
    display: flex; align-items: center; gap: 8px; padding: 8px 11px; border-radius: 11px;
    background: var(--accent-soft); border: 1px solid var(--accent-border);
    font-size: 12px; color: var(--fg); margin-bottom: 10px;
  }
  .hint-banner strong { color: var(--accent); }

  .tabs { display: flex; gap: 5px; margin: 0 0 8px; flex-wrap: wrap; }
  .tab-btn {
    border: 1px solid var(--line); background: var(--surface); color: var(--muted);
    padding: 6px 12px; border-radius: 999px; font-size: 12.5px; font-weight: 650; cursor: pointer;
    transition: all 0.14s ease;
  }
  .tab-btn:hover:not(:disabled):not(.active) { border-color: var(--accent-border); color: var(--fg); }
  .tab-btn.active {
    background: var(--accent-grad); color: var(--accent-fg); border-color: transparent;
    box-shadow: 0 4px 14px rgba(124, 58, 237, 0.28);
  }
  .tab-btn:disabled { opacity: 0.45; cursor: default; }
  .tab-intro { font-size: 12px; color: var(--muted); margin: 2px 2px 8px; }

  .card {
    background: var(--surface); border: 1px solid var(--line); border-radius: 13px;
    padding: 11px 13px; margin: 9px 0; transition: opacity 0.15s;
  }
  .card.disabled { opacity: 0.45; pointer-events: none; }
  .card-title {
    margin: 0 0 8px; font-size: 13.5px; font-weight: 700; display: flex; align-items: center; gap: 7px;
  }
  .step-badge {
    width: 21px; height: 21px; border-radius: 50%; background: var(--accent-grad); color: var(--accent-fg);
    font-size: 11.5px; font-weight: 750; display: inline-flex; align-items: center; justify-content: center; flex: none;
  }

  .dropzone {
    border: 1.5px dashed var(--line); border-radius: 10px; padding: 10px 12px;
    background: var(--bg); display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
    transition: border-color 0.15s, background 0.15s;
  }
  .dropzone.dragover { border-color: var(--accent); background: var(--accent-soft); }

  .tiktok-bar {
    display: flex; flex-direction: column; gap: 5px; margin-top: 7px; padding: 8px 10px;
    border-radius: 10px; background: var(--bg); border: 1px solid var(--line);
  }
  .tiktok-row { display: flex; gap: 6px; align-items: center; }
  .tiktok-input { flex: 1; min-width: 0; }
  .tiktok-opts { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }

  .row { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; margin: 6px 0; }
  .grow { flex: 1; min-width: 120px; }
  .muted { color: var(--muted); font-size: 12px; }
  .warn-text { color: var(--warn); font-size: 12px; font-weight: 600; }

  button { font: inherit; cursor: pointer; }
  button:disabled { opacity: 0.45; cursor: default; }
  .btn-primary {
    padding: 7px 15px; border-radius: 999px; border: none;
    background: var(--accent-grad); color: var(--accent-fg); font-weight: 700; font-size: 13px;
    box-shadow: 0 4px 14px rgba(236, 51, 104, 0.25); transition: transform 0.12s ease, filter 0.14s ease;
  }
  .btn-primary:hover:not(:disabled) { filter: brightness(1.07); transform: translateY(-1px); }
  .btn-soft {
    padding: 5px 11px; border-radius: 999px; border: 1px solid var(--line);
    background: var(--bg); color: var(--fg); font-size: 12px; font-weight: 550;
  }
  .btn-soft:hover:not(:disabled) { background: var(--surface-2); border-color: var(--accent-border); }
  .btn-danger {
    padding: 5px 11px; border-radius: 999px; border: 1px solid var(--danger);
    background: var(--danger-bg); color: var(--danger); font-size: 12px; font-weight: 650;
  }
  .btn-icon { width: 27px; padding: 4px 0; text-align: center; }

  .rec-dot {
    display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--danger);
    animation: pulseRec 1s infinite;
  }
  @keyframes pulseRec { 0%,100% { opacity: 1; } 50% { opacity: 0.25; } }

  .seg { display: inline-flex; border: 1px solid var(--line); border-radius: 999px; overflow: hidden; background: var(--bg); }
  .seg button { border: none; padding: 5px 11px; background: transparent; color: var(--fg); font-size: 12px; font-weight: 550; }
  .seg button.active { background: var(--accent-grad); color: var(--accent-fg); }

  input[type=text], input[type=number], select {
    padding: 5px 8px; border-radius: 8px; border: 1px solid var(--line);
    background: var(--bg); color: var(--fg); font: inherit; max-width: 100%; font-size: 12.5px;
  }
  input[type=text]:focus, input[type=number]:focus, select:focus {
    outline: none; border-color: var(--accent);
  }
  input[type=number] { width: 74px; }
  input[type=text].meta-input { width: 100%; max-width: 220px; }
  input[type=text].emoji-input { width: 50px; text-align: center; font-size: 15px; padding: 3px 4px; }
  label.chk { display: flex; align-items: flex-start; gap: 7px; margin: 6px 0; font-size: 12.5px; cursor: pointer; }

  video.preview-vid {
    display: block; width: 100%; max-height: 210px; background: #000; border-radius: 10px; margin-bottom: 7px;
  }
  .thumb {
    width: 124px; height: 124px; object-fit: contain; border-radius: 10px; border: 1px solid var(--line);
    background: repeating-conic-gradient(#d5cfe8 0 25%, #f1eef9 0 50%) 50% / 14px 14px;
  }
  .studio.dark .thumb {
    background: repeating-conic-gradient(#242842 0 25%, #191c30 0 50%) 50% / 14px 14px;
  }

  .drag-sticker-card {
    display: flex; flex-direction: column; align-items: center; gap: 5px;
    padding: 8px; border-radius: 12px; border: 2px dashed var(--accent);
    background: var(--accent-soft); cursor: grab; user-select: none;
    transition: transform 0.12s ease, box-shadow 0.12s ease;
  }
  .drag-sticker-card:hover { transform: translateY(-1px); box-shadow: 0 8px 22px rgba(255, 77, 125, 0.28); }
  .drag-sticker-card:active { cursor: grabbing; transform: scale(0.98); }
  .drag-sticker-card img { pointer-events: none; }
  .drag-badge {
    font-size: 11px; font-weight: 700; color: var(--accent); text-align: center; max-width: 132px; line-height: 1.25;
  }

  .track {
    position: relative; height: 32px; margin: 10px 6px 5px; background: var(--line);
    border-radius: 8px; cursor: pointer; touch-action: none; user-select: none;
  }
  .track.wave-track { height: 48px; background: var(--bg); border: 1px solid var(--line); }
  .track canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; border-radius: 7px; }
  .track .sel {
    position: absolute; top: 0; bottom: 0; background: rgba(255, 77, 125, 0.24);
    border-top: 2px solid var(--accent); border-bottom: 2px solid var(--accent-2); pointer-events: none;
  }
  .track .handle {
    position: absolute; top: -5px; bottom: -5px; width: 13px; margin-left: -6.5px;
    background: var(--accent-grad); border-radius: 5px; cursor: ew-resize; box-shadow: 0 2px 7px rgba(0,0,0,0.35);
  }
  .track .handle::after {
    content: ""; position: absolute; left: 4px; top: 9px; bottom: 9px; width: 3px;
    border-left: 1px solid rgba(255,255,255,0.85); border-right: 1px solid rgba(255,255,255,0.85);
  }
  .track .playhead {
    position: absolute; top: -6px; bottom: -6px; width: 2px; margin-left: -1px;
    background: var(--fg); pointer-events: none;
  }
  .track-times { display: flex; justify-content: space-between; font-size: 11px; color: var(--muted); margin: 0 6px; }
  .trim-grid { display: grid; grid-template-columns: auto auto 1fr; gap: 5px 8px; align-items: center; margin-top: 6px; }

  .summary-box { background: var(--bg); border: 1px solid var(--line); border-radius: 9px; padding: 7px 10px; margin: 6px 0; font-size: 12.5px; }
  .matrix-wrap { overflow-x: auto; margin: 6px 0; }
  table.matrix { border-collapse: separate; border-spacing: 2px; font-size: 11px; }
  table.matrix th { color: var(--muted); font-weight: 650; padding: 2px 4px; text-align: center; }
  table.matrix th.dim-col { text-align: right; }
  table.matrix td button {
    width: 46px; padding: 4px 0; border-radius: 5px; border: 1.5px solid transparent;
    font-size: 11px; background: transparent; color: var(--dim);
  }
  table.matrix td button.ok { background: var(--ok-bg); color: var(--fg); }
  table.matrix td button.low { background: var(--warn-bg); color: var(--fg); }
  table.matrix td button.over, table.matrix td button.unavailable { cursor: default; opacity: 0.55; }
  table.matrix td button.chosen { border-color: var(--accent); font-weight: 750; }

  .legend { display: flex; gap: 10px; flex-wrap: wrap; font-size: 11px; color: var(--muted); margin-top: 4px; }
  .legend i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; vertical-align: -1px; margin-right: 4px; }

  .meta-grid { display: grid; grid-template-columns: auto 1fr; gap: 6px 8px; align-items: center; margin: 6px 0 9px; }
  .emoji-bar { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
  .emoji-chip {
    width: 28px; height: 28px; border-radius: 7px; border: 1px solid var(--line);
    background: var(--bg); font-size: 15px; display: inline-flex; align-items: center; justify-content: center;
  }
  .emoji-chip.active { border-color: var(--accent); background: var(--accent-soft); }

  .progress { height: 6px; background: var(--line); border-radius: 999px; overflow: hidden; margin-top: 7px; }
  .progress > div { height: 100%; width: 0; background: var(--accent-grad); transition: width 0.18s ease; }
  .status { font-size: 12.5px; margin-top: 6px; min-height: 18px; }
  .status.error { color: var(--danger); font-weight: 650; }
  .result-box {
    display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-top: 9px;
    padding: 10px; border-radius: 11px; background: var(--bg); border: 1px solid var(--line);
  }
  .result-box audio { width: 100%; max-width: 250px; height: 34px; }

  /* Bandeja de stickers listos de la sesión */
  .shelf {
    flex: none; border-top: 1px solid var(--line); background: var(--surface);
    padding: 8px 12px; display: none;
  }
  .shelf.has-items { display: block; }
  .shelf-title { font-size: 11.5px; font-weight: 700; color: var(--muted); margin-bottom: 6px; display: flex; justify-content: space-between; align-items: center; }
  .shelf-strip { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 2px; }
  .shelf-tile {
    flex: none; width: 66px; padding: 4px; border-radius: 10px; border: 1.5px solid var(--line);
    background: var(--bg); display: flex; flex-direction: column; align-items: center; gap: 2px;
    cursor: grab; user-select: none; position: relative;
  }
  .shelf-tile:hover { border-color: var(--accent); }
  .shelf-tile:active { cursor: grabbing; }
  .shelf-tile img { width: 52px; height: 52px; object-fit: contain; pointer-events: none; border-radius: 6px; }
  .shelf-tile span { font-size: 10px; color: var(--muted); white-space: nowrap; }

  /* Cortina de recepción al arrastrar un sticker DESDE WhatsApp hacia el panel */
  .inbound-curtain {
    position: absolute; inset: 0; z-index: 50; display: none; align-items: center; justify-content: center;
    background: rgba(139, 92, 246, 0.20); backdrop-filter: blur(4px);
    border: 3px dashed var(--accent); border-radius: 18px; pointer-events: none; padding: 20px; text-align: center;
  }
  .inbound-curtain.show { display: flex; }
  .inbound-card {
    background: var(--bg); color: var(--fg); border: 1.5px solid var(--accent);
    border-radius: 14px; padding: 16px 20px; box-shadow: 0 12px 32px rgba(15,12,36,0.38);
  }
  .inbound-card h4 { margin: 0 0 4px; font-size: 15px; color: var(--accent); }

  /* Capa de destino sobre WhatsApp Web al arrastrar un sticker DE VUELTA */
  .wa-drop-ring {
    position: fixed; z-index: 2147482980; pointer-events: none; display: none;
    border: 3px dashed #ff4d7d; border-radius: 13px;
    background: rgba(139, 92, 246, 0.16); box-shadow: inset 0 0 0 2px rgba(255, 77, 125, 0.25);
    transition: all 0.08s ease;
  }
  .wa-drop-ring.show { display: block; }
  .wa-drop-label {
    position: fixed; z-index: 2147482995; pointer-events: none; display: none;
    background: linear-gradient(135deg, #1b1130 0%, #2a1338 100%); color: #ffffff;
    border: 1.5px solid #ff4d7d;
    padding: 7px 14px; border-radius: 999px; font-size: 12.5px; font-weight: 700;
    box-shadow: 0 10px 28px rgba(15, 10, 34, 0.48); white-space: nowrap; max-width: 80vw; overflow: hidden; text-overflow: ellipsis;
  }
  .wa-drop-label.show { display: block; }
  .drag-ghost {
    position: fixed; z-index: 2147483002; pointer-events: none; display: none;
    width: 96px; height: 96px; transform: translate(-50%, -50%);
    border-radius: 14px; padding: 6px; background: rgba(14, 16, 28, 0.84);
    border: 2px solid #ff4d7d; box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
    align-items: center; justify-content: center;
  }
  .drag-ghost.show { display: flex; }
  .drag-ghost img { width: 82px; height: 82px; object-fit: contain; pointer-events: none; }
  .drag-ghost-tag {
    position: absolute; right: -6px; bottom: -6px; padding: 2px 7px; border-radius: 999px;
    background: linear-gradient(135deg, #ff4d7d 0%, #8b5cf6 100%); color: #fff; font-size: 11px; font-weight: 800;
  }

  /* Notificación flotante (toast) */
  .toast {
    position: fixed; left: 50%; bottom: 22px; transform: translateX(-50%); z-index: 2147483005;
    background: linear-gradient(135deg, #16152b 0%, #24173a 100%); color: #f6f4ff;
    border: 1.5px solid #ff4d7d;
    padding: 10px 18px; border-radius: 999px; font-size: 13px; font-weight: 600;
    box-shadow: 0 10px 30px rgba(15, 10, 34, 0.48); pointer-events: none; display: none;
  }
  .toast.show { display: block; }
  .toast.error { border-color: #fb7185; background: #3b0d1f; color: #ffe4e6; }

  /* Notificación periódica de apoyo (cada 1 min) */
  .support-popup {
    position: fixed; left: 18px; bottom: 18px; z-index: 2147483006;
    width: min(340px, 90vw); padding: 12px 14px; border-radius: 15px;
    background: #fcfbff; color: #171429; border: 1.5px solid #ec3368;
    box-shadow: 0 14px 38px rgba(15, 10, 36, 0.34);
    display: none; flex-direction: column; gap: 9px;
    animation: popSlideIn 0.22s ease;
  }
  .support-popup.dark {
    background: linear-gradient(145deg, #131528 0%, #1d1633 100%);
    color: #f4f5fc; border-color: #ff4d7d;
    box-shadow: 0 16px 42px rgba(0, 0, 0, 0.55);
  }
  .support-popup.show { display: flex; }
  .support-popup-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
  .support-popup-title { font-size: 13.5px; font-weight: 750; margin: 0; }
  .support-popup-desc { font-size: 12px; opacity: 0.82; margin: 2px 0 0; line-height: 1.35; }
  .support-popup-close {
    width: 24px; height: 24px; border-radius: 50%; border: none; background: rgba(128,128,160,0.16);
    color: inherit; font-size: 16px; line-height: 1; cursor: pointer; flex: none;
    display: inline-flex; align-items: center; justify-content: center;
  }
  .support-popup-close:hover { background: rgba(128,128,160,0.3); }
  .support-popup-actions { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
  .support-amounts { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
  .amt-chip {
    padding: 4px 10px; border-radius: 999px; border: 1px solid rgba(139, 92, 246, 0.38);
    background: rgba(139, 92, 246, 0.08); color: inherit; font-size: 12px; font-weight: 700; cursor: pointer;
  }
  .amt-chip.active {
    background: linear-gradient(135deg, #ff4d7d 0%, #8b5cf6 100%); color: #ffffff; border-color: transparent;
  }
  .amt-custom {
    width: 72px; padding: 4px 7px; border-radius: 999px; border: 1px solid rgba(139, 92, 246, 0.42);
    background: rgba(255, 255, 255, 0.08); color: inherit; font-size: 12px; font-weight: 600; text-align: center;
  }
  .support-popup-cta {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px; flex: 1;
    padding: 8px 13px; border-radius: 999px; text-decoration: none; font-size: 12.5px; font-weight: 750;
    background: linear-gradient(135deg, #ffda6a 0%, #f59e0b 100%); color: #422006;
    box-shadow: 0 4px 14px rgba(245, 158, 11, 0.30); transition: filter 0.14s ease, transform 0.12s ease;
  }
  .support-popup-cta:hover { filter: brightness(1.05); transform: translateY(-1px); }
  .support-copy-btn {
    padding: 7px 11px; border-radius: 999px; border: 1px solid rgba(139, 92, 246, 0.42);
    background: rgba(139, 92, 246, 0.12); color: inherit; font-size: 11.5px; font-weight: 650; cursor: pointer; white-space: nowrap;
  }
  .support-copy-btn:hover { background: rgba(139, 92, 246, 0.24); }
  .support-dismiss-btn {
    align-self: center; background: none; border: none; padding: 2px 6px; margin-top: -2px;
    color: inherit; opacity: 0.62; font-size: 11px; text-decoration: underline; cursor: pointer;
  }
  .support-dismiss-btn:hover { opacity: 0.95; }
  @keyframes popSlideIn {
    from { opacity: 0; transform: translateY(14px); }
    to { opacity: 1; transform: translateY(0); }
  }

  details { margin-top: 8px; }
  summary { cursor: pointer; color: var(--muted); font-size: 12px; font-weight: 600; }
  .diag-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(175px, 1fr)); gap: 5px; margin-top: 7px; font-size: 11.5px; }
  .diag-item { background: var(--bg); border: 1px solid var(--line); border-radius: 8px; padding: 5px 8px; display: flex; justify-content: space-between; align-items: center; }
  .diag-ok { color: var(--ok); font-weight: 700; }
  .diag-bad { color: var(--danger); font-weight: 700; }

  /* Plan Freemium (20 gratis) + Modal SonidoSticker PRO */
  .pro-btn {
    padding: 4px 10px; border-radius: 999px; font-size: 11.5px; font-weight: 750; cursor: pointer;
    border: 1px solid rgba(124, 58, 237, 0.45);
    background: linear-gradient(135deg, rgba(255, 71, 126, 0.14), rgba(124, 58, 237, 0.18));
    color: var(--ink); white-space: nowrap; transition: transform 0.12s ease, filter 0.14s ease;
  }
  .pro-btn:hover { transform: translateY(-1px); filter: brightness(1.06); }
  .pro-btn.is-pro { background: linear-gradient(135deg, #10b981, #06b6d4); color: #ffffff; border-color: transparent; }
  .pro-btn.is-low { border-color: rgba(255, 71, 126, 0.8); background: linear-gradient(135deg, rgba(255, 71, 126, 0.28), rgba(124, 58, 237, 0.24)); }

  .pro-backdrop {
    position: fixed; inset: 0; z-index: 2147483644; display: none;
    align-items: center; justify-content: center; padding: 14px;
    background: rgba(8, 9, 20, 0.68); backdrop-filter: blur(6px);
  }
  .pro-backdrop.show { display: flex; }
  .pro-modal {
    width: min(460px, 100%); max-height: 90vh; overflow-y: auto;
    border-radius: 16px; padding: 18px;
    background: #ffffff; color: #161529; border: 1px solid rgba(255, 71, 126, 0.35);
    box-shadow: 0 22px 58px rgba(0, 0, 0, 0.42); font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
  }
  .pro-modal.dark { background: #141226; color: #f5f3ff; border-color: rgba(255, 71, 126, 0.45); }
  .pro-modal-hdr { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; margin-bottom: 10px; }
  .pro-badge-top {
    display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 10.5px; font-weight: 800;
    letter-spacing: 0.05em; background: linear-gradient(135deg, #ff477e, #7c3aed); color: #ffffff; margin-bottom: 5px;
  }
  .pro-modal-title { margin: 0 0 4px; font-size: 17px; font-weight: 800; }
  .pro-modal-desc { margin: 0; font-size: 12.2px; opacity: 0.8; line-height: 1.42; }
  .pro-plans { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; margin: 12px 0; }
  .pro-plan-card {
    display: flex; flex-direction: column; gap: 4px; padding: 11px; border-radius: 12px;
    border: 1px solid rgba(124, 58, 237, 0.24); background: rgba(124, 58, 237, 0.06);
  }
  .pro-plan-card.featured {
    border-color: rgba(255, 71, 126, 0.65); background: rgba(255, 71, 126, 0.08);
  }
  .pro-plan-tag {
    align-self: flex-start; padding: 2px 7px; border-radius: 999px; font-size: 10px; font-weight: 800;
    background: rgba(124, 58, 237, 0.2); color: #7c3aed;
  }
  .pro-modal.dark .pro-plan-tag { color: #d8b4fe; }
  .pro-plan-card.featured .pro-plan-tag { background: linear-gradient(135deg, #ff477e, #7c3aed); color: #ffffff; }
  .pro-plan-name { font-size: 13px; font-weight: 750; }
  .pro-plan-price { font-size: 22px; font-weight: 800; line-height: 1.1; }
  .pro-plan-price span { font-size: 11px; font-weight: 600; opacity: 0.72; }
  .pro-plan-sub { font-size: 11px; opacity: 0.75; min-height: 15px; }
  .pro-plan-cta {
    margin-top: 5px; display: inline-flex; align-items: center; justify-content: center;
    padding: 7px 10px; border-radius: 9px; text-decoration: none; font-size: 12px; font-weight: 750;
    background: linear-gradient(135deg, #ff477e, #7c3aed); color: #ffffff; border: none; cursor: pointer;
  }
  .pro-plan-cta.secondary { background: rgba(124, 58, 237, 0.14); color: inherit; border: 1px solid rgba(124, 58, 237, 0.32); }
  .pro-plan-cta.disabled { opacity: 0.55; pointer-events: none; }
  .pro-perks { margin: 8px 0 12px; padding-left: 17px; font-size: 12px; opacity: 0.85; line-height: 1.48; }
  .pro-perks li { margin: 3px 0; }
  .pro-key-box { margin-top: 8px; padding-top: 10px; border-top: 1px solid rgba(128, 128, 160, 0.25); }
  .pro-key-lbl { font-size: 12px; font-weight: 700; margin-bottom: 5px; }
  .pro-key-row { display: flex; gap: 7px; }
  .pro-key-input {
    flex: 1; min-width: 0; padding: 7px 10px; border-radius: 9px; font: inherit; font-size: 12.5px;
    border: 1px solid rgba(128, 128, 160, 0.35); background: rgba(128, 128, 160, 0.08); color: inherit;
  }
  .pro-status { margin-top: 6px; font-size: 12px; min-height: 16px; }
  .pro-status.ok { color: #10b981; font-weight: 700; }
  .pro-status.err { color: #ef4444; font-weight: 700; }
  .pro-active-box {
    display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
    padding: 10px 12px; border-radius: 11px; margin-bottom: 10px;
    background: rgba(16, 185, 129, 0.14); border: 1px solid rgba(16, 185, 129, 0.45); font-size: 12.5px;
  }
  `;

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
    for (const child of children.flat()) {
      if (child != null && child !== false) {
        node.append(child.nodeType ? child : document.createTextNode(String(child)));
      }
    }
    return node;
  }

  function buildLogoSvg() {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 128 128");
    svg.setAttribute("width", "30");
    svg.setAttribute("height", "30");
    const defs = document.createElementNS(NS, "defs");
    const grad = document.createElementNS(NS, "linearGradient");
    grad.setAttribute("id", "ssLogoBg");
    grad.setAttribute("x1", "0%");
    grad.setAttribute("y1", "0%");
    grad.setAttribute("x2", "100%");
    grad.setAttribute("y2", "100%");
    const s1 = document.createElementNS(NS, "stop");
    s1.setAttribute("offset", "0%");
    s1.setAttribute("stop-color", "#ff477e");
    const s2 = document.createElementNS(NS, "stop");
    s2.setAttribute("offset", "100%");
    s2.setAttribute("stop-color", "#7c3aed");
    grad.append(s1, s2);
    defs.appendChild(grad);
    svg.appendChild(defs);

    const add = (tag, attrs) => {
      const n = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      svg.appendChild(n);
    };
    add("rect", { x: "4", y: "4", width: "120", height: "120", rx: "30", fill: "url(#ssLogoBg)" });
    add("path", { d: "M34 20 h60 a14 14 0 0 1 14 14 v48 l-26 26 h-48 a14 14 0 0 1 -14 -14 v-60 a14 14 0 0 1 14 -14 z", fill: "#ffffff" });
    add("path", { d: "M108 82 l-26 26 v-16 a10 10 0 0 1 10 -10 z", fill: "#e9d5ff" });
    add("rect", { x: "32", y: "53", width: "8", height: "22", rx: "4", fill: "#ff477e" });
    add("rect", { x: "45", y: "41", width: "8", height: "46", rx: "4", fill: "#e11d74" });
    add("rect", { x: "58", y: "33", width: "8", height: "62", rx: "4", fill: "#7c3aed" });
    add("rect", { x: "71", y: "43", width: "8", height: "38", rx: "4", fill: "#9333ea" });
    add("rect", { x: "84", y: "52", width: "8", height: "20", rx: "4", fill: "#06b6d4" });
    return svg;
  }

  function applyStyles(shadowRoot) {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(STUDIO_CSS);
      shadowRoot.adoptedStyleSheets = [sheet];
    } catch (_e) {
      shadowRoot.append(el("style", { textContent: STUDIO_CSS }));
    }
  }

  function triggerDownload(blob, filename) {
    const link = el("a", { href: URL.createObjectURL(blob), download: filename });
    document.body.append(link);
    link.click();
    setTimeout(() => {
      URL.revokeObjectURL(link.href);
      link.remove();
    }, 2000);
  }

  const prefs = {
    read(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw == null ? fallback : JSON.parse(raw);
      } catch (_e) {
        return fallback;
      }
    },
    write(key, val) {
      try {
        localStorage.setItem(key, JSON.stringify(val));
      } catch (_e) {}
    },
  };

  const formatTime = (sec) => (sec >= 60 ? `${Math.floor(sec / 60)}:${(sec % 60).toFixed(2).padStart(5, "0")}` : `${sec.toFixed(2)} s`);
  const formatBytes = (bytes) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(2)} MB` : `${Math.round(bytes / 1000)} KB`);
  const stripExt = (file) => (file && file.name ? file.name.replace(/\.[^.]+$/, "") : "sonidosticker");

  function detectDarkMode() {
    try {
      return document.body.classList.contains("dark")
        || document.documentElement.classList.contains("dark")
        || window.matchMedia("(prefers-color-scheme: dark)").matches;
    } catch (_e) {
      return false;
    }
  }

  function mountStudio() {
    if (document.getElementById("sonido-sticker-studio-host")) return;
    const host = el("div", { id: "sonido-sticker-studio-host" });
    document.body.append(host);
    const shadow = host.attachShadow({ mode: "open" });
    applyStyles(shadow);

    const state = {
      open: false,
      busy: false,
      abortCtrl: null,
      tabs: [],
      refreshTabs: () => {},
      inboundDrag: null,
      outboundDrag: null,
      shelf: [],
      pro: {
        paywallEnabled: false,
        freeQuota: 20,
        used: 0,
        remaining: 20,
        isPro: false,
        planLabel: "PRO",
        emailMasked: "",
        devicesUsed: 1,
        maxDevices: 3,
        cancelled: false,
        endsAt: null,
        plans: {
          monthly: { id: "monthly", label: "PRO Mensual", price: "1.99", currency: "USD", interval: "mes", badge: "Flexible", subtitle: "Cancela cuando quieras", checkout_url: "" },
          annual: { id: "annual", label: "PRO Anual", price: "12.99", currency: "USD", interval: "año", badge: "Ahorra 45%", subtitle: "Equivale a $1.08 USD / mes", checkout_url: "" },
        },
      },
    };

    // ------------------------------------------------------------ overlays globales (toast + resaltador de destino en WA)
    const waDropRing = el("div", { class: "wa-drop-ring" });
    const waDropLabel = el("div", { class: "wa-drop-label" });
    const dragGhostImg = el("img", { alt: "" });
    const dragGhost = el("div", { class: "drag-ghost" }, dragGhostImg, el("span", { class: "drag-ghost-tag" }, "🔊"));
    const toastEl = el("div", { class: "toast" });

    // Notificación periódica de apoyo en PayPal (cada 1 minuto) mediante POST oculto (sin mostrar correo)
    let chosenSupportAmount = 5;
    const supportCloseBtn = el("button", { class: "support-popup-close", type: "button", title: "Cerrar", textContent: "×" });
    const supportCtaBtn = el("button", {
      class: "support-popup-cta",
      type: "button",
      style: "border:none",
      textContent: `💛 Apoyar $${chosenSupportAmount} USD en PayPal`,
    });
    const customAmountInput = el("input", {
      class: "amt-custom",
      type: "number",
      min: 1,
      step: 1,
      placeholder: "Otro $",
      title: "Escribe otro monto en USD",
    });
    const amountChips = SUPPORT_AMOUNTS.map((amt) => el("button", {
      type: "button",
      class: "amt-chip" + (amt === chosenSupportAmount ? " active" : ""),
      textContent: `$${amt}`,
      onclick: () => {
        customAmountInput.value = "";
        updateSupportAmount(amt);
      },
    }));

    function updateSupportAmount(val) {
      const clean = Math.max(1, Number(val) || 5);
      chosenSupportAmount = clean;
      amountChips.forEach((btn, idx) => btn.classList.toggle("active", !customAmountInput.value && SUPPORT_AMOUNTS[idx] === clean));
      const displayAmt = Number.isInteger(clean) ? String(clean) : clean.toFixed(2);
      supportCtaBtn.textContent = `💛 Apoyar $${displayAmt} USD en PayPal`;
    }

    customAmountInput.addEventListener("input", () => {
      const parsed = parseFloat(customAmountInput.value);
      if (parsed >= 1) updateSupportAmount(parsed);
      else amountChips.forEach((btn) => btn.classList.remove("active"));
    });

    const SUPPORT_MUTED_KEY = "sonidosticker_support_muted_v1";
    const supportDismissBtn = el("button", {
      class: "support-dismiss-btn",
      type: "button",
      textContent: "No volver a mostrar, no quiero apoyar",
    });

    const supportPopup = el("div", { class: "support-popup", role: "status" },
      el("div", { class: "support-popup-top" },
        el("div", null,
          el("div", { class: "support-popup-title" }, "¿Te gusta SonidoSticker Studio?"),
          el("div", { class: "support-popup-desc" }, "Si te ayuda a crear stickers con audio, puedes apoyar el proyecto con un aporte voluntario seguro vía PayPal.")),
        supportCloseBtn),
      el("div", { class: "support-amounts" }, ...amountChips, customAmountInput),
      el("div", { class: "support-popup-actions" }, supportCtaBtn),
      supportDismissBtn
    );
    shadow.append(waDropRing, waDropLabel, dragGhost, toastEl, supportPopup);

    let supportHideTimer = 0;
    let supportHovering = false;
    let pendingSupportReminder = false;
    let supportMuted = !!prefs.read(SUPPORT_MUTED_KEY, false);
    let supportIntervalId = 0;

    function hideSupportPopup() {
      clearTimeout(supportHideTimer);
      supportPopup.classList.remove("show");
    }

    function scheduleSupportAutoHide() {
      clearTimeout(supportHideTimer);
      supportHideTimer = setTimeout(() => {
        if (!supportHovering && shadow.activeElement !== customAmountInput) {
          supportPopup.classList.remove("show");
        }
      }, 18000);
    }

    function showSupportPopup(autoHide = true) {
      if (state.pro && state.pro.isPro) {
        hideSupportPopup();
        return;
      }
      if (autoHide && supportMuted) return;
      if (autoHide && document.visibilityState !== "visible") {
        pendingSupportReminder = true;
        return;
      }
      pendingSupportReminder = false;
      supportPopup.classList.toggle("dark", detectDarkMode());
      supportPopup.classList.add("show");
      if (autoHide) scheduleSupportAutoHide();
      else clearTimeout(supportHideTimer);
    }

    supportCloseBtn.addEventListener("click", hideSupportPopup);
    supportDismissBtn.addEventListener("click", () => {
      supportMuted = true;
      pendingSupportReminder = false;
      prefs.write(SUPPORT_MUTED_KEY, true);
      if (supportIntervalId) {
        clearInterval(supportIntervalId);
        supportIntervalId = 0;
      }
      hideSupportPopup();
    });
    supportCtaBtn.addEventListener("click", () => {
      submitPayPalCheckout(chosenSupportAmount);
      hideSupportPopup();
    });
    supportPopup.addEventListener("mouseenter", () => {
      supportHovering = true;
      clearTimeout(supportHideTimer);
    });
    supportPopup.addEventListener("mouseleave", () => {
      supportHovering = false;
      if (supportPopup.classList.contains("show")) scheduleSupportAutoHide();
    });

    if (!supportMuted) {
      supportIntervalId = setInterval(() => showSupportPopup(true), SUPPORT_REMINDER_MS);
    }
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && pendingSupportReminder && !supportMuted) {
        showSupportPopup(true);
      }
    });

    let toastTimer = 0;
    function showToast(msg, { isError = false, ms = 3200 } = {}) {
      clearTimeout(toastTimer);
      toastEl.textContent = msg;
      toastEl.className = "toast show" + (isError ? " error" : "");
      if (ms > 0) {
        toastTimer = setTimeout(() => { toastEl.classList.remove("show"); }, ms);
      }
    }

    function hideWaDropOverlay() {
      waDropRing.classList.remove("show");
      waDropLabel.classList.remove("show");
    }

    function positionWaDropOverlay(rect, labelText, clientX, clientY) {
      if (rect) {
        waDropRing.style.left = `${Math.max(2, rect.left)}px`;
        waDropRing.style.top = `${Math.max(2, rect.top)}px`;
        waDropRing.style.width = `${Math.max(20, rect.width)}px`;
        waDropRing.style.height = `${Math.max(20, rect.height)}px`;
        waDropRing.classList.add("show");
      } else {
        waDropRing.classList.remove("show");
      }
      waDropLabel.textContent = labelText;
      const lx = Math.max(12, Math.min(window.innerWidth - 360, clientX + 14));
      const ly = Math.max(12, Math.min(window.innerHeight - 44, clientY - 38));
      waDropLabel.style.left = `${lx}px`;
      waDropLabel.style.top = `${ly}px`;
      waDropLabel.classList.add("show");
    }

    function setBusy(flag) {
      state.busy = flag;
      state.tabs.forEach((t) => t.refresh());
      state.refreshTabs();
    }

    async function runExclusive(taskFn) {
      const ctrl = new AbortController();
      state.abortCtrl = ctrl;
      setBusy(true);
      try {
        return await taskFn(ctrl.signal);
      } finally {
        state.abortCtrl = null;
        setBusy(false);
      }
    }

    // ------------------------------------------------------------ bandeja de sesión (stickers creados listos para arrastrar)
    const shelfAudio = el("audio", { preload: "auto" });
    const shelfStrip = el("div", { class: "shelf-strip" });
    const shelfCount = el("span", { class: "muted" });
    const shelfBox = el("div", { class: "shelf" },
      el("div", { class: "shelf-title" },
        el("span", null, "✋ Stickers listos (arrástralos a cualquier chat de WhatsApp)"),
        shelfCount),
      shelfStrip
    );

    function bindPointerDragToWhatsApp(elem, { getArtifact, getImgSrc, syncMetaFn = null, onClick = null }) {
      elem.style.touchAction = "none";
      elem.addEventListener("pointerdown", (downEv) => {
        if (downEv.button !== 0 || state.busy) return;
        const artifact = getArtifact();
        if (!artifact) return;
        downEv.preventDefault();

        const startX = downEv.clientX;
        const startY = downEv.clientY;
        let dragging = false;

        const onMove = (moveEv) => {
          const dx = moveEv.clientX - startX;
          const dy = moveEv.clientY - startY;
          if (!dragging && Math.hypot(dx, dy) < 6) return;
          if (!dragging) {
            dragging = true;
            state.outboundDrag = { artifact, syncMetaFn };
            dragGhostImg.src = getImgSrc() || "";
            dragGhost.classList.add("show");
            document.body.style.cursor = "grabbing";
          }
          dragGhost.style.left = `${moveEv.clientX}px`;
          dragGhost.style.top = `${moveEv.clientY}px`;

          const zone = resolveWhatsAppDropZone(moveEv.clientX, moveEv.clientY);
          if (!zone) {
            hideWaDropOverlay();
            return;
          }
          if (zone.kind === "sidebar" || zone.kind === "main") {
            positionWaDropOverlay(
              zone.rect,
              `🔊 Soltar para enviar como sticker con audio a «${zone.title}»`,
              moveEv.clientX,
              moveEv.clientY
            );
          } else {
            positionWaDropOverlay(
              null,
              "Arrastra sobre el chat abierto o sobre una conversación de la lista",
              moveEv.clientX,
              moveEv.clientY
            );
          }
        };

        const cleanup = () => {
          window.removeEventListener("pointermove", onMove, true);
          window.removeEventListener("pointerup", onUp, true);
          window.removeEventListener("pointercancel", onCancel, true);
          dragGhost.classList.remove("show");
          hideWaDropOverlay();
          document.body.style.cursor = "";
          state.outboundDrag = null;
        };

        const onCancel = () => cleanup();

        const onUp = async (upEv) => {
          const wasDragging = dragging;
          cleanup();
          if (!wasDragging) {
            if (onClick) onClick();
            return;
          }
          const zone = resolveWhatsAppDropZone(upEv.clientX, upEv.clientY);
          if (!zone || zone.kind === "none") {
            showToast("Suelta el sticker sobre un chat abierto o sobre un contacto de la lista.", { isError: true });
            return;
          }
          try {
            await runExclusive(async () => {
              if (syncMetaFn) await syncMetaFn();
              let targetChat = zone.chat;
              if (!targetChat && zone.kind === "sidebar" && zone.row) {
                showToast(`⏳ Abriendo «${zone.title}»…`, { ms: 0 });
                targetChat = await App.whatsapp.activateSidebarRowFallback(zone.row);
              }
              showToast(`⏳ Enviando sticker con audio a «${zone.title}»…`, { ms: 0 });
              const res = await App.whatsapp.sendAudioSticker(artifact, {
                targetChat,
                destination: "abierto",
                openForward: false,
                onProgress: (txt) => showToast(`⏳ ${txt}`, { ms: 0 }),
              });
              showToast(`✅ Sticker con audio enviado a «${res.chatTitle || zone.title}»`);
            });
          } catch (err) {
            showToast("Error al enviar sticker: " + err.message, { isError: true, ms: 4500 });
          }
        };

        window.addEventListener("pointermove", onMove, true);
        window.addEventListener("pointerup", onUp, true);
        window.addEventListener("pointercancel", onCancel, true);
      });
    }

    function addToSessionShelf(artifact) {
      const imgUrl = URL.createObjectURL(artifact.webpBlob);
      const audUrl = URL.createObjectURL(artifact.oggBlob);
      const entry = {
        id: String(Date.now()) + Math.random().toString(36).slice(2, 6),
        artifact,
        imgUrl,
        audUrl,
      };
      state.shelf.unshift(entry);
      while (state.shelf.length > MAX_SHELF_ITEMS) {
        const old = state.shelf.pop();
        URL.revokeObjectURL(old.imgUrl);
        URL.revokeObjectURL(old.audUrl);
      }
      renderShelf();
    }

    function renderShelf() {
      shelfStrip.textContent = "";
      shelfBox.classList.toggle("has-items", state.shelf.length > 0);
      shelfCount.textContent = `${state.shelf.length} en sesión`;
      for (const item of state.shelf) {
        const img = el("img", { src: item.imgUrl, alt: "Sticker con audio", draggable: false });
        const tile = el("div", {
          class: "shelf-tile",
          draggable: false,
          title: "Mantén pulsado y arrastra hacia un chat de WhatsApp para enviarlo · Clic para escuchar",
        }, img, el("span", null, `🔊 ${formatTime(item.artifact.info.audioDuration)}`));
        bindPointerDragToWhatsApp(tile, {
          getArtifact: () => item.artifact,
          getImgSrc: () => item.imgUrl,
          onClick: () => {
            const u = img.src;
            img.src = "";
            img.src = u;
            shelfAudio.src = item.audUrl;
            shelfAudio.currentTime = 0;
            shelfAudio.play().catch(() => {});
          },
        });
        shelfStrip.append(tile);
      }
    }

    // ------------------------------------------------------------ DropPicker (clic o arrastrar y soltar archivos/stickers)
    function createDropPicker({ buttonLabel, accept, hint, extraButtons = [], onWhatsAppSticker = null }) {
      const input = el("input", { type: "file", accept, style: "display:none" });
      const btn = el("button", { class: "btn-primary", textContent: buttonLabel, type: "button" });
      const info = el("span", { class: "muted grow" }, hint);
      const zone = el("div", { class: "dropzone" }, btn, ...extraButtons, info, input);
      let fileHandler = () => {};

      btn.addEventListener("click", () => input.click());
      input.addEventListener("change", () => {
        const file = input.files && input.files[0];
        input.value = "";
        if (file) fileHandler(file);
      });

      zone.addEventListener("dragover", (ev) => {
        if (state.outboundDrag) return;
        ev.preventDefault();
        if (!state.busy) zone.classList.add("dragover");
      });
      zone.addEventListener("dragleave", () => zone.classList.remove("dragover"));
      zone.addEventListener("drop", async (ev) => {
        if (state.outboundDrag) return;
        ev.preventDefault();
        ev.stopPropagation();
        zone.classList.remove("dragover");
        inboundCurtain.classList.remove("show");
        if (state.busy) return;

        const droppedFile = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
        if (droppedFile) {
          fileHandler(droppedFile);
          return;
        }
        if (onWhatsAppSticker) {
          const dragSnap = state.inboundDrag;
          state.inboundDrag = null;
          const waFile = await App.whatsapp.extractDraggedStickerFile(dragSnap, ev.dataTransfer);
          if (waFile) onWhatsAppSticker(waFile);
        }
      });

      return {
        node: zone,
        btn,
        info,
        onFile: (fn) => { fileHandler = fn; },
      };
    }

    // ------------------------------------------------------------ Trimmer (video o forma de onda)
    function createTrimmer(kind, helperText) {
      const isVideo = kind === "video";
      const media = isVideo
        ? el("video", { class: "preview-vid", playsInline: true, preload: "auto" })
        : el("audio", { preload: "auto" });
      const waveCanvas = isVideo ? null : el("canvas");
      const selBand = el("div", { class: "sel" });
      const leftHandle = el("div", { class: "handle", title: "Inicio del recorte (arrastra)" });
      const rightHandle = el("div", { class: "handle", title: "Fin del recorte (arrastra)" });
      const playhead = el("div", { class: "playhead" });
      const track = el("div", {
        class: "track" + (isVideo ? "" : " wave-track"),
        title: "Haz clic o arrastra para mover el cursor",
      }, waveCanvas, selBand, playhead, leftHandle, rightHandle);

      const leftTimeLbl = el("span");
      const rightTimeLbl = el("span");
      const playClipBtn = el("button", { class: "btn-soft", type: "button", textContent: "▶ Tramo" });
      const playCursorBtn = el("button", { class: "btn-soft", type: "button", textContent: "▶ Desde cursor" });
      const playTailBtn = el("button", { class: "btn-soft", type: "button", textContent: "▶ Final" });
      const cursorLbl = el("span", { class: "muted grow", style: "text-align:right" });

      const startInput = el("input", { type: "number", min: 0, step: 0.01 });
      const endInput = el("input", { type: "number", min: 0, step: 0.01 });
      const setStartCursorBtn = el("button", { class: "btn-soft", type: "button", textContent: "⤓ Cursor" });
      const setEndCursorBtn = el("button", { class: "btn-soft", type: "button", textContent: "⤓ Cursor" });
      const durLbl = el("span", { class: "muted" });

      const data = {
        start: 0, end: 0, cursor: 0, stopAt: null,
        duration: 0, offset: 0, url: null, peaks: null, peakMax: 1, muted: false,
      };

      const listeners = new Set();
      const notify = () => listeners.forEach((fn) => fn());
      const stepBtn = (txt, title, fn) => el("button", { class: "btn-soft btn-icon", type: "button", textContent: txt, title, onclick: fn });

      const container = el("div", null,
        isVideo ? media : null,
        track,
        el("div", { class: "track-times" }, leftTimeLbl, rightTimeLbl),
        el("div", { class: "row" }, playClipBtn, playCursorBtn, playTailBtn, cursorLbl),
        el("div", { class: "trim-grid" },
          el("span", null, "Inicio"),
          el("span", { class: "row", style: "margin:0" },
            stepBtn("−", "Retroceder 1 cuadro", () => setStart(data.start - FRAME_STEP)),
            startInput,
            stepBtn("+", "Avanzar 1 cuadro", () => setStart(data.start + FRAME_STEP))),
          el("span", { class: "row", style: "margin:0" }, setStartCursorBtn),
          el("span", null, "Fin"),
          el("span", { class: "row", style: "margin:0" },
            stepBtn("−", "Retroceder 1 cuadro", () => setEnd(data.end - FRAME_STEP)),
            endInput,
            stepBtn("+", "Avanzar 1 cuadro", () => setEnd(data.end + FRAME_STEP))),
          el("span", { class: "row", style: "margin:0" }, setEndCursorBtn, durLbl)),
        helperText ? el("div", { class: "muted", style: "margin-top:5px" }, helperText) : null
      );

      function renderLayout() {
        const d = data.duration || 1;
        const pct = (val) => `${Math.max(0, Math.min(100, (val / d) * 100))}%`;
        selBand.style.left = pct(data.start);
        selBand.style.width = `${Math.max(0, ((data.end - data.start) / d) * 100)}%`;
        leftHandle.style.left = pct(data.start);
        rightHandle.style.left = pct(data.end);
        playhead.style.left = pct(data.cursor);
        leftTimeLbl.textContent = "0 s";
        rightTimeLbl.textContent = formatTime(data.duration);
        cursorLbl.textContent = `Cursor: ${formatTime(data.cursor)}`;
        if (shadow.activeElement !== startInput) startInput.value = data.start.toFixed(2);
        if (shadow.activeElement !== endInput) endInput.value = data.end.toFixed(2);
        durLbl.textContent = `Duración: ${formatTime(data.end - data.start)}`;
      }

      function renderWaveform() {
        if (!waveCanvas) return;
        const width = track.clientWidth;
        const height = track.clientHeight;
        if (!width || !height) return;
        const dpr = window.devicePixelRatio || 1;
        waveCanvas.width = Math.round(width * dpr);
        waveCanvas.height = Math.round(height * dpr);
        const ctx = waveCanvas.getContext("2d");
        ctx.clearRect(0, 0, waveCanvas.width, waveCanvas.height);
        if (!data.peaks) return;

        ctx.fillStyle = getComputedStyle(track).getPropertyValue("--wave").trim() || "#8b5cf6";
        const total = data.peaks.length;
        const cols = waveCanvas.width;
        const midY = waveCanvas.height / 2;
        const norm = 1 / (data.peakMax || 1);

        for (let x = 0; x < cols; x++) {
          const from = Math.floor((x / cols) * total);
          const to = Math.max(from + 1, Math.floor(((x + 1) / cols) * total));
          let peak = 0;
          for (let i = from; i < to && i < total; i++) {
            if (data.peaks[i] > peak) peak = data.peaks[i];
          }
          const barH = Math.max(2, peak * norm * (waveCanvas.height - 6));
          ctx.fillRect(x, midY - barH / 2, 1, barH);
        }
      }

      if (waveCanvas && typeof ResizeObserver !== "undefined") {
        new ResizeObserver(renderWaveform).observe(track);
      }

      let seeking = false;
      let queuedSeek = null;
      function seekTo(sec) {
        queuedSeek = sec;
        if (!seeking) flushSeek();
      }
      function flushSeek() {
        if (queuedSeek == null) return;
        const target = queuedSeek;
        queuedSeek = null;
        seeking = true;
        data.cursor = target;
        media.currentTime = data.offset + target;
        renderLayout();
      }
      media.addEventListener("seeked", () => {
        seeking = false;
        if (queuedSeek != null) flushSeek();
      });

      function onModified() {
        renderLayout();
        notify();
      }

      function setStart(sec, shouldSeek = true) {
        if (!data.duration) return;
        data.start = Math.max(0, Math.min(sec, data.end - MIN_CLIP_SEC));
        onModified();
        if (shouldSeek) {
          stop();
          seekTo(data.start);
        }
      }

      function setEnd(sec, shouldSeek = true) {
        if (!data.duration) return;
        data.end = Math.min(data.duration, Math.max(sec, data.start + MIN_CLIP_SEC));
        onModified();
        if (shouldSeek) {
          stop();
          seekTo(Math.max(data.start, data.end - FRAME_STEP));
        }
      }

      const pointerToSec = (ev) => {
        const rect = track.getBoundingClientRect();
        return Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width)) * data.duration;
      };

      let dragMode = null;
      function applyPointer(ev) {
        const sec = pointerToSec(ev);
        if (dragMode === "start") setStart(sec);
        else if (dragMode === "end") setEnd(sec);
        else seekTo(sec);
      }
      track.addEventListener("pointerdown", (ev) => {
        if (!data.duration || state.busy) return;
        dragMode = ev.target === leftHandle ? "start" : ev.target === rightHandle ? "end" : "cursor";
        track.setPointerCapture(ev.pointerId);
        stop();
        applyPointer(ev);
      });
      track.addEventListener("pointermove", (ev) => { if (dragMode) applyPointer(ev); });
      const stopDrag = () => { dragMode = null; };
      track.addEventListener("pointerup", stopDrag);
      track.addEventListener("pointercancel", stopDrag);

      startInput.addEventListener("change", () => setStart(+startInput.value || 0));
      endInput.addEventListener("change", () => setEnd(+endInput.value || 0));
      setStartCursorBtn.addEventListener("click", () => setStart(data.cursor));
      setEndCursorBtn.addEventListener("click", () => setEnd(data.cursor));

      let rafId = 0;
      function tickPlayhead() {
        data.cursor = Math.max(0, media.currentTime - data.offset);
        renderLayout();
        if (data.stopAt != null && media.currentTime >= data.offset + data.stopAt) {
          stop();
          return;
        }
        if (!media.paused) rafId = requestAnimationFrame(tickPlayhead);
      }

      function stop() {
        cancelAnimationFrame(rafId);
        if (!media.paused) media.pause();
        data.stopAt = null;
      }

      function play(fromSec, toSec, muted = data.muted) {
        stop();
        data.stopAt = toSec;
        media.muted = muted;
        seeking = false;
        queuedSeek = null;
        media.currentTime = data.offset + fromSec;
        return media.play().then(() => {
          rafId = requestAnimationFrame(tickPlayhead);
        }).catch(() => {});
      }

      const togglePlay = (a, b) => (media.paused ? play(a, b) : stop());
      playClipBtn.addEventListener("click", () => togglePlay(data.start, data.end));
      playCursorBtn.addEventListener("click", () => {
        const from = data.cursor >= data.start && data.cursor < data.end - 0.1 ? data.cursor : data.start;
        togglePlay(from, data.end);
      });
      playTailBtn.addEventListener("click", () => togglePlay(Math.max(data.start, data.end - 2), data.end));

      function load(file, { duration, offset = 0, peaks = null, peakMax = 1 }) {
        stop();
        if (data.url) URL.revokeObjectURL(data.url);
        data.url = URL.createObjectURL(file);
        Object.assign(data, {
          duration,
          offset,
          start: 0,
          end: Math.min(duration, DEFAULT_CLIP_SEC),
          cursor: 0,
          peaks,
          peakMax,
        });
        media.addEventListener("loadeddata", () => seekTo(0), { once: true });
        media.src = data.url;
        onModified();
        requestAnimationFrame(renderWaveform);
      }

      function clear() {
        stop();
        if (data.url) URL.revokeObjectURL(data.url);
        data.url = null;
        media.removeAttribute("src");
        Object.assign(data, { duration: 0, start: 0, end: 0, cursor: 0, peaks: null });
        onModified();
        renderWaveform();
      }

      renderLayout();
      return {
        node: container,
        load,
        clear,
        stop,
        play,
        onChange: (fn) => listeners.add(fn),
        setMuted: (m) => { data.muted = m; media.muted = m; },
        get loaded() { return data.duration > 0; },
        get start() { return data.start; },
        get end() { return data.end; },
        get len() { return data.end - data.start; },
      };
    }

    // ------------------------------------------------------------ cliente PRO y cuota gratuita (20 stickers) vía service worker
    function requestProFromBridge(op, extra = {}) {
      return new Promise((resolve, reject) => {
        const reqId = "pro_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
        const timeout = setTimeout(() => {
          window.removeEventListener("message", onReply);
          reject(new Error("No se pudo conectar con el servicio de licencias."));
        }, 16000);
        function onReply(ev) {
          if (ev.source !== window || !ev.data || ev.data[CHANNEL] !== "proResult" || ev.data.reqId !== reqId) return;
          clearTimeout(timeout);
          window.removeEventListener("message", onReply);
          if (!ev.data.ok) {
            reject(new Error(ev.data.error || "Error verificando licencia PRO."));
            return;
          }
          resolve(ev.data.state || null);
        }
        window.addEventListener("message", onReply);
        window.postMessage({ [CHANNEL]: "proRequest", reqId, op, ...extra }, window.location.origin);
      });
    }

    const proCloseBtn = el("button", { class: "support-popup-close", type: "button", title: "Cerrar", textContent: "×" });
    const proModalTitle = el("h3", { class: "pro-modal-title" }, "Crea stickers con audio sin límites");
    const proModalDesc = el("p", { class: "pro-modal-desc" }, "Incluye 20 stickers gratis. Actualiza a PRO para crear sin límites en WhatsApp Web y quitar anuncios en la App Web.");
    const proActiveTitle = el("strong", null, "✅ Licencia PRO activa");
    const proActiveMeta = el("div", { style: "font-size:11.5px;opacity:0.8" }, "Stickers ilimitados.");
    const proDeactivateBtn = el("button", { class: "btn-soft", type: "button", textContent: "Desactivar aquí" });
    const proActiveBox = el("div", { class: "pro-active-box", style: "display:none" },
      el("div", null, proActiveTitle, proActiveMeta),
      proDeactivateBtn);
    const proPlansGrid = el("div", { class: "pro-plans" });
    const proPlansWrap = el("div", null,
      proPlansGrid,
      el("ul", { class: "pro-perks" },
        el("li", null, "Stickers con audio ", el("strong", null, "ilimitados"), " en WhatsApp Web y App Web"),
        el("li", null, "Importación ilimitada de ", el("strong", null, "TikTok (video + audio)"), " y ", el("strong", null, "MyInstants")),
        el("li", null, "Sin avisos emergentes y ", el("strong", null, "sin anuncios"), " en la App Web"),
        el("li", null, "Hasta ", el("strong", null, "3 navegadores"), " con la misma clave · Pago seguro vía Gumroad")));
    const proKeyInput = el("input", { class: "pro-key-input", type: "text", placeholder: "Pega aquí tu clave PRO (Gumroad)…", autocomplete: "off" });
    const proActivateBtn = el("button", { class: "btn-primary", type: "button", textContent: "Activar PRO" });
    const proStatusMsg = el("div", { class: "pro-status" });
    const proModalCard = el("div", { class: "pro-modal" },
      el("div", { class: "pro-modal-hdr" },
        el("div", null,
          el("div", { class: "pro-badge-top" }, "⭐ SONIDOSTICKER PRO"),
          proModalTitle,
          proModalDesc),
        proCloseBtn),
      proActiveBox,
      proPlansWrap,
      el("div", { class: "pro-key-box" },
        el("div", { class: "pro-key-lbl" }, "¿Ya tienes tu clave de licencia PRO?"),
        el("div", { class: "pro-key-row" }, proKeyInput, proActivateBtn),
        proStatusMsg));
    const proBackdrop = el("div", { class: "pro-backdrop", role: "dialog" }, proModalCard);
    shadow.append(proBackdrop);

    const proBtn = el("button", {
      class: "pro-btn",
      type: "button",
      title: "Cuota gratuita (20 stickers) y licencia SonidoSticker PRO",
      textContent: "⭐ PRO",
    });

    function applyProState(next) {
      if (next && typeof next === "object") {
        state.pro = { ...state.pro, ...next };
      }
      const st = state.pro;
      if (st.isPro) {
        proBtn.textContent = `⭐ ${st.planLabel || "PRO"}`;
        proBtn.className = "pro-btn is-pro";
        hideSupportPopup();
      } else if (st.paywallEnabled) {
        proBtn.textContent = `⚡ ${st.remaining}/${st.freeQuota}`;
        proBtn.className = "pro-btn" + (st.remaining <= 5 ? " is-low" : "");
      } else {
        proBtn.textContent = `⭐ PRO (${st.used}/${st.freeQuota})`;
        proBtn.className = "pro-btn";
      }

      proActiveBox.style.display = st.isPro ? "" : "none";
      proPlansWrap.style.display = st.isPro ? "none" : "";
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
              class: "pro-plan-cta" + (isAnnual ? "" : " secondary"),
              href: plan.checkout_url,
              target: "_blank",
              rel: "noopener noreferrer",
              textContent: isAnnual ? "Suscribirme anual" : "Suscribirme mensual",
            })
          : el("button", {
              class: "pro-plan-cta secondary disabled",
              type: "button",
              disabled: true,
              textContent: "Enlace próximamente",
            });
        proPlansGrid.append(
          el("div", { class: "pro-plan-card" + (isAnnual ? " featured" : "") },
            el("span", { class: "pro-plan-tag" }, plan.badge || (isAnnual ? "Ahorra 45%" : "Flexible")),
            el("div", { class: "pro-plan-name" }, plan.label || (isAnnual ? "PRO Anual" : "PRO Mensual")),
            el("div", { class: "pro-plan-price" }, `$${plan.price}`, el("span", null, ` ${plan.currency || "USD"} / ${plan.interval}`)),
            el("div", { class: "pro-plan-sub" }, plan.subtitle || ""),
            cta)
        );
      }
    }

    function openProModal(customReason = null) {
      proModalCard.classList.toggle("dark", detectDarkMode());
      applyProState();
      if (customReason) {
        proModalTitle.textContent = "Alcanzaste los 20 stickers gratis";
        proModalDesc.textContent = customReason;
      } else if (state.pro.isPro) {
        proModalTitle.textContent = "Tu licencia SonidoSticker PRO";
        proModalDesc.textContent = "Tienes stickers ilimitados activos en este navegador.";
      } else {
        proModalTitle.textContent = "Crea stickers con audio sin límites";
        proModalDesc.textContent = `Plan gratuito: te quedan ${state.pro.remaining} de ${state.pro.freeQuota} stickers. Activa PRO para crear sin límites.`;
      }
      proStatusMsg.textContent = "";
      proStatusMsg.className = "pro-status";
      proBackdrop.classList.add("show");
    }

    function closeProModal() {
      proBackdrop.classList.remove("show");
    }

    async function refreshProState() {
      try {
        const next = await requestProFromBridge("getState");
        if (next) applyProState(next);
      } catch (_e) {}
    }

    async function recordProStickerCreated() {
      try {
        const next = await requestProFromBridge("recordUsage");
        if (next) applyProState(next);
      } catch (_e) {
        if (!state.pro.isPro) {
          state.pro.used += 1;
          state.pro.remaining = Math.max(0, state.pro.freeQuota - state.pro.used);
          applyProState();
        }
      }
    }

    function canCreateWithQuota() {
      const st = state.pro;
      if (st.isPro) return true;
      if (!st.paywallEnabled) return true;
      return st.used < st.freeQuota;
    }

    async function handleProActivate() {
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
        const next = await requestProFromBridge("activate", { licenseKey: raw });
        if (next) applyProState(next);
        proKeyInput.value = "";
        proStatusMsg.textContent = "¡Licencia PRO activada! Ya puedes crear stickers ilimitados.";
        proStatusMsg.className = "pro-status ok";
        showToast("⭐ SonidoSticker PRO activado.");
      } catch (err) {
        proStatusMsg.textContent = err.message || "No se pudo validar la licencia.";
        proStatusMsg.className = "pro-status err";
      } finally {
        proActivateBtn.disabled = false;
      }
    }

    proBtn.addEventListener("click", () => { refreshProState(); openProModal(); });
    proCloseBtn.addEventListener("click", closeProModal);
    proBackdrop.addEventListener("click", (ev) => { if (ev.target === proBackdrop) closeProModal(); });
    proActivateBtn.addEventListener("click", handleProActivate);
    proKeyInput.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); handleProActivate(); } });
    proDeactivateBtn.addEventListener("click", async () => {
      proDeactivateBtn.disabled = true;
      try {
        const next = await requestProFromBridge("deactivate");
        if (next) applyProState(next);
        proStatusMsg.textContent = "Licencia desactivada en este navegador.";
        proStatusMsg.className = "pro-status";
        showToast("Licencia PRO desactivada en este navegador.");
      } catch (err) {
        proStatusMsg.textContent = err.message || "Error al desactivar.";
        proStatusMsg.className = "pro-status err";
      } finally {
        proDeactivateBtn.disabled = false;
      }
    });
    applyProState();
    refreshProState();

    // ------------------------------------------------------------ descarga de medios externos vía service worker (TikTok video/audio + MyInstants)
    function requestExternalMediaFromBridge(url, { mode = "audio", preferMusicOnly = false } = {}) {
      return new Promise((resolve, reject) => {
        const reqId = "ext_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
        const timeout = setTimeout(() => {
          window.removeEventListener("message", onReply);
          reject(new Error("Tiempo de espera agotado esperando respuesta de la extensión. Recarga WhatsApp Web si acabas de actualizar."));
        }, 35000);
        function onReply(ev) {
          if (ev.source !== window || !ev.data || ev.data[CHANNEL] !== "externalMediaResult" || ev.data.reqId !== reqId) return;
          clearTimeout(timeout);
          window.removeEventListener("message", onReply);
          if (!ev.data.ok || !ev.data.buffer) {
            reject(new Error(ev.data.error || "No se pudo descargar el contenido del enlace."));
            return;
          }
          const fallbackName = mode === "video" ? "tiktok-video.mp4" : "audio.mp3";
          const fallbackMime = mode === "video" ? "video/mp4" : "audio/mpeg";
          const file = new File([ev.data.buffer], ev.data.filename || fallbackName, {
            type: ev.data.mimeType || fallbackMime,
          });
          resolve({
            file,
            provider: ev.data.provider || "tiktok",
            mediaKind: ev.data.mediaKind || mode,
            title: ev.data.title || "",
            author: ev.data.author || "",
            trackKind: ev.data.trackKind || mode,
          });
        }
        window.addEventListener("message", onReply);
        window.postMessage({ [CHANNEL]: "extractExternalMedia", reqId, url, mode, preferMusicOnly }, window.location.origin);
      });
    }

    function createTikTokVideoBar(onVideoLoaded, helperText = "Carga el video completo de TikTok con su audio original para recortarlo aquí.") {
      const ttIn = el("input", {
        type: "text",
        class: "tiktok-input",
        placeholder: "Pega un link de TikTok aquí (tiktok.com, vm.tiktok.com…)",
      });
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
        let res = null;
        try {
          res = await runExclusive(() => requestExternalMediaFromBridge(clean, { mode: "video" }));
        } catch (err) {
          ttStatus.textContent = "Error: " + err.message;
          showToast(err.message, { isError: true, ms: 4200 });
          ttBtn.disabled = false;
          return;
        }
        ttBtn.disabled = false;
        if (res && res.file) {
          ttIn.value = "";
          const lbl = res.title ? `«${res.title}»` : res.file.name;
          ttStatus.textContent = `Video cargado: ${lbl}`;
          await onVideoLoaded(res.file, `TikTok · ${res.title || res.file.name}`);
          showToast("🎬 Video y audio de TikTok cargados. Recorta el tramo que quieras.");
        }
      }

      ttBtn.addEventListener("click", () => loadFromUrl(ttIn.value));
      ttIn.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          loadFromUrl(ttIn.value);
        }
      });

      return { node: bar, loadFromUrl };
    }

    // ------------------------------------------------------------ panel de audio + micrófono + TikTok / MyInstants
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

      const trimmer = createTrimmer("audio", "Ajusta el inicio y fin del audio.");
      const trimWrap = el("div", { style: "display:none" }, trimmer.node);
      const local = { file: null, recorder: null, recTimer: 0, recStart: 0 };

      // Extractor desde enlaces de TikTok o MyInstants (vía service worker de la extensión)
      const ttInput = el("input", {
        type: "text",
        class: "tiktok-input",
        placeholder: "Pega un link de TikTok o MyInstants aquí…",
      });
      const ttBtn = el("button", { class: "btn-soft", type: "button", textContent: "🎵 Extraer audio" });
      const ttFullVidBtn = onUseFullTikTokVideo
        ? el("button", { class: "btn-soft", type: "button", textContent: "🎬 Video + audio", title: "Cargar el video completo de TikTok con su audio en la pestaña Video" })
        : null;
      const ttMusicOnlyChk = el("input", { type: "checkbox" });
      const ttStatus = el("span", { class: "muted" }, "Acepta enlaces de TikTok (voz + música) y MyInstants.");
      const tiktokBar = el("div", { class: "tiktok-bar" },
        el("div", { class: "tiktok-row" }, ttInput, ttBtn, ttFullVidBtn),
        el("div", { class: "tiktok-opts" },
          el("label", { class: "chk", style: "margin:0;font-size:11.5px" }, ttMusicOnlyChk, el("span", null, "Solo pista musical (TikTok)")),
          ttStatus));

      async function handleLinkExtract() {
        const raw = ttInput.value.trim();
        if (!raw || state.busy) return;
        ttBtn.disabled = true;
        if (ttFullVidBtn) ttFullVidBtn.disabled = true;
        const isMyInstants = /myinstants\.com/i.test(raw);
        ttStatus.textContent = isMyInstants ? "Descargando sonido de MyInstants…" : "Descargando audio de TikTok…";
        let extracted = null;
        try {
          extracted = await runExclusive(() => requestExternalMediaFromBridge(raw, { mode: "audio", preferMusicOnly: ttMusicOnlyChk.checked }));
        } catch (err) {
          ttStatus.textContent = "Error: " + err.message;
          showToast(err.message, { isError: true, ms: 4200 });
          ttBtn.disabled = false;
          if (ttFullVidBtn) ttFullVidBtn.disabled = false;
          return;
        }
        ttBtn.disabled = false;
        if (ttFullVidBtn) ttFullVidBtn.disabled = false;
        if (extracted && extracted.file) {
          const sourceName = extracted.provider === "myinstants" ? "MyInstants" : "TikTok";
          const label = extracted.title ? `«${extracted.title}»` : extracted.file.name;
          const via = extracted.provider === "myinstants"
            ? "MyInstants"
            : (extracted.trackKind === "video" ? "audio completo del video" : "pista de sonido");
          ttStatus.textContent = `Cargado (${via}): ${label}`;
          ttInput.value = "";
          await ingestAudioFile(extracted.file, `${sourceName} · ${extracted.title || extracted.file.name}`);
          showToast(`🎵 Audio de ${sourceName} listo para recortar.`);
        }
      }

      ttBtn.addEventListener("click", handleLinkExtract);
      if (ttFullVidBtn) {
        ttFullVidBtn.addEventListener("click", () => {
          const raw = ttInput.value.trim();
          if (!raw || state.busy) return;
          if (/myinstants\.com/i.test(raw)) {
            handleLinkExtract();
            return;
          }
          ttInput.value = "";
          onUseFullTikTokVideo(raw);
        });
      }
      ttInput.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          handleLinkExtract();
        }
      });

      async function ingestAudioFile(file, customLabel = null) {
        picker.info.textContent = `Analizando ${customLabel || file.name}…`;
        await runExclusive(async () => {
          try {
            const info = await App.engine.inspectAudio(file);
            local.file = file;
            trimmer.load(file, { duration: info.duration, peaks: info.peaks, peakMax: info.peakMax });
            trimWrap.style.display = "";
            const silentNote = info.peakMax < 0.001 ? " · parece estar en silencio" : "";
            picker.info.textContent = `${customLabel || file.name} · ${formatTime(info.duration)}${silentNote}`;
          } catch (err) {
            picker.info.textContent = "Error: " + err.message;
            local.file = null;
            trimmer.clear();
            trimWrap.style.display = "none";
          }
        });
        onChanged();
      }

      picker.onFile(ingestAudioFile);

      function resetMicUi() {
        clearInterval(local.recTimer);
        local.recTimer = 0;
        local.recorder = null;
        micBtn.style.display = canMic ? "" : "none";
        picker.btn.style.display = "";
        stopRecBtn.style.display = "none";
        cancelRecBtn.style.display = "none";
      }

      function updateRecLabel() {
        const secs = Math.floor((Date.now() - local.recStart) / 1000);
        const mm = String(Math.floor(secs / 60)).padStart(2, "0");
        const ss = String(secs % 60).padStart(2, "0");
        stopRecBtn.textContent = "";
        stopRecBtn.append(el("span", { class: "rec-dot" }), ` ⏹ Detener (${mm}:${ss})`);
      }

      micBtn.addEventListener("click", async () => {
        if (state.busy || local.recorder) return;
        try {
          trimmer.stop();
          const rec = await App.engine.startMicRecording();
          local.recorder = rec;
          local.recStart = Date.now();
          micBtn.style.display = "none";
          picker.btn.style.display = "none";
          stopRecBtn.style.display = "";
          cancelRecBtn.style.display = "";
          updateRecLabel();
          local.recTimer = setInterval(updateRecLabel, 250);
          picker.info.textContent = "Grabando desde tu micrófono…";
        } catch (err) {
          resetMicUi();
          picker.info.textContent = "No se pudo usar el micrófono: " + (err && err.message ? err.message : err);
        }
      });

      stopRecBtn.addEventListener("click", async () => {
        const rec = local.recorder;
        if (!rec) return;
        resetMicUi();
        try {
          const recordedFile = await rec.stop();
          await ingestAudioFile(recordedFile);
        } catch (err) {
          picker.info.textContent = "Error al guardar grabación: " + (err && err.message ? err.message : err);
        }
      });

      cancelRecBtn.addEventListener("click", () => {
        if (local.recorder) local.recorder.cancel();
        resetMicUi();
        picker.info.textContent = "Grabación cancelada.";
      });

      trimmer.onChange(onChanged);

      return {
        nodes: [picker.node, tiktokBar, trimWrap],
        trimmer,
        loadFile: ingestAudioFile,
        stopAll() {
          trimmer.stop();
          if (local.recorder) {
            local.recorder.cancel();
            resetMicUi();
          }
        },
        get ready() { return !!local.file && trimmer.loaded; },
        get params() { return local.file ? { file: local.file, start: trimmer.start, dur: trimmer.len } : null; },
      };
    }

    // ------------------------------------------------------------ sección de formato (soporta estático + animado y auto-cálculo en 1 clic)
    function createFormatSection({ getParams, isGridApplicable = () => true, allowSync = true, isStillAllowed = () => false, extraNodes = [] }) {
      const f = { framing: "ajustar", analysis: null, analysisKey: null, chosen: null };

      const btnFit = el("button", { type: "button", textContent: "Ajustar", class: "active", title: "Conserva la proporción y transparencia original" });
      const btnCrop = el("button", { type: "button", textContent: "Rellenar", title: "Recorta para llenar todo el cuadrado" });
      const btnCircle = el("button", { type: "button", textContent: "Círculo", title: "Recorta en forma circular transparente" });
      const framingBtns = [[btnFit, "ajustar"], [btnCrop, "rellenar"], [btnCircle, "circulo"]];

      const normChk = el("input", { type: "checkbox", onchange: () => api.onUpdate() });
      const calcBtn = el("button", { class: "btn-soft", type: "button", textContent: "Calcular tabla de resolución/FPS" });
      const calcInfo = el("span", { class: "muted" }, "Opcional: si creas directo, se elige automáticamente la mejor combinación.");
      const staleAlert = el("div", { class: "warn-text", style: "display:none;margin-top:5px" }, "Cambiaron los parámetros: recalcula la tabla o pulsa «Crear sticker» para auto-ajustar.");
      const barFill = el("div");
      const barWrap = el("div", { class: "progress", style: "display:none" }, barFill);
      const matrixWrap = el("div", { class: "matrix-wrap" });
      const chosenLbl = el("div", { class: "row", style: "font-weight:650" });

      const legend = el("div", { class: "legend" },
        el("span", null, el("i", { style: "background:var(--ok-bg);border:1px solid var(--ok)" }), "Óptimo"),
        el("span", null, el("i", { style: "background:var(--warn-bg);border:1px solid var(--warn)" }), "Menor calidad"),
        el("span", null, el("i", { style: "border:1px solid var(--line)" }), "✕ >1 MB"),
        el("span", null, "★ Recomendado (KB)")
      );
      const gridSection = el("div", null,
        el("div", { class: "row" }, calcBtn, calcInfo),
        barWrap, staleAlert, matrixWrap, chosenLbl, legend
      );

      const syncInput = el("input", { type: "number", min: 0, max: 1000, step: 10, value: prefs.read("sonidosticker_sync_ms", 0) });
      syncInput.addEventListener("change", () => {
        prefs.write("sonidosticker_sync_ms", +syncInput.value || 0);
        api.onUpdate();
      });
      const stillChk = el("input", { type: "checkbox", onchange: () => api.onUpdate() });
      const syncRow = el("div", { class: "row" },
        el("span", null, "Compensación audio/imagen (ms)"),
        syncInput,
        el("span", { class: "muted" }, "Normalmente 0."));
      const stillRow = el("label", { class: "chk" }, stillChk,
        el("span", null, "Enviar como WebP estático (experimental)",
          el("div", { class: "muted" }, "Por defecto se usa 1 cuadro animado con la duración del audio para máxima compatibilidad.")));
      const advancedBox = el("details", null, el("summary", null, "Opciones avanzadas"), allowSync ? syncRow : null, stillRow);

      const fileSignature = (file) => (file ? `${file.name}|${file.size}|${file.lastModified}` : "");

      function analysisKeyNow() {
        const p = getParams();
        if (!p) return null;
        const v = p.visual;
        const followsAudio = v.kind === "image" || p.fit !== "independiente";
        return JSON.stringify([v.kind, fileSignature(v.file), v.start, v.dur, followsAudio ? p.fit : "", followsAudio ? +p.audio.dur.toFixed(3) : "", f.framing]);
      }

      function fullOutputKey() {
        const p = getParams();
        if (!p) return null;
        return JSON.stringify([analysisKeyNow(), fileSignature(p.audio.file), +p.audio.start.toFixed(3), +p.audio.dur.toFixed(3), p.fit, f.chosen, api.options()]);
      }

      const isFresh = () => !!f.analysis && f.analysisKey === analysisKeyNow();

      function reset() {
        if (f.analysis) App.engine.releaseAnalysis(f.analysis);
        f.analysis = null;
        f.analysisKey = null;
        f.chosen = null;
        matrixWrap.textContent = "";
        chosenLbl.textContent = "";
        calcInfo.textContent = "Opcional: si creas directo, se elige automáticamente la mejor combinación.";
      }

      function renderMatrix() {
        matrixWrap.textContent = "";
        const an = f.analysis;
        if (!an) return;
        const { DIMENSIONS, FPS_OPTIONS } = App.engine.LIMITS;

        const headerRow = el("tr", null, el("th", { class: "dim-col" }, "px\\fps"), FPS_OPTIONS.map((fps) => el("th", null, String(fps))));
        const bodyRows = DIMENSIONS.map((dim) => el("tr", null,
          el("th", { class: "dim-col" }, String(dim)),
          FPS_OPTIONS.map((fps) => {
            const cell = an.cells.find((c) => c.dim === dim && c.fps === fps);
            const isRec = an.recommended && an.recommended.dim === dim && an.recommended.fps === fps;
            const isChosen = f.chosen && f.chosen.dim === dim && f.chosen.fps === fps;
            const selectable = !!cell && (cell.status === "ok" || cell.status === "low");
            const label = !cell || cell.status === "unavailable"
              ? "·"
              : cell.status === "over"
                ? "✕"
                : `${isRec ? "★" : ""}${Math.round(cell.estBytes / 1000)}`;
            const tooltip = !cell || cell.status === "unavailable"
              ? "No disponible"
              : cell.status === "over"
                ? `≈ ${formatBytes(cell.estMinBytes)} en calidad mínima: supera 1 MB`
                : `≈ ${formatBytes(cell.estBytes)}`;

            return el("td", null, el("button", {
              type: "button",
              class: (cell ? cell.status : "unavailable") + (isChosen ? " chosen" : ""),
              textContent: label,
              title: tooltip,
              disabled: !selectable,
              onclick: () => {
                f.chosen = { dim, fps };
                renderMatrix();
                api.onUpdate();
              },
            }));
          })
        ));

        matrixWrap.append(el("table", { class: "matrix" }, headerRow, bodyRows));
        const activeCell = f.chosen && an.cells.find((c) => c.dim === f.chosen.dim && c.fps === f.chosen.fps);
        chosenLbl.textContent = activeCell
          ? `Selección: ${activeCell.dim} px · ${activeCell.fps} fps · ≈ ${formatBytes(activeCell.estBytes)}`
          : "Ninguna combinación cabe en 1 MB: acorta un poco el clip.";
      }

      for (const [btn, modeVal] of framingBtns) {
        btn.addEventListener("click", () => {
          f.framing = modeVal;
          api.onUpdate();
        });
      }

      calcBtn.addEventListener("click", async () => {
        const params = getParams();
        if (!params) return;
        reset();
        const keySnap = analysisKeyNow();
        api.onUpdate();
        try {
          const result = await runExclusive((signal) => App.engine.analyzeMedia({
            ...params,
            framing: f.framing,
            signal,
            onProgress: (txt, frac) => {
              calcInfo.textContent = txt;
              api.setProgress(frac);
            },
          }));
          f.analysis = result;
          f.analysisKey = keySnap;
          f.chosen = result.recommended ? { dim: result.recommended.dim, fps: result.recommended.fps } : null;
          calcInfo.textContent = `Calculado en ${(result.elapsedMs / 1000).toFixed(1)} s.`;
          renderMatrix();
        } catch (err) {
          calcInfo.textContent = err.name === "AbortError" ? "Cálculo cancelado." : "Error: " + err.message;
        }
        api.setProgress(0);
        api.onUpdate();
      });

      const body = [
        ...extraNodes,
        el("div", { class: "row" },
          el("span", null, "Encuadre"),
          el("span", { class: "seg" }, btnFit, btnCrop, btnCircle)),
        el("label", { class: "chk" }, normChk, el("span", null, "Normalizar volumen del audio")),
        gridSection,
        advancedBox,
      ];

      const api = {
        body,
        onUpdate: () => {},
        setProgress(frac) {
          barWrap.style.display = frac > 0 ? "" : "none";
          barFill.style.width = `${Math.round(frac * 100)}%`;
        },
        refresh() {
          const showGrid = isGridApplicable();
          gridSection.style.display = showGrid ? "" : "none";
          stillRow.style.display = isStillAllowed() ? "" : "none";
          if (allowSync) syncRow.style.display = showGrid ? "" : "none";

          const readyInputs = !!getParams();
          const stale = showGrid && !!f.analysis && !isFresh();
          staleAlert.style.display = stale ? "" : "none";
          matrixWrap.style.opacity = stale ? "0.35" : "";
          matrixWrap.style.pointerEvents = stale ? "none" : "";
          calcBtn.disabled = state.busy || !readyInputs;
          for (const [btn, modeVal] of framingBtns) {
            btn.disabled = state.busy;
            btn.classList.toggle("active", f.framing === modeVal);
          }
        },
        get ready() { return !!getParams(); },
        reset,
        fullOutputKey,
        options: () => ({
          syncOffsetMs: allowSync && isGridApplicable() ? +syncInput.value || 0 : 0,
          still: isStillAllowed() && stillChk.checked,
          normalizeAudio: normChk.checked,
        }),
        async prepareForBuild(signal, onProgress) {
          const p = getParams();
          if (isGridApplicable() && isFresh() && f.chosen) {
            return { analysis: f.analysis, dim: f.chosen.dim, fps: f.chosen.fps, audio: p.audio, temporary: false };
          }
          const an = await App.engine.analyzeMedia({ ...p, framing: f.framing, signal, onProgress });
          if (!an.recommended) {
            App.engine.releaseAnalysis(an);
            throw new Error("Ninguna combinación cabe en 1 MB. Acorta la duración del clip.");
          }
          return { analysis: an, dim: an.recommended.dim, fps: an.recommended.fps, audio: p.audio, temporary: true };
        },
      };
      return api;
    }

    // ------------------------------------------------------------ sección de creación, vista previa arrastrable y envío
    function createBuildSection({ formatApi, getFilenameBase }) {
      const META_STORE_KEY = "sonidosticker_meta_v1";
      const savedMeta = prefs.read(META_STORE_KEY, {}) || {};

      const packInput = el("input", { class: "meta-input", type: "text", maxLength: 128, placeholder: "Ej: Mis stickers con sonido" });
      const authorInput = el("input", { class: "meta-input", type: "text", maxLength: 128, placeholder: "Ej: Tu nombre" });
      const emojiInput = el("input", { class: "emoji-input", type: "text", maxLength: 8, value: savedMeta.emoji || "🔊" });
      const emojiChips = EMOJI_PRESETS.map((em) => el("button", {
        type: "button",
        class: "emoji-chip",
        textContent: em,
        onclick: () => {
          emojiInput.value = em;
          refreshEmojiChips();
          persistMeta();
        },
      }));

      function refreshEmojiChips() {
        const cur = (emojiInput.value || "🔊").trim();
        emojiChips.forEach((btn, i) => btn.classList.toggle("active", EMOJI_PRESETS[i] === cur));
      }

      function loadMeta() {
        const m = prefs.read(META_STORE_KEY, {}) || {};
        packInput.value = m.packName || "";
        authorInput.value = m.publisher || "";
        emojiInput.value = m.emoji || "🔊";
        refreshEmojiChips();
      }

      function persistMeta() {
        prefs.write(META_STORE_KEY, {
          packName: packInput.value.trim(),
          publisher: authorInput.value.trim(),
          emoji: (emojiInput.value || "🔊").trim() || "🔊",
        });
      }

      loadMeta();
      packInput.addEventListener("change", persistMeta);
      authorInput.addEventListener("change", persistMeta);
      emojiInput.addEventListener("input", () => { refreshEmojiChips(); persistMeta(); });

      const buildBtn = el("button", { class: "btn-primary", type: "button", textContent: "Crear sticker con audio" });
      const cancelBtn = el("button", { class: "btn-soft", type: "button", textContent: "Cancelar", style: "display:none" });
      const barFill = el("div");
      const statusBox = el("div", { class: "status" });

      const previewImg = el("img", { class: "thumb", alt: "Sticker listo para arrastrar", draggable: false });
      const dragCard = el("div", {
        class: "drag-sticker-card",
        draggable: false,
        title: "Mantén pulsado y arrastra este sticker sobre cualquier chat de WhatsApp para enviarlo con audio",
      }, previewImg, el("div", { class: "drag-badge" }, "✋ Mantén y arrastra a WhatsApp para enviar como sticker"));

      const previewAudio = el("audio", { controls: true });
      const previewInfo = el("div", { class: "muted", style: "margin-top:4px" });
      const syncPlayBtn = el("button", { class: "btn-soft", type: "button", textContent: "▶ Probar juntos" });

      const destSelect = el("select", null,
        el("option", { value: "abierto-solo", textContent: "Enviar al chat abierto" }),
        el("option", { value: "abierto-reenviar", textContent: "Enviar al chat abierto y abrir Reenviar" }),
        el("option", { value: "propio-reenviar", textContent: "Guardar en mi chat (Tú) y abrir Reenviar" })
      );
      const sendBtn = el("button", { class: "btn-primary", type: "button", textContent: "Enviar como sticker" });
      const downloadBtn = el("button", { class: "btn-soft", type: "button", textContent: "Descargar .webp y .ogg" });
      const staleWarn = el("div", { class: "warn-text", style: "display:none;margin-top:7px" },
        "Hiciste cambios después de generar este sticker. Pulsa «Volver a crear» para actualizarlo.");

      const previewCard = el("div", { class: "result-box" },
        dragCard,
        el("div", { class: "grow" }, previewAudio, el("div", { class: "row" }, syncPlayBtn), previewInfo)
      );
      const outputArea = el("div", { style: "display:none" },
        staleWarn,
        previewCard,
        el("div", { class: "row", style: "margin-top:8px" }, destSelect, sendBtn, downloadBtn)
      );

      const built = { artifact: null, outputKey: null, objectUrls: [] };

      function setStatus(text, frac, isErr = false) {
        statusBox.textContent = text || "";
        statusBox.className = "status" + (isErr ? " error" : "");
        if (frac != null) barFill.style.width = `${Math.round(frac * 100)}%`;
      }

      function revokeUrls() {
        built.objectUrls.forEach((u) => URL.revokeObjectURL(u));
        built.objectUrls = [];
      }

      function clear() {
        built.artifact = null;
        built.outputKey = null;
        outputArea.style.display = "none";
        revokeUrls();
        setStatus("", 0, false);
      }

      async function syncLatestMetadata(artifact) {
        if (!artifact) return;
        const info = artifact.info;
        const curPack = packInput.value.trim();
        const curPub = authorInput.value.trim();
        const curEmoji = (emojiInput.value || "🔊").trim() || "🔊";
        const prevEmoji = (info.emojis && info.emojis[0]) || "🔊";
        if (curPack !== (info.packName || "") || curPub !== (info.publisher || "") || curEmoji !== prevEmoji) {
          artifact.webpBlob = await App.codecs.replaceWebpMetadata(artifact.webpBlob, {
            packName: curPack,
            publisher: curPub,
            emojis: [curEmoji],
            soundSha256: info.soundSha256,
          });
          info.packName = curPack;
          info.publisher = curPub;
          info.emojis = [curEmoji];
        }
        persistMeta();
      }

      bindPointerDragToWhatsApp(dragCard, {
        getArtifact: () => built.artifact,
        getImgSrc: () => previewImg.src,
        syncMetaFn: () => syncLatestMetadata(built.artifact),
        onClick: () => syncPlayBtn.click(),
      });

      buildBtn.addEventListener("click", async () => {
        if (!formatApi.ready) return;
        if (!canCreateWithQuota()) {
          openProModal(`Ya generaste tus ${state.pro.freeQuota} stickers gratuitos. Suscríbete a SonidoSticker PRO ($1.99/mes o $12.99/año) o pega tu clave para continuar sin límites.`);
          return;
        }
        outputArea.style.display = "none";
        persistMeta();
        try {
          const keySnap = formatApi.fullOutputKey();
          const artifact = await runExclusive(async (signal) => {
            const prep = await formatApi.prepareForBuild(signal, (txt, frac) => setStatus(txt, frac * 0.35));
            try {
              return await App.engine.buildAudioSticker(prep.analysis, {
                dim: prep.dim,
                fps: prep.fps,
                audio: prep.audio,
                ...formatApi.options(),
                packName: packInput.value,
                publisher: authorInput.value,
                emojis: [(emojiInput.value || "🔊").trim() || "🔊"],
                onProgress: (txt, frac) => setStatus(txt, 0.35 + frac * 0.65),
                signal,
              });
            } finally {
              if (prep.temporary) App.engine.releaseAnalysis(prep.analysis);
            }
          });

          built.artifact = artifact;
          built.outputKey = keySnap;
          revokeUrls();
          const imgUrl = URL.createObjectURL(artifact.webpBlob);
          const audUrl = URL.createObjectURL(artifact.oggBlob);
          built.objectUrls.push(imgUrl, audUrl);
          previewImg.src = imgUrl;
          previewAudio.src = audUrl;

          const i = artifact.info;
          const durLabel = Math.abs(i.duration - i.audioDuration) > 0.05
            ? `Imagen ${formatTime(i.duration)} · Audio ${formatTime(i.audioDuration)}`
            : formatTime(i.duration);
          previewInfo.textContent = `${durLabel} · ${i.dimension} px${i.fps ? ` · ${i.fps} fps` : ""} · sticker ${formatBytes(i.webpBytes)} · audio ${formatBytes(i.oggBytes)} (${i.audioKbps} kbps)`;

          addToSessionShelf(artifact);
          recordProStickerCreated();
          outputArea.style.display = "";
          setStatus("¡Listo! Arrastra el sticker a cualquier chat de WhatsApp o pulsa «Enviar como sticker».", 1, false);
        } catch (err) {
          setStatus(err.name === "AbortError" ? "Proceso cancelado." : "Error: " + err.message, 0, err.name !== "AbortError");
        }
        api.onUpdate();
      });

      cancelBtn.addEventListener("click", () => {
        if (state.abortCtrl) state.abortCtrl.abort();
      });

      syncPlayBtn.addEventListener("click", () => {
        if (!built.artifact) return;
        const src = previewImg.src;
        previewImg.src = "";
        previewImg.src = src;
        previewAudio.currentTime = 0;
        previewAudio.play().catch(() => {});
      });

      sendBtn.addEventListener("click", async () => {
        if (!built.artifact) return;
        const choice = destSelect.value;
        try {
          let sentTo = "";
          await runExclusive(async () => {
            await syncLatestMetadata(built.artifact);
            const res = await App.whatsapp.sendAudioSticker(built.artifact, {
              destination: choice === "propio-reenviar" ? "propio" : "abierto",
              openForward: choice !== "abierto-solo",
              onProgress: (txt) => setStatus(txt),
            });
            sentTo = res.chatTitle || "";
          });
          const msg = choice === "abierto-solo"
            ? `Sticker con audio enviado${sentTo ? ` a «${sentTo}»` : ""}.`
            : "Sticker enviado. Elige los chats en el diálogo de Reenviar.";
          setStatus(msg, 1, false);
          showToast("✅ " + msg);
        } catch (err) {
          setStatus("Error al enviar: " + err.message, 0, true);
        }
      });

      downloadBtn.addEventListener("click", () => {
        if (!built.artifact) return;
        const base = getFilenameBase();
        triggerDownload(built.artifact.webpBlob, `${base}.webp`);
        triggerDownload(built.artifact.oggBlob, `${base}.ogg`);
      });

      const api = {
        body: [
          el("details", null,
            el("summary", null, "Personalizar emoji, paquete y autor (opcional)"),
            el("div", { class: "meta-grid" },
              el("span", null, "Emoji"),
              el("div", { class: "emoji-bar" }, ...emojiChips, emojiInput),
              el("span", null, "Paquete"),
              packInput,
              el("span", null, "Autor"),
              authorInput)),
          el("div", { class: "row" }, buildBtn, cancelBtn),
          el("div", { class: "progress" }, barFill),
          statusBox,
          outputArea,
        ],
        onUpdate: () => {},
        clear,
        loadMeta,
        isActiveTab: () => true,
        get hasArtifact() { return !!built.artifact; },
        refresh() {
          const stale = !!built.artifact && built.outputKey !== formatApi.fullOutputKey();
          const upToDate = !!built.artifact && !stale;
          buildBtn.textContent = upToDate ? "✓ Sticker generado" : built.artifact ? "Volver a crear sticker" : "Crear sticker con audio";
          buildBtn.disabled = state.busy || !formatApi.ready || upToDate;
          staleWarn.style.display = stale ? "" : "none";
          previewCard.style.opacity = stale ? "0.45" : "";
          sendBtn.disabled = state.busy || !built.artifact;
          cancelBtn.style.display = state.busy && api.isActiveTab() ? "" : "none";
        },
      };
      return api;
    }

    // ------------------------------------------------------------ constructor de pestañas
    function buildWorkflowTab({ id, title, intro, steps, formatApi, getFilenameBase, onStop }) {
      const builder = createBuildSection({ formatApi, getFilenameBase });
      let stepNum = 0;
      const makeCard = (heading, nodes) => el("section", { class: "card disabled" },
        el("h3", { class: "card-title" }, el("span", { class: "step-badge" }, String(++stepNum)), heading),
        ...nodes);

      const sourceCards = steps.map((s) => makeCard(s.title, s.nodes));
      const formatCard = makeCard("Formato y ajustes", formatApi.body);
      const buildCard = makeCard("Crear y enviar como sticker", builder.body);

      const wrapper = el("div", { style: "display:none" },
        el("div", { class: "tab-intro" }, intro),
        ...sourceCards,
        formatCard,
        buildCard
      );

      const tab = {
        id,
        title,
        node: wrapper,
        builder,
        stop: onStop,
        refresh() {
          steps.forEach((s, idx) => {
            const off = state.busy || (s.enabled ? !s.enabled() : false);
            sourceCards[idx].classList.toggle("disabled", off);
          });
          formatCard.classList.toggle("disabled", !steps.every((s) => s.ready()));
          buildCard.classList.toggle("disabled", !formatApi.ready && !builder.hasArtifact);
          formatApi.refresh();
          builder.refresh();
        },
        setVisible(visible) {
          wrapper.style.display = visible ? "" : "none";
          if (visible) builder.loadMeta();
          else onStop();
        },
      };

      formatApi.onUpdate = () => tab.refresh();
      builder.onUpdate = () => tab.refresh();
      builder.isActiveTab = () => wrapper.style.display !== "none";
      return tab;
    }

    // ------------------------------------------------------------ Pestaña 1 (Principal): Sticker de WhatsApp / Imagen / GIF + Audio
    function createStickerTab() {
      const data = { file: null, animated: false, duration: 0, frames: 1, url: null };
      const thumb = el("img", { class: "thumb", alt: "Sticker cargado", style: "display:none;margin-top:8px" });
      const animBadge = el("span", { class: "pill", style: "display:none;margin-left:6px" });

      const FIT_STORE_KEY = "sonidosticker_sticker_fit_v1";
      const fitSelect = el("select", null,
        el("option", { value: "independiente", textContent: "Mantener cada uno en su propia duración" }),
        el("option", { value: "repetir", textContent: "Repetir animación hasta que termine el audio" }),
        el("option", { value: "congelar", textContent: "Congelar último cuadro hasta que termine el audio" })
      );
      fitSelect.value = prefs.read(FIT_STORE_KEY, "independiente");
      const animSummary = el("div", { class: "summary-box" });
      const fitRow = el("div", { class: "row" }, el("span", null, "Si difieren duraciones"), fitSelect);
      const testTogetherBtn = el("button", { class: "btn-soft", type: "button", textContent: "▶ Probar sincronizados" });
      const animExtrasWrap = el("div", { style: "display:none" },
        animSummary,
        fitRow,
        el("div", { class: "row" }, testTogetherBtn)
      );

      function updateAnimSummary() {
        animExtrasWrap.style.display = data.animated ? "" : "none";
        if (!data.animated) return;
        if (!data.file || !audioPanel.ready) {
          animSummary.textContent = `Sticker animado detectado (${formatTime(data.duration)} · ${data.frames} cuadros). Agrega un audio para combinarlo.`;
          fitRow.style.display = "none";
          return;
        }
        const vDur = data.duration;
        const aDur = audioPanel.params.dur;
        const same = Math.abs(vDur - aDur) < 0.05;
        fitRow.style.display = same ? "none" : "";
        if (same) {
          animSummary.textContent = `Animación y audio duran lo mismo: ${formatTime(aDur)}.`;
          return;
        }
        const mode = fitSelect.value;
        let desc = `Animación ${formatTime(vDur)} · Audio ${formatTime(aDur)}. `;
        if (mode === "independiente") desc += "Al tocarlo, ambos inician juntos y terminan por separado.";
        else if (vDur > aDur) desc += `La animación se recortará a ${formatTime(aDur)}.`;
        else if (mode === "repetir") desc += `La animación se repetirá ${(aDur / vDur).toFixed(1)} veces.`;
        else desc += `Se congelará el último cuadro en ${formatTime(vDur)}.`;
        animSummary.textContent = desc;
      }

      const onChanged = () => {
        updateAnimSummary();
        tab.refresh();
      };

      const audioPanel = createAudioPanel(onChanged, {
        onUseFullTikTokVideo: (rawUrl) => {
          activateTab(1);
          videoTab.loadTikTokVideoUrl(rawUrl);
        },
      });
      fitSelect.addEventListener("change", () => {
        prefs.write(FIT_STORE_KEY, fitSelect.value);
        onChanged();
      });

      testTogetherBtn.addEventListener("click", () => {
        if (!data.file || !audioPanel.ready) return;
        const a = audioPanel.params;
        const u = thumb.src;
        thumb.src = "";
        thumb.src = u;
        audioPanel.trimmer.play(a.start, a.start + a.dur, false);
      });

      const picker = createDropPicker({
        buttonLabel: "Elegir sticker / imagen…",
        accept: "image/*,.webp,.gif,.png,.jpg,.jpeg,.apng",
        hint: "Arrastra un sticker directo desde WhatsApp (fijo o animado) o elige una imagen/GIF.",
        onWhatsAppSticker: (file) => loadVisualFile(file, true),
      });

      const formatApi = createFormatSection({
        isGridApplicable: () => data.animated,
        allowSync: true,
        isStillAllowed: () => !data.animated,
        extraNodes: [animExtrasWrap],
        getParams: () => {
          if (!data.file || !audioPanel.ready) return null;
          const visual = data.animated
            ? { kind: "gif", file: data.file, start: 0, dur: data.duration }
            : { kind: "image", file: data.file };
          return { visual, audio: audioPanel.params, fit: data.animated ? fitSelect.value : "repetir" };
        },
      });

      const tab = buildWorkflowTab({
        id: "sticker",
        title: "🧩 Sticker / Imagen + Audio",
        intro: "Arrastra un sticker desde WhatsApp (fijo o animado), ponle sonido (archivo, TikTok, MyInstants o voz) y arrástralo de vuelta.",
        steps: [
          { title: "Sticker de WhatsApp o imagen", nodes: [picker.node, el("div", { class: "row" }, thumb, animBadge)], ready: () => !!data.file },
          { title: "Audio, TikTok, MyInstants o voz", nodes: audioPanel.nodes, ready: () => audioPanel.ready },
        ],
        formatApi,
        getFilenameBase: () => stripExt(data.file),
        onStop: () => audioPanel.stopAll(),
      });

      async function loadVisualFile(file, fromWhatsApp = false) {
        formatApi.reset();
        tab.builder.clear();
        picker.info.textContent = `Leyendo ${file.name}…`;
        await runExclusive(async () => {
          try {
            const meta = await App.engine.inspectImage(file);
            data.file = file;
            data.animated = !!meta.animated;
            data.duration = meta.duration || 0;
            data.frames = meta.frames || 1;
            if (data.url) URL.revokeObjectURL(data.url);
            data.url = URL.createObjectURL(file);
            thumb.src = data.url;
            thumb.style.display = "";
            animBadge.style.display = "";
            animBadge.textContent = data.animated
              ? `Animado · ${data.frames} cuadros (${formatTime(data.duration)})`
              : `Estático · ${meta.width}×${meta.height}`;
            picker.info.textContent = `${fromWhatsApp ? "Sticker de WhatsApp" : file.name} · ${meta.width}×${meta.height}`;
            if (fromWhatsApp) {
              showToast(`🧩 Sticker ${data.animated ? "animado" : "fijo"} cargado. Agrega un audio o graba tu voz.`);
            }
          } catch (err) {
            picker.info.textContent = "Error: " + err.message;
            data.file = null;
            data.animated = false;
            thumb.style.display = "none";
            animBadge.style.display = "none";
          }
        });
        onChanged();
      }

      picker.onFile((file) => loadVisualFile(file, false));
      tab.loadVisualFile = loadVisualFile;
      tab.loadAudioFile = (file) => audioPanel.loadFile(file);
      return tab;
    }

    // ------------------------------------------------------------ Pestaña 2: Video con su sonido (local o link de TikTok completo)
    function createVideoTab() {
      const picker = createDropPicker({
        buttonLabel: "Elegir video…",
        accept: "video/*,.mp4,.webm,.mov,.mkv",
        hint: "Arrastra o elige un video (MP4, WebM, MOV, MKV) o pega un link de TikTok abajo.",
      });
      const trimmer = createTrimmer("video", "Mueve los tiradores para definir el fragmento.");
      const data = { file: null };

      const tiktokVideoBar = createTikTokVideoBar(
        (file, customLabel) => loadVideoFile(file, customLabel),
        "Pega un enlace de TikTok para descargar el video completo junto con su audio."
      );

      const formatApi = createFormatSection({
        isGridApplicable: () => true,
        allowSync: true,
        isStillAllowed: () => false,
        getParams: () => (data.file && trimmer.loaded ? {
          visual: { kind: "video", file: data.file, start: trimmer.start, dur: trimmer.len },
          audio: { file: data.file, start: trimmer.start, dur: trimmer.len },
          fit: "repetir",
        } : null),
      });

      const tab = buildWorkflowTab({
        id: "video",
        title: "🎬 Video / TikTok",
        intro: "Recorta un video local o un enlace de TikTok manteniendo sincronizados su video y su audio original.",
        steps: [
          { title: "Video local o enlace de TikTok", nodes: [picker.node, tiktokVideoBar.node], ready: () => !!data.file },
          { title: "Recortar fragmento", nodes: [trimmer.node], ready: () => trimmer.loaded, enabled: () => trimmer.loaded },
        ],
        formatApi,
        getFilenameBase: () => stripExt(data.file),
        onStop: () => trimmer.stop(),
      });

      async function loadVideoFile(file, customLabel = null) {
        trimmer.stop();
        formatApi.reset();
        tab.builder.clear();
        picker.info.textContent = `Leyendo ${customLabel || file.name}…`;
        await runExclusive(async () => {
          try {
            const meta = await App.engine.inspectVideo(file);
            data.file = file;
            trimmer.load(file, meta);
            picker.info.textContent = `${customLabel || file.name} · ${formatTime(meta.duration)} · ${meta.width}×${meta.height}`;
          } catch (err) {
            picker.info.textContent = "Error: " + err.message;
            data.file = null;
            trimmer.clear();
          }
        });
        tab.refresh();
      }

      picker.onFile((f) => loadVideoFile(f));
      trimmer.onChange(() => tab.refresh());
      tab.loadVideoFile = loadVideoFile;
      tab.loadTikTokVideoUrl = (url) => tiktokVideoBar.loadFromUrl(url);
      return tab;
    }

    // ------------------------------------------------------------ Pestaña 3: Video + Otro audio
    function createMixTab() {
      const picker = createDropPicker({
        buttonLabel: "Elegir video…",
        accept: "video/*,.mp4,.webm,.mov,.mkv",
        hint: "Video sin sonido (o pega un link de TikTok abajo) para combinar con otro audio.",
      });
      const vTrim = createTrimmer("video", "Selecciona el tramo de video (su sonido original se ignora).");
      vTrim.setMuted(true);
      const vWrap = el("div", { style: "display:none" }, vTrim.node);

      const tiktokVideoBar = createTikTokVideoBar(
        (file, customLabel) => loadMixVideoFile(file, customLabel),
        "Opcional: importa el video directamente desde un enlace de TikTok."
      );

      const data = { file: null };
      const FIT_STORE_KEY = "sonidosticker_mix_fit_v1";
      const fitSelect = el("select", null,
        el("option", { value: "independiente", textContent: "Mantener cada uno en su propia duración" }),
        el("option", { value: "repetir", textContent: "Repetir video hasta que termine el audio" }),
        el("option", { value: "congelar", textContent: "Congelar último cuadro hasta que termine el audio" })
      );
      fitSelect.value = prefs.read(FIT_STORE_KEY, "independiente");
      const summaryBox = el("div", { class: "summary-box" });
      const fitRow = el("div", { class: "row" }, el("span", null, "Si difieren duraciones"), fitSelect);
      const testSyncBtn = el("button", { class: "btn-soft", type: "button", textContent: "▶ Probar sincronizados" });

      function updateSummary() {
        if (!data.file || !audioPanel.ready) {
          summaryBox.textContent = "Elige un video y un audio para ver cómo se combinarán.";
          fitRow.style.display = "none";
          return;
        }
        const vDur = vTrim.len;
        const aDur = audioPanel.params.dur;
        const equal = Math.abs(vDur - aDur) < 0.05;
        fitRow.style.display = equal ? "none" : "";
        if (equal) {
          summaryBox.textContent = `Video y audio duran lo mismo: ${formatTime(aDur)}.`;
          return;
        }
        const mode = fitSelect.value;
        let desc = `Video ${formatTime(vDur)} · Audio ${formatTime(aDur)}. `;
        if (mode === "independiente") desc += "Cada uno conserva su duración.";
        else if (vDur > aDur) desc += `El video se recortará a ${formatTime(aDur)}.`;
        else if (mode === "repetir") desc += `El video se repetirá ${(aDur / vDur).toFixed(1)} veces.`;
        else desc += `Se congelará el último cuadro en ${formatTime(vDur)}.`;
        summaryBox.textContent = desc;
      }

      const onChanged = () => {
        updateSummary();
        tab.refresh();
      };

      const audioPanel = createAudioPanel(onChanged);
      fitSelect.addEventListener("change", () => {
        prefs.write(FIT_STORE_KEY, fitSelect.value);
        onChanged();
      });

      testSyncBtn.addEventListener("click", () => {
        if (!data.file || !audioPanel.ready) return;
        const a = audioPanel.params;
        vTrim.play(vTrim.start, vTrim.end, true);
        audioPanel.trimmer.play(a.start, a.start + a.dur, false);
      });

      const formatApi = createFormatSection({
        isGridApplicable: () => true,
        allowSync: true,
        isStillAllowed: () => false,
        extraNodes: [summaryBox, fitRow, el("div", { class: "row" }, testSyncBtn)],
        getParams: () => {
          if (!data.file || !audioPanel.ready) return null;
          return {
            visual: { kind: "video", file: data.file, start: vTrim.start, dur: vTrim.len },
            audio: audioPanel.params,
            fit: fitSelect.value,
          };
        },
      });

      const tab = buildWorkflowTab({
        id: "mezcla",
        title: "🎞️ Video + Otro audio",
        intro: "Combina un video local o de TikTok con cualquier audio externo, enlace de MyInstants o grabación de voz.",
        steps: [
          { title: "Video local o de TikTok", nodes: [picker.node, tiktokVideoBar.node, vWrap], ready: () => !!data.file },
          { title: "Audio, TikTok, MyInstants o voz", nodes: audioPanel.nodes, ready: () => audioPanel.ready },
        ],
        formatApi,
        getFilenameBase: () => stripExt(data.file),
        onStop: () => { vTrim.stop(); audioPanel.stopAll(); },
      });

      async function loadMixVideoFile(file, customLabel = null) {
        vTrim.stop();
        formatApi.reset();
        tab.builder.clear();
        picker.info.textContent = `Leyendo ${customLabel || file.name}…`;
        await runExclusive(async () => {
          try {
            const meta = await App.engine.inspectVideo(file);
            data.file = file;
            vTrim.load(file, meta);
            vWrap.style.display = "";
            picker.info.textContent = `${customLabel || file.name} · ${formatTime(meta.duration)} · ${meta.width}×${meta.height}`;
          } catch (err) {
            picker.info.textContent = "Error: " + err.message;
            data.file = null;
            vTrim.clear();
            vWrap.style.display = "none";
          }
        });
        onChanged();
      }

      picker.onFile((f) => loadMixVideoFile(f));

      vTrim.onChange(onChanged);
      updateSummary();
      tab.loadAudioFile = (file) => audioPanel.loadFile(file);
      return tab;
    }

    // ------------------------------------------------------------ diagnóstico manual (solo en memoria)
    const diagResults = el("div", { class: "diag-grid" });
    const diagBtn = el("button", { class: "btn-soft", type: "button", textContent: "Comprobar compatibilidad" });
    diagBtn.addEventListener("click", async () => {
      diagBtn.disabled = true;
      diagResults.textContent = "";
      try {
        const report = await App.whatsapp.runDiagnostics();
        const rows = [
          ["WhatsApp Web", report.whatsappReady ? `Listo (${report.whatsappVersion || "activo"})` : "Cargando", report.whatsappReady],
          ["Módulos", `${report.modulesOk}/${report.modulesTotal}`, report.modulesOk >= 18],
          ["WebP", report.browserCaps.webpEncoding ? "OK" : "No", report.browserCaps.webpEncoding],
          ["Opus", report.browserCaps.opusEncoding ? "OK" : "No", report.browserCaps.opusEncoding],
          ["Animaciones", report.browserCaps.imageDecoder ? "OK" : "No", report.browserCaps.imageDecoder],
          ["Micrófono", report.browserCaps.microphone ? "Disponible" : "No", report.browserCaps.microphone],
        ];
        for (const [label, val, ok] of rows) {
          diagResults.append(el("div", { class: "diag-item" },
            el("span", null, label),
            el("span", { class: ok ? "diag-ok" : "diag-bad" }, val)));
        }
      } catch (err) {
        diagResults.textContent = "Error: " + err.message;
      } finally {
        diagBtn.disabled = false;
      }
    });
    const diagDrawer = el("details", null,
      el("summary", null, "Diagnóstico técnico (bajo demanda, sin guardar datos)"),
      el("div", { class: "row" }, diagBtn),
      diagResults
    );

    // ------------------------------------------------------------ montaje del panel lateral acoplable
    const stickerTab = createStickerTab();
    const videoTab = createVideoTab();
    const mixTab = createMixTab();
    state.tabs = [stickerTab, videoTab, mixTab];

    const TAB_STORE_KEY = "sonidosticker_active_tab_v2";
    let activeIdx = Math.max(0, state.tabs.findIndex((t) => t.id === prefs.read(TAB_STORE_KEY, "sticker")));

    const tabButtons = state.tabs.map((tab, idx) => el("button", {
      type: "button",
      class: "tab-btn",
      textContent: tab.title,
      onclick: () => activateTab(idx),
    }));

    function activateTab(idx) {
      if (state.busy) return;
      activeIdx = idx;
      prefs.write(TAB_STORE_KEY, state.tabs[idx].id);
      state.tabs.forEach((t, j) => t.setVisible(j === idx));
      state.refreshTabs();
      state.tabs[idx].refresh();
    }

    state.refreshTabs = () => {
      tabButtons.forEach((btn, i) => {
        btn.classList.toggle("active", i === activeIdx);
        btn.disabled = state.busy && i !== activeIdx;
      });
    };

    const supportBtn = el("button", {
      class: "support-btn",
      type: "button",
      title: "Apoyar el proyecto vía PayPal",
      textContent: "💛 Apoyar",
      onclick: () => showSupportPopup(false),
    });
    const sideBtn = el("button", { class: "tool-btn", type: "button", title: "Acoplar a la izquierda o derecha", textContent: "◧" });
    const sizeBtn = el("button", { class: "tool-btn", type: "button", title: "Alternar ancho compacto / amplio", textContent: "↔" });
    const closeBtn = el("button", { class: "tool-btn", type: "button", title: "Cerrar (Esc)", textContent: "×" });

    const inboundCurtain = el("div", { class: "inbound-curtain" },
      el("div", { class: "inbound-card" },
        el("h4", null, "🧩 Suelta aquí el sticker"),
        el("div", { class: "muted" }, "Se cargará automáticamente listo para agregarle audio.")));

    const studioPanel = el("div", { class: "studio" },
      el("header", { class: "hdr" },
        el("div", { class: "brand" },
          buildLogoSvg(),
          el("div", null,
            el("div", { class: "row", style: "margin:0;gap:6px" },
              el("h2", { class: "brand-title" }, "SonidoSticker"),
              el("span", { class: "pill" }, "100% Local")),
            el("div", { class: "sub" }, "Arrastra stickers desde y hacia WhatsApp"))),
        el("div", { class: "hdr-actions" }, proBtn, supportBtn, sideBtn, sizeBtn, closeBtn)),
      el("div", { class: "scroll-body" },
        el("div", { class: "hint-banner" },
          el("span", null, "↔️"),
          el("span", null, el("strong", null, "Arrastra cualquier sticker"), " desde WhatsApp hacia aquí para ponerle audio, y luego ", el("strong", null, "arrástralo de vuelta"), " al chat para enviarlo como sticker.")),
        el("nav", { class: "tabs" }, tabButtons),
        state.tabs.map((t) => t.node),
        diagDrawer),
      shelfBox,
      inboundCurtain
    );

    const dockShell = el("div", { class: "dock-shell", style: "display:none" }, studioPanel);
    if (prefs.read("sonidosticker_dock_wide", false)) dockShell.classList.add("wide");
    if (prefs.read("sonidosticker_dock_left", false)) dockShell.classList.add("left");
    shadow.append(dockShell);

    sideBtn.addEventListener("click", () => {
      const isLeft = dockShell.classList.toggle("left");
      prefs.write("sonidosticker_dock_left", isLeft);
    });
    sizeBtn.addEventListener("click", () => {
      const isWide = dockShell.classList.toggle("wide");
      prefs.write("sonidosticker_dock_wide", isWide);
    });

    // ------------------------------------------------------------ recepción universal al soltar sobre el panel
    studioPanel.addEventListener("dragover", (ev) => {
      if (state.outboundDrag || state.busy) return;
      ev.preventDefault();
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = "copy";
      inboundCurtain.classList.add("show");
    });

    studioPanel.addEventListener("dragleave", (ev) => {
      if (!studioPanel.contains(ev.relatedTarget)) {
        inboundCurtain.classList.remove("show");
      }
    });

    studioPanel.addEventListener("drop", async (ev) => {
      inboundCurtain.classList.remove("show");
      if (state.outboundDrag || state.busy) return;
      ev.preventDefault();

      const droppedFile = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
      if (droppedFile) {
        const mime = (droppedFile.type || "").toLowerCase();
        const name = (droppedFile.name || "").toLowerCase();
        if (mime.startsWith("audio/") || /\.(mp3|wav|ogg|opus|m4a|aac|flac)$/.test(name)) {
          if (activeIdx === 2) mixTab.loadAudioFile(droppedFile);
          else {
            activateTab(0);
            stickerTab.loadAudioFile(droppedFile);
          }
          return;
        }
        if (mime.startsWith("video/") || /\.(mp4|webm|mov|mkv)$/.test(name)) {
          activateTab(1);
          videoTab.loadVideoFile(droppedFile);
          return;
        }
        activateTab(0);
        stickerTab.loadVisualFile(droppedFile, false);
        return;
      }

      const dragSnap = state.inboundDrag;
      state.inboundDrag = null;
      try {
        const waSticker = await App.whatsapp.extractDraggedStickerFile(dragSnap, ev.dataTransfer);
        if (waSticker) {
          activateTab(0);
          await stickerTab.loadVisualFile(waSticker, true);
        } else {
          showToast("No se detectó un sticker válido. Intenta arrastrar directamente la imagen del sticker.", { isError: true });
        }
      } catch (err) {
        showToast("Error leyendo sticker de WhatsApp: " + err.message, { isError: true });
      }
    });

    // ------------------------------------------------------------ coordinación bidireccional con el DOM de WhatsApp Web
    // 1) Habilita arrastrar stickers desde WhatsApp (chat y bandeja) mientras el panel esté abierto.
    function enableStickerDragOnTarget(target) {
      if (!state.open || !target || host.contains(target)) return;
      const info = App.whatsapp.findStickerVisualInNode(target);
      if (!info || !info.dragHosts) return;
      for (const elNode of info.dragHosts) {
        try {
          if (elNode && elNode.draggable !== true) elNode.setAttribute("draggable", "true");
          if (elNode && elNode.style) elNode.style.webkitUserDrag = "element";
        } catch (_e) {}
      }
    }

    document.addEventListener("pointerover", (ev) => enableStickerDragOnTarget(ev.target), true);
    document.addEventListener("pointerdown", (ev) => enableStickerDragOnTarget(ev.target), true);

    document.addEventListener("dragstart", (ev) => {
      if (!state.open || host.contains(ev.target)) return;
      const info = App.whatsapp.findStickerVisualInNode(ev.target);
      if (!info) return;
      state.inboundDrag = info;
      if (ev.dataTransfer) {
        ev.dataTransfer.effectAllowed = "copy";
        try { ev.dataTransfer.setData(INBOUND_MIME, "1"); } catch (_e) {}
        const preview = info.img || info.canvas;
        if (preview) {
          const w = preview.clientWidth || preview.width || 96;
          const h = preview.clientHeight || preview.height || 96;
          try { ev.dataTransfer.setDragImage(preview, Math.round(w / 2), Math.round(h / 2)); } catch (_e) {}
        }
      }
      inboundCurtain.classList.add("show");
    }, true);

    // 2) Intercepta arrastrar DE VUELTA hacia WhatsApp para enviarlo como STICKER CON AUDIO real (sin adjunto de imagen).
    function resolveWhatsAppDropZone(clientX, clientY) {
      const under = document.elementFromPoint(clientX, clientY);
      if (!under || host.contains(under)) return null;

      // ¿Sobre una fila de chat en la barra lateral?
      const sidebar = App.whatsapp.resolveSidebarDropTarget(under);
      if (sidebar) {
        return {
          kind: "sidebar",
          rect: sidebar.row.getBoundingClientRect(),
          chat: sidebar.chat,
          row: sidebar.row,
          title: sidebar.title,
        };
      }

      // ¿Sobre la conversación abierta (#main o cualquier panel de conversación cuando hay chat activo)?
      const mainPane = (under.closest && (under.closest("#main") || under.closest('[data-testid="conversation-panel-wrapper"]'))) || null;
      const activeInfo = App.whatsapp.getActiveChatInfo();
      if (mainPane && activeInfo) {
        return {
          kind: "main",
          rect: mainPane.getBoundingClientRect(),
          chat: activeInfo.chat,
          row: null,
          title: activeInfo.title,
        };
      }
      // Respaldo: si está fuera de la barra lateral y fuera del panel y hay un chat abierto visible
      const inSide = !!(under.closest && under.closest("#pane-side"));
      if (!inSide && activeInfo) {
        const fallbackPane = document.querySelector("#main") || document.querySelector('[data-testid="conversation-panel-wrapper"]');
        if (fallbackPane) {
          const r = fallbackPane.getBoundingClientRect();
          if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
            return { kind: "main", rect: r, chat: activeInfo.chat, row: null, title: activeInfo.title };
          }
        }
      }

      return { kind: "none", rect: null, chat: null, row: null, title: "" };
    }

    function interceptOutboundEvent(ev) {
      if (!state.outboundDrag) return false;
      if (host.contains(ev.target)) {
        hideWaDropOverlay();
        return false;
      }
      ev.preventDefault();
      ev.stopImmediatePropagation();
      return true;
    }

    window.addEventListener("dragenter", (ev) => {
      if (!interceptOutboundEvent(ev)) return;
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = "copy";
    }, true);

    window.addEventListener("dragover", (ev) => {
      if (!interceptOutboundEvent(ev)) return;
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = "copy";
      const zone = resolveWhatsAppDropZone(ev.clientX, ev.clientY);
      if (!zone) {
        hideWaDropOverlay();
        return;
      }
      if (zone.kind === "sidebar" || zone.kind === "main") {
        positionWaDropOverlay(
          zone.rect,
          `🔊 Soltar para enviar como sticker con audio a «${zone.title}»`,
          ev.clientX,
          ev.clientY
        );
      } else {
        positionWaDropOverlay(
          null,
          "Arrastra sobre el chat abierto o sobre una conversación de la lista",
          ev.clientX,
          ev.clientY
        );
      }
    }, true);

    window.addEventListener("drop", async (ev) => {
      if (!interceptOutboundEvent(ev)) return;
      const dragPayload = state.outboundDrag;
      state.outboundDrag = null;
      hideWaDropOverlay();

      const zone = resolveWhatsAppDropZone(ev.clientX, ev.clientY);
      if (!zone || zone.kind === "none") {
        showToast("Suelta el sticker sobre un chat abierto o sobre un contacto de la lista.", { isError: true });
        return;
      }

      try {
        await runExclusive(async () => {
          if (dragPayload.syncMetaFn) await dragPayload.syncMetaFn();
          let targetChat = zone.chat;
          if (!targetChat && zone.kind === "sidebar" && zone.row) {
            showToast(`⏳ Abriendo «${zone.title}»…`, { ms: 0 });
            targetChat = await App.whatsapp.activateSidebarRowFallback(zone.row);
          }
          showToast(`⏳ Enviando sticker con audio a «${zone.title}»…`, { ms: 0 });
          const res = await App.whatsapp.sendAudioSticker(dragPayload.artifact, {
            targetChat,
            destination: "abierto",
            openForward: false,
            onProgress: (txt) => showToast(`⏳ ${txt}`, { ms: 0 }),
          });
          showToast(`✅ Sticker con audio enviado a «${res.chatTitle || zone.title}»`);
        });
      } catch (err) {
        showToast("Error al enviar sticker: " + err.message, { isError: true, ms: 4500 });
      }
    }, true);

    window.addEventListener("dragend", () => {
      state.inboundDrag = null;
      state.outboundDrag = null;
      inboundCurtain.classList.remove("show");
      hideWaDropOverlay();
    }, true);

    // ------------------------------------------------------------ apertura y cierre del panel
    function openStudio() {
      studioPanel.classList.toggle("dark", detectDarkMode());
      dockShell.style.display = "";
      state.open = true;
      state.tabs[activeIdx].setVisible(true);
      state.tabs[activeIdx].refresh();
      refreshProState();
    }

    function closeStudio(force = false) {
      if (state.busy && force !== true) return;
      state.tabs.forEach((t) => t.stop());
      dockShell.style.display = "none";
      state.open = false;
      state.inboundDrag = null;
      state.outboundDrag = null;
      inboundCurtain.classList.remove("show");
      hideWaDropOverlay();
    }

    function toggleStudio() {
      if (!state.open) openStudio();
      else closeStudio(false);
    }

    closeBtn.addEventListener("click", () => closeStudio(false));
    window.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") {
        if (proBackdrop.classList.contains("show")) closeProModal();
        else if (state.open) closeStudio(false);
      }
    });
    window.addEventListener("message", (ev) => {
      if (ev.source === window && ev.data && ev.data[CHANNEL] === "toggleStudio") {
        toggleStudio();
      }
    });

    activateTab(activeIdx);
    App.toggleStudio = toggleStudio;
    window.postMessage({ [CHANNEL]: "studioMounted" }, window.location.origin);
  }

  App.mountStudio = mountStudio;
})();
