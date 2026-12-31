import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import { brevoOtpPlugin } from "./server/brevoOtp.js";

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  return {
    plugins: [
      react(),
      tailwindcss(),
      nodePolyfills({
        include: ["buffer", "process", "crypto", "stream"],
        globals: {
          Buffer: true,
          global: true,
          process: true,
        },
      }),
      brevoOtpPlugin(env),
    ],
  };
});
