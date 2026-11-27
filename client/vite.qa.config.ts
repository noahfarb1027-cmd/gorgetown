// Frozen QA build: the game plus dev preview pages, served separately so live edits don't disturb bots.
import { defineConfig } from "vite";
import { resolve } from "node:path";
export default defineConfig({
  build: {
    outDir: "dist-qa", emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 4000,
    rollupOptions: { input: { main: resolve(__dirname, "index.html"), world: resolve(__dirname, "dev/world.html"), arch: resolve(__dirname, "dev/arch.html"), activity: resolve(__dirname, "dev/activity.html"), interior: resolve(__dirname, "dev/interior.html") } },
  },
  preview: { port: 4174, strictPort: true },
});
