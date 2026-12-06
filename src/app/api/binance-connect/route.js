// /src/app/api/binance-connect/route.js
import { createHmac } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  BINANCE_ERROR_TEXT,
  BinanceConfigError,
  demoBaseFor,
  demoKeyWorks,
  fetchApiRestrictions,
  getEncSecret,
} from "@/lib/binanceKeyPolicy";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { getConnectLimiter, hashApiKey } from "@/lib/binanceConnectLimit";
import {
  BN_COOKIE,
  appendClearBinanceCookies,
  openCredentials,
  openLegacyValue,
} from "@/lib/binanceCookie";
import { isCrossSiteRequest, isJsonRequest } from "@/lib/security/sameOrigin";
import { prisma } from "@/lib/prisma";
import {
  hasAccountCredential,
  loadAccountCredential,
  saveAccountCredential,
  touchAccountCredential,
} from "@/lib/binanceVault";

export const dynamic = "force-dynamic";

// --- ENV & defaults ---
// The cookie encryption secret comes only from BINANCE_ENC_SECRET (see getEncSecret()).
// Mainnet by default. Override with BINANCE_BASE only if you need another host.
// BINANCE_BASE=https://api.binance.com
const BINANCE_BASE = process.env.BINANCE_BASE || "https://api.binance.com";

// اگر می‌خواهی فقط چند توکن خاص بیاید، در .env ست کن:
// BINANCE_SYMBOL_WHITELIST=BTC,ETH,USDT
const SYMBOL_WHITELIST = (process.env.BINANCE_SYMBOL_WHITELIST || "")
  .split(",")
  .map(s => s.trim().toUpperCase())
  .filter(Boolean);

// اگر whitelist خالی بود، fallback = محبوب‌ها
const POPULAR_BINANCE_SYMBOLS = [
  "BTC","ETH","BNB","SOL","USDT","USDC","XRP","ADA","DOGE","TRX",
  "MATIC","DOT","LTC","LINK","AVAX","SHIB"
];

// mapping برای قیمت CG (هرچی لازم داری اضافه کن)
const SYMBOL_TO_CGID = {
  BTC: "bitcoin",
  ETH: "ethereum",
  BNB: "binancecoin",
  SOL: "solana",
  USDT: "tether",
  USDC: "usd-coin",
  XRP: "ripple",
  ADA: "cardano",
  DOGE: "dogecoin",
  TRX: "tron",
  MATIC: "matic-network",
  DOT: "polkadot",
  LTC: "litecoin",
  LINK: "chainlink",
  AVAX: "avalanche-2",
  SHIB: "shiba-inu",
};

// ---------- helpers ----------
function hmacSHA256Hex(query, secret) {
  return createHmac("sha256", secret).update(query).digest("hex");
}

function errorJson(code, status, extra = {}) {
  return NextResponse.json({ error: BINANCE_ERROR_TEXT[code] || code, code, ...extra }, { status });
}

function configError() {
  console.error("[binance-connect] BINANCE_ENC_SECRET is missing or too short: Binance connection disabled");
  return errorJson("SERVER_NOT_CONFIGURED", 503);
}

async function requireUser() {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId || typeof userId !== "string") {
    return { error: errorJson("LOGIN_REQUIRED", 401) };
  }
  return { userId };
}

function rateLimited(retryAfterMs) {
  const res = errorJson("RATE_LIMITED", 429);
  const sec = Math.max(1, Math.ceil((retryAfterMs || 0) / 1000));
  res.headers.set("Retry-After", String(sec));
  return res;
}

function applyFilter(balances) {
  const allow = SYMBOL_WHITELIST.length > 0 ? SYMBOL_WHITELIST : POPULAR_BINANCE_SYMBOLS;
  return balances.filter(b => allow.includes(String(b.asset || "").toUpperCase()));
}

async function fetchBalances(apiKey, apiSecret, base = BINANCE_BASE) {
  const timestamp = Date.now();
  const queryString = `timestamp=${timestamp}&recvWindow=10000`;
  const signature = hmacSHA256Hex(queryString, apiSecret);
  const url = `${base}/api/v3/account?${queryString}&signature=${signature}`;

  let res;
  try {
    res = await fetch(url, {
      headers: { "X-MBX-APIKEY": apiKey },
      cache: "no-store",
    });
  } catch {
    throw new Error("BINANCE_UNREACHABLE");
  }

  let data = {};
  try {
    data = await res.json();
  } catch {
    throw new Error(`BINANCE_BAD_RESPONSE ${res.status}`);
  }
  if (!res.ok) {
    // Never echo Binance's raw message to the browser (logged server-side as a code only).
    throw new Error(`BINANCE_HTTP ${res.status || 500} ${Number(data?.code) || ""}`.trim());
  }

  // normalize پایه
  let balances = (Array.isArray(data?.balances) ? data.balances : [])
    .map(b => ({
      asset: String(b.asset || "").toUpperCase(),
      free: parseFloat(b.free || "0"),
      locked: parseFloat(b.locked || "0"),
    }))
    .map(b => ({ asset: b.asset, total: (b.free + b.locked) }))
    .filter(b => b.total > 0)
    .sort((a, b) => b.total - a.total);

  // ✅ فیلتر فقط چند توکن (whitelist یا محبوب‌ها)
  balances = applyFilter(balances);

  // برای Block3
  const balancesNormalized = balances;

  // برای Block1
  const assets = balances.map(b => {
    const symbol = b.asset;
    const cgId = SYMBOL_TO_CGID[symbol] || null;
    return {
      cgId,
      coin: symbol,
      symbol,
      holdings: b.total,
      platform: "binance",
    };
  });

  return { balancesNormalized, assets };
}

async function fetchCgPrices(ids) {
  if (!ids.length) return {};
  const { fetchCoinGeckoJson } = await import("@/lib/coingecko-upstream");
  let arr;
  try {
    arr = await fetchCoinGeckoJson(
      `coins/markets?vs_currency=usd&ids=${encodeURIComponent(ids.join(","))}`
    );
  } catch {
    return {};
  }
  return (arr || []).reduce((acc, c) => {
    acc[c.id] = Number(c.current_price || 0);
    return acc;
  }, {});
}
async function computeMainTotalUSD(assets) {
  const ids = Array.from(new Set(assets.map(a => a.cgId).filter(Boolean)));
  if (!ids.length) return 0;
  const prices = await fetchCgPrices(ids);
  return assets.reduce((sum, a) => {
    const p = a.cgId ? prices[a.cgId] || 0 : 0;
    return sum + p * Number(a.holdings || 0);
  }, 0);
}

function withClearedCookies(res) {
  appendClearBinanceCookies(res.headers);
  return res;
}

// Credentials left in this browser by earlier versions (cookie only, never trusted for
// another account). Returns { apiKey, apiSecret, verified } or null. `verified` = the key
// already passed the read-only check when it was saved in the v2 cookie.
function readBrowserCredentials(store, userId, secret) {
  const token = store.get(BN_COOKIE)?.value || "";
  if (token) {
    const opened = openCredentials(token, secret, { userId });
    if (opened.ok) return { apiKey: opened.apiKey, apiSecret: opened.apiSecret, verified: true };
    if (opened.reason === "wrong_user") console.warn("[binance-connect] cookie of another account refused");
  }
  const legacyKey = store.get("bn_key")?.value || "";
  const legacySec = store.get("bn_sec")?.value || "";
  if (legacyKey && legacySec) {
    const apiKey = openLegacyValue(legacyKey, secret);
    const apiSecret = openLegacyValue(legacySec, secret);
    if (apiKey && apiSecret) return { apiKey, apiSecret, verified: false };
  }
  return null;
}
const hasBrowserCookies = (store) => !!(store.get(BN_COOKIE)?.value || store.get("bn_key")?.value || store.get("bn_sec")?.value);

// The account row is the source of truth. A key still found in this browser's cookies
// (earlier versions) is moved into the account once, then the cookies are cleared.
// Returns { creds } | { error: Response }.
async function resolveAccountCredentials(userId, secret) {
  const stored = await loadAccountCredential(prisma, userId, secret);
  if (stored.found && stored.ok) return { creds: stored };
  if (stored.found && !stored.ok) {
    // Unreadable row (secret changed or tampered): the user has to paste the key again.
    console.warn("[binance-connect] stored credential unreadable:", stored.reason);
    return { error: NextResponse.json({ error: "Not connected", code: "VAULT_UNREADABLE" }, { status: 401 }) };
  }
  const store = await cookies();
  const fromBrowser = readBrowserCredentials(store, userId, secret);
  if (!fromBrowser) {
    const res = NextResponse.json({ error: "Not connected", code: "NOT_CONNECTED" }, { status: 401 });
    if (hasBrowserCookies(store)) appendClearBinanceCookies(res.headers);
    return { error: res };
  }
  if (!fromBrowser.verified) {
    const check = await fetchApiRestrictions(BINANCE_BASE, fromBrowser.apiKey, (q) => hmacSHA256Hex(q, fromBrowser.apiSecret));
    if (!check.ok) {
      console.warn("[binance-connect] browser key refused on migration:", check.code);
      return { error: withClearedCookies(NextResponse.json({ error: "Not connected", code: check.code }, { status: 401 })) };
    }
  }
  await saveAccountCredential(prisma, userId, fromBrowser, secret);
  return { creds: fromBrowser, migratedFromBrowser: true };
}

// ---------- GET: sync from the key saved on the account ----------
// GET ?status=1 : { connected } only (database, no Binance call), used on page load.
export async function GET(request) {
  const auth = await requireUser();
  if (auth.error) return auth.error;
  let secret;
  try { secret = getEncSecret(); } catch { return configError(); }
  let statusOnly = false;
  try { statusOnly = new URL(request.url).searchParams.get("status") === "1"; } catch {}
  try {
    if (statusOnly && (await hasAccountCredential(prisma, auth.userId))) {
      return NextResponse.json({ connected: true }, { status: 200 });
    }
    const r = await resolveAccountCredentials(auth.userId, secret);
    if (r.error) {
      if (statusOnly && r.error.status === 401) {
        const res = NextResponse.json({ connected: false }, { status: 200 });
        for (const c of r.error.headers.getSetCookie()) res.headers.append("Set-Cookie", c);
        return res;
      }
      return r.error;
    }
    const res = statusOnly
      ? NextResponse.json({ connected: true }, { status: 200 })
      : await (async () => {
          const { balancesNormalized, assets } = await fetchBalances(r.creds.apiKey, r.creds.apiSecret, r.creds.demo ? demoBaseFor(BINANCE_BASE) || BINANCE_BASE : BINANCE_BASE);
          const mainTotal = await computeMainTotalUSD(assets);
          await touchAccountCredential(prisma, auth.userId);
          return NextResponse.json({ mainTotal, assets, balancesNormalized }, { status: 200 });
        })();
    if (r.migratedFromBrowser) appendClearBinanceCookies(res.headers);
    return res;
  } catch (e) {
    console.error("[binance-connect GET]", String(e?.message || "error").slice(0, 80));
    return NextResponse.json({ error: "Sync failed", code: "SYNC_FAILED" }, { status: 500 });
  }
}

// ---------- POST: connect + save the key (encrypted) on the account + return data ----------
export async function POST(request) {
  // Only our own pages may connect a key (no cross-site form posting a key into a victim's browser).
  if (isCrossSiteRequest(request)) {
    return NextResponse.json({ error: "Forbidden", code: "CROSS_SITE" }, { status: 403 });
  }
  if (!isJsonRequest(request)) {
    return NextResponse.json({ error: "Expected application/json", code: "BAD_CONTENT_TYPE" }, { status: 415 });
  }
  const auth = await requireUser();
  if (auth.error) return auth.error;
  let secret;
  try { secret = getEncSecret(); } catch { return configError(); }
  try {
    const len = Number(request.headers.get("content-length") || 0);
    if (len > 4096) {
      return NextResponse.json({ error: "Request too large", code: "TOO_LARGE" }, { status: 413 });
    }
    let body = {};
    try { body = JSON.parse((await request.text()).slice(0, 4096)); } catch {}
    const apiKey = typeof body?.apiKey === "string" ? body.apiKey.trim() : "";
    const apiSecret = typeof body?.apiSecret === "string" ? body.apiSecret.trim() : "";
    if (!apiKey || !apiSecret) {
      return NextResponse.json({ error: "API key and secret are required", code: "MISSING" }, { status: 400 });
    }
    if (apiKey.length > 256 || apiSecret.length > 256) {
      return errorJson("KEY_INVALID", 400);
    }

    // 10 attempts / 24h, per hashed API key and per account. Counted only after a session
    // and a complete key are present, before calling Binance (so the 11th never reaches it).
    const limiter = getConnectLimiter(secret);
    const keyHash = hashApiKey(apiKey, secret);
    const slot = await limiter.consume(keyHash, auth.userId);
    if (!slot.ok) {
      console.warn("[binance-connect POST] rate limited", auth.userId);
      return rateLimited(slot.retryAfterMs);
    }

    // A key with spaces or control characters can never be a Binance key.
    if (!/^[\x21-\x7e]+$/.test(apiKey) || !/^[\x21-\x7e]+$/.test(apiSecret)) {
      return errorJson("KEY_INVALID", 400);
    }

    // 1) Refuse any key that can trade, transfer or withdraw (or whose permissions cannot be read).
    // The real host decides first. Only when it says the key does not exist there (KEY_INVALID) is a
    // Binance demo (Spot Testnet) key tried on the demo host. Keys that can trade/withdraw are still
    // refused (they exist on the real host, so they never reach the demo fallback).
    let check = await fetchApiRestrictions(BINANCE_BASE, apiKey, (q) => hmacSHA256Hex(q, apiSecret));
    let demo = false;
    if (!check.ok && check.code === "KEY_INVALID") {
      const demoBase = demoBaseFor(BINANCE_BASE);
      if (await demoKeyWorks(demoBase, apiKey, (q) => hmacSHA256Hex(q, apiSecret))) { demo = true; check = { ok: true }; }
    }
    if (!check.ok) {
      console.warn("[binance-connect POST] key refused:", check.code, (check.flags || []).join(","));
      const status = check.code === "PERMISSIONS_UNVERIFIED" ? 502 : 400;
      return errorJson(check.code, status, check.flags?.length ? { flags: check.flags } : {});
    }
    if (demo) console.warn("[binance-connect POST] demo (testnet) key accepted");

    // 2) Read balances (only call that uses the key afterwards).
    const { balancesNormalized, assets } = await fetchBalances(apiKey, apiSecret, demo ? demoBaseFor(BINANCE_BASE) : BINANCE_BASE);
    const mainTotal = await computeMainTotalUSD(assets);

    // Key saved on the account, encrypted (AES-256-GCM), so it follows the user on any device.
    await saveAccountCredential(prisma, auth.userId, { apiKey, apiSecret, demo }, secret);
    const res = NextResponse.json({ mainTotal, assets, balancesNormalized }, { status: 200 });
    appendClearBinanceCookies(res.headers); // no copy of the key left in this browser
    return res;
  } catch (e) {
    if (e instanceof BinanceConfigError) return configError();
    console.error("[binance-connect POST]", String(e?.message || "error").slice(0, 80));
    return NextResponse.json({ error: "Connection failed", code: "CONNECT_FAILED" }, { status: 500 });
  }
}

export async function OPTIONS() {
  return NextResponse.json({}, { status: 200 });
}
