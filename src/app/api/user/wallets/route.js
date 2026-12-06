import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { prisma } from "@/lib/prisma";
import { isCrossSiteRequest, isJsonRequest } from "@/lib/security/sameOrigin";
import { getRateLimiter, retryAfterSeconds } from "@/lib/security/rateLimit";
import { listWallets, removeWallets, saveWallet } from "@/lib/walletAddresses";

export const dynamic = "force-dynamic";

// Public MetaMask addresses saved on the signed-in account (read-only scan, never a signature).
// GET    -> { wallets: [{ address, chain, label, createdAt, updatedAt }] } (most recent first)
// POST   { address, chain?, label? } -> saves it
// DELETE { address? } -> removes that address, or all of them when no address is given

const writeLimiter = getRateLimiter("user-wallets-write", { limit: 30, windowMs: 10 * 60 * 1000 });
const noStore = { "Cache-Control": "no-store" };

async function requireUserId() {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId || typeof userId !== "string") {
    return { error: NextResponse.json({ error: "Unauthorized", code: "UNAUTHORIZED" }, { status: 401, headers: noStore }) };
  }
  return { userId };
}

function guardWrite(req, userId) {
  if (isCrossSiteRequest(req)) return NextResponse.json({ error: "Forbidden", code: "CROSS_SITE" }, { status: 403 });
  if (!isJsonRequest(req)) return NextResponse.json({ error: "JSON expected", code: "BAD_CONTENT_TYPE" }, { status: 415 });
  const rl = writeLimiter.consume(userId);
  if (!rl.ok) {
    return NextResponse.json({ error: "Too many requests", code: "RATE_LIMITED" },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds(rl.retryAfterMs)) } });
  }
  return null;
}

async function readBody(req) {
  try {
    const text = await req.text();
    if (text.length > 2048) return null;
    return text ? JSON.parse(text) : {};
  } catch {
    return null;
  }
}

export async function GET() {
  const auth = await requireUserId();
  if (auth.error) return auth.error;
  try {
    return NextResponse.json({ wallets: await listWallets(prisma, auth.userId) }, { status: 200, headers: noStore });
  } catch {
    console.error("[user/wallets GET] failed");
    return NextResponse.json({ error: "Failed", code: "FAILED" }, { status: 500, headers: noStore });
  }
}

export async function POST(req) {
  const auth = await requireUserId();
  if (auth.error) return auth.error;
  const blocked = guardWrite(req, auth.userId);
  if (blocked) return blocked;
  const body = await readBody(req);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON", code: "BAD_JSON" }, { status: 400 });
  try {
    const r = await saveWallet(prisma, auth.userId, { address: body.address, chain: body.chain || "evm", label: body.label });
    if (!r.ok) return NextResponse.json({ error: "Not saved", code: r.code }, { status: r.code === "TOO_MANY_WALLETS" ? 409 : 400 });
    return NextResponse.json({ ok: true, wallet: r.wallet }, { status: 200, headers: noStore });
  } catch {
    console.error("[user/wallets POST] failed");
    return NextResponse.json({ error: "Failed", code: "FAILED" }, { status: 500 });
  }
}

export async function DELETE(req) {
  const auth = await requireUserId();
  if (auth.error) return auth.error;
  const blocked = guardWrite(req, auth.userId);
  if (blocked) return blocked;
  const body = await readBody(req);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON", code: "BAD_JSON" }, { status: 400 });
  try {
    const r = await removeWallets(prisma, auth.userId, body.address);
    if (!r.ok) return NextResponse.json({ error: "Not removed", code: r.code }, { status: 400 });
    return NextResponse.json({ ok: true, removed: r.removed }, { status: 200, headers: noStore });
  } catch {
    console.error("[user/wallets DELETE] failed");
    return NextResponse.json({ error: "Failed", code: "FAILED" }, { status: 500 });
  }
}
