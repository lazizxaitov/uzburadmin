import "server-only";

import { headers } from "next/headers";
import { equalStrings } from "./credentials";
import { getDb } from "./db";

type RateEntry = { count: number; resetAt: number };
const rateMap = new Map<string, RateEntry>();

const WINDOW_MS = 60_000;
let nextCleanup = 0;

async function getClientIp() {
  const hdrs = await headers();
  const forwarded = hdrs.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() ?? "unknown";
  }
  return hdrs.get("x-real-ip") ?? "unknown";
}

export async function requirePublicApiKey() {
  const envKey = process.env.MOBILE_API_KEY ?? "";
  const dbKey = (
    getDb()
      .prepare("SELECT mobile_api_key FROM settings WHERE id = 1")
      .get() as { mobile_api_key?: string } | undefined
  )?.mobile_api_key ?? "";
  const apiKey = dbKey.trim() || envKey.trim();
  if (!apiKey) return { status: 503, message: "API key is not configured" };
  const hdrs = await headers();
  const key = hdrs.get("x-api-key") ?? "";
  if (!equalStrings(key, apiKey)) {
    return { status: 401, message: "Invalid API key" };
  }
  return null;
}

export async function rateLimit(scope: "public" | "admin" | "cashier" | "customer" | "register" = "public") {
  const key = `${scope}:${await getClientIp()}`;
  const now = Date.now();
  if (now >= nextCleanup) {
    for (const [id, entry] of rateMap) {
      if (entry.resetAt <= now) rateMap.delete(id);
    }
    nextCleanup = now + WINDOW_MS;
  }
  const entry = rateMap.get(key);
  if (!entry || entry.resetAt <= now) {
    rateMap.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return null;
  }
  if (entry.count >= (scope === "public" ? 120 : 10)) {
    return { status: 429, message: "Too many requests" };
  }
  entry.count += 1;
  return null;
}
