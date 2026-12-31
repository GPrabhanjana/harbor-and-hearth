import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // Two separate pages, so an unknown address is a 404 rather than the title screen.
  appType: "mpa",
  plugins: [react(), {
    name: "boot-retry",
    // Before the game's own files, so it is listening when one of them fails.
    transformIndexHtml: html => {
      const script = readFileSync(new URL("./app/boot-retry.js", import.meta.url), "utf8").replace(/^\s*\/\/.*\r?\n/gm, "");
      return html.replace('<meta charset="utf-8" />', meta => `${meta}\n    <script>${script}</script>`);
    },
  }],
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)).replace(/[\\/]$/, "") } },
  build: { rollupOptions: { input: ["index.html", "board-preview/index.html"] } },
});
