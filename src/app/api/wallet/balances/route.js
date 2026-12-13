import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { scanWalletBalances } from "@/lib/metamaskScan";
import { getRateLimiter, retryAfterSeconds } from "@/lib/security/rateLimit";
import { clientIp } from "@/lib/security/clientIp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Each real scan makes ~17 public RPC calls, so: signed-in users only, and the scans that are really
// made (cache misses) are limited per account and per IP. A read served from the 60 s cache per
// address costs nothing and is NOT counted: the cache is looked at BEFORE the counters.
//   - 60 scans per minute per account, 120 per minute per IP (several people can share one IP)
//   - ?fresh=1 skips the cache (used right after a network switch); it is limited to 20 per minute
//     per account, over that it is served like a normal read (from the cache when there is one)
//   - a fresh read made less than 3 s after the last scan of the same address is served from the cache
export const WALLET_BALANCES_LIMIT = 60;
export const WALLET_BALANCES_WINDOW_MS = 60 * 1000;
export const WALLET_BALANCES_FRESH_LIMIT = 20;
const IP_LIMIT = 120;
const CACHE_MS = 60 * 1000;
const FRESH_MIN_AGE_MS = 3 * 1000;
const CACHE_MAX = 2000;

const G = globalThis;
if (!G.__CT_WALLET_CACHE__) G.__CT_WALLET_CACHE__ = new Map();
const cache = G.__CT_WALLET_CACHE__;

function cacheGet(address) {
  const hit = cache.get(address);
  if (!hit) return null;
  if (Date.now() - hit.t > CACHE_MS) {
    cache.delete(address);
    return null;
  }
  return hit;
}

function cacheSet(address, data) {
  cache.set(address, { t: Date.now(), data });
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}

function json(body, init) {
  const res = NextResponse.json(body, init);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

function tooMany(retryAfterMs) {
  const res = json(
    { error: "Too many wallet refreshes. Please try again in a moment.", code: "RATE_LIMITED" },
    { status: 429 }
  );
  res.headers.set("Retry-After", retryAfterSeconds(retryAfterMs));
  return res;
}

/**
 * GET /api/wallet/balances?address=0x...[&fresh=1]
 * Scrapes native + common ERC-20 balances across major EVM chains.
 */
export async function GET(req) {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId || typeof userId !== "string") {
    return json(
      { error: "Please sign in to your CoinTrackr account to scan a wallet.", code: "LOGIN_REQUIRED" },
      { status: 401 }
    );
  }

  const { searchParams } = new URL(req.url);
  const address = searchParams.get("address") || "";
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) {
    return json({ error: "Invalid address" }, { status: 400 });
  }

  const key = address.toLowerCase();
  let wantFresh = searchParams.get("fresh") === "1";
  const hit = cacheGet(key);

  // 1) The cache first: a read served from it is not counted.
  if (hit && (!wantFresh || Date.now() - hit.t < FRESH_MIN_AGE_MS)) {
    return json({ address, ...hit.data, cached: true });
  }

  // 2) A scan will really be made: count it.
  if (wantFresh) {
    const f = getRateLimiter("wallet-balances-fresh", {
      limit: WALLET_BALANCES_FRESH_LIMIT,
      windowMs: WALLET_BALANCES_WINDOW_MS,
    }).consume(userId);
    if (!f.ok) {
      // Too many fresh reads: serve the cache if there is one, else a normal (counted) scan.
      if (hit) return json({ address, ...hit.data, cached: true });
      wantFresh = false;
    }
  }
  const perUser = getRateLimiter("wallet-balances-user", {
    limit: WALLET_BALANCES_LIMIT,
    windowMs: WALLET_BALANCES_WINDOW_MS,
  }).consume(userId);
  if (!perUser.ok) return tooMany(perUser.retryAfterMs);
  const perIp = getRateLimiter("wallet-balances-ip", {
    limit: IP_LIMIT,
    windowMs: WALLET_BALANCES_WINDOW_MS,
  }).consume(clientIp(req));
  if (!perIp.ok) return tooMany(perIp.retryAfterMs);

  try {
    const { rows, aggregated, failedChains } = await scanWalletBalances(address);
    const partial = Array.isArray(failedChains) && failedChains.length > 0;
    const data = { rows, aggregated, partial, failedChains: failedChains || [], scannedAt: Date.now() };
    // A scan where a network did not answer is not kept: the next read tries again.
    if (!partial) cacheSet(key, data);
    return json({ address, ...data });
  } catch (e) {
    console.error("[wallet/balances] scan failed");
    return json({ error: "Scan failed" }, { status: 500 });
  }
}
