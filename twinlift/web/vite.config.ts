import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development the API runs on :4000 and Vite proxies /api to it, so the browser
// sees one origin (needed for SameSite cookies and the CSRF origin check).
// In production the API server serves the built files from web/dist itself.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/api": { target: "http://localhost:4000", changeOrigin: false } },
  },
  build: { sourcemap: false, target: "es2022" },
  test: { environment: "node", include: ["src/**/*.test.ts", "../shared/**/*.test.ts"] },
} as any);
