import "server-only";

import crypto from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { equalStrings, getAuthSecret, verifyPassword } from "./credentials";
import { getDb } from "./db";
import { rateLimit } from "./public-auth";

export const SESSION_COOKIE = "loft_admin_session";
export const CASHIER_SESSION_COOKIE = "loft_cashier_session";
const SESSION_TTL_SEC = 60 * 60 * 24 * 7;

type Role = "admin" | "cashier";

function staffCredentials(role: Role) {
  if (role === "cashier") {
    const row = getDb().prepare(
      "SELECT cashier_username, cashier_password_hash FROM settings WHERE id = 1"
    ).get() as { cashier_username: string; cashier_password_hash: string } | undefined;
    if (row?.cashier_password_hash) {
      return { username: row.cashier_username, password: row.cashier_password_hash, hashed: true };
    }
  }
  const username = (role === "admin" ? process.env.ADMIN_USER : process.env.CASHIER_USER)?.trim();
  const password = role === "admin" ? process.env.ADMIN_PASS : process.env.CASHIER_PASS;
  if (!username || !password?.trim()) return null;
  return { username, password, hashed: false };
}

function cookieName(role: Role) {
  return role === "admin" ? SESSION_COOKIE : CASHIER_SESSION_COOKIE;
}

// A password change invalidates existing sessions without putting credentials in the cookie.
function sign(secret: string, role: Role, credential: string, payload: string) {
  return crypto.createHmac("sha256", secret)
    .update(JSON.stringify(["staff", role, credential, payload]))
    .digest("base64url");
}

export async function loginStaff(request: Request, role: Role) {
  const form = request.headers.get("content-type")?.split(";")[0] === "application/x-www-form-urlencoded";
  if (!form) return authenticateStaff(request, role, form);
  const origin = request.headers.get("origin");
  if (!origin || URL.parse(origin)?.host !== request.headers.get("host")) {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }
  const response = await authenticateStaff(request, role, form);
  const login = role === "admin" ? "/login" : "/cashier/login";
  const target = role === "admin" ? "/admin" : "/cashier";
  const headers = new Headers({
    Location: response.ok ? target : `${login}?error=${response.status}`,
    "Cache-Control": "no-store",
  });
  const cookie = response.headers.get("set-cookie");
  if (cookie) headers.set("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}

async function authenticateStaff(request: Request, role: Role, form: boolean) {
  const limit = await rateLimit(role);
  if (limit) return NextResponse.json({ error: limit.message }, { status: limit.status });

  const secret = getAuthSecret();
  const account = staffCredentials(role);
  if (!secret || !account) {
    return NextResponse.json({ error: "Login is not configured" }, { status: 503 });
  }

  const body = form
    ? await request.formData().then(data => Object.fromEntries(data)).catch(() => null)
    : await request.json().catch(() => null);
  const password = body?.password;
  if (
    body?.username !== account.username || typeof password !== "string" || !password ||
    !(account.hashed ? verifyPassword(account.password, password) : equalStrings(account.password, password))
  ) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  const session = {
    u: account.username, r: role, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC,
    id: crypto.randomUUID(),
  };
  const payload = Buffer.from(JSON.stringify(session)).toString("base64url");
  const response = NextResponse.json({ ok: true });
  response.cookies.set({
    name: cookieName(role),
    value: `${payload}.${sign(secret, role, account.password, payload)}`,
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SEC,
    secure: process.env.NODE_ENV === "production",
  });
  return response;
}

async function staffSession(role: Role) {
  const token = (await cookies()).get(cookieName(role))?.value;
  const secret = getAuthSecret();
  if (!token || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;
  const account = staffCredentials(role);
  if (!account || !equalStrings(signature, sign(secret, role, account.password, payload))) return null;

  try {
    const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (
      session.r !== role || session.u !== account.username ||
      !Number.isSafeInteger(session.exp) || session.exp <= Math.floor(Date.now() / 1000)
    ) return null;
    return { u: account.username, r: role, exp: session.exp as number };
  } catch {
    return null;
  }
}

export function getSession() {
  return staffSession("admin");
}

export function getCashierSession() {
  return staffSession("cashier");
}

export async function requireAdmin() {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

export async function requireCashier() {
  const session = await getCashierSession();
  if (!session) redirect("/cashier/login");
  return session;
}
