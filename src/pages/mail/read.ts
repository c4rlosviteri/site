import type { APIRoute } from "astro";
import { safeNext } from "../../lib/mail/google";
import { markAllRead } from "../../lib/mail/read-state";

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const form = await request.formData();
  markAllRead(cookies);
  return redirect(safeNext(String(form.get("next") ?? "")), 303);
};
