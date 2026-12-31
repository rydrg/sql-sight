import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // These start the built app: see tests/app/vitest.config.ts.
    exclude: [...configDefaults.exclude, "tests/app/**"],
    environment: "node",
    // The first test of a file can wait for more than 5 seconds when the computer is busy with other work.
    testTimeout: 20_000,
  },
});
