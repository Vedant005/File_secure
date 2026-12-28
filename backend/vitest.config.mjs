import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Standard age passphrase mode uses strong scrypt (N=2^18), which takes several seconds in JS
    testTimeout: 30_000,
  },
});
