import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // Two separate pages, so an unknown address is a 404 rather than the title screen.
  appType: "mpa",
  plugins: [react()],
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)).replace(/[\\/]$/, "") } },
  build: { rollupOptions: { input: ["index.html", "board-preview/index.html"] } },
});
