import "server-only";

import crypto from "node:crypto";

export function getAuthSecret() {
  const secret = process.env.AUTH_SECRET?.trim();
  return secret && Buffer.byteLength(secret) >= 32 ? secret : null;
}

export function equalStrings(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

// Keep the existing customer scrypt format for both database-backed accounts.
export function hashPassword(password: string) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(hash: string, password: string) {
  const [salt, stored] = hash.split(":");
  if (!salt || !stored) return false;
  return equalStrings(stored, crypto.scryptSync(password, salt, 64).toString("hex"));
}
