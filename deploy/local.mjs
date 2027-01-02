import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { freshName } from "./instance.mjs";
import { resolve } from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { prepareGrant } from "./grant.mjs";
import EmbeddedPostgres from "embedded-postgres";

const test = process.argv.includes("--test"),
  fresh = process.argv.includes("--fresh");
const dir = resolve(
  fresh ? ".local/" + freshName() : test ? ".local/verify" : ".local/work",
);
mkdirSync(dir, { recursive: true, mode: 0o700 });
function key(name) {
  const file = resolve(dir, name + ".txt");
  if (!existsSync(file))
    writeFileSync(file, randomBytes(32).toString("hex"), {
      flag: "wx",
      mode: 0o600,
    });
  return readFileSync(file, "utf8").trim();
}
const port = fresh ? 4287 : test ? 4285 : 4280,
  pgport = fresh ? 55837 : test ? 55835 : 55830;
const origin = "http://127.0.0.1:" + port;
const exe = (n) =>
  resolve(dir, n + (process.platform === "win32" ? ".exe" : ""));
if (existsSync(resolve(dir, "db/postmaster.pid"))) {
  const pid = Number(
    readFileSync(resolve(dir, "db/postmaster.pid"), "utf8").split("\n")[0],
  );
  if (pid > 0) {
    let live = true;
    try {
      process.kill(pid, 0);
    } catch (e) {
      if (e.code === "ESRCH") live = false;
    }
    if (live) throw Error("Local database in use / 数据库正在运行");
  }
}
for (const name of ["server", "node", "probe"])
  execFileSync(
    "go",
    ["build", "-tags=nomsgpack", "-o", exe(name), "./" + name],
    { stdio: "inherit" },
  );
const password = key("pg"),
  databaseDir = resolve(dir, "db");
const pg = new EmbeddedPostgres({
  databaseDir,
  user: "xpanel",
  password,
  port: pgport,
  authMethod: "scram-sha-256",
  persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  postgresFlags: ["-h", "127.0.0.1", "-c", "timezone=UTC"],
  onLog: () => {},
  onError: () => console.error("Database error / 数据库异常"),
});
if (!existsSync(resolve(databaseDir, "PG_VERSION"))) await pg.initialise();
await pg.start();
const children = [];
let closing = false;
async function close(status) {
  if (closing) return;
  closing = true;
  for (const child of children.reverse()) child.kill();
  await sleep(350);
  if (process.platform === "win32") {
    execFileSync(
      resolve(
        "node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe",
      ),
      ["-D", databaseDir, "stop", "-m", "fast", "-w"],
      { windowsHide: true },
    );
  } else await pg.stop();
  process.exit(status);
}
process.on("SIGINT", () => close(0));
process.on("SIGTERM", () => close(0));
function run(name, env) {
  const c = spawn(exe(name), [], {
    windowsHide: true,
    stdio: "inherit",
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      XP_LOCAL: "1",
      XP_ORIGIN: origin,
      ...env,
    },
  });
  c.on("exit", () => {
    if (!closing) {
      console.error(name + " stopped");
      void close(1);
    }
  });
  children.push(c);
}
const node = key("agent"),
  probe = key("probe"),
  XP_PORT = String(port + 1);
run("server", {
  ...prepareGrant(dir),
  XP_DB:
    "postgres://xpanel:" +
    password +
    "@127.0.0.1:" +
    pgport +
    "/postgres?sslmode=disable&timezone=UTC",
  XP_SETUP: key("setup"),
  XP_NODE: node,
  XP_PROBE: probe,
  XP_INBOX: resolve(dir, "inbox.txt"),
  XP_JOBS: dir,
});
for (let i = 0; i < 80; i++) {
  if (
    await fetch(origin + "/health")
      .then((r) => r.ok)
      .catch(() => false)
  )
    break;
  if (i === 79) await close(1);
  await sleep(250);
}
run("node", {
  ...(test && process.env.XP_XRAY
    ? { XP_XRAY: process.env.XP_XRAY, XP_BOX: process.env.XP_BOX }
    : {}),
  XP_NODE: node,
  XP_PORT,
  XP_DATA: resolve(dir, "node-state"),
});
// Give the listener time to bind without blocking maintenance recovery.
for (let i = 0; i < 20; i++) {
  if (
    await fetch("http://127.0.0.1:" + XP_PORT + "/health", {
      signal: AbortSignal.timeout(1000),
    })
      .then(async (r) => {
        await r.body?.cancel();
        return r.ok;
      })
      .catch(() => false)
  )
    break;
  await sleep(250);
}
run("probe", { XP_PROBE: probe, XP_PORT });
const runId = randomBytes(16).toString("hex");
writeFileSync(resolve(dir, "runner"), runId);
const signal = (name) => {
  try {
    return readFileSync(resolve(dir, name), "utf8").trim();
  } catch {
    return "";
  }
};
let running = false,
  last = "";
let due = Date.now() + 86400000;
setInterval(() => {
  if (closing || running) return;
  if (signal("stop") === runId) {
    void close(0);
    return;
  }
  const request = signal("requested");
  if (
    Date.now() < due &&
    (!request || request === last || request === signal("processed"))
  )
    return;
  running = true;
  last = request;
  due = Date.now() + 86400000;
  const job = spawn(
    process.execPath,
    [
      "deploy/backup.mjs",
      "save",
      ...(fresh ? ["--fresh"] : test ? ["--test"] : []),
    ],
    { windowsHide: true, stdio: "inherit" },
  );
  job.once("exit", (code) => {
    writeFileSync(
      resolve(dir, "backup-status"),
      code === 0 ? "done" : "failed",
    );
    writeFileSync(resolve(dir, "processed"), request);
    running = false;
  });
}, 1000);
console.log(
  "用户 / Portal " +
    origin +
    "\n管理 / Admin " +
    origin +
    "/admin\n本机安装码和测试收件箱 / Setup and inbox files " +
    dir,
);
