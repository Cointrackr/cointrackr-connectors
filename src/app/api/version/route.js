// GET /api/version — public, read-only: deployed commit, build time and sha256 of the connector files.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getVersionInfo } from "@/lib/versionInfo";

export function GET() {
  return NextResponse.json(getVersionInfo(), {
    headers: { "Cache-Control": "public, max-age=60" },
  });
}
