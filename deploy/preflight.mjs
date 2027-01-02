import { existsSync, statfsSync, accessSync, constants } from "node:fs";
import { execFileSync } from "node:child_process";
import { createServer } from "node:net";
const fresh = process.argv.includes("--fresh"),
  test = process.argv.includes("--test");
const port = fresh ? 4287 : test ? 4285 : 4280;
const mode = process.argv.includes("--running");
const report = [];
function check(key, ok, value = "") {
  report.push({ key, ok, value });
}
function binary(which, flags) {
  try {
    return execFileSync(which, flags, {
      encoding: "utf8",
      windowsHide: true,
    }).trim();
  } catch {
    return "";
  }
}
check(
  "Node.js",
  Number(process.versions.node.split(".")[0]) >= 24,
  process.versions.node,
);
const go = binary("go", ["version"]);
check("Go", /go1\.(2[6-9]|[3-9]\d)/.test(go), go);
const disk = statfsSync(".");
check(
  "可用空间 / Free MiB",
  disk.bavail * disk.bsize > 512 * 1048576,
  Math.floor((disk.bavail * disk.bsize) / 1048576),
);
try {
  accessSync(existsSync(".local") ? ".local" : ".", constants.W_OK);
  check("数据目录可写 / Writable", true);
} catch {
  check("数据目录 / Writable", false);
}
for (const file of [
  "dist/index.html",
  "dist/site/index.html",
  "server/migrations/006_storefront.sql",
  "server/migrations/007_device_keys.sql",
  "server/migrations/008_operations.sql",
  "server/migrations/009_bytes.sql",
  "server/migrations/010_streams.sql",
  "server/migrations/011_downloads.sql",
  "server/migrations/012_groups.sql",
  "server/migrations/013_levels.sql",
  "server/migrations/014_business.sql",
  "server/migrations/015_import.sql",
  "server/migrations/016_subscription.sql",
  "server/migrations/017_operations.sql",
  "dist/admin/index.html",
  "package-lock.json",
  "go.sum",
  "server/migrations/005_metering.sql",
])
  check(file, existsSync(file));
for (const p of [port, port + 1, port + 51550]) {
  if (!mode) {
    const free = await new Promise((resolve) => {
      const s = createServer();
      s.once("error", () => resolve(false));
      s.listen(p, "127.0.0.1", () => s.close(() => resolve(true)));
    });
    check("可用端口 / Free port", free, p);
  } else if (p <= port + 1) {
    const res = await fetch("http://127.0.0.1:" + p + "/health", {
      signal: AbortSignal.timeout(2500),
      redirect: "error",
    }).catch(() => null);
    check("健康状态 / Health", !!res?.ok, p);
  }
}
console.log(
  JSON.stringify(
    {
      local: true,
      platform: process.platform,
      architecture: process.arch,
      checks: report,
    },
    null,
    2,
  ),
);
if (report.some((x) => !x.ok)) process.exitCode = 1;
