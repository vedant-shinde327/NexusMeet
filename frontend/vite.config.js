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
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules")) {
            if (id.includes("livekit-client")) return "vendor-livekit";
            if (id.includes("socket.io-client")) return "vendor-socketio";
            if (id.includes("@mui")) return "vendor-mui";
            if (
              id.includes("@monaco-editor") ||
              id.includes("monaco-editor") ||
              id.includes("yjs") ||
              id.includes("y-monaco") ||
              id.includes("y-protocols")
            ) {
              return "vendor-code-arena";
            }
            if (id.includes("react")) return "vendor-react";
          }
        },
      },
    },
  },
});
