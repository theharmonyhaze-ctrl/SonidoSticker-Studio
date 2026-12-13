// SonidoSticker Web - Configuración centralizada de Google AdSense (SOLO App Web, nunca en la extensión)
// Cuando tengas tu código de AdSense, cambia enabled a true y completa client + slots.
(() => {
  const ADS_CONFIG = {
    enabled: false,
    // Ejemplo: "ca-pub-1234567890123456"
    client: "",
    // IDs de bloques de anuncios (data-ad-slot) de Google AdSense:
    slots: {
      top: "",      // Banner horizontal superior (responsive)
      sidebar: "",  // Bloque lateral debajo de la vista previa (responsive / 300x250)
      bottom: "",   // Banner horizontal inferior (responsive)
    },
  };

  let scriptLoaded = false;
  let rendered = false;
  let currentIsPro = false;

  const SLOT_MAP = [
    { key: "top", elId: "adSlotTop", format: "horizontal" },
    { key: "sidebar", elId: "adSlotSidebar", format: "auto" },
    { key: "bottom", elId: "adSlotBottom", format: "horizontal" },
  ];

  function hideAllSlots() {
    for (const item of SLOT_MAP) {
      const box = document.getElementById(item.elId);
      if (box) box.classList.add("hidden");
    }
  }

  function ensureAdSenseScript() {
    if (scriptLoaded || !ADS_CONFIG.client) return;
    scriptLoaded = true;
    const s = document.createElement("script");
    s.async = true;
    s.crossOrigin = "anonymous";
    s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(ADS_CONFIG.client)}`;
    document.head.appendChild(s);
  }

  function mountSlots(onUpgradeClick) {
    if (!ADS_CONFIG.enabled || !ADS_CONFIG.client || currentIsPro) {
      hideAllSlots();
      return;
    }
    // Solo cargar AdSense sobre HTTP/HTTPS real (no file://)
    if (typeof location !== "undefined" && !/^https?:$/i.test(location.protocol || "")) {
      hideAllSlots();
      return;
    }

    ensureAdSenseScript();

    for (const item of SLOT_MAP) {
      const slotId = String(ADS_CONFIG.slots[item.key] || "").trim();
      const box = document.getElementById(item.elId);
      if (!box) continue;
      if (!slotId) {
        box.classList.add("hidden");
        continue;
      }
      box.classList.remove("hidden");
      if (rendered) continue;

      const body = box.querySelector(".ad-slot-body");
      if (!body) continue;
      body.textContent = "";

      const ins = document.createElement("ins");
      ins.className = "adsbygoogle";
      ins.style.display = "block";
      ins.setAttribute("data-ad-client", ADS_CONFIG.client);
      ins.setAttribute("data-ad-slot", slotId);
      ins.setAttribute("data-ad-format", item.format);
      ins.setAttribute("data-full-width-responsive", "true");
      body.appendChild(ins);

      const rmBtn = box.querySelector(".ad-remove-pro");
      if (rmBtn && typeof onUpgradeClick === "function") {
        rmBtn.addEventListener("click", onUpgradeClick);
      }

      try {
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch (_e) {}
    }
    rendered = true;
  }

  window.SonidoStickerAds = {
    config: ADS_CONFIG,
    init(isPro, onUpgradeClick) {
      currentIsPro = !!isPro;
      if (currentIsPro) hideAllSlots();
      else mountSlots(onUpgradeClick);
    },
    setPro(isPro, onUpgradeClick) {
      currentIsPro = !!isPro;
      if (currentIsPro) hideAllSlots();
      else mountSlots(onUpgradeClick);
    },
  };
})();
