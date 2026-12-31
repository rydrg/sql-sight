import { defineConfig } from "vitest/config";

/** Tests that start the built app. Run them with `npm run test:app`, which builds it first. Windows only. */
export default defineConfig({
  test: {
    include: ["tests/app/**/*.test.ts"],
    environment: "node",
    // Long, because a start of the app is slow while the disk is busy. A test that waits for the page fails sooner by itself.
    testTimeout: 120_000,
    hookTimeout: 120_000,
    // Each file starts its own app; more than two at once makes the timing unreliable.
    maxWorkers: 2,
  },
});
