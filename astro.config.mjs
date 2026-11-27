import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

export default defineConfig({
  output: "static",
  integrations: [sitemap()],
  site: "https://carlosviteri.dev",
  // The whole stylesheet is under 10 kB, so it ships in the document instead of blocking on two requests.
  build: { inlineStylesheets: "always" },
});
