// A stateless session: the owner's address and an expiry, signed with HMAC-SHA-256.
// Rotating SESSION_SECRET or changing MAIL_OWNER_EMAIL signs everyone out.
import { MAIL_OWNER_EMAIL, SESSION_SECRET } from "astro:env/server";

const encoder = new TextEncoder();
const MAX_AGE = 60 * 60 * 24 * 30;

export const SESSION_COOKIE = import.meta.env.PROD ? "__Host-mail_session" : "mail_session";

export const cookieOptions = (maxAge: number) => ({
  httpOnly: true,
  secure: import.meta.env.PROD,
  sameSite: "lax" as const,
  path: "/",
  maxAge,
});

export const sessionCookieOptions = cookieOptions(MAX_AGE);

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const fromBase64Url = (value: string) => {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
};

let cachedKey: Promise<CryptoKey> | null = null;
const signingKey = () => {
  if (!SESSION_SECRET || SESSION_SECRET.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters.");
  cachedKey ??= crypto.subtle.importKey("raw", encoder.encode(SESSION_SECRET), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
  return cachedKey;
};

export const ownerEmail = () => MAIL_OWNER_EMAIL?.trim().toLowerCase() || null;

export async function createSession(email: string) {
  const payload = toBase64Url(encoder.encode(JSON.stringify({ sub: email.toLowerCase(), exp: Date.now() + MAX_AGE * 1000 })));
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await signingKey(), encoder.encode(payload)));
  return `${payload}.${toBase64Url(signature)}`;
}

export async function readSession(token: string | undefined): Promise<string | null> {
  const owner = ownerEmail();
  if (!token || !owner || !SESSION_SECRET) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  try {
    const valid = await crypto.subtle.verify("HMAC", await signingKey(), fromBase64Url(signature), encoder.encode(payload));
    if (!valid) return null;
    const { sub, exp } = JSON.parse(new TextDecoder().decode(fromBase64Url(payload))) as { sub?: unknown; exp?: unknown };
    if (typeof sub !== "string" || typeof exp !== "number" || exp < Date.now()) return null;
    return sub === owner ? sub : null;
  } catch {
    return null;
  }
}
