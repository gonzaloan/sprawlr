import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Tauri expects a fixed port; the same build also runs as a plain web demo.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  // The example design is read from examples/demo-design, outside the app.
  server: { port: 5173, strictPort: true, fs: { allow: [".", "../examples/demo-design"] } },
  // styles.test.ts reads the stylesheet for its contrasts; without this Vitest hands tests an empty one.
  test: { css: true },
  envPrefix: ["VITE_", "TAURI_"],
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 2000,
    // ELK in a chunk of its own: it changes less often than the app, and Vite's import scan never
    // reads it (minified, ELK can name a variable `of`, which that scan takes for a keyword).
    rollupOptions: { output: { manualChunks: { elk: ["elkjs/lib/elk.bundled.js"] } } },
  },
});
