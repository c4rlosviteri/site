// The inbox count shown in the rail on pages that do not already load the inbox.
import type { AstroCookies } from "astro";
import { parseDate } from "./format";
import { getReadState, isUnread } from "./read-state";
import { isConfigured, listReceived } from "./resend";

export async function inboxUnread(cookies: AstroCookies): Promise<number> {
  if (!isConfigured()) return 0;
  try {
    const state = getReadState(cookies);
    const page = await listReceived();
    return page.data.filter((email) => isUnread(state, email.id, parseDate(email.created_at))).length;
  } catch {
    return 0;
  }
}
