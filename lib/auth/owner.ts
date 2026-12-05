import "server-only";
import { cookies } from "next/headers";
import crypto from "node:crypto";

/**
 * Owner login, replacing Supabase Auth.
 *
 * There is exactly one account — the site owner — so there is no user table.
 * A correct password mints a signed, HMAC-stamped cookie; nothing else is
 * stored anywhere.
 *
 * Required environment variables:
 *   OWNER_PASSWORD   the owner's password, in plain text
 *   AUTH_SECRET      a long random string used to sign the session cookie
 */

const COOKIE_NAME = "rpe_owner";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

function secret(): string {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) {
    throw new Error("AUTH_SECRET is missing or too short (need 32+ characters).");
  }
  return value;
}

export function isAuthConfigured(): boolean {
  return Boolean(process.env.OWNER_PASSWORD && (process.env.AUTH_SECRET?.length ?? 0) >= 32);
}

function sign(payload: string): string {
  return crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
}

/** Constant-time string comparison, to avoid leaking the password by timing. */
function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    // Still do a comparison so the time taken does not reveal the length.
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function checkPassword(candidate: string): boolean {
  const expected = process.env.OWNER_PASSWORD;
  if (!expected) return false;
  return safeEqual(candidate, expected);
}

function makeToken(): string {
  const expires = Date.now() + MAX_AGE_SECONDS * 1000;
  const payload = `owner.${expires}`;
  return `${payload}.${sign(payload)}`;
}

function verifyToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [subject, expiresRaw, signature] = parts;
  if (subject !== "owner") return false;

  const payload = `${subject}.${expiresRaw}`;
  let expected: string;
  try {
    expected = sign(payload);
  } catch {
    return false;
  }
  if (!safeEqual(signature, expected)) return false;

  const expires = Number(expiresRaw);
  return Number.isFinite(expires) && expires > Date.now();
}

export async function createOwnerSession(): Promise<void> {
  const store = await cookies();
  store.set(COOKIE_NAME, makeToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

export async function destroyOwnerSession(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

/** True when the current request carries a valid owner session. */
export async function isOwner(): Promise<boolean> {
  const store = await cookies();
  return verifyToken(store.get(COOKIE_NAME)?.value);
}

/** Throws unless the request is the owner — for use in server actions. */
export async function requireOwner(): Promise<void> {
  if (!(await isOwner())) {
    throw new Error("Not authorised");
  }
}
