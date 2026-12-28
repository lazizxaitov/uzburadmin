import "server-only";

import crypto from "node:crypto";
import { equalStrings, getAuthSecret } from "./credentials";
import { getDb, nowIso } from "./db";
import { sendEskizSms } from "./eskiz";

const OTP_TTL_SECONDS = 300;
type OtpPurpose = "register" | "login";
type Challenge = { purpose: OtpPurpose; phone: string; requestToken: string };

function codeDigest(secret: string, challenge: Challenge, code: string) {
  const { purpose, phone, requestToken } = challenge;
  return crypto.createHmac("sha256", secret)
    .update(JSON.stringify(["otp", purpose, phone, requestToken, code]))
    .digest("hex");
}

export async function createOtpRequest(input: {
  purpose: OtpPurpose;
  phone: string;
  payload: Record<string, unknown>;
}) {
  const secret = getAuthSecret();
  if (!secret) throw new Error("OTP is not configured");
  const { purpose, phone, payload } = input;
  const db = getDb();
  const requestToken = crypto.randomBytes(24).toString("hex");
  const code = String(crypto.randomInt(100000, 1000000));
  const digest = codeDigest(secret, { purpose, phone, requestToken }, code);
  const createdAt = nowIso();
  const expiresAt = new Date(Date.now() + OTP_TTL_SECONDS * 1000).toISOString();

  db.transaction(() => {
    db.prepare(
      `UPDATE customer_otp_requests
       SET is_used = 1, code = '', payload_json = '{}', updated_at = ?
       WHERE phone = ? AND purpose = ? AND is_used = 0`
    ).run(createdAt, phone, purpose);
    db.prepare(
      `INSERT INTO customer_otp_requests (
        request_token, purpose, phone, code, payload_json, expires_at,
        attempts, is_used, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`
    ).run(requestToken, purpose, phone, digest, JSON.stringify(payload), expiresAt, createdAt, createdAt);
  }).immediate();

  try {
    const result = await sendEskizSms({
      phone,
      message: `Код подтверждения для регистрации на мобильном приложении Uzbur : ${code}`,
    });
    if (!result.ok) throw new Error("SMS delivery failed");
  } catch (error) {
    db.prepare("DELETE FROM customer_otp_requests WHERE request_token = ?").run(requestToken);
    throw error;
  }
  return { requestToken, expiresInSeconds: OTP_TTL_SECONDS };
}

// Called inside the registration write transaction so consumption and account creation commit together.
export function verifyOtpRequest(input: Challenge & { otp: string }) {
  const secret = getAuthSecret();
  if (!secret) return { ok: false as const, status: 503, error: "OTP is not configured" };
  const db = getDb();
  const row = db.prepare(
    `SELECT id, phone, code, payload_json, expires_at, attempts
     FROM customer_otp_requests
     WHERE request_token = ? AND purpose = ? AND phone = ? AND is_used = 0`
  ).get(input.requestToken, input.purpose, input.phone) as {
    id: number;
    phone: string;
    code: string;
    payload_json: string;
    expires_at: string;
    attempts: number;
  } | undefined;

  if (!row || !(Date.parse(row.expires_at) > Date.now())) {
    return { ok: false as const, status: 400, error: "Код недействителен или истек" };
  }
  if (row.attempts >= 5) {
    return { ok: false as const, status: 429, error: "Слишком много попыток" };
  }
  if (!equalStrings(row.code, codeDigest(secret, input, input.otp))) {
    db.prepare(
      "UPDATE customer_otp_requests SET attempts = attempts + 1, updated_at = ? WHERE id = ?"
    ).run(nowIso(), row.id);
    return { ok: false as const, status: 401, error: "Неверный код" };
  }

  db.prepare(
    `UPDATE customer_otp_requests SET is_used = 1, code = '', payload_json = '{}', updated_at = ?
     WHERE id = ?`
  ).run(nowIso(), row.id);

  const payload = JSON.parse(row.payload_json) as Record<string, unknown>;
  return { ok: true as const, phone: row.phone, payload };
}
