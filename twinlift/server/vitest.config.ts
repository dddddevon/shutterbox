import { defineConfig } from "vitest/config";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    testTimeout: 30000,
    env: {
      NODE_ENV: "test",
      SCRYPT_N: "1024", // fast hashing in tests only
      APP_ORIGIN: "http://localhost:5173",
      DATA_DIR: mkdtempSync(path.join(tmpdir(), "twinlift-test-")),
    },
  },
});
