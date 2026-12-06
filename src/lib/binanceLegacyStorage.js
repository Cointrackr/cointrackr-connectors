// Older versions wrote the Binance API key and secret in plain text to localStorage
// (and LocalStorageSync then copied them to the server). They now live only in
// encrypted httpOnly cookies. These helpers read the legacy values once, for a
// silent migration, and wipe them.

export const BINANCE_SECRET_STORAGE_KEYS = ["binance.apiKey", "binance.apiSecret"];

// Server and client: copy of a synced localStorage object without the Binance secrets.
export function stripBinanceSecrets(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return {};
  const out = { ...obj };
  for (const k of BINANCE_SECRET_STORAGE_KEYS) delete out[k];
  return out;
}

export function isBinanceSecretStorageKey(k) {
  return BINANCE_SECRET_STORAGE_KEYS.includes(k);
}

// Reads the legacy plain-text key without wiping it (wiped only once it has been moved to
// the account, or refused), so a visit while signed out does not lose it.
export function peekLegacyBinanceKeys() {
  if (typeof window === "undefined") return null;
  try {
    const apiKey = localStorage.getItem("binance.apiKey");
    const apiSecret = localStorage.getItem("binance.apiSecret");
    return apiKey && apiSecret ? { apiKey, apiSecret } : null;
  } catch {
    return null;
  }
}

export function takeLegacyBinanceKeys() {
  if (typeof window === "undefined") return null;
  let apiKey = null;
  let apiSecret = null;
  try {
    apiKey = localStorage.getItem("binance.apiKey");
    apiSecret = localStorage.getItem("binance.apiSecret");
  } catch {}
  wipeLegacyBinanceKeys();
  return apiKey && apiSecret ? { apiKey, apiSecret } : null;
}

export function wipeLegacyBinanceKeys() {
  if (typeof window === "undefined") return;
  for (const k of BINANCE_SECRET_STORAGE_KEYS) {
    try { localStorage.removeItem(k); } catch {}
    try { sessionStorage.removeItem(k); } catch {}
  }
}

// Per-browser Binance state: it mirrors this browser's httpOnly cookie, so it must not
// be copied to other devices by LocalStorageSync (it would show "connected" without a key).
export const BINANCE_DEVICE_STORAGE_KEYS = ["binance.connected", "binance.mainTotal"];

// Other per-browser keys that must not be copied between devices. MetaMask: the address is
// fetched from the account and the holdings are rescanned live on each visit, so an old
// snapshot from another device must never overwrite them.
export const DEVICE_ONLY_STORAGE_KEYS = [
  "metamask.accountAddress",
  "metamask.connected",
  "metamask.assets",
  "metamask.assetsByChain",
  "metamask.assetsNormalized",
  "metamask.forceDisconnected",
];

export function isBinanceNoSyncKey(k) {
  return BINANCE_SECRET_STORAGE_KEYS.includes(k) || BINANCE_DEVICE_STORAGE_KEYS.includes(k) || DEVICE_ONLY_STORAGE_KEYS.includes(k);
}
