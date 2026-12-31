import assert from "node:assert/strict";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { join } from "node:path";

function run(name, ...args) {
  return execFileSync(name, args, {
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, GOOS: "linux", GOARCH: "amd64", CGO_ENABLED: "0" },
  }).trim();
}
const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const allowed = new Set([
  "MIT",
  "Apache-2.0",
  "0BSD",
  "ISC",
  "BlueOak-1.0.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "CC0-1.0",
]);
for (const [name, version] of Object.entries({
  ...pkg.dependencies,
  ...pkg.devDependencies,
})) {
  assert.equal(lock.packages["node_modules/" + name]?.version, version, name);
}
let buildOnly = 0;
for (const [path, v] of Object.entries(lock.packages)) {
  if (!path) continue;
  if (v.inBundle) {
    assert(
      lock.packages[path.slice(0, path.lastIndexOf("/node_modules/"))]
        ?.integrity,
      path,
    );
  } else {
    assert(
      /^https:\/\/registry\.npmjs\.org\//.test(v.resolved) &&
        /^sha512-[\w+/]{86}==$/.test(v.integrity),
      path,
    );
  }
  if (allowed.has(v.license)) continue;
  const sharp =
    /^node_modules\/@img\/sharp-/.test(path) &&
    /^(Apache-2.0 AND )?LGPL-3.0-or-later( AND MIT)?$/.test(v.license);
  const css =
    /^node_modules\/lightningcss(-|$)/.test(path) && v.license === "MPL-2.0";
  assert(v.dev && (sharp || css), "Review license: " + path);
  buildOnly++;
}
const mod = JSON.parse(run("go", "mod", "edit", "-json"));
assert(!mod.Replace?.length && !mod.Exclude?.length);
const paths = run(
  "go",
  "list",
  "-buildvcs=false",
  "-mod=readonly",
  "-deps",
  "-tags=nomsgpack",
  "-f",
  "{{with .Module}}{{if not .Main}}{{.Path}}|{{.Version}}|{{.Dir}}{{end}}{{end}}",
  "./server",
  "./node",
  "./probe",
);
const licenses = {};
for (const entry of [...new Set(paths.split(/\r?\n/))].sort()) {
  const [module, version, dir] = entry.split("|");
  const name = readdirSync(dir).find((x) => /^LICENSE(\.md|\.txt)?$/i.test(x));
  assert(name, module);
  const bytes = readFileSync(join(dir, name));
  const text = bytes.toString();
  const family = /Permission is hereby granted/i.test(text)
    ? "MIT"
    : /Redistribution and use/i.test(text)
      ? "BSD"
      : /Apache License/i.test(text)
        ? "Apache"
        : "unknown";
  assert.notEqual(family, "unknown", module);
  licenses[module + "@" + version] = {
    family,
    file: name,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}
const baseline = "contracts/go-licenses.json";
if (process.argv.includes("--record") && !process.env.CI) {
  writeFileSync(baseline, JSON.stringify(licenses, null, 2) + "\n");
}
assert.deepEqual(
  licenses,
  JSON.parse(readFileSync(baseline, "utf8")),
  "Review Go module versions and license changes",
);
const files = run("git", "ls-files", "-z").split("\0").filter(Boolean);
for (const f of files) {
  assert(
    !/(^|\/)(\.local|\.env(\..*)?|node_modules|dist)(\/|$)|\.(key|pem|pfx|dump|xpb|log|exe)$/i.test(
      f,
    ),
    f,
  );
  const data = readFileSync(f, "utf8");
  assert(
    !/-----BEGIN [A-Z ]*PRIVATE KEY-----|github_pat_[\w]{32,}|gh[pousr]_\w{32,}|AKIA[A-Z0-9]{16}/.test(
      data,
    ),
    f,
  );
}
console.log(
  "Reviewed",
  Object.keys(lock.packages).length - 1,
  "npm lock entries including",
  buildOnly,
  "build-only exceptions and",
  Object.keys(licenses).length,
  "Linux Go modules",
);
