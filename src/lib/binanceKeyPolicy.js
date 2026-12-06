// Server-only helpers for the Binance connection.
// - getEncSecret(): the cookie encryption secret. No built-in fallback: if
//   BINANCE_ENC_SECRET is missing or shorter than 32 characters, the Binance routes answer 503 instead of
//   encrypting with a known default.
// - evaluateRestrictions(): decides from GET /sapi/v1/account/apiRestrictions
//   whether a key is read-only. Anything that can move funds or trade is refused,
//   and anything we cannot read with certainty is refused too.


export class BinanceConfigError extends Error {
  constructor() {
    super("Binance connection is not configured on this server.");
    this.code = "SERVER_NOT_CONFIGURED";
  }
}

export function getEncSecret() {
  const s = (process.env.BINANCE_ENC_SECRET || "").trim();
  if (s.length < 32) throw new BinanceConfigError();
  return s;
}

// Flags Binance documents on the key-permission endpoint. Any of them set to true
// means the key can trade, borrow or move funds.
export const RISKY_FLAGS = [
  "enableWithdrawals",
  "enableInternalTransfer",
  "permitsUniversalTransfer",
  "enableSpotAndMarginTrading",
  "enableMargin",
  "enableFutures",
  "enableVanillaOptions",
  "enablePortfolioMarginTrading",
  "enableFixApiTrade",
];
// Flags that are allowed to be true.
const SAFE_TRUE_FLAGS = new Set(["enableReading", "enableFixReadOnly", "ipRestrict"]);

// Returns { ok: true } or { ok: false, code, flags }.
export function evaluateRestrictions(r) {
  if (!r || typeof r !== "object" || Array.isArray(r)) {
    return { ok: false, code: "PERMISSIONS_UNVERIFIED", flags: [] };
  }
  // The two core flags must be present as booleans, otherwise we cannot be sure.
  if (typeof r.enableReading !== "boolean" || typeof r.enableWithdrawals !== "boolean" ||
      typeof r.enableSpotAndMarginTrading !== "boolean") {
    return { ok: false, code: "PERMISSIONS_UNVERIFIED", flags: [] };
  }
  const risky = new Set(RISKY_FLAGS.filter((f) => r[f] === true));
  // Future-proof: any other enable*/permits* flag set to true is treated as risky.
  for (const [k, v] of Object.entries(r)) {
    if (v === true && /^(enable|permits)/.test(k) && !SAFE_TRUE_FLAGS.has(k)) risky.add(k);
  }
  if (risky.size) return { ok: false, code: "KEY_NOT_READ_ONLY", flags: [...risky].sort() };
  if (r.enableReading !== true) return { ok: false, code: "KEY_CANNOT_READ", flags: [] };
  return { ok: true };
}

// Calls Binance with the user's key to read its permissions. Never logs the key.
// signFn(query) must return the HMAC-SHA256 hex signature.
export async function fetchApiRestrictions(base, apiKey, signFn) {
  const queryString = `timestamp=${Date.now()}&recvWindow=10000`;
  const url = `${base}/sapi/v1/account/apiRestrictions?${queryString}&signature=${signFn(queryString)}`;
  let res;
  try {
    res = await fetch(url, { headers: { "X-MBX-APIKEY": apiKey }, cache: "no-store" });
  } catch {
    return { ok: false, code: "PERMISSIONS_UNVERIFIED", flags: [] };
  }
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok) {
    // -2008 invalid key id, -2014 bad key format, -2015 key/IP/permission refused, -1022 bad signature.
    const bnCode = Number(data?.code);
    if ([-2008, -2014, -2015, -1022].includes(bnCode)) {
      return { ok: false, code: "KEY_INVALID", flags: [] };
    }
    return { ok: false, code: "PERMISSIONS_UNVERIFIED", flags: [] };
  }
  return evaluateRestrictions(data);
}

// Binance "Spot Testnet" (demo) keys only exist on the demo host: the real host answers
// "invalid key". The demo host is used ONLY after the real host said the key is unknown, and
// only when the real host is the default one (or a demo host is set explicitly, for tests).
// A demo key holds no real money and cannot move any: the permission check does not exist there.
export const REAL_BINANCE_BASE = "https://api.binance.com";
export function demoBaseFor(realBase) {
  const forced = (process.env.BINANCE_DEMO_BASE || "").trim().replace(/\/+$/, "");
  if (forced) return forced;
  return realBase === REAL_BINANCE_BASE ? "https://testnet.binance.vision" : null;
}

// True when the demo host accepts the key (signed read of the account, HTTP 200 with balances).
export async function demoKeyWorks(demoBase, apiKey, signFn) {
  if (!demoBase) return false;
  const queryString = `timestamp=${Date.now()}&recvWindow=10000`;
  try {
    const res = await fetch(`${demoBase}/api/v3/account?${queryString}&signature=${signFn(queryString)}`, {
      headers: { "X-MBX-APIKEY": apiKey }, cache: "no-store",
    });
    if (!res.ok) return false;
    const data = await res.json().catch(() => null);
    return !!data && Array.isArray(data.balances);
  } catch {
    return false;
  }
}

export const BINANCE_ERROR_TEXT = {
  KEY_NOT_READ_ONLY:
    "This API key can trade, transfer or withdraw. For your safety CoinTrackr only accepts read-only keys: in Binance, edit the key and keep only “Enable Reading”.",
  KEY_CANNOT_READ: "This API key does not have the “Enable Reading” permission.",
  KEY_INVALID: "Binance rejected this API key or secret (wrong key, wrong secret, or IP restriction).",
  PERMISSIONS_UNVERIFIED:
    "We could not check this key's permissions with Binance, so it was not saved. Please try again in a moment.",
  SERVER_NOT_CONFIGURED: "Binance connection is temporarily unavailable.",
  RATE_LIMITED: "You can try to connect Binance 10 times per day. Please try again tomorrow.",
  LOGIN_REQUIRED: "Please sign in to your CoinTrackr account before connecting Binance.",
};
