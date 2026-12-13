// SonidoSticker Web - Cliente de cuota gratuita (20 stickers) y licencias PRO (Gumroad vía api_license.php)
(() => {
  const App = (window.SonidoStickerWeb = window.SonidoStickerWeb || {});

  const FALLBACK_API = "https://techbuytoday.com/apps/api_license.php";
  const STORAGE_DEVICE = "ss_device_id_v1";
  const STORAGE_USAGE = "ss_free_usage_v1";
  const STORAGE_LICENSE = "ss_pro_license_v1";
  const RECHECK_MS = 24 * 60 * 60 * 1000;
  const OFFLINE_GRACE_MS = 72 * 60 * 60 * 1000;

  const DEFAULT_CONFIG = {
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

  function apiBaseUrl() {
    try {
      if (typeof location !== "undefined" && /techbuytoday\.com$/i.test(location.hostname || "")) {
        return "./api_license.php";
      }
    } catch (_e) {}
    return FALLBACK_API;
  }

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch (_e) {
      return fallback;
    }
  }

  function writeJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (_e) {}
  }

  function getDeviceId() {
    let id = readJson(STORAGE_DEVICE, "");
    if (typeof id === "string" && /^[A-Za-z0-9_\-]{8,64}$/.test(id)) return id;
    const rand = (typeof crypto !== "undefined" && crypto.getRandomValues)
      ? Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("")
      : (Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/[^a-z0-9]/gi, "");
    id = "web-" + rand.slice(0, 24);
    writeJson(STORAGE_DEVICE, id);
    return id;
  }

  let remoteConfig = DEFAULT_CONFIG;
  let usageCount = Math.max(0, Number(readJson(STORAGE_USAGE, 0)) || 0);
  let license = readJson(STORAGE_LICENSE, null);
  const listeners = new Set();

  function notify() {
    const snap = getState();
    listeners.forEach((fn) => {
      try { fn(snap); } catch (_e) {}
    });
  }

  function isLicenseActiveNow() {
    if (!license || !license.active || !license.licenseKey) return false;
    if (license.endsAt) {
      const ts = Date.parse(license.endsAt);
      if (Number.isFinite(ts) && ts <= Date.now()) return false;
    }
    const lastCheck = Number(license.checkedAt) || 0;
    if (Date.now() - lastCheck > OFFLINE_GRACE_MS) {
      // Si pasaron más de 72h sin poder verificar online, espera nueva verificación
      return !!license.checkedAt;
    }
    return true;
  }

  function getState() {
    const isPro = isLicenseActiveNow();
    const freeQuota = Math.max(1, Number(remoteConfig.free_quota) || 20);
    const paywallEnabled = !!remoteConfig.paywall_enabled;
    return {
      paywallEnabled,
      freeQuota,
      used: usageCount,
      remaining: Math.max(0, freeQuota - usageCount),
      isPro,
      planLabel: (license && license.planLabel) || "PRO",
      licenseKey: (license && license.licenseKey) || "",
      emailMasked: (license && license.emailMasked) || "",
      devicesUsed: (license && license.devicesUsed) || 1,
      maxDevices: Number(remoteConfig.max_devices) || 3,
      cancelled: !!(license && license.cancelled),
      endsAt: (license && license.endsAt) || null,
      plans: remoteConfig.plans || DEFAULT_CONFIG.plans,
    };
  }

  async function fetchConfig() {
    try {
      const r = await fetch(apiBaseUrl() + "?action=config", { credentials: "omit", cache: "no-store" });
      if (!r.ok) return;
      const data = await r.json();
      if (data && data.ok) {
        remoteConfig = {
          paywall_enabled: !!data.paywall_enabled,
          free_quota: Math.max(1, Number(data.free_quota) || 20),
          max_devices: Math.max(1, Number(data.max_devices) || 3),
          gateway: data.gateway || "gumroad",
          plans: data.plans || DEFAULT_CONFIG.plans,
        };
        notify();
      }
    } catch (_e) {}
  }

  async function verifyKey(rawKey, { silent = false } = {}) {
    const cleanKey = String(rawKey || "").trim();
    if (!cleanKey) throw new Error("Ingresa tu clave de licencia PRO.");
    const resp = await fetch(apiBaseUrl(), {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "verify",
        license_key: cleanKey,
        device_id: getDeviceId(),
      }),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data || !data.ok || !data.active) {
      const msg = (data && data.error) || `No se pudo verificar la licencia (HTTP ${resp.status}).`;
      if (silent && resp.status >= 400 && resp.status < 500) {
        // Licencia revocada/expirada en el servidor
        license = null;
        writeJson(STORAGE_LICENSE, null);
        notify();
      }
      throw new Error(msg);
    }
    license = {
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
    writeJson(STORAGE_LICENSE, license);
    notify();
    return getState();
  }

  async function deactivate() {
    const oldKey = license && license.licenseKey;
    license = null;
    writeJson(STORAGE_LICENSE, null);
    notify();
    if (oldKey) {
      try {
        await fetch(apiBaseUrl(), {
          method: "POST",
          credentials: "omit",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "deactivate",
            license_key: oldKey,
            device_id: getDeviceId(),
          }),
        });
      } catch (_e) {}
    }
    return getState();
  }

  function canCreateSticker() {
    const st = getState();
    if (st.isPro) return true;
    if (!st.paywallEnabled) return true;
    return st.used < st.freeQuota;
  }

  function recordStickerCreated() {
    if (!isLicenseActiveNow()) {
      usageCount += 1;
      writeJson(STORAGE_USAGE, usageCount);
      notify();
    }
  }

  async function init() {
    notify();
    await fetchConfig();
    if (license && license.licenseKey) {
      const age = Date.now() - (Number(license.checkedAt) || 0);
      if (age >= RECHECK_MS) {
        verifyKey(license.licenseKey, { silent: true }).catch(() => {});
      }
    }
    return getState();
  }

  App.pro = {
    init,
    getState,
    canCreateSticker,
    recordStickerCreated,
    activate: (key) => verifyKey(key, { silent: false }),
    deactivate,
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
})();
