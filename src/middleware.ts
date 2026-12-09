import { defineMiddleware } from "astro:middleware";
import { readSession, SESSION_COOKIE } from "./lib/mail/session";

const isPrivate = (pathname: string) => /^\/(mail|auth)(\/|$)/.test(pathname);

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname, search } = context.url;
  if (context.isPrerendered || !isPrivate(pathname)) return next();

  context.locals.owner = await readSession(context.cookies.get(SESSION_COOKIE)?.value);

  const isMail = /^\/mail(\/|$)/.test(pathname);
  // Open without a session: the sign-in page, and the hook Resend calls, which proves itself another way.
  const isOpen = pathname === "/mail/login" || pathname === "/mail/hook";
  if (isMail && !isOpen && !context.locals.owner) {
    if (context.request.method !== "GET" || pathname.startsWith("/mail/attachment/")) {
      return new Response("Sign in first.", { status: 401, headers: { "Cache-Control": "no-store" } });
    }
    return context.redirect(`/mail/login?next=${encodeURIComponent(pathname + search)}`, 303);
  }

  // Redirect responses carry immutable headers, so the private headers go on a copy.
  const response = await next();
  const secured = new Response(response.body, response);
  secured.headers.set("Cache-Control", "private, no-store");
  secured.headers.set("X-Robots-Tag", "noindex, nofollow");
  // same-origin, not no-referrer: with no-referrer browsers send "Origin: null" on form posts, which the origin check refuses.
  secured.headers.set("Referrer-Policy", "same-origin");
  secured.headers.set("X-Content-Type-Options", "nosniff");
  secured.headers.set("X-Frame-Options", "DENY");
  secured.headers.set("Content-Security-Policy", "frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://accounts.google.com; object-src 'none'");
  return secured;
});
