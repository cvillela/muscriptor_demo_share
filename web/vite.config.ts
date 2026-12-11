import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { dataServer } from "./dev/data-server.ts";

export default defineConfig({
  plugins: [react(), dataServer()],
  resolve: { alias: { "@": "/src" } },
  server: { host: "127.0.0.1", port: 5188, strictPort: false },  // next free port if 5188 is taken
  build: { target: "es2022", sourcemap: true },
});
