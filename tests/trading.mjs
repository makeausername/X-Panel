import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { secondary } from "./secondary.mjs";
import { otp } from "./otp.mjs";

const base = "http://127.0.0.1:4285",
  dir = ".local/verify/";
const { owner, secret } = JSON.parse(
  readFileSync(dir + "browser.json", "utf8"),
);
const pw = { password: owner.password };
function client(area = "user") {
  let cookie = "";
  return async (action = "", body = {}, status = 200) => {
    if (action === "qr") {
      const response = await fetch(
        base + "/api/" + area + "/state?qr=" + body.kind,
        { headers: { Cookie: cookie } },
      );
      assert.equal(response.status, status);
      if (status === 200) {
        assert.ok(response.headers.get("cache-control").includes("no-store"));
        assert.equal(response.headers.get("content-type"), "image/png");
        assert.equal(
          Buffer.from(await response.arrayBuffer())
            .subarray(1, 4)
            .toString(),
          "PNG",
        );
      }
      return;
    }
    const r = await fetch(
      base + "/api/" + area + "/" + (action ? "action/" + action : "state"),
      {
        method: action ? "POST" : "GET",
        headers: {
          Cookie: cookie,
          "Content-Type": "application/json",
          "X-Panel": "local",
        },
        body: action ? JSON.stringify(body) : undefined,
      },
    );
    const v = await r.json();
    cookie = r.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    if (status)
      assert.equal(
        r.status,
        status,
        area + " " + action + " " + (v.error ?? ""),
      );
    return v;
  };
}
const admin = client("admin");
if ((await admin("login", { ...owner, code: otp(secret) }, 0)).error) {
  await wait(31000);
  await admin("login", { ...owner, code: otp(secret) });
}
const original = await admin();
const signup = async (ref = "", bad = "", denied = false) => {
  const c = client(),
    email = randomUUID() + "@example.invalid",
    password = randomUUID();
  await c("code", { email, purpose: "register" });
  const data = {
    email,
    password,
    accepted: true,
    ref,
    code: readFileSync(dir + "inbox.txt", "utf8")
      .trim()
      .split(" ")
      .at(-1),
  };
  if (bad) await c("register", { ...data, ref: bad }, 403);
  await c("register", data, denied ? 403 : 200);
  return { c, password };
};

const defaults = {
  name: "J",
  en: "J",
  price: 1234,
  months: 1,
  quota: 20,
  devices: 3,
  speed: 100,
  group: "default",
  currency: "USD",
};
const create = async (opts = {}) => ({
  ...(await admin("plan", { ...defaults, ...opts })),
  revision: 1,
});
const opts = {
  grid: "3=2400,24=12000,36=15000",
  ipCap: 1,
  connectionCap: 2,
  bindHWID: true,
  sharedSpeed: true,
};
const item = await create(opts);
const { c: user, password } = await signup();
const req = { ...item, months: 3, key: randomUUID() };
const order = await user("order", req);
assert.equal((await user("order", req)).id, order.id);
await user("order", { ...req, months: 24 }, 409);
await user("order", { ...req, key: randomUUID(), months: 6 }, 400);
await admin("plan", { ...defaults, ...opts, ...item, grid: "3=3100" });
await user("pay", order);
const before = await user();
assert.equal(before.services[0].effective.price, 2400);
assert.equal(before.services[0].effective.months, 3);
assert.equal(before.orders[0].amount, 2400);
const feed = await user("prepareSubscription", {
  platform: "iOS",
  kind: "auto",
  transport: "vless",
  password,
});
const compact = await user("prepareSubscription", {
  platform: "iOS",
  kind: "auto",
  transport: "vless",
  accepted: true,
  device: feed.device,
  compact: true,
});
assert.ok(compact.url === feed.url && !compact.qr && feed.qr);
const get = async (hwid, status = 200, url = feed.url) => {
  const res = await fetch(url, {
    headers: { "user-agent": "Shadowrocket", "x-hwid": hwid },
  });
  assert.equal(res.status, status, "remote subscription");
  return res;
};
const hw = randomUUID();
await get("", 403);
const sub = await get(hw);
await get(randomUUID(), 403);
const link = Buffer.from(await sub.text(), "base64")
  .toString()
  .split("\n")
  .find((x) => x.startsWith("vless://"));
assert.ok(link);
const token = new URL(link).username.replaceAll("-", "");
const agent = readFileSync(dir + "agent.txt", "utf8").trim();
async function sync(kind, body, status = 200) {
  const response = await fetch(base + "/sync/v1/" + kind, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + agent,
    },
    body: JSON.stringify(body),
  });
  assert.equal(response.status, status, kind);
  return response.json();
}
const flow = () => randomUUID().replaceAll("-", "");
const a = { flow: flow(), source: "192.0.2.1", token };
await sync("stream", { token }, 409);
await sync("stream", a);
await sync("stream", { ...a, flow: flow(), source: "192.0.2.2" }, 409);
const b = { ...a, flow: flow() };
await sync("stream", b);
await sync("stream", { ...a, flow: flow() }, 409);
await secondary(admin, user, pw, undefined, undefined, async (second) => {
  const test = { ...a, flow: flow() };
  assert.equal((await second("stream", test)).status, 409);
  await sync("release", { flow: b.flow });
  assert.equal(
    (await second("stream", { ...test, source: "192.0.2.8" })).status,
    409,
  );
  assert.equal((await second("stream", test)).status, 200);
  const reserved = await second("stream", { ...test, bytes: 30000 });
  assert.equal(reserved.status, 200);
  const { batch, waitMicros } = await reserved.json();
  assert.ok(waitMicros > 0);
  assert.equal((await second("complete", { batch, bytes: 0 })).status, 200);
  assert.equal((await second("release", { flow: test.flow })).status, 200);
  console.log(
    "PASS shared account admission and bandwidth across two isolated nodes",
  );
});
// Legacy 1 MiB requests must share the same raw ceiling as current
// 256 KiB grants, even before the 32-receipt count is reached.
const held = [];
for (let i = 0; i < 8; i++) {
  const grant = await sync("stream", { ...a, bytes: 1 << 20 });
  assert.equal(grant.bytes, 1 << 20);
  held.push({ batch: grant.batch, bytes: 0 });
}
await sync("stream", { ...a, bytes: 1 }, 409);
assert.deepEqual(
  (await sync("complete", { receipts: held })).batchAck,
  held.map((r) => r.batch),
);
const grant = await sync("stream", {
  ...a,
  direction: "upload",
  bytes: 500000,
});
assert.ok(grant.waitMicros > 0);
assert.equal(grant.batchSupport, true);
const chained = await sync("stream", {
  ...a,
  bytes: 10,
  receipts: [{ batch: grant.batch, bytes: 333333 }],
});
assert.deepEqual(chained.batchAck, [grant.batch]);
const last = await sync("stream", { ...a, bytes: 9 });
const receipts = [
  { batch: chained.batch, bytes: 0 },
  { batch: last.batch, bytes: 0 },
];
await sync("complete", { receipts: [receipts[0], receipts[0]] }, 400);
await sync(
  "complete",
  { receipts: [receipts[0], { ...receipts[1], bytes: 11 }] },
  409,
);
for (let n = 0; n < 2; n++)
  assert.deepEqual(
    (await sync("complete", { receipts })).batchAck,
    receipts.map((x) => x.batch),
  );

for (let i = 0; i < 2; i++)
  await sync("complete", { batch: grant.batch, bytes: 333333 });
for (const f of [a, b]) await sync("release", { flow: f.flow });
const after = await user();
assert.equal(after.usage.length, 1);
assert.equal(after.usage[0].raw_bytes, 333333);
assert.equal(
  after.rollups.find((x) => x.dimension === "hourUTC").uploaded,
  333333,
);
assert.equal(after.devices[0].bound, true);
assert.ok(!JSON.stringify(after).includes(hw));
const reset = await create({ product: "reset" });
const purchase = async (p, other = {}) => {
  const o = await user("order", { ...p, ...other, key: randomUUID() });
  await user("pay", o);
  return o;
};
const cleared = await purchase(reset);
const current = async () => (await user()).services[0];
assert.equal((await current()).billed, 0);
assert.equal((await current()).ends, before.services[0].ends);
await admin("refund", { ...pw, id: cleared.id, note: "J reversal" });
assert.equal((await current()).billed, after.services[0].billed);
const cheap = await create({ price: 500 });
const pending = await purchase(cheap, { purpose: "next" });
assert.equal((await current()).plan, item.id);
assert.ok((await current()).paid_until > before.services[0].ends);
await admin("refund", { ...pw, id: pending.id, note: "J reversal" });
const permanent = await create({ product: "lifetime" });
const { c: other, password: otherPW } = await signup();
const lifetime = await other("order", { ...permanent, key: randomUUID() });
await other("pay", lifetime);
const download = await other("prepareSubscription", {
  platform: "iOS",
  kind: "auto",
  transport: "vless",
  password: otherPW,
});
assert.ok(
  !(await get("", 200, download.url)).headers
    .get("subscription-userinfo")
    .includes("expire="),
);
await other("order", { ...permanent, key: randomUUID() }, 409);
const hour = new Date().toISOString().slice(0, 13).replace("T", " ") + ":00";
assert.equal((await admin("auditTraffic", { happened: hour })).count, 0);
const settings = original.policySettings[0];
await admin("channelSetup", { ...pw, gateway: "Stripe", mailer: "SES" });
assert.equal((await admin()).policySettings[0].mailer, "SES");
await admin("channelSetup", {
  ...pw,
  gateway: settings.gateway,
  mailer: settings.mailer,
});
console.log(
  "PASS price snapshot, scheduling, reset/refund, permanent allowance, HWID, stream and source limits, shared speed, exact rollups and provider selection",
);
