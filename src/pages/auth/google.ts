import type { APIRoute } from "astro";
import { generateCodeVerifier, generateState } from "arctic";
import { google, isGoogleConfigured, safeNext } from "../../lib/mail/google";
import { cookieOptions } from "../../lib/mail/session";

export const prerender = false;

const TEN_MINUTES = 60 * 10;

export const GET: APIRoute = ({ url, cookies, redirect }) => {
  if (!isGoogleConfigured()) return redirect("/mail/login?error=config", 303);

  const state = generateState();
  const verifier = generateCodeVerifier();
  const authorization = google(url.origin).createAuthorizationURL(state, verifier, ["openid", "email"]);
  authorization.searchParams.set("prompt", "select_account");

  cookies.set("mail_oauth_state", state, cookieOptions(TEN_MINUTES));
  cookies.set("mail_oauth_verifier", verifier, cookieOptions(TEN_MINUTES));
  cookies.set("mail_oauth_next", safeNext(url.searchParams.get("next")), cookieOptions(TEN_MINUTES));
  return redirect(authorization.toString(), 302);
};
