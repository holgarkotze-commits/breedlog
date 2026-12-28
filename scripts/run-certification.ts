import { mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

mkdirSync("artifacts", { recursive: true });
const resultPath = "artifacts/release-certification.json";
const record = (passed: boolean) => writeFileSync(resultPath, JSON.stringify({
  passed, sourceSha: process.env.GITHUB_SHA || null, checkedAt: new Date().toISOString(),
}));
record(false);
for (const args of [
  ["npm", ["run", "test:cert:unit"]],
  // Exercise the read-only probe against disposable local fixtures during certification.
  [process.execPath, ["--test", "scripts/hosted-readonly-smoke.test.mjs"]],
  [process.execPath, ["--import", "tsx", "scripts/certify-onboarding-sql.ts"]],
] as const) {
  // On Windows npm is a .cmd wrapper. Run its Node entry point without a shell.
  const npmCli = args[0] === "npm" && process.env.npm_execpath;
  const result = spawnSync(npmCli ? process.execPath : args[0], npmCli ? [npmCli, ...args[1]] : [...args[1]], {
    stdio: "inherit", timeout: 240_000,
  });
  if (result.status !== 0) process.exit(result.status || 1);
}
record(true);
