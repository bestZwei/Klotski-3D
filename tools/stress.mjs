import { spawnSync } from "node:child_process";

const count = process.argv[2] ?? "1000";
const result = spawnSync(
  "npx",
  ["vitest", "run", "tests/generator.stress.test.ts"],
  {
    stdio: "inherit",
    shell: true,
    env: { ...process.env, STRESS: "1", STRESS_COUNT: count }
  }
);

process.exit(result.status ?? 1);
