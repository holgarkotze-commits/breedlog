import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";

// Diagnostics against a custom server or dirty tree are useful, but cannot
// certify the checked-out revision. Never trust an environment SHA by itself.
function localSource() {
  if (process.env.BROWSER_CERT_BASE_URL) return "";
  const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  try {
    const head = git("rev-parse", "--verify", "HEAD");
    if (process.env.GITHUB_SHA && process.env.GITHUB_SHA !== head) return "";
    return git("status", "--porcelain", "--untracked-files=normal") ? "" : head;
  } catch {
    return "";
  }
}

function verify(source) {
  const result = JSON.parse(readFileSync("artifacts/browser-certification/RESULT.json", "utf8"));
  if (!source || result?.sourceSha !== source || result.status !== "passed" || result.passed !== true ||
      typeof result.executedAt !== "string" || !Number.isFinite(Date.parse(result.executedAt))) return false;
  const dir = "tests/browser-cert/specs";
  const specs = readdirSync(dir).filter(name => name.endsWith(".spec.ts"));
  return specs.length > 0 && Array.isArray(result.suites) && result.suites.length === specs.length &&
    specs.every(name => result.suites.includes(dir + "/" + name));
}

const source = localSource();
if (process.argv[2] === "source") {
  process.stdout.write(source);
} else {
  try {
    if (process.argv[2] !== "verify" || !verify(source) || (process.argv.length > 3 && source !== process.argv[3])) {
      process.exitCode = 1;
    }
  } catch {
    process.exitCode = 1;
  }
  if (process.exitCode) {
    console.error("[Gate] Require complete passing browser evidence for this clean commit. Run npm run test:browser-cert locally.");
  } else {
    console.log(source);
  }
}
