import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
function run(cmd, name, ok = true) {
  const r = spawnSync(
    process.execPath,
    ["deploy/backup.mjs", cmd, ...(name ? [name] : []), "--test"],
    { encoding: "utf8" },
  );
  assert.equal(r.status, ok ? 0 : 1, cmd + " unexpected result");
  return r.stdout.trim();
}
const snapshot = run("save");
run("verify", snapshot);
run("restore-copy", snapshot);
const path = ".local/verify/backups/";
const damaged = readFileSync(path + snapshot);
damaged[damaged.length - 1] ^= 1;
const name = "xp-" + Date.now() + ".xpb";
writeFileSync(path + name, damaged, { flag: "wx", mode: 0o600 });
try {
  run("verify", name, false);
  run("restore-copy", name, false);
} finally {
  unlinkSync(path + name);
}
run("verify", snapshot);
console.log(
  "PASS encrypted backup, isolated restore, damaged snapshot rejection and intact original",
);
