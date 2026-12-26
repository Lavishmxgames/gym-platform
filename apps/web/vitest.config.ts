import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["src/**/*.test.ts", "e2e/**/*.test.ts"],
    setupFiles: ["./src/test-setup.ts"],
    // The attempt limits fail closed without a secret (lib/auth-throttle.ts). A made up value for the tests, never a real one
    env: { AUTH_THROTTLE_SECRET: "vitest-only-attempt-limit-secret-0123456789" },
    server: {
      // next-intl imports "next/server" without an extension, which plain Node cannot resolve
      deps: { inline: ["next-intl"] },
    },
  },
});
