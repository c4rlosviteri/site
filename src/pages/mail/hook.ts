import type { APIRoute } from "astro";
import { displayName, parseDate } from "../../lib/mail/format";
import { forget, push, unseal, verifyHookCall } from "../../lib/mail/push";
import { getReceived, isId, ResendError } from "../../lib/mail/resend";
import { categorize, senderOf } from "../../lib/mail/view";

export const prerender = false;

const FRESH = 1000 * 60 * 30;
const done = (status = 200) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Resend calls this when mail arrives. Three things must hold before a device is told anything:
 * the address carries a seal this server made, the body carries the signature of a webhook that still exists,
 * and the message can be read back from Resend by id. A copied address alone can do nothing.
 */
export const POST: APIRoute = async ({ request, url }) => {
  const token = url.searchParams.get("s");
  const subscription = await unseal(token);
  if (!subscription || !token) return done(401);

  const body = await request.text();
  try {
    if (!(await verifyHookCall(url.origin, token, request.headers, body))) return done(401);
  } catch (error) {
    console.error("Mail hook could not verify the call", error);
    return done(503);
  }

  let event: { type?: string; data?: { email_id?: string } } | null = null;
  try {
    event = JSON.parse(body);
  } catch {
    return done();
  }
  const id = event?.data?.email_id;
  if (event?.type !== "email.received" || !isId(id)) return done();

  try {
    const email = await getReceived(id);
    if (Date.now() - parseDate(email.created_at).getTime() > FRESH) return done();
    const category = categorize(email.from, email.subject ?? "");
    const result = await push(subscription, {
      title: displayName(senderOf(email)),
      body: email.subject?.trim() || "(no subject)",
      url: `/mail/inbox/${email.id}${category === "primary" ? "" : `?cat=${category}`}`,
      tag: email.id,
    });
    // A device that uninstalled or revoked permission stops being called.
    if (result === "gone") await forget(url.origin, token).catch(() => undefined);
    // A busy push service is worth another attempt; Resend retries on 5xx.
    if (result === "retry") return done(503);
  } catch (error) {
    // No such message: nothing to announce, and nothing to retry.
    if (error instanceof ResendError && error.status === 404) return done();
    console.error("Mail hook failed", error);
    // 5xx asks Resend to try again later.
    return done(503);
  }
  return done();
};
