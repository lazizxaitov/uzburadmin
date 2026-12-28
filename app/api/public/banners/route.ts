import { NextResponse } from "next/server";

import { maybeAutoSyncPoster } from "@/lib/poster-sync";
import { maybeAutoSyncIiko } from "@/lib/iiko-sync";
import { rateLimit, requirePublicApiKey } from "@/lib/public-auth";

import { CATALOG_HEADERS, publicBanners } from "@/lib/catalog-visibility";

export const runtime = "nodejs";

export async function GET() {
  const authError = await requirePublicApiKey();
  if (authError) {
    return NextResponse.json({ error: authError.message }, { status: authError.status });
  }
  const rateError = await rateLimit();
  if (rateError) {
    return NextResponse.json({ error: rateError.message }, { status: rateError.status });
  }
  await Promise.all([maybeAutoSyncPoster(), maybeAutoSyncIiko()]);

  return NextResponse.json({ items: publicBanners() }, { headers: CATALOG_HEADERS });
}
