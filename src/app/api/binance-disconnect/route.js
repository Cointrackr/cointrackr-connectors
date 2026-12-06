import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { appendClearBinanceCookies } from "@/lib/binanceCookie";
import { deleteAccountCredential } from "@/lib/binanceVault";
import { prisma } from "@/lib/prisma";
import { isCrossSiteRequest } from "@/lib/security/sameOrigin";

export const dynamic = "force-dynamic";

// Forgets the Binance key: deletes the encrypted key saved on the signed-in account (all
// devices) and clears any copy left in this browser's cookies by earlier versions.
export async function POST(request) {
  if (isCrossSiteRequest(request)) {
    return NextResponse.json({ error: "Forbidden", code: "CROSS_SITE" }, { status: 403 });
  }
  let removed = false;
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id;
    if (userId && typeof userId === "string") {
      await deleteAccountCredential(prisma, userId);
      removed = true;
    }
  } catch {
    console.error("[binance-disconnect] could not delete the saved key");
    return NextResponse.json({ error: "Disconnect failed", code: "DISCONNECT_FAILED" }, { status: 500 });
  }
  const res = NextResponse.json({ ok: true, removedFromAccount: removed }, { status: 200 });
  appendClearBinanceCookies(res.headers);
  return res;
}
export async function OPTIONS() {
  return NextResponse.json({}, { status: 200 });
}
