import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createHmac, randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
const base = "http://127.0.0.1:4285",
  dir = ".local/verify/";
function otp(secret) {
  const bits = Array.from(secret, (x) =>
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(x).toString(2).padStart(5, "0"),
  ).join("");
  const k = Buffer.from(bits.match(/.{8}/g).map((x) => parseInt(x, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const mac = createHmac("sha1", k).update(counter).digest();
  return String(
    (mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1000000,
  ).padStart(6, "0");
}
export function client(area) {
  let cookie = "";
  return async (action = "", body = {}, status = 200) => {
    const r = await fetch(
      base + "/api/" + area + "/" + (action ? "action/" + action : "state"),
      {
        method: action ? "POST" : "GET",
        headers: {
          Cookie: cookie,
          "X-Panel": "local",
          "Content-Type": "application/json",
        },
        body: action ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000),
      },
    );
    const v = await r.json();
    assert.equal(
      r.status,
      status,
      action + " " + (v.error || "") + " " + (v.trace || ""),
    );
    if (r.headers.has("set-cookie"))
      cookie = r.headers.get("set-cookie").split(";")[0];
    return v;
  };
}
const admin = client("admin"),
  user = client("user"),
  other = client("user");
const key = readFileSync(dir + "setup.txt", "utf8");
const owner = {
  email: "owner@example.invalid",
  password: createHmac("sha256", key).update("test-owner").digest("hex"),
  key,
};
const secret = (await admin()).setup
  ? (await admin("prepare", owner)).secret
  : readFileSync(dir + "factor", "utf8");
if ((await admin()).setup) {
  writeFileSync(dir + "factor", secret, { mode: 0o600 });
  await admin("setup", { ...owner, code: otp(secret) });
} else {
  try {
    await admin("login", { ...owner, code: otp(secret) });
  } catch {
    await wait(31000);
    await admin("login", { ...owner, code: otp(secret) });
  }
}
await admin("prepare", owner, 409);
const suffix = randomUUID().slice(0, 8);
async function register(c, seed) {
  const email = seed + suffix + "@example.invalid",
    password = randomUUID();
  await c("code", { email, purpose: "register" });
  await c("register", {
    email,
    password,
    code: readFileSync(dir + "inbox.txt", "utf8")
      .trim()
      .split(" ")
      .at(-1),
  });
  return { email, password };
}
const login = await register(user, "a");
await register(other, "b");
await user("settings", {}, 403);
const { id } = await admin("plan", {
  name: "漫游 " + suffix,
  en: "Roam " + suffix,
  price: 2500,
  quota: 20480,
  months: 1,
  devices: 3,
  speed: 100,
  group: "default",
  currency: "CNY",
});
const plan = { id, revision: 1, key: randomUUID() };
const o = await user("order", plan);
assert.equal((await user("order", plan)).id, o.id);
await other("pay", o, 403);
await Promise.all([user("pay", o), user("pay", o)]);
let s = await user();
assert.equal(s.periods.length, 1);
assert.equal(s.ledger.length, 1);
const uid = s.me[0].id;
const oid = await user("order", { ...plan, key: randomUUID() });
await user("pay", { ...oid, kind: "delay" });
assert.equal((await user()).periods.length, 1);
await admin("fulfill", oid);
s = await user();
assert.equal(s.periods.length, 2);
assert.equal(s.periods[0].starts, s.periods[1].ends);
console.log(
  "PASS setup, MFA, user isolation, quote, duplicate payment, delayed fulfillment, renewal",
);
await admin("metadata", { id: 1, rate: 100, password: owner.password });
await admin("sample", { id: 1, uid, amount: 256 });
for (let i = 0; i < 12; i++) {
  s = await user();
  if (s.services[0].used === 256) break;
  await wait(1000);
}
assert.equal(s.services[0].used, 256);
assert.ok((await admin()).nodes[0].reachable);
await admin("refund", { ...oid, note: "test", password: owner.password });
await admin("refund", { ...oid, note: "replay", password: owner.password });
s = await user();
assert.equal(s.services[0].used, 256);
assert.equal(s.ledger.filter((x) => x.kind === "refund").length, 1);
const extra = { ...o, password: owner.password, note: "sandbox duplicate" };
await admin("extra", extra);
await admin("extra", extra);
assert.equal((await user()).ledger.filter((l) => l.kind === "extra").length, 1);
await admin("reverse", extra);
assert.equal((await user()).periods.filter((p) => !p.revoked).length, 1);
const catalog = {
  name: "数据包 " + suffix,
  en: "Pack " + suffix,
  price: 500,
  quota: 1024,
  months: 1,
  devices: 3,
  speed: 100,
  group: "default",
  currency: "CNY",
};
const pack = await admin("plan", { ...catalog, addon: true });
const add = await user("order", { ...pack, revision: 1, key: randomUUID() });
await user("pay", add);
assert.equal((await user()).services[0].quota, 21504);
await admin("refund", { ...add, password: owner.password, note: "test pack" });
assert.equal((await user()).services[0].quota, 20480);
const high = await admin("plan", {
  ...catalog,
  name: "高级 " + suffix,
  en: "Plus " + suffix,
  quota: 40960,
  price: 3500,
});
const upgrade = await user("order", {
  ...high,
  revision: 1,
  key: randomUUID(),
});
await user("pay", upgrade);
const upgraded = (await user()).services[0];
assert.equal(upgraded.plan, high.id);
assert.equal(upgraded.used, 256);
assert.equal(upgraded.ends, s.services[0].ends);
await admin("refund", {
  ...upgrade,
  password: owner.password,
  note: "upgrade",
});
assert.equal((await user()).services[0].plan, id);
console.log(
  "PASS extra receipt reversal, pack, upgrade and refund with preserved cycle and usage",
);
await user("device", { name: "Phone" });
const authCheck = async (token) =>
  fetch("http://127.0.0.1:4286/check", {
    method: "POST",
    headers: { Authorization: "Bearer " + token },
  });
const rotate = async () => {
  const issued = await user("credential", { password: login.password });
  for (let i = 0; i < 10; i++) {
    if ((await authCheck(issued.secret)).status === 200) return issued.secret;
    await wait(700);
  }
  throw Error("credential not synchronized");
};
const old = await rotate();
await rotate();
assert.equal((await authCheck(old)).status, 403);
await admin("article", {
  name: "测试" + suffix,
  en: "Help" + suffix,
  text: "说明",
  guideEn: "test guide",
});
const article = (await user()).articles.find((x) => x.en === "Help" + suffix);
assert.ok(article);
await admin("articleState", { id: article.id, enabled: false });
assert.ok(!(await user()).articles.some((x) => x.id === article.id));
await admin("coupon", {
  code: "R" + suffix,
  amount: 10,
  remaining: 2,
  days: 2,
  enabled: true,
});
await other("order", { ...plan, coupon: "R" + suffix, key: randomUUID() }, 409);
console.log(
  "PASS node credential sync and rotation, article visibility, renewal-only promotion",
);
const ticket = await user("ticket", {
  name: "Test",
  text: "Hi",
  attachment: "synthetic notes",
});
await admin("reply", { ...ticket, internal: true, text: "Private" });
await other("reply", { ...ticket, text: "Denied" }, 403);
assert.equal((await user()).tickets[0].replies.length, 1);
assert.equal(
  (await user()).tickets[0].replies[0].attachment,
  "synthetic notes",
);
assert.equal((await other()).tickets.length, 0);
await admin("coupon", { code: suffix, amount: 20, remaining: 1 });
await Promise.all(
  [user, other].map(async (c) => {
    try {
      await c("order", { ...plan, coupon: suffix, key: randomUUID() });
    } catch (e) {
      if (e.actual !== 409 || !e.message.includes("coupon")) throw e;
    }
  }),
);
assert.equal(
  (await admin()).coupons.find((x) => x.code === suffix.toUpperCase())
    .remaining,
  0,
);
await admin("credit", {
  id: uid,
  currency: "CNY",
  amount: 3000,
  note: "test",
  password: owner.password,
});
const bal = await user("order", { ...plan, key: randomUUID() });
await user("balance", bal);
assert.equal((await user()).wallet[0].balance, 500);
console.log(
  "PASS probe, node usage, refund replay, device, ticket privacy, coupon concurrency, wallet",
);
const staff = client("admin"),
  staffInfo = {
    email: "support" + suffix + "@example.invalid",
    password: randomUUID(),
  };
const member = await admin("staff", {
  email: staffInfo.email,
  secret: staffInfo.password,
  role: "support",
  password: owner.password,
});
await staff("login", { ...staffInfo, code: otp(member.secret) });
assert.equal((await staff()).ledger, undefined);
await staff("saveSite", {}, 403);
await staff("publishSite", {}, 403);
await staff("credit", { id: uid, amount: 500 }, 403);
const employee = (await admin()).staff.find((x) => x.email === staffInfo.email);
await admin("disableStaff", {
  id: employee.id,
  enabled: true,
  password: owner.password,
});
assert.equal((await staff()).me, undefined);
const token = readFileSync(dir + "license.txt", "utf8");
await admin("verifyGrant", { token: "invalid", password: owner.password }, 409);
await admin("verifyGrant", { token, password: owner.password });
assert.equal((await admin()).grant.status, "verified");
await admin("license", { kind: "offline", password: owner.password });
assert.equal((await user()).services[0].used, 256);
await admin("license", { kind: "sandbox", password: owner.password });
console.log(
  "PASS support role, immediate revocation, license outage simulation",
);
writeFileSync(dir + "browser.json", JSON.stringify({ owner, secret, login }), {
  mode: 0o600,
});
