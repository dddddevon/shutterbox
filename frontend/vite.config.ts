import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The browser only talks to /api; Vite forwards it to the Express server.
const target = process.env.API_PROXY_TARGET ?? "http://localhost:4000";

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    proxy: { "/api": { target, changeOrigin: false } },
  },
});
