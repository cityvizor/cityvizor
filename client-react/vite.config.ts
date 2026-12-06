import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import { fileURLToPath, URL } from "node:url";
export default defineConfig({
  base: "/react/",
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwind(),
  ],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    hmr: { path: "__vite_hmr" },
    proxy: {
      "/api": {
        target: process.env.API_PROXY_TARGET || "http://localhost:4200",
        changeOrigin: true,
      },
    },
  },
});
