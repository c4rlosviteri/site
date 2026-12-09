// A thin client for the parts of Resend's REST API the mail client uses.
// https://resend.com/docs/api-reference — received mail lives under /emails/receiving, sent mail under /emails.
import { RESEND_API_KEY } from "astro:env/server";

const API = "https://api.resend.com";

export class ResendError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ResendError";
  }
}

export interface Page<T> {
  object: "list";
  has_more: boolean;
  data: T[];
}

export interface AttachmentSummary {
  id: string;
  filename: string | null;
  content_type: string;
  content_disposition?: string | null;
  content_id?: string | null;
  size?: number;
}

export interface AttachmentDownload extends AttachmentSummary {
  download_url: string;
  expires_at: string;
}

export interface ReceivedSummary {
  id: string;
  from: string;
  to: string[];
  cc: string[] | null;
  bcc: string[] | null;
  reply_to: string[] | null;
  subject: string;
  message_id: string;
  created_at: string;
  attachments: AttachmentSummary[];
}

type Verdict = "pass" | "fail" | "gray" | "processing_failed" | "unknown" | null;

export interface ReceivedEmail extends ReceivedSummary {
  html: string | null;
  text: string | null;
  headers: Record<string, string | string[]> | null;
  authentication?: { spf: Verdict; dkim: Verdict; dmarc: Verdict } | null;
}

export interface SentSummary {
  id: string;
  message_id?: string | null;
  from: string;
  to: string[];
  cc: string[] | null;
  bcc: string[] | null;
  reply_to: string[] | null;
  subject: string;
  created_at: string;
  last_event: string | null;
  scheduled_at?: string | null;
}

export interface SentEmail extends SentSummary {
  html: string | null;
  text: string | null;
}

export interface OutgoingAttachment {
  filename: string;
  content?: string;
  path?: string;
  content_type?: string;
}

export interface OutgoingEmail {
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
  attachments?: OutgoingAttachment[];
  tags?: { name: string; value: string }[];
}

export const isConfigured = () => Boolean(RESEND_API_KEY);

/** Resend ids are UUIDs; anything else never reaches the API path. */
export const isId = (value: string | undefined): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!RESEND_API_KEY) throw new ResendError(500, "RESEND_API_KEY is not set.");
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
      "User-Agent": "carlosviteri-mail/1.0",
      ...init.headers,
    },
  });
  if (!response.ok) {
    let message = `Resend answered ${response.status}.`;
    try {
      const body = (await response.json()) as { message?: string };
      if (body.message) message = body.message;
    } catch {
      // The status line is all there is.
    }
    throw new ResendError(response.status, message);
  }
  return (await response.json()) as T;
}

export interface Cursor {
  after?: string;
  before?: string;
}

const query = (limit: number, cursor: Cursor) => {
  const params = new URLSearchParams({ limit: String(limit) });
  if (isId(cursor.after)) params.set("after", cursor.after);
  else if (isId(cursor.before)) params.set("before", cursor.before);
  return params.toString();
};

export const listReceived = (cursor: Cursor = {}, limit = 100) =>
  request<Page<ReceivedSummary>>(`/emails/receiving?${query(limit, cursor)}`);

export const getReceived = (id: string) => request<ReceivedEmail>(`/emails/receiving/${encodeURIComponent(id)}`);

export const listReceivedAttachments = (id: string) =>
  request<Page<AttachmentDownload>>(`/emails/receiving/${encodeURIComponent(id)}/attachments?limit=100`);

export const getReceivedAttachment = (id: string, attachmentId: string) =>
  request<AttachmentDownload>(
    `/emails/receiving/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attachmentId)}`,
  );

export const listSent = (cursor: Cursor = {}, limit = 100) => request<Page<SentSummary>>(`/emails?${query(limit, cursor)}`);

export const getSent = (id: string) => request<SentEmail>(`/emails/${encodeURIComponent(id)}`);

export const sendEmail = (email: OutgoingEmail, idempotencyKey: string) =>
  request<{ id: string }>("/emails", {
    method: "POST",
    body: JSON.stringify(email),
    headers: { "Idempotency-Key": idempotencyKey },
  });

/* Webhooks: one per device that asked for notifications. See lib/mail/push.ts. */
export interface Webhook {
  id: string;
  endpoint: string;
  events: string[];
  status?: string;
}

export const listWebhooks = () => request<Page<Webhook>>("/webhooks?limit=100");

export const createWebhook = (endpoint: string, events: string[]) =>
  request<{ id: string }>("/webhooks", { method: "POST", body: JSON.stringify({ endpoint, events }) });

export const getWebhook = (id: string) => request<Webhook & { signing_secret: string }>(`/webhooks/${encodeURIComponent(id)}`);

export const deleteWebhook = (id: string) => request<{ deleted: boolean }>(`/webhooks/${encodeURIComponent(id)}`, { method: "DELETE" });
