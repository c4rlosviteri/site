import type { APIRoute } from "astro";
import { isPushConfigured, parseSubscription, subscribe, unsubscribe } from "../../lib/mail/push";
import { isConfigured, ResendError } from "../../lib/mail/resend";

export const prerender = false;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// The middleware has already required a session. JSON posts are outside Astro's form origin check, so it is repeated here.
const sameOrigin = (request: Request, url: URL) => request.headers.get("origin") === url.origin;

/** A device turns notifications on: its subscription becomes a Resend webhook addressed to this site. */
export const POST: APIRoute = async ({ request, url }) => {
  if (!sameOrigin(request, url)) return json({ error: "Wrong origin." }, 403);
  if (!isPushConfigured() || !isConfigured()) return json({ error: "Notifications are not configured for this deployment." }, 503);
  // Resend has to reach the hook, which it cannot on a development machine.
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
    return json({ error: "Notifications need the deployed site: Resend cannot call a local address." }, 409);
  }
  const subscription = parseSubscription(await request.json().catch(() => null));
  if (!subscription) return json({ error: "That is not a push subscription this server accepts." }, 400);
  try {
    await subscribe(url.origin, subscription);
    return json({ ok: true });
  } catch (error) {
    return json({ error: error instanceof ResendError ? error.message : "Resend could not be reached." }, 502);
  }
};

export const DELETE: APIRoute = async ({ request, url }) => {
  if (!sameOrigin(request, url)) return json({ error: "Wrong origin." }, 403);
  const body = (await request.json().catch(() => null)) as { endpoint?: unknown } | null;
  if (typeof body?.endpoint !== "string") return json({ error: "Missing endpoint." }, 400);
  try {
    await unsubscribe(url.origin, body.endpoint);
    return json({ ok: true });
  } catch (error) {
    return json({ error: error instanceof ResendError ? error.message : "Resend could not be reached." }, 502);
  }
};
