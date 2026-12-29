import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

// Only npm run design loads this config. The production entry stays untouched.
const offline = fileURLToPath(new URL("./offline.js", import.meta.url));
export default defineConfig({
  base: "/",
  cacheDir: "node_modules/.vite-design",
  server: { host: "127.0.0.1", port: 5196, strictPort: true },
  resolve: { alias: { "firebase/app": offline, "firebase/database": offline } },
  plugins: [react(), {
    name: "firemark-design",
    transformIndexHtml: {
      order: "pre",
      handler: html => html.replace("/src/main.jsx", "/design/start.js")
        .replace("Kill Team Tracker", "TEST · Firemark")
        .replace('<link rel="manifest" href="manifest.json" />', "")
    }
  }]
});
