import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { robots, sitemap, withSite } from "./site.config.ts";

export default defineConfig({
  // Two separate pages, so an unknown address is a 404 rather than the title screen.
  appType: "mpa",
  plugins: [react(), {
    name: "boot-retry",
    // Before the game's own files, so it is listening when one of them fails.
    transformIndexHtml: html => {
      if (!html.includes('class="boot"')) return html; // The guide is plain text and needs no script.
      const script = readFileSync(new URL("./app/boot-retry.js", import.meta.url), "utf8").replace(/^\s*\/\/.*\r?\n/gm, "");
      return html.replace('<meta charset="utf-8" />', meta => `${meta}\n    <script>${script}</script>`);
    },
  }, {
    name: "search-files",
    transformIndexHtml: { order: "pre", handler: withSite },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "robots.txt", source: robots() });
      this.emitFile({ type: "asset", fileName: "sitemap.xml", source: sitemap() });
    },
  }],
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)).replace(/[\\/]$/, "") } },
  build: { rollupOptions: { input: ["index.html", "board-preview/index.html", "how-to-play/index.html"] } },
});
