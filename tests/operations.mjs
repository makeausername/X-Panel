import { secondary } from "./secondary.mjs";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID, createHmac } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";

const { login, owner, secret } = JSON.parse(
  readFileSync(".local/verify/browser.json", "utf8"),
);
function otp() {
  const bits = Array.from(secret, (x) =>
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(x).toString(2).padStart(5, "0"),
  ).join("");
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const mac = createHmac(
    "sha1",
    Buffer.from(bits.match(/.{8}/g).map((x) => parseInt(x, 2))),
  )
    .update(counter)
    .digest();
  return String(
    (mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1000000,
  ).padStart(6, "0");
}
const make = (area) => {
  let cookie = "";
  return async (name = "", data = {}, status = 200) => {
    const r = await fetch(
      "http://127.0.0.1:4285/api/" +
        area +
        "/" +
        (name ? "action/" + name : "state"),
      {
        method: name ? "POST" : "GET",
        headers: {
          "X-Panel": "local",
          "Content-Type": "application/json",
          Cookie: cookie,
        },
        body: name ? JSON.stringify(data) : undefined,
      },
    );
    cookie = r.headers.get("set-cookie")?.split(";")[0] || cookie;
    const v = await r.json();
    if (status !== 0)
      assert.equal(
        r.status,
        status,
        name + " " + (v.error ?? "") + " " + (v.trace ?? ""),
      );
    return { ...v, http: r.status };
  };
};
const admin = make("admin"),
  user = make("user"),
  other = make("user");
const pw = { password: owner.password };
if (
  (await admin("login", { email: owner.email, ...pw, code: otp() }, 0)).http !==
  200
) {
  await wait(30500);
  await admin("login", { email: owner.email, ...pw, code: otp() });
}
await user("login", login);
const email = randomUUID() + "@example.invalid",
  otherPass = randomUUID();
await other("code", { email, purpose: "register" });
await other("register", {
  email,
  password: otherPass,
  code: readFileSync(".local/verify/inbox.txt", "utf8")
    .trim()
    .split(" ")
    .at(-1),
});
const initial = await user(),
  uid = initial.me[0].id,
  otherUID = (await other()).me[0].id;
await other("issue", {}, 403);
await admin("batch", {
  ids: [uid, otherUID].join(","),
  segment: "early",
  note: "cohort",
  ...pw,
});
assert.equal((await user()).me[0].segment, "early");
const cards = await admin("issue", {
  amount: 200,
  currency: "USD",
  remaining: 2,
  days: 1,
  ...pw,
});
const [code] = cards.secret.split("\n");
const used = await Promise.all(
  [user, other].map((c) => c("redeem", { code }, 0)),
);
assert.deepEqual(used.map((v) => v.http).sort(), [200, 409]);
const lastCard = (await admin()).cards.find(
  (v) => v.uid == null && !v.disabled,
);
await admin("voidCard", { id: lastCard.id, ...pw });
await other("redeem", { code: cards.secret.split("\n")[1] }, 409);
const credit = { currency: "CNY", amount: 567, key: randomUUID() };
await other("topup", credit);
await other("topup", credit);
assert.equal(
  (await other()).wallet.find((x) => x.currency === "CNY").balance,
  567,
);
const settings = {
  threshold: 90,
  bonus: 3,
  reward: 5,
  segment: "default",
  channel: "mail",
  ...pw,
};
await admin("policySettings", settings);
await other("checkin");
await other("checkin", {}, 409);
await admin("policySettings", { ...settings, bonus: 0 });
const id = (
  await admin("plan", {
    name: "限定",
    en: "Limited",
    price: 500,
    months: 1,
    quota: 256,
    devices: 1,
    speed: 1,
    group: "default",
    currency: "USD",
  })
).id;
await admin("catalog", {
  id,
  revision: 1,
  segment: "early",
  stock: 1,
  perUser: 1,
  category: "北",
  categoryEn: "North",
  rank: 5,
});
const raced = await Promise.all(
  [1, 2].map(() => other("order", { id, revision: 2, key: randomUUID() }, 0)),
);
assert.deepEqual(raced.map((x) => x.http).sort(), [200, 409]);
await other("cancel", { id: raced.find((x) => x.http === 200).id });
const order = await other("order", { id, revision: 2, key: randomUUID() });
await other("order", { id, revision: 2, key: randomUUID() }, 409);
const intent = await other("intent", order);
await other("confirm", { ...intent, amount: 1 }, 403);
await other("confirm", intent);
await other("confirm", intent);
await other("requestRefund", { ...order, note: "test refund" });
await admin("refund", { id: order.id, note: "return", ...pw });
assert.equal((await other()).refunds[0].status, "refunded");
assert.equal((await other()).services.length, 0);
await admin("catalog", { id, revision: 2, trial: true, segment: "early" });
await other("order", { id, revision: 3, key: randomUUID() }, 409);
const trial = make("user");
const trialPassword = randomUUID();
const trialEmail = randomUUID() + "@example.invalid";
await trial("code", { email: trialEmail, purpose: "register" });
await trial("register", {
  email: trialEmail,
  password: trialPassword,
  code: readFileSync(".local/verify/inbox.txt", "utf8")
    .trim()
    .split(" ")
    .at(-1),
});
assert.ok(!(await trial()).plans.some((x) => x.id === id));
await trial("order", { id, revision: 3, key: randomUUID() }, 409);
await admin("batch", {
  ids: String((await trial()).me[0].id),
  segment: "early",
  ...pw,
});
const first = await trial("order", { id, revision: 3, key: randomUUID() });
const trialIntent = await trial("intent", first);
assert.equal(trialIntent.amount, 0);
await trial("confirm", trialIntent);
await trial("device", { name: "Slow" });
const slow = await trial("profile", {
  node: 1,
  kind: "json",
  device: (await trial()).devices[0].id,
  password: trialPassword,
});
await wait(4200);
const start = performance.now();
const slowResponse = await fetch(slow.endpoint, {
  method: "POST",
  headers: {
    "X-Device": String(slow.device),
    Authorization: "Bearer " + slow.token,
  },
  signal: AbortSignal.timeout(16000),
});
assert.equal(slowResponse.status, 200);
assert.equal((await slowResponse.arrayBuffer()).byteLength, 1048576);
assert.ok(performance.now() - start >= 8100);
console.log("PASS 1 Mbps pacing for 1 MiB content");
await trial("order", { id, revision: 3, key: randomUUID() }, 409);
console.log(
  "PASS concurrent last unit, cancellation release, group eligibility, free trial and repeat denial",
);
console.log(
  "PASS segmented stock, concurrent gift redemption, top-up replay, check-in, signed checkout and refund",
);
async function waitForSync() {
  for (let attempt = 0; attempt < 60; attempt++) {
    if ((await user()).locations.some((n) => n.id === 1 && n.available)) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.fail("Node configuration was not applied");
}
await admin("metadata", {
  id: 1,
  rate: 150,
  rank: 1,
  capacity: 0,
  cost: 100,
  carrier: "local",
  region: "LAB",
  ...pw,
});
await user("device", { name: "PC-" + randomUUID().slice(0, 5) });
const device = (await user()).devices[0].id;
await other(
  "profile",
  { device, node: 1, kind: "json", password: otherPass },
  403,
);
await waitForSync();
const cfg = await user("profile", {
  device,
  node: 1,
  kind: "json",
  password: login.password,
});
assert.equal(cfg.endpoint, "http://127.0.0.1:4286/content");
const transfer = (id) =>
  fetch(cfg.endpoint, {
    method: "POST",
    headers: { "X-Device": String(id), Authorization: "Bearer " + cfg.token },
  });
await wait(4200);
assert.notEqual((await transfer(999999)).status, 200);
const response = await transfer(device);
assert.equal(response.status, 200);
assert.equal((await response.arrayBuffer()).byteLength, 1048576);
for (let i = 0; i < 14; i++) {
  if ((await user()).usage[0]?.source === "transfer") break;
  await wait(600);
}
const usage = (await user()).usage[0];
assert.equal(usage.raw_mib, 1);
assert.equal(usage.mib, 1.5);
const second = await transfer(device);
assert.equal(second.status, 200);
assert.equal((await second.arrayBuffer()).byteLength, 1048576);
for (let i = 0; i < 18; i++) {
  if ((await user()).usage.filter((x) => x.source === "transfer").length >= 2)
    break;
  await wait(500);
}
assert.equal((await user()).services[0].used, initial.services[0].used + 3);
assert.equal(usage.rate, 150);
assert.ok((await admin()).online.some((x) => x.uid === uid));
await admin("metadata", { id: 1, rate: 100, ...pw });
const sibling = (await user()).devices.find((d) => d.id !== device);
assert.ok(sibling);
await waitForSync();
const siblingProfile = await user("profile", {
  device: sibling.id,
  node: 1,
  kind: "json",
  password: login.password,
});
const yaml = await user("profile", {
  device,
  node: 1,
  kind: "yaml",
  password: login.password,
});
assert.ok(yaml.secret.includes("endpoint:"));
assert.notEqual((await transfer(device)).status, 200);
await wait(4200);
const useSibling = (id) =>
  fetch(siblingProfile.endpoint, {
    method: "POST",
    headers: {
      "X-Device": String(id),
      Authorization: "Bearer " + siblingProfile.token,
    },
  });
assert.notEqual((await useSibling(device)).status, 200);
const transfers = (state) =>
  state.usage.filter((x) => x.source === "transfer").length;
const beforeSibling = await user();
const liveSibling = await useSibling(sibling.id);
assert.equal(liveSibling.status, 200);
assert.equal((await liveSibling.arrayBuffer()).byteLength, 1048576);
// The client finishes reading before the node can publish its receipt.
// A second node must not claim this user's next transfer until settlement.
let settled = await user();
for (
  let i = 0;
  i < 30 && transfers(settled) === transfers(beforeSibling);
  i++
) {
  await wait(500);
  settled = await user();
}
assert.equal(
  transfers(settled),
  transfers(beforeSibling) + 1,
  "sibling transfer receipt",
);
assert.equal(
  settled.services[0].used,
  beforeSibling.services[0].used + 1,
  "sibling usage",
);
assert.ok(settled.devices.every((d) => !("profile_digest" in d)));
console.log(
  "PASS scoped profile, real 1 MiB loopback transfer, device checks, billing multiplier and credential revocation",
);
await admin("incident", { uid, note: "manual test" });
const incident = (await user()).incidents.find((x) => x.status === "open");
await other("appeal", { id: incident.id, note: "cross" }, 409);
await admin("decide", {
  id: incident.id,
  kind: "restricted",
  note: "check",
  ...pw,
});
await user("appeal", { id: incident.id, note: "appeal" });
await admin("decide", { id: incident.id, kind: "cleared", note: "ok", ...pw });
assert.equal(
  (await user()).incidents.find((x) => x.id === incident.id).status,
  "cleared",
);
await admin("testDelivery", pw);
for (const kind of [
  "watch",
  "dailyReport",
  "weeklyReport",
  "monthlyReport",
  "remind",
  "cleanup",
  "delivery",
])
  await admin("job", { kind, ...pw });
const state = await admin();
assert.ok(state.tasks.every((x) => x.runs > 0));
assert.ok(state.outbox.some((x) => x.status === "deliveredLocal"));
await admin("schedule", { kind: "delivery", enabled: true, amount: 1, ...pw });
const asset = {
  name: "说明",
  en: "Desktop",
  platform: "Windows",
  version: "1.2",
  link: "https://example.invalid/app",
  checksum: "a".repeat(64),
  text: "说明",
  guideEn: "Help",
};
await admin("asset", { ...asset, link: "http://example.invalid/test" }, 400);
await admin("asset", asset);
const assetID = (await user()).assets[0].id;
await admin("assetState", { id: assetID, enabled: false });
assert.ok(!(await user()).assets.some((x) => x.id === assetID));
await admin("snippet", asset);
assert.ok(!(await user()).assets.some((x) => x.kind === "snippet"));
await admin("assign", { id: initial.tickets[0].id, uid: state.me[0].id });
const oldName = state.settings[0].name;
await admin("branding", {
  name: "Sandbox",
  kind: "site",
  policy: "条款",
  policyEn: "Policy",
  notice: "回退",
  noticeEn: "Rollback",
  headline: "首页",
  headlineEn: "Hello",
  icon: "S",
  color: "#365C94",
  ...pw,
});
assert.equal((await user()).settings[0].name, "Sandbox");
assert.equal((await user()).settings[0].policy_en, "Policy");
await admin("rollbackBrand", pw);
assert.equal((await user()).settings[0].policy_en, state.settings[0].policy_en);
assert.equal((await user()).settings[0].notice, state.settings[0].notice);
assert.equal((await user()).settings[0].name, oldName);
await secondary(admin, user, pw, device, yaml);
const original = (await admin()).settings[0];
const site = {
  name: original.name,
  zone: original.timezone,
  color: original.color,
};
await admin("settings", {
  ...site,
  notice: "测试公告",
  noticeEn: "Test announcement",
});
const revision = (await user()).settings[0].notice_version;
await user("readNotice", { revision: revision - 1 });
assert.notEqual((await user()).me[0].notice_read, revision);
await user("readNotice", { revision });
assert.equal((await user()).me[0].notice_read, revision);
await admin("settings", {
  ...site,
  notice: "新版公告",
  noticeEn: "Updated announcement",
});
const nextEmail = randomUUID() + "@example.invalid";
await other("code", { purpose: "changeEmail", email: nextEmail });
await other("changeEmail", {
  email: nextEmail,
  password: otherPass,
  code: readFileSync(".local/verify/inbox.txt", "utf8")
    .trim()
    .split(" ")
    .at(-1),
});
await other("changePassword", {
  password: otherPass,
  newPassword: randomUUID(),
});
assert.equal((await other()).me[0].email, nextEmail);
console.log(
  "PASS incident and appeal, jobs and delivery, client URL validation, helpdesk, branding rollback and account changes",
);
