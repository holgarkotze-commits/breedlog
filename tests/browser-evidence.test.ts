import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Exercise the real two shell entry points. Stub only their heavyweight child
// commands so these regression tests never launch a second certification suite.
test("browser evidence follows the tested source through upgrade and rollback", {
  skip: process.platform === "win32" && "POSIX release scripts run on Linux CI",
}, async t => {
  const cwd = mkdtempSync(join(tmpdir(), "breedlog-evidence-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const file = (name: string) => join(cwd, name);
  const env = { ...process.env, PATH: file("bin") + ":" + process.env.PATH, GITHUB_SHA: "", BROWSER_CERT_BASE_URL: "" };
  const git = (...args: string[]) => execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
  const run = (script: string, extra = {}) => {
    const result = spawnSync("bash", ["scripts/" + script + ".sh"], { cwd, env: { ...env, ...extra }, encoding: "utf8" });
    assert.ifError(result.error);
    return result.status;
  };
  const gate = (extra = {}) => run("release-gate", extra);
  const certify = (extra = {}) => run("run-browser-cert", extra);
  const result = file("artifacts/browser-certification/RESULT.json");
  const receipt = () => JSON.parse(readFileSync(result, "utf8"));
  const specs = "tests/browser-cert/specs";
  for (const dir of ["scripts", "bin", specs]) mkdirSync(file(dir), { recursive: true });
  for (const script of ["run-browser-cert.sh", "browser-evidence.mjs", "release-gate.sh"]) {
    copyFileSync("scripts/" + script, file("scripts/" + script));
  }
  for (const name of readdirSync(specs)) writeFileSync(file(specs + "/" + name), "");
  writeFileSync(file(".gitignore"), "/artifacts/\n");
  writeFileSync(file("bin/npm"), '#!/bin/sh\nif [ "$MODIFY_GATE" = yes ]; then echo edit > source; fi\nexit 0\n', { mode: 0o755 });
  writeFileSync(file("bin/npx"), `#!/bin/sh
test "$CI" = true || exit 1
grep -q '"passed":false' artifacts/browser-certification/RESULT.json || exit 1
if [ "$MODIFY_BROWSER" = yes ]; then echo edit > source; fi
if [ "$FAIL_BROWSER" = yes ]; then exit 1; fi
`, { mode: 0o755 });
  const commit = (version: string) => {
    writeFileSync(file("source"), version);
    git("add", ".");
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", version);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q");
  const old = commit("v1");
  assert.equal(gate(), 1, "missing evidence");
  assert.equal(certify(), 0);
  const original = receipt();
  assert.equal(original.sourceSha, old);
  assert.equal(gate(), 0);
  const next = commit("v2");
  assert.equal(gate(), 1, "v1 evidence on v2");
  assert.equal(gate({ GITHUB_SHA: old }), 1, "environment cannot substitute for HEAD");
  assert.equal(certify(), 0);
  assert.equal(receipt().sourceSha, next);
  assert.equal(gate(), 0);
  git("checkout", "-q", "--detach", old);
  assert.equal(gate(), 1, "v2 evidence after rollback");
  for (const bad of [
    "{", '{"status":"failed","nested":{"passed": true}}',
    JSON.stringify({ ...original, sourceSha: undefined }),
    JSON.stringify({ ...original, passed: "true" }),
    JSON.stringify({ ...original, status: "failed" }),
    JSON.stringify({ ...original, suites: original.suites.slice(1) }),
  ]) {
    writeFileSync(result, bad);
    assert.equal(gate(), 1, bad);
  }
  writeFileSync(result, JSON.stringify(original));
  assert.equal(gate(), 0, "original receipt on exact rollback");
  assert.equal(certify({ FAIL_BROWSER: "yes" }), 1);
  assert.equal(gate(), 1, "failed run invalidates prior pass");
  assert.equal(certify({ BROWSER_CERT_BASE_URL: "http://localhost:9999" }), 0);
  assert.equal(gate(), 1, "external server is diagnostic only");
  assert.equal(certify({ MODIFY_BROWSER: "yes" }), 0);
  assert.equal(receipt().sourceSha, "");
  writeFileSync(file("source"), "v1");
  assert.equal(certify(), 0);
  assert.equal(gate({ MODIFY_GATE: "yes" }), 1, "dirty during release checks");
});
