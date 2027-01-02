import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { createConnection } from "node:net";
import { setTimeout as wait } from "node:timers/promises";

const message = Buffer.from(
  "GET /health HTTP/1.1\r\nHost: 127.0.0.1:4285\r\nConnection: close\r\n\r\n",
);
function checkHealth(buf) {
  assert.ok(
    buf.toString().includes("200 OK") &&
      buf.toString().includes('"database":"ok"'),
    "health via client failed",
  );
}

async function direct(id, host = "xp.test") {
  const head = Buffer.concat([
    Buffer.from([0]),
    id,
    Buffer.from([0, 1, 0, 80, 2, host.length]),
    Buffer.from(host),
  ]);
  const ws = new WebSocket("ws://127.0.0.1:4286/connect");
  ws.binaryType = "arraybuffer";
  return new Promise((ok, fail) => {
    const parts = [];
    const timer = setTimeout(() => {
      ws.close();
      fail(Error("stream timeout"));
    }, 12000);
    ws.onmessage = (e) => parts.push(Buffer.from(e.data));
    ws.onerror = () => {
      clearTimeout(timer);
      fail(Error("websocket error"));
    };
    ws.onopen = () => ws.send(Buffer.concat([head, message]));
    ws.onclose = () => {
      clearTimeout(timer);
      ok(Buffer.concat(parts));
    };
  });
}

async function proxy(port, socks) {
  const socket = createConnection(port, "127.0.0.1");
  socket.setTimeout(8000, () => socket.destroy(new Error("client timeout")));
  await once(socket, "connect");
  if (socks) {
    socket.write(Buffer.from([5, 1, 0]));
    const [auth] = await once(socket, "data");
    assert.equal(auth[1], 0);
    socket.write(
      Buffer.concat([
        Buffer.from([5, 1, 0, 3, 7]),
        Buffer.from("xp.test"),
        Buffer.from([0, 80]),
      ]),
    );
    const [reply] = await once(socket, "data");
    assert.equal(reply[1], 0);
    const data = [];
    socket.on("data", (d) => data.push(d));
    socket.write(message);
    await once(socket, "end");
    socket.destroy();
    return Buffer.concat(data);
  }
  const chunks = [];
  socket.on("data", (d) => chunks.push(d));
  const done = once(socket, "end");
  socket.write("CONNECT xp.test:80 HTTP/1.1\r\nHost: xp.test:80\r\n\r\n");
  let start;
  for (let i = 0; i < 100; i++) {
    const b = Buffer.concat(chunks);
    start = b.indexOf("\r\n\r\n");
    if (start !== -1) break;
    await wait(40);
  }
  assert.ok(
    start !== -1 && Buffer.concat(chunks).toString().includes("200"),
    "proxy handshake",
  );
  socket.write(message);
  await done;
  socket.destroy();
  return Buffer.concat(chunks).subarray(start + 4);
}

// Optional verified vendor executables. Never check binaries or device files in.
import { createSocket } from "node:dgram";
import { randomBytes } from "node:crypto";
async function udpEcho(port) {
  const ctrl = createConnection(port, "127.0.0.1");
  const udp = createSocket("udp4");
  const timer = setTimeout(() => {
    ctrl.destroy();
    udp.close();
  }, 7000);
  try {
    await once(ctrl, "connect");
    ctrl.write(Buffer.from([5, 1, 0]));
    const [methods] = await once(ctrl, "data");
    assert.ok(methods[1] === 0);
    ctrl.write(Buffer.from([5, 3, 0, 1, 0, 0, 0, 0, 0, 0]));
    const [reply] = await once(ctrl, "data");
    assert.ok(reply[1] === 0 && reply.length >= 10);
    const data = randomBytes(24);
    const msg = Buffer.concat([
      Buffer.from([0, 0, 0, 1, 192, 0, 2, 1, 20, 180]),
      data,
    ]);
    udp.send(msg, reply.readUInt16BE(reply.length - 2), "127.0.0.1");
    const [packet] = await Promise.race([
      once(udp, "message"),
      once(udp, "close"),
    ]);
    assert.ok(packet?.subarray(-24).equals(data), "UDP test echo");
    console.log("PASS controlled UDP echo");
    return 48;
  } finally {
    clearTimeout(timer);
    ctrl.destroy();
    try {
      udp.close();
    } catch {}
  }
}
async function runCore(exe, kind, text, udp) {
  const home = mkdtempSync(resolve(".local/verify/stream-"));
  let p;
  try {
    const file = join(home, kind === "mihomo" ? "config.yaml" : "config.json");
    writeFileSync(file, text, { mode: 0o600, flag: "wx" });
    const cmd =
      kind === "mihomo"
        ? ["-d", home, "-f", file]
        : kind === "xray"
          ? ["-format", "json", "-config", file]
          : ["-c", file];
    const opts = { cwd: home, windowsHide: true, stdio: "ignore" };
    const tested = spawnSync(
      exe,
      kind === "xray"
        ? ["run", "-test", ...cmd]
        : [kind === "mihomo" ? "-t" : "check", ...cmd],
      { ...opts, timeout: 18000 },
    );
    assert.equal(tested.status, 0, kind + " profile validation");
    p = spawn(exe, kind === "mihomo" ? cmd : ["run", ...cmd], opts);
    for (let i = 0; i < 35; i++) {
      await wait(300);
      assert.equal(p.exitCode, null, kind + " startup");
      try {
        const b = await proxy(2080, kind === "xray");
        checkHealth(b);
        console.log("PASS", kind, "config, TCP and HTTP response");
        return b.length + (udp ? await udpEcho(2080) : 0);
      } catch (e) {
        if (e.code !== "ECONNREFUSED") throw e;
      }
    }
    throw Error(kind + " startup timeout");
  } finally {
    if (p && p.exitCode === null) {
      const done = once(p, "exit");
      p.kill();
      await done;
    }
    rmSync(home, { recursive: true, force: true });
  }
}

export async function verifyStreams({
  feed,
  user,
  eventually,
  device,
  review,
}) {
  const read = async (format, status = 200, ua = "XP") => {
    const res = await fetch(feed.url + "?format=" + format, {
      headers: { Authorization: "Bearer " + feed.secret, "User-Agent": ua },
    });
    assert.equal(res.status, status, "format " + format);
    assert.ok(res.headers.get("cache-control").includes("no-store"));
    if (status === 200) {
      const info = res.headers.get("subscription-userinfo");
      assert.match(info, /^upload=\d+; download=\d+; total=\d+; expire=\d+$/);
      assert.equal(res.headers.get("profile-update-interval"), "6");
    }
    return res.text();
  };
  await read("invalid", 403);
  const sing = await read("sing-box"),
    yaml = await read("mihomo"),
    links = await read("vless");
  const live = await read("mihomo-live"),
    provider = await read("provider");
  assert.ok(
    live.includes("proxy-providers:") &&
      live.includes("Bearer " + feed.secret) &&
      !live.includes("?token="),
  );
  assert.ok(!provider.includes(feed.secret) && provider.includes("proxies:"));
  assert.ok((await read("auto", 200, "Clash")) === yaml);
  assert.ok((await read("auto", 200, "sing-box")) === sing);
  assert.ok(
    Buffer.from(await read("v2ray"), "base64").toString() === links.trimEnd(),
  );
  await read("auto&key=x", 403);
  for (const opt of [
    "ss&protocol=vless",
    "auto&node=-1",
    "mihomo&node=01",
    "mihomo&node=1&node=2",
    "v2rayjson&protocol=ss",
    "mihomo&protocol=other",
  ])
    await read(opt, 403);
  await read("sing-box&node=2147483647", 409);
  const trojan = await read("sing-box&protocol=trojan"),
    ss = await read("mihomo&protocol=ss");
  const inventory = JSON.parse(await read("json"));
  assert.equal(inventory.version, 4);
  assert.equal(
    inventory.used_upload_traffic + inventory.used_download_traffic,
    inventory.bytes_used,
  );
  assert.equal(
    inventory.bytes_remaining + inventory.bytes_used,
    inventory.total_traffic,
  );
  assert.ok(!JSON.stringify(inventory.sub_url).includes(feed.secret));
  const only = await read("mihomo-live&protocol=ss&node=" + feed.nodes[0].id);
  assert.ok(
    only.includes("format=provider&protocol=ss&node=" + feed.nodes[0].id),
  );
  assert.ok(
    inventory.servers.length > 0 && inventory.servers[0].protocol === "vless",
  );
  assert.ok(
    JSON.parse(await read("v2rayjson")).outbounds[0].protocol === "vless",
  );
  assert.ok(JSON.parse(trojan).outbounds[1].type === "trojan");
  assert.ok((await read("trojan")).startsWith("trojan://"));
  const ssList = JSON.parse(await read("sip008"));
  assert.equal(ssList.bytes_remaining, inventory.bytes_remaining);
  assert.ok(
    ssList.servers[0].plugin === "v2ray-plugin" &&
      ssList.servers[0].method === "aes-256-gcm",
  );
  assert.ok((await read("sip002")).startsWith("ss://"));
  assert.ok(
    Buffer.from(await read("ss"), "base64")
      .toString()
      .startsWith("ss://"),
  );
  for (const doc of [trojan, ss, JSON.stringify(ssList)])
    assert.ok(!doc.includes(feed.secret));
  console.log(
    "PASS format selection, protocol filters, provider scope, SS and Trojan exports",
  );
  const config = JSON.parse(sing),
    v = config.outbounds.find((x) => x.type === "vless");
  assert.ok(
    v?.uuid &&
      yaml.includes(v.uuid) &&
      links.includes(v.uuid) &&
      !links.includes(feed.secret),
  );
  assert.equal(v.transport.path, "/connect");
  assert.equal(v.server_port, 4286);
  const id = Buffer.from(v.uuid.replaceAll("-", ""), "hex");
  assert.equal(id.length, 16);
  assert.equal((await direct(Buffer.alloc(16))).length, 0);
  assert.equal((await direct(id, "other.test")).length, 0);
  const raw = await direct(id);
  assert.ok(raw.length > 2 && raw[0] === 0 && raw[1] === 0);
  checkHealth(raw.subarray(2));
  let bytes = raw.length - 2 + message.length;
  const native = [];
  if (process.env.XP_XRAY) {
    await eventually(async () => {
      const res = await fetch(feed.url + "?format=sing-box&protocol=vision", {
        headers: { Authorization: "Bearer " + feed.secret },
      });
      await res.body?.cancel();
      return res.ok;
    });
    for (const mode of ["reality", "vision"]) {
      const suffix = "&protocol=" + mode;
      const link = new URL(
        (await read("vless" + suffix)).trim().split("\n")[0],
      );
      assert.equal(link.searchParams.get("security"), "reality");
      assert.equal(
        link.searchParams.get("flow"),
        mode === "vision" ? "xtls-rprx-vision" : null,
      );
      const config = await read("v2rayjson" + suffix);
      const tested = spawnSync(
        process.env.XP_XRAY,
        ["run", "-test", "-format", "json", "-config", "stdin:"],
        { input: config, windowsHide: true, timeout: 10000 },
      );
      assert.equal(tested.status, 0, "Xray validation " + mode);
      native.push(
        [process.env.XP_XRAY, "xray", config, true, mode],
        [
          process.env.XP_MIHOMO,
          "mihomo",
          await read("mihomo" + suffix),
          true,
          mode,
        ],
        [
          process.env.XP_SINGBOX,
          "sing-box",
          await read("sing-box" + suffix),
          true,
          mode,
        ],
      );
    }
  } else await read("sing-box&protocol=vision", 409);
  for (const [exe, kind, text, udp, mode] of [
    ...native,
    [process.env.XP_MIHOMO, "mihomo", yaml],
    [process.env.XP_MIHOMO, "mihomo", live],
    [process.env.XP_SINGBOX, "sing-box", sing],
    [process.env.XP_SINGBOX, "sing-box", trojan],
    [process.env.XP_MIHOMO, "mihomo", ss],
  ]) {
    if (exe) {
      console.log("Testing", kind, mode || "WS");
      bytes += message.length + (await runCore(exe, kind, text, udp));
    }
  }
  const usage = async () =>
    (await user()).usage.filter(
      (x) => x.source === "clientTraffic" && x.device === device,
    );
  await eventually(
    async () => (await usage()).reduce((n, x) => n + x.raw_bytes, 0) === bytes,
  );
  assert.ok((await usage()).some((x) => x.direction === "upload"));
  assert.ok((await usage()).some((x) => x.direction === "download"));
  console.log(
    "PASS VLESS transport, destination policy, credential checks and exact directional billing",
  );
  // Race requests against the remaining allowance, then settle only real writes.
  const agent = readFileSync(".local/verify/agent.txt", "utf8").trim();
  async function sync(kind, body) {
    const r = await fetch("http://127.0.0.1:4285/sync/v1/" + kind, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + agent,
      },
      body: JSON.stringify(body),
    });
    return { status: r.status, ...(await r.json()) };
  }
  const label = JSON.parse(trojan)
    .outbounds[1].transport.path.split("/")
    .at(-1);
  assert.equal(
    (await sync("stream", { token: "trojan:" + label + ":" + "0".repeat(56) }))
      .status,
    403,
  );
  assert.equal(
    (await sync("stream", { token: "setup:" + label + "x:" })).status,
    403,
  );
  const before = await user();
  const rate = before.usage[0].rate;
  const free = Math.round(
    ((before.services[0].quota - before.services[0].billed) * 104857600) / rate,
  );
  const claims = await Promise.all(
    Array.from({ length: 12 }, () =>
      sync("stream", {
        token: id.toString("hex"),
        direction: "upload",
        bytes: 1048576,
      }),
    ),
  );
  assert.ok(claims.every((x) => x.status === 200 || x.status === 409));
  assert.equal(
    claims.reduce((n, x) => n + (x.bytes ?? 0), 0),
    free,
  );
  const valid = claims.filter((x) => x.status === 200);
  // Artificial ageing is limited to this synthetic batch on the local fixture.
  const first = valid[0];
  await review(first.batch, async () =>
    assert.equal(
      (await sync("stream", { token: id.toString("hex"), bytes: 1 })).status,
      409,
    ),
  );
  for (const claim of valid) {
    const zero = { batch: claim.batch, bytes: 0 };
    assert.equal((await sync("complete", zero)).status, 200);
    assert.equal((await sync("complete", zero)).status, 200);
    assert.equal((await sync("complete", { ...zero, bytes: 1 })).status, 409);
  }
  assert.equal((await user()).services[0].billed, before.services[0].billed);
  console.log(
    "PASS concurrent allowance reservation, cancelled writes and changed receipt rejection",
  );
  return async () => {
    assert.equal((await direct(id)).length, 0);
    await read("mihomo", 403);
  };
}
