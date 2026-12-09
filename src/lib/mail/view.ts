// Shapes the two folders into one row model and one message model, so the views never branch on the source.
import { bareAddress, displayName, initials, parseAddress, parseDate } from "./format";
import { isUnread, type ReadState } from "./read-state";
import type { ReceivedEmail, ReceivedSummary, SentEmail, SentSummary } from "./resend";

export type Folder = "inbox" | "sent";

export const CATEGORIES = [
  { key: "primary", label: "Primary" },
  { key: "updates", label: "Updates" },
  { key: "promotions", label: "Promotions" },
  { key: "social", label: "Social" },
] as const;

export type Category = (typeof CATEGORIES)[number]["key"];

export const isCategory = (value: string | null | undefined): value is Category =>
  CATEGORIES.some((category) => category.key === value);

const SOCIAL_DOMAIN = /(^|\.)(linkedin|facebook|facebookmail|instagram|twitter|x|tiktok|youtube|discord|slack|reddit|meetup|pinterest|whatsapp|telegram|threads|mastodon|bsky|twitch|snapchat|quora|medium|substack)\.[a-z.]+$/;
const PROMO_SENDER = /^(newsletters?|news|marketing|promos?|promotions?|offers?|deals|sales|digest|campaigns?|hello|hi|hey|team|community|events?|webinars?|learn|blog|store|shop)\b/;
const PROMO_SUBJECT = /(\d+\s?% off|\bsale\b|discount|coupon|\boffer\b|newsletter|webinar|free trial|last chance|limited time|black friday|cyber monday|\bdeals?\b|unsubscribe|oferta|descuento|promoci[oó]n)/i;
const AUTO_SENDER = /^(no-?reply|do-?not-?reply|donotreply|notifications?|notify|alerts?|updates?|security|billing|receipts?|invoices?|accounts?|service|system|mailer-daemon|postmaster|bounces?|orders?|payments?|verify|verification|confirm|auth|login|calendar)\b/;
const PERSONAL_DOMAIN = /^(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|me|proton|protonmail|pm|hey|fastmail)\.[a-z.]+$/;
const AUTO_SUBJECT = /(receipt|invoice|\border\b|payment|verif(y|ication)|confirm(ation)?|password|security alert|sign-?in|your account|statement|subscription|delivery status|undeliverable|factura|recibo|c[oó]digo|\bcode\b)/i;

/**
 * Sorts a received message the way Gmail's tabs do, from what the list endpoint gives: who sent it and its subject.
 * People land in Primary (when unsure, so does everything else); automated senders in Updates; marketing in Promotions; social networks in Social.
 */
export function categorize(from: string, subject: string): Category {
  const address = from.match(/<([^>]+)>/)?.[1] ?? from;
  const [local = "", domain = ""] = address.trim().toLowerCase().split("@");
  if (domain.endsWith(OWN_DOMAIN.slice(1))) return "primary";
  // Someone writing from a personal mailbox is a person, whatever the subject says.
  if (PERSONAL_DOMAIN.test(domain)) return "primary";
  if (SOCIAL_DOMAIN.test(domain)) return "social";
  if (PROMO_SENDER.test(local) || PROMO_SUBJECT.test(subject)) return "promotions";
  if (AUTO_SENDER.test(local) || AUTO_SUBJECT.test(subject)) return "updates";
  return "primary";
}

export interface Row {
  id: string;
  who: string;
  initials: string;
  subject: string;
  date: Date;
  unread: boolean;
  attachments: number;
  note: string | null;
  problem: boolean;
  category: Category;
}

export interface Attachment {
  id: string;
  filename: string;
  size?: number;
  contentType: string;
}

export interface Message {
  folder: Folder;
  id: string;
  subject: string;
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  replyTo: string[];
  date: Date;
  html: string | null;
  text: string | null;
  attachments: Attachment[];
  messageId: string | null;
  authentication: { spf: string | null; dkim: string | null; dmarc: string | null } | null;
  status: string | null;
}

export const OWN_DOMAIN = "@carlosviteri.dev";
const MAIN_ADDRESS = "me@carlosviteri.dev";

const PROBLEM_EVENTS = new Set(["bounced", "complained", "failed", "suppressed"]);

export const eventLabel = (event: string | null | undefined) =>
  event ? event.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : null;

export function receivedRow(email: ReceivedSummary, state: ReadState): Row {
  const date = parseDate(email.created_at);
  const elsewhere = email.to.find((address) => address.toLowerCase().includes(OWN_DOMAIN) && !address.toLowerCase().includes(MAIN_ADDRESS));
  return {
    id: email.id,
    who: displayName(email.from),
    initials: initials(email.from),
    subject: email.subject?.trim() || "(no subject)",
    date,
    unread: isUnread(state, email.id, date),
    attachments: email.attachments?.filter((file) => file.content_disposition !== "inline").length ?? 0,
    note: elsewhere ? `To ${elsewhere}` : null,
    problem: false,
    category: categorize(email.from, email.subject ?? ""),
  };
}

export function sentRow(email: SentSummary): Row {
  const recipients = email.to.map(displayName);
  return {
    id: email.id,
    who: `To ${recipients[0] ?? "nobody"}${recipients.length > 1 ? ` +${recipients.length - 1}` : ""}`,
    initials: initials(email.to[0] ?? "?"),
    subject: email.subject?.trim() || "(no subject)",
    date: parseDate(email.created_at),
    unread: false,
    attachments: 0,
    note: eventLabel(email.last_event),
    problem: PROBLEM_EVENTS.has(email.last_event ?? ""),
    category: "primary",
  };
}

export const isOwnSent = (email: SentSummary) => email.from.toLowerCase().includes(OWN_DOMAIN);

/**
 * Resend reports the sender of received mail as a bare address; the name the sender chose is in the From header.
 * It is used only when it belongs to that same address.
 */
export function senderOf(email: ReceivedEmail): string {
  const header = email.headers?.from ?? email.headers?.From;
  const value = Array.isArray(header) ? header[0] : header;
  if (!value || parseAddress(email.from).name) return email.from;
  const parsed = parseAddress(value);
  return parsed.name && parsed.address.toLowerCase() === bareAddress(email.from) ? `${parsed.name} <${parsed.address}>` : email.from;
}

export function receivedMessage(email: ReceivedEmail): Message {
  return {
    folder: "inbox",
    id: email.id,
    subject: email.subject?.trim() || "(no subject)",
    from: senderOf(email),
    to: email.to ?? [],
    cc: email.cc ?? [],
    bcc: email.bcc ?? [],
    replyTo: email.reply_to ?? [],
    date: parseDate(email.created_at),
    html: email.html,
    text: email.text,
    attachments: (email.attachments ?? [])
      .filter((file) => file.content_disposition !== "inline" || !file.content_id)
      .map((file) => ({ id: file.id, filename: file.filename || "Untitled", size: file.size, contentType: file.content_type })),
    messageId: email.message_id || null,
    authentication: email.authentication ?? null,
    status: null,
  };
}

export function sentMessage(email: SentEmail): Message {
  return {
    folder: "sent",
    id: email.id,
    subject: email.subject?.trim() || "(no subject)",
    from: email.from,
    to: email.to ?? [],
    cc: email.cc ?? [],
    bcc: email.bcc ?? [],
    replyTo: email.reply_to ?? [],
    date: parseDate(email.created_at),
    html: email.html,
    text: email.text,
    attachments: [],
    messageId: email.message_id || null,
    authentication: null,
    status: eventLabel(email.last_event),
  };
}
