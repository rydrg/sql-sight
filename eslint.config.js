import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["node_modules/", "dist/", "out/", "docs/", "_Do Not Upload/"] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": "error",
    },
  },
  {
    // core/ is pure logic: it may not import a framework or the ui/shell layers.
    files: ["src/core/**/*.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "Buffer", message: "core/ must not use Node globals; use a port." },
        { name: "process", message: "core/ must not use Node globals; use a port." },
        { name: "require", message: "core/ must not use Node globals." },
        { name: "__dirname", message: "core/ must not use Node globals." },
        { name: "setImmediate", message: "core/ must not use Node globals." },
      ],
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["electron", "electron/*"], message: "core/ must not import a shell framework." },
            { group: ["**/ui/**", "**/shell/**"], message: "Dependencies point inward: core/ must not import ui/ or shell/." },
            { group: ["node:*"], message: "core/ must not depend on Node APIs; use a port (interface) instead." },
          ],
        },
      ],
    },
  },
  {
    // ui/ runs in the unprivileged window: no Electron, no shell, no Node.
    files: ["src/ui/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["electron", "electron/*"], message: "ui/ runs in the window and must not import Electron." },
            { group: ["**/shell/**"], message: "ui/ talks to the shell only through the typed client." },
            { group: ["node:*"], message: "ui/ runs in the browser and must not use Node APIs." },
          ],
        },
      ],
    },
  },
  {
    files: ["eslint.config.js", "vitest.config.ts", "tests/app/vitest.config.ts"],
    ...tseslint.configs.disableTypeChecked,
  },
);
