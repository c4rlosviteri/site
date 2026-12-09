// Addresses, dates, sizes and the conversion between what is typed and what is sent.

export interface Address {
  name: string | null;
  address: string;
}

export function parseAddress(value: string): Address {
  const match = value.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (match) return { name: match[1].trim() || null, address: match[2].trim() };
  return { name: null, address: value.trim() };
}

export const displayName = (value: string) => {
  const { name, address } = parseAddress(value);
  return name || address;
};

export const bareAddress = (value: string) => parseAddress(value).address.toLowerCase();

const EMAIL = /^[^\s@<>(),;:"[\]]+@[^\s@<>(),;:"[\]]+\.[^\s@<>(),;:"[\]]+$/;
export const isEmail = (value: string) => EMAIL.test(value);

/** Splits a typed recipient field on commas, semicolons and whitespace. */
export const splitAddresses = (value: string) =>
  value
    .split(/[,;\s]+/)
    .map((part) => part.trim())
    .filter(Boolean);

/** Resend writes "2026-04-03 22:13:42.674981+00"; Date wants ISO. */
export function parseDate(value: string): Date {
  const iso = value.trim().replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? new Date(value) : date;
}

const ZONE = "America/Guayaquil";
const dayKey = (date: Date) => date.toLocaleDateString("en-CA", { timeZone: ZONE });

export function shortDate(date: Date, now = new Date()) {
  if (dayKey(date) === dayKey(now)) {
    return date.toLocaleTimeString("en-GB", { timeZone: ZONE, hour: "2-digit", minute: "2-digit" });
  }
  const sameYear = date.toLocaleDateString("en-GB", { timeZone: ZONE, year: "numeric" }) ===
    now.toLocaleDateString("en-GB", { timeZone: ZONE, year: "numeric" });
  return date.toLocaleDateString("en-GB", { timeZone: ZONE, day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

/** The heading a row sits under in the register: Today, Yesterday, then the month. */
export function dayGroup(date: Date, now = new Date()) {
  const key = dayKey(date);
  if (key === dayKey(now)) return "Today";
  if (key === dayKey(new Date(now.getTime() - 24 * 60 * 60 * 1000))) return "Yesterday";
  const sameYear = key.slice(0, 4) === dayKey(now).slice(0, 4);
  return date.toLocaleDateString("en-GB", { timeZone: ZONE, month: "long", ...(sameYear ? {} : { year: "numeric" }) });
}

/** Two letters for the square beside a row: from the name when there is one, else from the address. */
export function initials(value: string) {
  const { name, address } = parseAddress(value);
  const words = (name ?? "").replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[words.length - 1][0]).toUpperCase();
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return address.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 2).toUpperCase() || "?";
}

export const longDate = (date: Date) =>
  `${date.toLocaleString("en-GB", {
    timeZone: ZONE,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })} UTC−5`;

export function formatBytes(bytes: number | undefined) {
  if (bytes === undefined || !Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${Math.floor((bytes / (1024 * 1024)) * 10) / 10} MB`;
}

export const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const linkify = (escaped: string) =>
  escaped.replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/g, (url) => `<a href="${url}">${url}</a>`);

/** Plain text, already escaped, with links and quoted lines marked up. Used for reading text-only mail. */
export function textToReadableHtml(text: string) {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => {
      const html = linkify(escapeHtml(line));
      return /^\s*&gt;/.test(html) ? `<span class="quoted">${html}</span>` : html;
    })
    .join("\n");
}

/** What is typed in the composer becomes a quiet HTML part: paragraphs, line breaks, links and quotes. */
export function composeHtml(text: string) {
  const blocks = text.replace(/\r\n?/g, "\n").trim().split(/\n{2,}/);
  const body = blocks
    .map((block) => {
      const lines = block.split("\n");
      if (lines.every((line) => line.startsWith(">"))) {
        const inner = lines.map((line) => linkify(escapeHtml(line.replace(/^>\s?/, "")))).join("<br>");
        return `<blockquote style="margin:0 0 1em;padding-left:1em;border-left:2px solid #c9c4c2;color:#555">${inner}</blockquote>`;
      }
      return `<p style="margin:0 0 1em">${lines.map((line) => linkify(escapeHtml(line))).join("<br>")}</p>`;
    })
    .join("\n");
  return `<!doctype html><html><body style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1c1b1b">${body}</body></html>`;
}

const QUOTE_STYLE = "margin:0 0 1em;padding-left:1em;border-left:2px solid #c9c4c2;color:#555";
const BODY_STYLE = "margin:0;font-family:-apple-system,BlinkMacSystemFont,'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1c1b1b";

/** Plain text as the editor's starting markup: a block per line, quoted runs inside a blockquote. */
export function textToEditorHtml(text: string) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let quoted: string[] = [];
  const flush = () => {
    if (!quoted.length) return;
    out.push(`<blockquote>${quoted.map((line) => `<div>${line ? linkify(escapeHtml(line)) : "<br>"}</div>`).join("")}</blockquote>`);
    quoted = [];
  };
  for (const line of lines) {
    if (line.startsWith(">")) {
      quoted.push(line.replace(/^>\s?/, ""));
      continue;
    }
    flush();
    out.push(`<div>${line ? linkify(escapeHtml(line)) : "<br>"}</div>`);
  }
  flush();
  return out.join("");
}

const EDITOR_TAG_NAMES = "b|strong|i|em|u|s|strike|ul|ol|li|blockquote|p|div|br|span|h1|h2|h3|pre|code";
// Matches a tag exactly as sanitizeEditorHtml emits it, or else a lone "<".
const SAFE_TAG_OR_BRACKET = new RegExp(`<\\/?(?:${EDITOR_TAG_NAMES}|a)>|<a href="[^"<>]*">|<`, "g");
const EDITOR_TAGS = new Set(["b", "strong", "i", "em", "u", "s", "strike", "a", "ul", "ol", "li", "blockquote", "p", "div", "br", "span", "h1", "h2", "h3", "pre", "code"]);

/**
 * What the rich editor produced, reduced to the tags it can make: every other tag goes (its text stays),
 * every attribute goes except a web or mail address on a link.
 */
export function sanitizeEditorHtml(html: string) {
  let out = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|head|title|iframe|object|embed|svg|math|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, "");
  const pass = (value: string) =>
    value.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, (tag, name: string, attrs: string) => {
      const element = name.toLowerCase();
      if (!EDITOR_TAGS.has(element)) return "";
      if (tag.startsWith("</")) return `</${element}>`;
      if (element === "a") {
        const match = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        const url = (match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim();
        return /^(https?:\/\/|mailto:)/i.test(url) ? `<a href="${url.replace(/"/g, "&quot;").replace(/</g, "&lt;")}">` : "<a>";
      }
      return `<${element}>`;
    });
  // Removing one tag can leave another behind, so the pass repeats until nothing changes.
  let settled = false;
  for (let i = 0; i < 50 && !settled; i += 1) {
    const next = pass(out);
    settled = next === out;
    out = next;
  }
  // Whatever happens above, the result holds only tags in the exact form this function writes:
  // any other "<" becomes text. Markup that never settles is treated as text entirely.
  if (!settled) return escapeHtml(out);
  return out.replace(SAFE_TAG_OR_BRACKET, (match) => (match === "<" ? "&lt;" : match));
}

/** The HTML part that is sent: the sanitized editor markup with the inline styles mail clients need. */
export const wrapEmailHtml = (inner: string) =>
  `<!doctype html><html><body style="${BODY_STYLE}">${inner.replace(/<blockquote>/g, `<blockquote style="${QUOTE_STYLE}">`)}</body></html>`;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " };

/** A rough plain-text reading of an HTML message, for quoting it in a reply. */
export function htmlToText(html: string) {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6]|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#?\w+);/g, (match, name: string) =>
      ENTITIES[name] ?? (name.startsWith("#") ? String.fromCodePoint(Number(name.slice(1)) || 32) : match),
    )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const quote = (text: string) =>
  text
    .split("\n")
    .map((line) => (line.startsWith(">") ? `>${line}` : `> ${line}`))
    .join("\n");

export const prefixSubject = (prefix: "Re" | "Fwd", subject: string) =>
  new RegExp(`^${prefix}:`, "i").test(subject.trim()) ? subject.trim() : `${prefix}: ${subject.trim()}`;

/** Message ids end up in headers, so only the angle-bracketed form with no line breaks is accepted. */
export const isMessageId = (value: string) => /^<[^<>\s]+@[^<>\s]+>$/.test(value);

const REMOTE = /<img\b[^>]*\bsrc\s*=\s*["']?\s*(https?:)?\/\/|url\(\s*["']?\s*(https?:)?\/\//i;
export const hasRemoteContent = (html: string) => REMOTE.test(html);

/**
 * The document an HTML message is read in. It is set in a sandboxed frame with no scripts,
 * and this policy blocks every remote load (tracking pixels included) unless images are allowed.
 */
export function letterDocument(html: string, allowRemoteImages: boolean) {
  const policy = [
    "default-src 'none'",
    `img-src data: cid:${allowRemoteImages ? " https: http:" : ""}`,
    `style-src 'unsafe-inline'${allowRemoteImages ? " https:" : ""}`,
    `font-src data:${allowRemoteImages ? " https:" : ""}`,
    "form-action 'none'",
    "base-uri 'none'",
  ].join("; ");
  const head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer"><base target="_blank"><style>:root{color-scheme:light}html{background:#fff}body{margin:0;padding:20px;color:#1c1b1b;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;overflow-wrap:anywhere}img{max-width:100%;height:auto}pre{white-space:pre-wrap}</style>`;
  let cleaned = html
    .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh[^>]*>/gi, "")
    .replace(/<base\b[^>]*>/gi, "")
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<link\b[^>]*>/gi, "");
  // The browser's preload scanner can fetch images before a meta policy applies, so remote sources are also removed here.
  if (!allowRemoteImages) {
    cleaned = cleaned
      .replace(/\b(src|srcset|background|poster)\s*=\s*(["'])\s*(?:https?:)?\/\/[^"']*\2/gi, "data-blocked-$1")
      .replace(/\b(src|srcset|background|poster)\s*=\s*(?:https?:)?\/\/[^\s>]*/gi, "data-blocked-$1")
      .replace(/url\(\s*(["']?)\s*(?:https?:)?\/\/[^)]*\)/gi, "none");
  }
  return `<!doctype html><html><head>${head}</head><body>${cleaned}</body></html>`;
}
