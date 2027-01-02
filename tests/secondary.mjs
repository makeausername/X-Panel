import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
async function until(test, label) {
  for (let i = 0; i < 33; i++) {
    if (await test()) return;
    await wait(500);
  }
  assert.fail(label);
}
export async function secondary(admin, user, pw, device, cfg, checkLeases) {
  const name = "QA-" + randomUUID();
  const token = (await admin("cloneNode", { name, id: 1, ...pw })).secret;
  const state = async () => (await admin()).nodes.find((x) => x.name === name);
  const { id } = await state();
  const root = resolve(".local/verify"),
    data = resolve(root, name);
  const launch = (tool, vars) =>
    spawn(
      resolve(root, tool + (process.platform === "win32" ? ".exe" : "")),
      [],
      {
        windowsHide: true,
        stdio: "ignore",
        env: {
          ...process.env,
          XP_NODE: "",
          XP_ENROLL: "",
          XP_ORIGIN: "http://127.0.0.1:4285",
          XP_PORT: "4287",
          XP_DATA: data,
          ...vars,
        },
      },
    );
  const stop = async (p) => {
    if (!p || p.exitCode !== null || p.signalCode) return;
    const stopped = once(p, "exit");
    p.kill();
    await stopped;
  };
  const sync = async (kind, key, body = {}) =>
    fetch("http://127.0.0.1:4285/sync/v1/" + kind, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + key,
      },
      body: JSON.stringify(body),
    });
  let node, probe;
  try {
    node = launch("node", { XP_ENROLL: token });
    await until(async () => (await state()).fresh, "second heartbeat");
    probe = launch("probe", {
      XP_PROBE: readFileSync(resolve(root, "probe.txt"), "utf8").trim(),
    });
    await until(
      async () =>
        (await user()).locations.some((n) => n.id === id && n.available),
      "second probe and applied revision",
    );
    assert.equal((await sync("enroll", token)).status, 403);
    const key = readFileSync(resolve(data, "identity"), "utf8");
    if (checkLeases) {
      await checkLeases((kind, data) => sync(kind, key, data));
      return;
    }
    const used = (await user()).services[0].used;
    const res = await fetch("http://127.0.0.1:4287/content", {
      method: "POST",
      headers: {
        "X-Device": String(device),
        Authorization: "Bearer " + cfg.token,
      },
    });
    assert.equal(res.status, 200);
    assert.equal((await res.arrayBuffer()).byteLength, 1048576);
    await until(
      async () => (await user()).services[0].used === used + 1,
      "second usage",
    );
    await stop(node);
    // Recreate the receipt after an acknowledgement loss. Only synthetic test data.
    const { Client } = await import("pg");
    const db = new Client({
      host: "127.0.0.1",
      port: 55835,
      user: "xpanel",
      database: "postgres",
      password: readFileSync(resolve(root, "pg.txt"), "utf8").trim(),
    });
    await db.connect();
    let batch;
    try {
      batch = (
        await db.query(
          "select batch from transfers where node=$1 and completed is not null",
          [id],
        )
      ).rows[0].batch;
    } finally {
      await db.end();
    }
    assert.match(batch, /^local-[a-f0-9]{32}$/);
    const file = resolve(data, batch + ".ack");
    if (!existsSync(file)) writeFileSync(file, batch, { flag: "wx" });
    node = launch("node", {});
    await until(() => !existsSync(file), "receipt replay after restart");
    assert.equal((await user()).services[0].used, used + 1);
    await admin("maintenance", { id, enabled: true });
    await until(
      async () => (await fetch("http://127.0.0.1:4287/health")).status === 503,
      "maintenance",
    );
    await admin("reconfigure", { id, group: "isolate" });
    await admin("maintenance", { id, enabled: false });
    await until(async () => {
      const x = await state();
      return x.applied === x.revision && x.reachable;
    }, "resume");
    assert.ok(!(await user()).locations.some((n) => n.id === id));
    await admin("revoke", { id, ...pw });
    assert.equal((await sync("node", key)).status, 403);
    assert.ok((await admin()).nodes[0].fresh);
    console.log(
      "PASS second node and probe, single-use enrollment, receipt replay after restart, maintenance, group isolation and revoke",
    );
  } finally {
    await stop(probe);
    await stop(node);
    if (!(await state()).revoked) await admin("revoke", { id, ...pw }, 0);
  }
}
