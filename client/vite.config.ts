import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Same trick as vercel.json in production: the browser only talks to one origin,
    // so the session cookie is first-party and needs no CORS.
    proxy: { "/api": "http://localhost:4000" },
  },
});
