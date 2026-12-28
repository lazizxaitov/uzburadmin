import { NextResponse } from "next/server";

import { maybeAutoSyncPoster } from "@/lib/poster-sync";
import { rateLimit, requirePublicApiKey } from "@/lib/public-auth";
import { getPublicSettings } from "@/lib/public-settings";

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
  await maybeAutoSyncPoster();

  const item = await getPublicSettings();

  const enrichedItem = item
    ? {
        ...item,
        card_payment_methods: [
          {
            code: "payme",
            title: "Payme",
            image_url: item.payme_qr_image_url,
          },
          {
            code: "click",
            title: "Click",
            image_url: item.click_qr_image_url,
          },
        ],
      }
    : null;
  return NextResponse.json({ item: enrichedItem });
}
