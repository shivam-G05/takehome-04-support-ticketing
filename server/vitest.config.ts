import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    // Each database test file boots its own in-process Postgres and runs the migrations.
    hookTimeout: 60_000,
    testTimeout: 20_000,
  },
});
