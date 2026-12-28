import { NextResponse } from "next/server";

import { rateLimit, requirePublicApiKey } from "@/lib/public-auth";
import { requireCustomerSession, revokeCustomerSession } from "@/lib/public-customer-auth";

export const runtime = "nodejs";

// Discarding an unexpected registration token must never erase an account.
export async function DELETE(request: Request) {
  const error = await requirePublicApiKey() ?? await rateLimit();
  if (error) return NextResponse.json({ error: error.message }, { status: error.status });
  const session = requireCustomerSession(request);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  revokeCustomerSession(session.token);
  return NextResponse.json({ ok: true });
}
