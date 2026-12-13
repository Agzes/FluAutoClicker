import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import { defineConfig } from "vite";

const require = createRequire(import.meta.url);
const packageJson = require("./package.json");

function resolveBuildSha() {
  const envSha = process.env.GITHUB_SHA?.trim();
  if (envSha) return envSha.slice(0, 7);
  try {
    return execSync("git rev-parse --short=7 HEAD", {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    return "";
  }
}

const buildSha = resolveBuildSha();
const buildTime = new Date().toISOString();
const buildChannel = (process.env.FLU_BUILD_CHANNEL || "").trim().toLowerCase();

const host = process.env.TAURI_DEV_HOST;
const devHost = host || "127.0.0.1";

export default defineConfig({
  root: "src",
  clearScreen: false,
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version),
    __BUILD_SHA__: JSON.stringify(buildSha),
    __BUILD_TIME__: JSON.stringify(buildTime),
    __BUILD_CHANNEL__: JSON.stringify(buildChannel),
  },
  server: {
    port: 1420,
    strictPort: true,
    host: devHost,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: "src/index.html",
        sandbox: "src/sandbox.html",
      },
    },
  },
});
