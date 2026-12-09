import type { APIRoute } from "astro";
import { google, safeNext, verifiedEmail } from "../../../lib/mail/google";
import { ensureReadState } from "../../../lib/mail/read-state";
import { createSession, ownerEmail, SESSION_COOKIE, sessionCookieOptions } from "../../../lib/mail/session";

export const prerender = false;

export const GET: APIRoute = async ({ url, cookies, redirect }) => {
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  const expected = cookies.get("mail_oauth_state")?.value;
  const verifier = cookies.get("mail_oauth_verifier")?.value;
  const next = safeNext(cookies.get("mail_oauth_next")?.value);
  for (const name of ["mail_oauth_state", "mail_oauth_verifier", "mail_oauth_next"]) cookies.delete(name, { path: "/" });

  if (url.searchParams.has("error")) return redirect("/mail/login?error=cancelled", 303);
  if (!state || !code || !expected || !verifier || state !== expected) return redirect("/mail/login?error=expired", 303);

  let email: string | null = null;
  try {
    const tokens = await google(url.origin).validateAuthorizationCode(code, verifier);
    email = verifiedEmail(tokens.idToken());
  } catch (error) {
    console.error("Google sign-in failed", error);
    return redirect("/mail/login?error=google", 303);
  }

  // One answer for every refusal, so the page never confirms which address is the owner's.
  if (!email || email !== ownerEmail()) return redirect("/mail/login?error=denied", 303);

  cookies.set(SESSION_COOKIE, await createSession(email), sessionCookieOptions);
  ensureReadState(cookies);
  return redirect(next, 303);
};
