import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "dist-core/**",
      "node_modules/**",
      // 过渡期上帝文件：待迁移完成后移出忽略清单
      "src/legacy/**",
      "tools/_oneoff-*.mjs"
    ]
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{js,mjs}"],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node }
    }
  },
  {
    files: ["src/**/*.{ts,js}", "tests/**/*.ts"],
    languageOptions: {
      globals: { ...globals.browser, ...globals.worker }
    },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", caughtErrors: "none" }],
      "@typescript-eslint/no-non-null-assertion": "off",
      // UI 降级路径大量使用空 catch（localStorage/Worker 异常静默降级）
      "no-empty": ["error", { allowEmptyCatch: true }]
    }
  },
  {
    files: ["vitest.config.ts", "vite.config.ts", "tools/**/*.mjs"],
    languageOptions: {
      globals: { ...globals.node }
    }
  }
);
