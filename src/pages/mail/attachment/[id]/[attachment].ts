import type { APIRoute } from "astro";
import { getReceivedAttachment, isId } from "../../../../lib/mail/resend";

export const prerender = false;

// The download URL Resend signs is short-lived, so it is fetched at click time and never rendered into a page.
export const GET: APIRoute = async ({ params }) => {
  if (!isId(params.id) || !isId(params.attachment)) return new Response("Not found", { status: 404 });
  try {
    const file = await getReceivedAttachment(params.id, params.attachment);
    return new Response(null, { status: 302, headers: { Location: file.download_url } });
  } catch {
    return new Response("That attachment could not be fetched.", { status: 502 });
  }
};
