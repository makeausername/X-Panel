// Isolated TLS fixture. No external host, default workspace DB or system CA changes.
import { randomBytes } from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
  chmodSync,
  unlinkSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { once } from "node:events";
import { request } from "node:https";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import EmbeddedPostgres from "embedded-postgres";
import { Client } from "pg";
import { otp } from "./otp.mjs";

const windows = process.platform === "win32";
mkdirSync(".local", { recursive: true, mode: 0o700 });
const root = mkdtempSync(resolve(".local/https-"));
const binary = resolve(".local/rehearsal" + (windows ? ".exe" : ""));
const source = () => randomBytes(32).toString("hex");
const databaseDir = join(root, "db");
const db = {
  host: "127.0.0.1",
  user: "fixture",
  password: source(),
  port: 55839,
  database: "postgres",
};
const engine = new EmbeddedPostgres({
  databaseDir,
  user: db.user,
  password: db.password,
  port: db.port,
  authMethod: "scram-sha-256",
  persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  postgresFlags: ["-h", db.host, "-c", "timezone=UTC"],
  onLog: () => {},
  onError: () => {},
});
const origin = "https://panel.example.test:18443";
const env = {
  PATH: process.env.PATH,
  SystemRoot: process.env.SystemRoot,
  XP_MODE: "rehearsal",
  XP_ORIGIN: origin,
  XP_STAGE_PG_PORT: String(db.port),
  XP_STAGE_DIR: root,
};
function run(command, ok = true, vars = env) {
  const result = spawnSync(binary, [command], {
    env: vars,
    windowsHide: true,
    timeout: 40000,
    encoding: "utf8",
  });
  assert.equal(result.status, ok ? 0 : 1, command + " unexpected status");
}
let cookie = "";
function call(path, code = 200, data) {
  return new Promise((accept, reject) => {
    const req = request(
      origin + path,
      {
        agent: false,
        lookup: (_host, opts, cb) =>
          opts.all
            ? cb(null, [{ address: db.host, family: 4 }])
            : cb(null, db.host, 4),
        ca: readFileSync(join(root, "tls.crt")),
        timeout: 5000,
        headers: {
          "X-Panel": "local",
          Origin: origin,
          Cookie: cookie,
          "Content-Type": "application/json",
        },
        method: data ? "POST" : "GET",
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => {
          try {
            assert.equal(res.statusCode, code, path);
            const header = res.headers["set-cookie"]?.[0];
            if (header) {
              assert(
                [
                  "Secure",
                  "HttpOnly",
                  "SameSite=Strict",
                  "Path=/api/admin",
                ].every((x) => header.includes(x)),
              );
              cookie = header.split(";")[0];
            }
            accept(code === 200 ? JSON.parse(text) : null);
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(Error("HTTPS timeout")));
    req.end(data ? JSON.stringify(data) : undefined);
  });
}
let child;
await engine.initialise();
await engine.start();
const client = new Client(db);
const files = [];
function put(name, value) {
  writeFileSync(join(root, name), value, { mode: 0o600, flag: "wx" });
  files.push(name);
}
try {
  await client.connect();
  for (const role of ["xp_migrate", "xp_runtime"]) {
    const pass = source();
    put(role + ".txt", pass);
    await client.query(
      "CREATE ROLE " + role + " LOGIN PASSWORD '" + pass + "'",
    );
  }
  await client.query("CREATE DATABASE xpanel_rehearsal OWNER xp_migrate");
  const setup = source();
  put("setup.txt", setup);
  execFileSync(
    windows
      ? resolve(process.env.ProgramFiles, "Git/usr/bin/openssl.exe")
      : "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=panel.example.test",
      "-addext",
      "subjectAltName=DNS:panel.example.test",
      "-keyout",
      "tls.key",
      "-out",
      "tls.crt",
    ],
    { cwd: root, stdio: "ignore", windowsHide: true },
  );
  chmodSync(join(root, "tls.key"), 0o600);
  files.push("tls.key");
  run("--preflight", false);
  run("--migrate");
  run("--migrate");
  run("--preflight", false, { ...env, XP_LOCAL: "1" });
  run("--preflight", false, {
    ...env,
    XP_ORIGIN: "https://wrong.example.test:18443",
  });
  run("--preflight");
  child = spawn(binary, [], { env, windowsHide: true, stdio: "ignore" });
  for (let i = 0; i < 60; i++) {
    try {
      assert.equal((await call("/health")).version, "rehearsal-0.3");
      break;
    } catch (err) {
      if (i === 59 || child.exitCode !== null) throw err;
      await wait(100);
    }
  }
  await call("/sync/v1/node", 404, {});
  await call("/api/user/action/pay", 403, {});
  const state = await call("/api/admin/state");
  assert(
    state.setup &&
      !state.settings[0].registration &&
      !state.settings[0].payments,
  );
  const owner = {
    email: "owner@example.invalid",
    key: setup,
    password: source(),
  };
  const cmd = "/api/admin/action/";
  const { secret } = await call(cmd + "prepare", 200, owner);
  if (Date.now() % 30000 > 27500) await wait(2600);
  await call(cmd + "setup", 200, { ...owner, code: otp(secret) });
  assert(cookie.startsWith("xp_admin="));
  assert((await call("/api/admin/state")).me.length === 1);
  const studio = await call("/api/admin/state?studio=1");
  await call(cmd + "publishSite", 200, {
    revision: studio.revision,
    design: JSON.stringify(studio.defaults),
    password: owner.password,
  });
  assert.equal((await call("/api/admin/state?studio=1")).history.length, 1);
  await call(cmd + "logout", 200, {});
  await call("/api/admin/state?studio=1", 403);
  if (Date.now() % 30000 > 27500) await wait(2600);
  await call(cmd + "login", 200, {
    email: owner.email,
    password: owner.password,
    code: otp(secret),
  });
  assert.equal((await call("/api/admin/state?studio=1")).history.length, 1);
  await call(cmd + "logout", 200, {});
  console.log(
    "PASS HTTPS, restricted roles, repeated migration, owner MFA, secure session, publishing and logout",
  );
} finally {
  if (child && child.exitCode === null && !child.signalCode) {
    const exit = once(child, "exit");
    child.kill();
    await exit;
  }
  await client.end();
  if (windows)
    execFileSync(
      resolve(
        "node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe",
      ),
      ["-D", databaseDir, "stop", "-m", "fast", "-w"],
      { windowsHide: true, stdio: "ignore" },
    );
  else await engine.stop();
  for (const name of files) unlinkSync(join(root, name));
}
