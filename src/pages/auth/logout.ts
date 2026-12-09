import type { APIRoute } from "astro";
import { SESSION_COOKIE } from "../../lib/mail/session";

export const prerender = false;

// POST only: Astro's origin check rejects cross-site form posts, so nobody can sign the owner out from elsewhere.
export const POST: APIRoute = ({ cookies, redirect }) => {
  cookies.delete(SESSION_COOKIE, { path: "/" });
  return redirect("/mail/login?signed-out=1", 303);
};
