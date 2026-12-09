// What a reply, a forward or a follow-up starts from. The composer and the quick reply under a message share these.
import { bareAddress, displayName, escapeHtml, htmlToText, isMessageId, longDate, parseDate, prefixSubject, quote } from "./format";
import type { ReceivedEmail, SentEmail } from "./resend";
import { OWN_DOMAIN } from "./view";

export interface Envelope {
  to: string;
  cc: string;
  subject: string;
  inReplyTo: string;
  references: string;
  context: string;
}

const notOwn = (value: string) => !bareAddress(value).endsWith(OWN_DOMAIN);
const unique = (values: string[]) => [...new Set(values.map(bareAddress))];

const headerValue = (headers: Record<string, string | string[]> | null, name: string) => {
  const value = headers?.[name] ?? headers?.[name.toLowerCase()];
  return Array.isArray(value) ? value.join(" ") : value ?? "";
};

export const originalText = (email: { text: string | null; html: string | null }) =>
  email.text?.trim() || htmlToText(email.html ?? "");

export function replyEnvelope(email: ReceivedEmail, all: boolean): Envelope {
  const to = unique(email.reply_to?.length ? email.reply_to : [email.from]);
  const others = all ? unique([...email.to, ...(email.cc ?? [])].filter(notOwn)).filter((address) => !to.includes(address)) : [];
  const messageId = isMessageId(email.message_id ?? "") ? email.message_id : "";
  const previous = headerValue(email.headers, "references").split(/\s+/).filter(isMessageId);
  return {
    to: to.join(", "),
    cc: others.join(", "),
    subject: prefixSubject("Re", email.subject ?? ""),
    inReplyTo: messageId,
    references: [...previous, messageId].filter(Boolean).slice(-20).join(" "),
    context: `Replying to ${displayName(email.from)}`,
  };
}

export const quotedReply = (email: ReceivedEmail) =>
  `On ${longDate(parseDate(email.created_at))}, ${displayName(email.from)} wrote:\n${quote(originalText(email))}`;

/** The same quote for the HTML part, appended under a reply written in the box beneath a message. */
export const quotedReplyHtml = (email: ReceivedEmail) =>
  `<div><br></div><div>${escapeHtml(`On ${longDate(parseDate(email.created_at))}, ${displayName(email.from)} wrote:`)}</div><blockquote>${originalText(email)
    .split("\n")
    .map((line) => `<div>${line ? escapeHtml(line) : "<br>"}</div>`)
    .join("")}</blockquote>`;

export const forwardedBody = (email: ReceivedEmail) =>
  [
    "---------- Forwarded message ----------",
    `From: ${email.from}`,
    `Date: ${longDate(parseDate(email.created_at))}`,
    `Subject: ${email.subject ?? ""}`,
    `To: ${email.to.join(", ")}`,
    "",
    originalText(email),
  ].join("\n");

export function followupEnvelope(email: SentEmail): Envelope {
  const messageId = isMessageId(email.message_id ?? "") ? email.message_id! : "";
  return {
    to: unique(email.to).join(", "),
    cc: unique(email.cc ?? []).join(", "),
    subject: prefixSubject("Re", email.subject ?? ""),
    inReplyTo: messageId,
    references: messageId,
    context: `Following up on “${email.subject ?? ""}”`,
  };
}
