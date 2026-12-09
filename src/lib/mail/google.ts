// Google sign-in with PKCE. Only the address in MAIL_OWNER_EMAIL is ever let in.
import { decodeIdToken, Google } from "arctic";
import { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } from "astro:env/server";

export const isGoogleConfigured = () => Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET);

export const google = (origin: string) =>
  new Google(GOOGLE_CLIENT_ID ?? "", GOOGLE_CLIENT_SECRET ?? "", `${origin}/auth/google/callback`);

interface GoogleClaims {
  iss?: string;
  aud?: string;
  email?: string;
  email_verified?: boolean;
}

/** The id token comes straight from Google's token endpoint over TLS, so its claims are checked rather than its signature. */
export function verifiedEmail(idToken: string): string | null {
  const claims = decodeIdToken(idToken) as GoogleClaims;
  const issuerOk = claims.iss === "https://accounts.google.com" || claims.iss === "accounts.google.com";
  if (!issuerOk || claims.aud !== GOOGLE_CLIENT_ID || claims.email_verified !== true || !claims.email) return null;
  return claims.email.toLowerCase();
}

/** Only same-site paths inside the mail client are valid places to return to. */
export const safeNext = (value: string | null | undefined) =>
  value && /^\/mail(\/|\?|$)/.test(value) && !value.includes("//") && !value.includes("\\") ? value : "/mail/inbox";
