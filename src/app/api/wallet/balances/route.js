import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { scanWalletBalances } from "@/lib/metamaskScan";
import { getRateLimiter, retryAfterSeconds } from "@/lib/security/rateLimit";
import { clientIp } from "@/lib/security/clientIp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Each scan makes ~17 public RPC calls, so: signed-in users only, 30 scans per
// 10 minutes per account (and 60 per IP), and a 60 s cache per address.
export const WALLET_BALANCES_LIMIT = 30;
export const WALLET_BALANCES_WINDOW_MS = 10 * 60 * 1000;
const IP_LIMIT = 60;
const CACHE_MS = 60 * 1000;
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
  return hit.data;
}

function cacheSet(address, data) {
  cache.set(address, { t: Date.now(), data });
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}

function tooMany(retryAfterMs) {
  const res = NextResponse.json(
    { error: "Too many wallet refreshes. Please try again in a few minutes.", code: "RATE_LIMITED" },
    { status: 429 }
  );
  res.headers.set("Retry-After", retryAfterSeconds(retryAfterMs));
  return res;
}

/**
 * GET /api/wallet/balances?address=0x...
 * Scrapes native + common ERC-20 balances across major EVM chains.
 */
export async function GET(req) {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId || typeof userId !== "string") {
    return NextResponse.json(
      { error: "Please sign in to your CoinTrackr account to scan a wallet.", code: "LOGIN_REQUIRED" },
      { status: 401 }
    );
  }

  const { searchParams } = new URL(req.url);
  const address = searchParams.get("address") || "";
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) {
    return NextResponse.json({ error: "Invalid address" }, { status: 400 });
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

  const key = address.toLowerCase();
  const cached = cacheGet(key);
  if (cached) return NextResponse.json({ address, ...cached });

  try {
    const { rows, aggregated } = await scanWalletBalances(address);
    cacheSet(key, { rows, aggregated });
    return NextResponse.json({ address, rows, aggregated });
  } catch (e) {
    console.error("[wallet/balances] scan failed");
    return NextResponse.json({ error: "Scan failed" }, { status: 500 });
  }
}
