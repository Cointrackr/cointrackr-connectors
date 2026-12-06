// Binance API key kept on the CoinTrackr ACCOUNT (server only), so it follows the user
// across browsers and devices.
//
// Storage: one row per account in BinanceCredential. `sealed` = "v1." + base64url(iv | tag | ct),
// AES-256-GCM (random 12-byte IV, 16-byte tag), key derived from BINANCE_ENC_SECRET with
// HKDF-SHA256 and its own salt/info (independent from the cookie key). The account id is
// the AAD: a row copied onto another account cannot be opened. Only read-only keys are ever
// stored (checked with Binance before saving). The key and secret are never sent back to the
// browser and never logged.

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { plausibleCredential } from "@/lib/binanceCookie";

export const VAULT_KEY_VERSION = 1;
const PREFIX = "v1";

const keyCache = new Map();
function deriveKey(secret) {
  let k = keyCache.get(secret);
  if (!k) {
    k = Buffer.from(
      hkdfSync("sha256", Buffer.from(secret, "utf8"), Buffer.from("cointrackr-bn-vault", "utf8"),
        Buffer.from("binance account credentials v1 aes-256-gcm", "utf8"), 32)
    );
    keyCache.clear();
    keyCache.set(secret, k);
  }
  return k;
}
const aad = (userId) => Buffer.from(`cointrackr:bn_vault:v1:${userId}`, "utf8");

// `demo: true` marks a Binance Spot Testnet (demo) key: it is read from the demo host, never from the real one.
export function sealForAccount({ apiKey, apiSecret, demo }, userId, secret) {
  if (!plausibleCredential(apiKey) || !plausibleCredential(apiSecret)) throw new Error("bad credentials");
  if (!userId || typeof userId !== "string") throw new Error("missing user");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(secret), iv, { authTagLength: 16 });
  cipher.setAAD(aad(userId));
  const ct = Buffer.concat([cipher.update(JSON.stringify(demo === true ? { k: apiKey, s: apiSecret, d: 1 } : { k: apiKey, s: apiSecret }), "utf8"), cipher.final()]);
  return `${PREFIX}.${Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64url")}`;
}

// { ok: true, apiKey, apiSecret[, demo: true] } or { ok: false, reason }
export function openForAccount(sealed, userId, secret) {
  if (typeof sealed !== "string" || !sealed.startsWith(PREFIX + ".") || sealed.length > 4096) return { ok: false, reason: "malformed" };
  if (!userId || typeof userId !== "string") return { ok: false, reason: "missing_user" };
  let raw;
  try { raw = Buffer.from(sealed.slice(PREFIX.length + 1), "base64url"); } catch { return { ok: false, reason: "malformed" }; }
  if (raw.length < 12 + 16 + 2) return { ok: false, reason: "malformed" };
  try {
    const d = createDecipheriv("aes-256-gcm", deriveKey(secret), raw.subarray(0, 12), { authTagLength: 16 });
    d.setAAD(aad(userId));
    d.setAuthTag(raw.subarray(12, 28));
    const p = JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8"));
    if (!plausibleCredential(p?.k) || !plausibleCredential(p?.s)) return { ok: false, reason: "malformed" };
    return p.d === 1 ? { ok: true, apiKey: p.k, apiSecret: p.s, demo: true } : { ok: true, apiKey: p.k, apiSecret: p.s };
  } catch {
    return { ok: false, reason: "bad_mac" };
  }
}

// ---- persistence (prisma passed in so the crypto above stays testable without a DB) ----
export async function saveAccountCredential(prisma, userId, creds, secret) {
  const sealed = sealForAccount(creds, userId, secret);
  const now = new Date();
  await prisma.binanceCredential.upsert({
    where: { userId },
    create: { userId, sealed, keyVersion: VAULT_KEY_VERSION, lastVerifiedAt: now },
    update: { sealed, keyVersion: VAULT_KEY_VERSION, lastVerifiedAt: now },
  });
}

// { found: false } | { found: true, ok: true, apiKey, apiSecret } | { found: true, ok: false, reason }
export async function loadAccountCredential(prisma, userId, secret) {
  const row = await prisma.binanceCredential.findUnique({ where: { userId }, select: { sealed: true } });
  if (!row) return { found: false };
  return { found: true, ...openForAccount(row.sealed, userId, secret) };
}

export async function hasAccountCredential(prisma, userId) {
  const row = await prisma.binanceCredential.findUnique({ where: { userId }, select: { id: true } });
  return !!row;
}

export async function touchAccountCredential(prisma, userId) {
  await prisma.binanceCredential.updateMany({ where: { userId }, data: { lastVerifiedAt: new Date() } });
}

export async function deleteAccountCredential(prisma, userId) {
  await prisma.binanceCredential.deleteMany({ where: { userId } });
}
