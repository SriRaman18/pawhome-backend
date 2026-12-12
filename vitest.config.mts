import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/tests/**/*.test.ts"],
    setupFiles: ["src/tests/setupEnv.ts"],
    // The first run downloads a MongoDB binary for the in-memory test database.
    hookTimeout: 180_000,
    testTimeout: 30_000,
    // Test files share one in-memory database setup pattern; run them one at a time
    // so they never interfere with each other.
    fileParallelism: false,
  },
});
