import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const TEST_DB = process.env.TEST_DATABASE_URL ?? "postgres://app:app@127.0.0.1:5432/wishlist_test";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: "tests/global-setup.ts",
    fileParallelism: false,
    env: { DATABASE_URL: TEST_DB, TEST_DATABASE_URL: TEST_DB, SESSION_SECRET: "test-secret-test-secret-test-secret-1234" },
  },
});
