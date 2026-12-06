import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  envDir: path.resolve(__dirname, "../.."),
  plugins: [react()],
  resolve: {
    alias: {
      "@resqlink/shared": path.resolve(__dirname, "../../packages/shared/src/index.ts"),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": { target: "http://127.0.0.1:4000", changeOrigin: true },
      "/ws": { target: "ws://127.0.0.1:4000", ws: true },
      "/health": { target: "http://127.0.0.1:4000", changeOrigin: true },
      "/ready": { target: "http://127.0.0.1:4000", changeOrigin: true },
    },
  },
});
