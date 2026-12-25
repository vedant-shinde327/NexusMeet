// frontend/vite.config.js
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    include: [
      "@monaco-editor/react",
      "yjs",
      "y-monaco",
      "y-protocols/awareness",
    ],
  },
  resolve: {
    alias: {
      "monaco-editor/esm/vs/editor/editor.api.js": fileURLToPath(
        new URL(
          "./node_modules/monaco-editor/esm/vs/editor/editor.api.js",
          import.meta.url,
        ),
      ),
    },
  },
});
