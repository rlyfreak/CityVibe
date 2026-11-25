import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/* Единый origin в dev: /api уходит на ASP.NET Core (localhost:5100),
   чтобы cookie-сессия работала без CORS-костылей. */
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": { target: "http://localhost:5100", changeOrigin: true } },
  },
});
