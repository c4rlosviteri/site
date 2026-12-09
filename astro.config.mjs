import { defineConfig, envField } from "astro/config";
import sitemap from "@astrojs/sitemap";
import vercel from "@astrojs/vercel";

export default defineConfig({
  // Every page is prerendered except the private mail client, which opts out route by route.
  output: "static",
  adapter: vercel(),
  integrations: [sitemap({ filter: (page) => !/\/(mail|auth)(\/|$)/.test(new URL(page).pathname) })],
  site: "https://carlosviteri.dev",
  // The whole stylesheet is under 10 kB, so it ships in the document instead of blocking on two requests.
  build: { inlineStylesheets: "always" },
  env: {
    // Optional so the public site builds without them; the mail routes report what is missing.
    schema: {
      RESEND_API_KEY: envField.string({ context: "server", access: "secret", optional: true }),
      GOOGLE_CLIENT_ID: envField.string({ context: "server", access: "secret", optional: true }),
      GOOGLE_CLIENT_SECRET: envField.string({ context: "server", access: "secret", optional: true }),
      SESSION_SECRET: envField.string({ context: "server", access: "secret", optional: true }),
      MAIL_OWNER_EMAIL: envField.string({ context: "server", access: "secret", optional: true }),
      // Web Push keys for new-mail notifications.
      VAPID_PUBLIC_KEY: envField.string({ context: "server", access: "secret", optional: true }),
      VAPID_PRIVATE_KEY: envField.string({ context: "server", access: "secret", optional: true }),
      MAIL_FROM: envField.string({ context: "server", access: "secret", default: "Carlos Viteri <me@carlosviteri.dev>" }),
    },
  },
});
