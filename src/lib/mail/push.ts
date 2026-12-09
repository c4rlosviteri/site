// New-mail notifications without a database.
//
// A device that turns notifications on hands over its Web Push subscription. The subscription is encrypted and
// carried in the address of a Resend webhook made for that device: /mail/hook?s=<sealed subscription>.
// When mail arrives, Resend calls that address; the hook opens the seal and pushes to the device.
// Only this server can make or read a seal, so an address that opens is one this server issued.
import webpush from "web-push";
import { SESSION_SECRET, VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY } from "astro:env/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import { createWebhook, deleteWebhook, getWebhook, listWebhooks, type Webhook } from "./resend";

export interface Subscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface Notice {
  title: string;
  body: string;
  url: string;
  tag: string;
}

export const HOOK_PATH = "/mail/hook";

export const isPushConfigured = () => Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && SESSION_SECRET);
export const pushPublicKey = () => (isPushConfigured() ? VAPID_PUBLIC_KEY ?? null : null);

// The server only ever posts to the browsers' own push services, never to an address a caller invents.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /^web\.push\.apple\.com$/, /\.push\.apple\.com$/];

export function parseSubscription(value: unknown): Subscription | null {
  const candidate = value as Partial<Subscription> | null;
  const endpoint = candidate?.endpoint;
  const p256dh = candidate?.keys?.p256dh;
  const auth = candidate?.keys?.auth;
  if (typeof endpoint !== "string" || typeof p256dh !== "string" || typeof auth !== "string") return null;
  if (endpoint.length > 1000 || !/^[\w-]{20,200}=*$/.test(p256dh) || !/^[\w-]{10,60}=*$/.test(auth)) return null;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || !PUSH_HOSTS.some((host) => host.test(url.hostname))) return null;
  } catch {
    return null;
  }
  return { endpoint, keys: { p256dh, auth } };
}

const encoder = new TextEncoder();
const toBase64Url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");

let cachedKey: Promise<CryptoKey> | null = null;
const sealKey = () => {
  cachedKey ??= crypto.subtle
    .digest("SHA-256", encoder.encode(`mail-push:${SESSION_SECRET}`))
    .then((digest) => crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]));
  return cachedKey;
};

export async function seal(subscription: Subscription) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = encoder.encode(JSON.stringify([subscription.endpoint, subscription.keys.p256dh, subscription.keys.auth]));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await sealKey(), plain));
  const joined = new Uint8Array(iv.length + cipher.length);
  joined.set(iv);
  joined.set(cipher, iv.length);
  return toBase64Url(joined);
}

export async function unseal(token: string | null): Promise<Subscription | null> {
  if (!token || !/^[\w-]{40,2000}$/.test(token) || !SESSION_SECRET) return null;
  try {
    const bytes = new Uint8Array(Buffer.from(token, "base64url"));
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, await sealKey(), bytes.slice(12));
    const [endpoint, p256dh, auth] = JSON.parse(new TextDecoder().decode(plain)) as string[];
    return parseSubscription({ endpoint, keys: { p256dh, auth } });
  } catch {
    return null;
  }
}

/** Only webhooks that point at this site's hook are ever read or removed; anything else on the account is left alone. */
async function ownHooks(origin: string) {
  const all = await listWebhooks();
  const mine: { hook: Webhook; token: string; subscription: Subscription | null }[] = [];
  for (const hook of all.data) {
    let url: URL;
    try {
      url = new URL(hook.endpoint);
    } catch {
      continue;
    }
    if (url.origin !== origin || url.pathname !== HOOK_PATH) continue;
    // A hook someone set up by hand on the same path is not this app's: it must carry a seal and listen for exactly what this app registers.
    const token = url.searchParams.get("s") ?? "";
    if (!/^[\w-]{40,2000}$/.test(token) || hook.events.length !== 1 || hook.events[0] !== "email.received") continue;
    mine.push({ hook, token, subscription: await unseal(token) });
  }
  return mine;
}

/** Turns notifications on for one device, replacing any earlier hook for the same device and clearing unreadable ones. */
export async function subscribe(origin: string, subscription: Subscription) {
  const existing = await ownHooks(origin);
  await Promise.all(
    existing
      .filter((entry) => !entry.subscription || entry.subscription.endpoint === subscription.endpoint)
      .map((entry) => deleteWebhook(entry.hook.id).catch(() => undefined)),
  );
  const token = await seal(subscription);
  await createWebhook(`${origin}${HOOK_PATH}?s=${token}`, ["email.received"]);
}

export async function unsubscribe(origin: string, endpoint: string) {
  const existing = await ownHooks(origin);
  await Promise.all(
    existing.filter((entry) => entry.subscription?.endpoint === endpoint).map((entry) => deleteWebhook(entry.hook.id).catch(() => undefined)),
  );
}

/** Removes the hook that carries this seal, once its device has gone away. */
export async function forget(origin: string, token: string) {
  const existing = await ownHooks(origin);
  await Promise.all(existing.filter((entry) => entry.token === token).map((entry) => deleteWebhook(entry.hook.id).catch(() => undefined)));
}

/**
 * Proves a call to the hook came from Resend: the address must belong to a webhook that still exists,
 * and the body must carry that webhook's signature (Svix scheme: HMAC-SHA256 over "id.timestamp.body") from the last five minutes.
 */
export async function verifyHookCall(origin: string, token: string, headers: Headers, body: string) {
  const id = headers.get("svix-id");
  const timestamp = headers.get("svix-timestamp");
  const signatures = headers.get("svix-signature");
  if (!id || !timestamp || !signatures) return false;
  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds) || Math.abs(Date.now() / 1000 - seconds) > 300) return false;

  const hook = (await ownHooks(origin)).find((entry) => entry.token === token);
  if (!hook) return false;
  const { signing_secret: secret } = await getWebhook(hook.hook.id);
  if (!secret) return false;

  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest();
  return signatures.split(" ").some((entry) => {
    const [version, value] = entry.split(",");
    if (version !== "v1" || !value) return false;
    const given = Buffer.from(value, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/**
 * Sends one notification. "gone" means the push service says the device has unsubscribed;
 * "retry" means the service was busy or unreachable, so the caller should ask to be called again.
 */
export async function push(subscription: Subscription, notice: Notice): Promise<"sent" | "gone" | "retry" | "failed"> {
  if (!isPushConfigured()) return "failed";
  try {
    await webpush.sendNotification(subscription, JSON.stringify(notice), {
      vapidDetails: { subject: "mailto:me@carlosviteri.dev", publicKey: VAPID_PUBLIC_KEY!, privateKey: VAPID_PRIVATE_KEY! },
      TTL: 60 * 60 * 12,
      urgency: "high",
      topic: notice.tag.replace(/[^\w-]/g, "").slice(0, 32) || undefined,
    });
    return "sent";
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return "gone";
    console.error("Push failed", status ?? error);
    // No status means the service was never reached; 429 and 5xx mean it was busy.
    return status === undefined || status === 429 || status >= 500 ? "retry" : "failed";
  }
}
