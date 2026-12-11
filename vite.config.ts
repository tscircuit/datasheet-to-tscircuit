import { fileURLToPath, URL } from "node:url"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const api_target = process.env.API_URL ?? "http://localhost:3000"

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  // Keep the server-only native SVG renderer out of Runframe's browser bundle.
  optimizeDeps: {
    exclude: ["@resvg/resvg-js"],
  },
  build: {
    rollupOptions: {
      external: ["@resvg/resvg-js"],
    },
  },
  server: {
    port: 5173,
    watch: {
      ignored: ["**/.runtime/**"],
    },
    proxy: {
      "/api": api_target,
    },
  },
})
