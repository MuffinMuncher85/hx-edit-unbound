import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/unit/**/*.test.ts"],
    environment: "node",
    coverage: {
      provider: "v8",
      include: [
        "src/domain/workbench/**/*.ts",
        "src/renderer/workbench/services/**/*.ts",
        "src/renderer/workbench/store/**/*.ts",
        "src/renderer/focus/store/**/*.ts",
      ],
      reporter: ["text", "json-summary", "html"],
      reportsDirectory: "coverage",
      reportOnFailure: true,
    },
  },
});
