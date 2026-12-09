// Resend keeps no read flag, so this browser remembers it: everything older than the epoch counts as read,
// and newer messages are read once their short id is in the list. Opening or marking updates the cookie.
import type { AstroCookies } from "astro";
import { cookieOptions } from "./session";

const COOKIE = "mail_read";
const MAX_IDS = 200;
const YEAR = 60 * 60 * 24 * 365;

export interface ReadState {
  epoch: number;
  ids: Set<string>;
}

const short = (id: string) => id.replace(/-/g, "").slice(0, 10);

export function getReadState(cookies: AstroCookies): ReadState {
  const raw = cookies.get(COOKIE)?.value ?? "";
  const [epoch, list = ""] = raw.split("|");
  const parsed = Number(epoch);
  return {
    epoch: Number.isFinite(parsed) && parsed > 0 ? parsed : Date.now(),
    ids: new Set(list.split(".").filter((id) => /^[0-9a-f]{10}$/.test(id))),
  };
}

export function saveReadState(cookies: AstroCookies, state: ReadState) {
  const ids = [...state.ids].slice(-MAX_IDS);
  cookies.set(COOKIE, `${state.epoch}|${ids.join(".")}`, cookieOptions(YEAR));
}

/** Starts the epoch for a browser that has never signed in, so the backlog is not all new. */
export function ensureReadState(cookies: AstroCookies) {
  if (!cookies.has(COOKIE)) saveReadState(cookies, { epoch: Date.now(), ids: new Set() });
}

export const isUnread = (state: ReadState, id: string, created: Date) =>
  created.getTime() > state.epoch && !state.ids.has(short(id));

export function markRead(cookies: AstroCookies, state: ReadState, id: string) {
  const key = short(id);
  if (state.ids.has(key)) return;
  state.ids.add(key);
  saveReadState(cookies, state);
}

export function markAllRead(cookies: AstroCookies) {
  saveReadState(cookies, { epoch: Date.now(), ids: new Set() });
}
