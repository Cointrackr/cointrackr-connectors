// Binance credentials cookie (server only).
//
// Format v2: one httpOnly cookie "bn_cred" = "v2." + base64url(iv | tag | ciphertext),
// AES-256-GCM (authenticated: any change is rejected), key derived from
// BINANCE_ENC_SECRET with HKDF-SHA256. The encrypted payload holds the API key, the
// secret, the CoinTrackr account id it belongs to, and the creation time: the cookie
// only works for that account and for at most 30 days, even if it is renewed.
// Cookie path is /api/binance-connect, so it is not sent with every page request.
//
// Legacy format (before this change): two cookies "bn_key" / "bn_sec" (path "/"),
// CryptoJS AES with a passphrase. They are read once to migrate to v2 (bound to the
// account signed in at that moment), then cleared. Anything unreadable is rejected
// and cleared.

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import CryptoJS from "crypto-js";

export const BN_COOKIE = "bn_cred";
export const BN_COOKIE_PATH = "/api/binance-connect";
export const LEGACY_BN_COOKIES = ["bn_key", "bn_sec"];
export const BN_COOKIE_MAX_AGE_S = 60 * 60 * 24 * 7; // 7 days, renewed on each sync
export const BN_COOKIE_ABSOLUTE_MAX_MS = 30 * 24 * 60 * 60 * 1000; // never more than 30 days
const VERSION = "v2";
const AAD = Buffer.from("cointrackr:bn_cred:v2", "utf8");
const COOKIE_SECURE = process.env.NODE_ENV === "production";

const keyCache = new Map();
function deriveKey(secret) {
  let k = keyCache.get(secret);
  if (!k) {
    k = Buffer.from(
      hkdfSync("sha256", Buffer.from(secret, "utf8"), Buffer.from("cointrackr-bn-cookie", "utf8"),
        Buffer.from("binance credentials cookie v2 aes-256-gcm", "utf8"), 32)
    );
    keyCache.clear();
    keyCache.set(secret, k);
  }
  return k;
}

const b64u = (buf) => buf.toString("base64url");

// Looks like a Binance API key / secret (printable ASCII, no spaces).
export function plausibleCredential(v) {
  return typeof v === "string" && /^[\x21-\x7e]{8,256}$/.test(v);
}

export function sealCredentials({ apiKey, apiSecret, userId, iat }, secret) {
  if (!plausibleCredential(apiKey) || !plausibleCredential(apiSecret)) throw new Error("bad credentials");
  if (!userId || typeof userId !== "string") throw new Error("missing user");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(secret), iv);
  cipher.setAAD(AAD);
  const plain = Buffer.from(JSON.stringify({ k: apiKey, s: apiSecret, u: userId, iat: Number(iat) || Date.now() }), "utf8");
  const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${VERSION}.${b64u(Buffer.concat([iv, tag, ct]))}`;
}

// Returns { ok: true, apiKey, apiSecret, iat } or { ok: false, reason }.
export function openCredentials(token, secret, { userId, now = Date.now() } = {}) {
  if (typeof token !== "string" || !token.startsWith(VERSION + ".") || token.length > 4096) {
    return { ok: false, reason: "malformed" };
  }
  let raw;
  try {
    raw = Buffer.from(token.slice(VERSION.length + 1), "base64url");
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (raw.length < 12 + 16 + 2) return { ok: false, reason: "malformed" };
  let payload;
  try {
    const decipher = createDecipheriv("aes-256-gcm", deriveKey(secret), raw.subarray(0, 12), { authTagLength: 16 });
    decipher.setAAD(AAD);
    decipher.setAuthTag(raw.subarray(12, 28));
    const plain = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
    payload = JSON.parse(plain.toString("utf8"));
  } catch {
    return { ok: false, reason: "bad_mac" };
  }
  if (!payload || !plausibleCredential(payload.k) || !plausibleCredential(payload.s)) {
    return { ok: false, reason: "malformed" };
  }
  if (!userId || payload.u !== userId) return { ok: false, reason: "wrong_user" };
  const iat = Number(payload.iat);
  if (!Number.isFinite(iat) || iat > now + 5 * 60 * 1000 || now - iat > BN_COOKIE_ABSOLUTE_MAX_MS) {
    return { ok: false, reason: "expired" };
  }
  return { ok: true, apiKey: payload.k, apiSecret: payload.s, iat };
}

// Legacy CryptoJS cookies. "" when unreadable (wrong secret, tampered, garbage).
export function openLegacyValue(cipherText, secret) {
  if (typeof cipherText !== "string" || !cipherText || cipherText.length > 4096) return "";
  try {
    const out = CryptoJS.AES.decrypt(cipherText, secret).toString(CryptoJS.enc.Utf8);
    return plausibleCredential(out) ? out : "";
  } catch {
    return "";
  }
}

function serialize(name, value, { path, maxAge }) {
  const parts = [`${name}=${value}`, `Path=${path}`, `Max-Age=${Math.max(0, Math.floor(maxAge))}`, "HttpOnly", "SameSite=Lax"];
  if (maxAge <= 0) parts.push("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
  if (COOKIE_SECURE) parts.push("Secure");
  return parts.join("; ");
}

// Cookie lifetime: 7 days, but never past creation + 30 days.
export function cookieMaxAgeSeconds(iat, now = Date.now()) {
  const left = Math.floor((iat + BN_COOKIE_ABSOLUTE_MAX_MS - now) / 1000);
  return Math.max(0, Math.min(BN_COOKIE_MAX_AGE_S, left));
}

export function appendCredentialCookie(headers, token, iat, now = Date.now()) {
  headers.append("Set-Cookie", serialize(BN_COOKIE, token, { path: BN_COOKIE_PATH, maxAge: cookieMaxAgeSeconds(iat, now) }));
}

// Clears the v2 cookie and both legacy cookies (each at the path it was set with).
export function appendClearBinanceCookies(headers, { legacyOnly = false } = {}) {
  if (!legacyOnly) {
    headers.append("Set-Cookie", serialize(BN_COOKIE, "", { path: BN_COOKIE_PATH, maxAge: 0 }));
    headers.append("Set-Cookie", serialize(BN_COOKIE, "", { path: "/", maxAge: 0 }));
  }
  for (const name of LEGACY_BN_COOKIES) headers.append("Set-Cookie", serialize(name, "", { path: "/", maxAge: 0 }));
}
