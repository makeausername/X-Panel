import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { otp } from "./otp.mjs";
import { verifyStreams } from "./streams.mjs";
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
const started = Date.now();
const config = original.policySettings[0],
  policy = original.settings[0];
const rules = (values = {}) =>
  admin("businessPolicy", {
    ...pw,
    kind: policy.profile_mode,
    hours: policy.refresh_hours,
    remaining: policy.invite_limit,
    days: policy.invite_days,
    ...values,
  });
const setPolicy = (options = {}) =>
  admin("policySettings", {
    ...pw,
    bonus: config.bonus,
    reward: config.reward,
    threshold: config.threshold,
    segment: config.signup_group,
    inviteOnly: config.signup_invite,
    firstOnly: config.first_only,
    rewardDays: config.reward_days,
    channel: config.channels,
    ...options,
  });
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
const eventually = async (fn) => {
  for (let i = 0; i < 35; i++) {
    if (await fn()) return;
    await wait(500);
  }
  assert.fail("timeout waiting for " + String(fn).slice(0, 80));
};
try {
  await setPolicy({
    reward: 10,
    firstOnly: true,
    rewardDays: 0,
    inviteOnly: false,
  });
  const { c: parent, password: parentPW } = await signup();
  const old = (await parent()).inviteCode;
  assert.ok(old.length === 33);
  await parent("rotateInvite", { password: parentPW });
  const code = (await parent()).inviteCode;
  assert.ok(old !== code);
  await setPolicy({
    reward: 10,
    firstOnly: true,
    rewardDays: 0,
    inviteOnly: true,
  });
  const { c: user, password } = await signup(code, old);
  assert.equal((await parent()).invites, 1);
  const item = await admin("plan", {
    name: "运营验证",
    en: "Business",
    level: 2,
    price: 1234,
    months: 1,
    quota: 10,
    devices: 3,
    speed: 100,
    group: "default",
    currency: "USD",
  });
  const req = { id: item.id, revision: 1, key: randomUUID() };
  const order = await user("order", req);
  await user("order", { ...req, coupon: "another" }, 409);
  const stale = await user("order", { ...req, key: randomUUID() });
  await setPolicy({ firstOnly: true, rewardDays: 30, inviteOnly: true });
  await Promise.all([user("pay", order), user("pay", order)]);
  assert.equal((await user()).services[0].level, 2);
  await user("pay", stale, 409);
  await user("cancel", stale);
  assert.equal((await parent()).rewardTotals[0].total, 123);
  assert.equal((await parent()).conversions, 1);
  const next = await user("order", { ...req, key: randomUUID() });
  await user("pay", next);
  assert.equal((await parent()).dayCredits.length, 0);
  await admin("refund", { id: next.id, note: "return", ...pw });
  const { c: second } = await signup(code, String((await parent()).me[0].id));
  const dayOrder = await second("order", { ...req, key: randomUUID() });
  await second("pay", dayOrder);
  assert.equal((await parent()).dayCredits[0].total, 30);
  const purchase = await parent("order", { ...req, key: randomUUID() });
  await parent("pay", purchase);
  const term = (await parent()).services[0];
  assert.ok(Date.parse(term.ends) - Date.parse(term.starts) >= 58 * 86400000);
  const { c: third } = await signup(code);
  const thirdOrder = await third("order", { ...req, key: randomUUID() });
  await third("pay", thirdOrder);
  await parent("claimDays", { password: parentPW });
  await parent("claimDays", { password: parentPW }, 409);
  const extended = (await parent()).services[0];
  assert.equal(
    Date.parse(extended.ends) - Date.parse(term.ends),
    30 * 86400000,
  );
  assert.equal(extended.cycle_start, term.cycle_start);
  await admin("refund", { ...dayOrder, note: "held", ...pw }, 409);
  await admin("refund", { ...purchase, note: "return", ...pw });
  await admin("refund", { ...dayOrder, note: "return", ...pw });
  await admin("refund", { ...thirdOrder, note: "return", ...pw });
  assert.equal((await parent()).dayCredits.length, 0);
  console.log(
    "PASS invitation rotation, immutable paid policy, first-only rewards, extra days and reversals",
  );
  await client()("qr", { kind: "connect" }, 403);
  await user("qr", { kind: "connect" });
  await user("qr", { kind: "invite" });
  await user("qr", { kind: "private" }, 403);
  await user("feed", { name: "   ", password }, 400);
  assert.equal((await user()).devices.length, 0);
  // The first probe can precede listener startup. Wait on read-only
  // eligibility rather than retrying a device issuance.
  await eventually(async () =>
    (await user()).locations?.some(
      (n) => n.available && n.multi && (!process.env.XP_XRAY || n.native_ready),
    ),
  );
  const firstFeed = await user("feed", { name: "Demo", password });
  assert.ok(firstFeed.device > 0);
  assert.ok((await parent()).referralDays.some((day) => day.joined > 0));
  const device = (await user()).devices[0].id;
  await parent("feed", { device, password: parentPW }, 403);
  const feed = await user("feed", { device, password });
  assert.equal(feed.url, base + "/api/user/subscription");
  const resumed = await user("feed", { device, password, kind: "resume" });
  assert.ok(resumed.secret === feed.secret && resumed.token === feed.token);
  const details = (await user()).devices[0];
  assert.ok(details.reusable && !("feed_nonce" in details));
  await parent("feed", { device, password: parentPW, kind: "resume" }, 403);
  await user("feed", { device, password: randomUUID(), kind: "resume" }, 403);
  async function pull(secret = feed.secret, status = 200) {
    const r = await fetch(feed.url, {
      headers: { Authorization: "Bearer " + secret },
    });
    assert.equal(r.status, status);
    assert.ok(r.headers.get("Cache-Control").includes("no-store"));
    return r.json();
  }
  await pull("x".repeat(64), 403);
  await pull(firstFeed.secret, 403);
  assert.equal(firstFeed.device, device);
  const probe = await user("profile", {
    password,
    device,
    node: feed.nodes[0].id,
    kind: "json",
  });
  const sub = await pull();
  assert.ok(sub.token === probe.token);
  await rules({ kind: "region", hours: 8 });
  const live = await fetch(feed.url + "?format=mihomo-live", {
    headers: { Authorization: "Bearer " + feed.secret },
  });
  assert.equal(live.status, 200);
  assert.ok((await live.text()).includes("28800"));
  await rules();
  assert.ok(sub.token !== feed.secret && sub.token === (await pull()).token);
  assert.equal(sub.device, device);
  assert.equal(sub.nodes[0].endpoint, "http://127.0.0.1:4286/content");
  const post = async (length = 0, requested = 0) =>
    fetch(sub.nodes[0].endpoint, {
      method: "POST",
      headers: {
        "X-Device": String(device),
        ...(requested ? { "X-Transfer-Bytes": String(requested) } : {}),
        Authorization: "Bearer " + sub.token,
      },
      body: length ? Buffer.alloc(length) : undefined,
    });
  await wait(4200);
  assert.equal((await post(2048)).status, 400);
  assert.equal((await post(1048576)).status, 204);
  await eventually(async () => (await user()).traffic[0]?.uploaded === 1);
  assert.equal((await pull()).used_hundredths, sub.nodes[0].rate);
  const res = await post();
  assert.equal(res.status, 200);
  assert.equal((await res.arrayBuffer()).byteLength, 1048576);
  await eventually(async () => (await user()).usage.length === 2);
  const state = await user();
  assert.equal(
    state.traffic.reduce((n, x) => n + x.raw_mib, 0),
    2,
  );
  assert.equal(state.usage[0].device, device);
  assert.equal(state.services[0].billed, (2 * sub.nodes[0].rate) / 100);
  assert.ok(!JSON.stringify(state).includes(feed.secret));
  assert.equal((await post(0, 1048577)).status, 400);
  assert.equal((await post(100, 101)).status, 400);
  assert.equal((await post(30001, 30001)).status, 204);
  await eventually(async () => (await user()).usage.length === 3);
  const small = await post(0, 50003);
  assert.equal(small.status, 200);
  assert.equal((await small.arrayBuffer()).byteLength, 50003);
  await eventually(async () => (await user()).usage.length === 4);
  const measured = await user();
  const bytes = 2097152 + 30001 + 50003;
  assert.equal(
    measured.traffic.reduce((n, x) => n + x.raw_bytes, 0),
    bytes,
  );
  assert.equal(measured.usage[0].raw_bytes, 50003);
  assert.equal((await pull()).weighted_bytes, bytes * sub.nodes[0].rate);
  assert.ok(
    Math.abs(
      measured.services[0].billed - (bytes * sub.nodes[0].rate) / 104857600,
    ) < 1e-10,
  );
  const persistent = {
    platform: "iOS",
    kind: "shadowrocket",
    transport: "vless",
    password,
  };
  const [shared, duplicate] = await Promise.all([
    user("prepareSubscription", persistent),
    user("prepareSubscription", { ...persistent, platform: "Android" }),
  ]);
  assert.ok(
    shared.url === duplicate.url &&
      shared.device === duplicate.device &&
      !shared.secret &&
      !shared.token,
  );
  const previous = await fetch(shared.url);
  assert.equal(previous.status, 200);
  const renewal = await user("order", { ...req, key: randomUUID() });
  await user("pay", renewal);
  const paid = (await user()).services[0];
  assert.ok(Date.parse(paid.paid_until) > Date.parse(paid.ends));
  const renewed = await fetch(shared.url);
  assert.equal(renewed.status, 200);
  assert.ok(
    Date.parse(renewed.headers.get("x-subscription-expires")) >
      Date.parse(previous.headers.get("x-subscription-expires")),
  );
  assert.ok((await renewed.text()) === (await previous.text()));
  await user("remove", { id: shared.device }, 403);
  await user("remove", { id: shared.device, password });
  assert.equal((await fetch(shared.url)).status, 403);
  assert.equal(paid.billed, measured.services[0].billed);
  assert.equal(paid.cycle_start, state.services[0].cycle_start);
  await admin("refund", { ...order, note: "wrong order", ...pw }, 409);
  await admin("refund", { ...renewal, note: "return", ...pw });
  const update = {
    id: item.id,
    revision: 1,
    en: "Business",
    name: "运营验证",
    price: 1234,
    months: 1,
    quota: 10,
    devices: 3,
    speed: 100,
    group: "default",
    currency: "USD",
    ...pw,
  };
  await admin("plan", { ...update, level: 1 });
  assert.equal((await user()).services[0].level, 2);
  await user("order", { ...req, revision: 2, key: randomUUID() }, 409);
  await admin("plan", { ...update, revision: 2 });
  assert.equal((await user()).plans.find((p) => p.id === item.id).level, 1);
  console.log(
    "PASS service level snapshot, implicit downgrade denied and legacy edit",
  );
  async function review(batch, checkHeld) {
    const decision = {
      id: feed.nodes[0].id,
      batch,
      confirmed: 0,
      note: "isolated test, no bytes written",
      ...pw,
    };
    await admin("reconcileStream", decision, 409);
    const { Client } = await import("pg");
    const db = new Client({
      host: "127.0.0.1",
      port: 55835,
      user: "xpanel",
      database: "postgres",
      password: readFileSync(dir + "pg.txt", "utf8").trim(),
    });
    await db.connect();
    try {
      const edge = await db.query(
        "select xp_node_start(31,'2024-02-29 00:00:00+00')='2024-02-29 00:00:00+00' and xp_node_start(31,'2023-03-15 00:00:00+00')='2023-02-28 00:00:00+00' ok",
      );
      assert.ok(edge.rows[0].ok);
      assert.equal(
        (
          await db.query(
            "update transfers set expires=now()-interval '1 second' where batch=$1 and node=$2 and completed is null",
            [batch, decision.id],
          )
        ).rowCount,
        1,
      );
    } finally {
      await db.end();
    }
    await checkHeld();
    assert.ok((await admin()).unconfirmed.some((x) => x.batch === batch));
    await admin("reconcileStream", { ...decision, confirmed: undefined }, 400);
    await admin("reconcileStream", decision);
    await admin("reconcileStream", decision, 409);
    assert.ok(
      (await admin()).unconfirmed.find((x) => x.batch === batch).reviewer,
    );
    console.log(
      "PASS month-end, overdue reservation, finance evidence and conflict",
    );
  }
  await checkImports({ user, password, parent, parentPW, device, feed });
  const replay = await verifyStreams({
    feed,
    user,
    eventually,
    device,
    review,
  });
  const roll = (await user()).rollups;
  assert.ok(roll.some((x) => x.dimension === "hourUTC" && x.bytes > 0));
  assert.ok(roll.some((x) => x.dimension === "protocol" && x.billed > 0));
  assert.ok(!roll.some((x) => x.dimension === "user"));
  await user("revokeDevice", { password, device });
  await user("feed", { device, password, kind: "resume" }, 403);
  await replay();
  await pull(feed.secret, 403);
  assert.notEqual((await post()).status, 200);
  await checkPersistent({ user, password, device, parent, parentPW, order });
  await admin("refund", { ...order, note: "return", ...pw });
  assert.equal((await parent()).rewardTotals[0].total, 0);
  assert.equal((await parent()).conversions, 0);
  console.log(
    "PASS subscription refresh, access isolation, upload/download, daily totals and revocation",
  );
  // The combined subscription and wallet suites exceed 120 POSTs.
  // Start the next fixture in a fresh window without retrying any writes.
  await wait(Math.max(0, started + 61000 - Date.now()));
  await rules({ remaining: 1, days: 1 });
  await parent("rotateInvite", { password: parentPW });
  const fresh = (await parent()).inviteCode;
  const { c: buyer } = await signup(fresh);
  await signup(fresh, "", true);
  assert.equal((await parent()).invitation[0].active, false);
  await parent("rotateInvite", { password: parentPW });
  const buyerID = (await buyer()).me[0].id;
  await admin("credit", {
    id: buyerID,
    amount: 6000,
    currency: "USD",
    note: "isolated wallet",
    ...pw,
  });
  const half = await admin("plan", {
    ...update,
    id: 0,
    months: 6,
    resetDay: -1,
  });
  const preview = await buyer("quote", { id: half.id, revision: 1 });
  assert.equal(preview.amount, 1234);
  const buy = () =>
    buyer("order", { id: half.id, revision: 1, key: randomUUID() });
  const bill = await buy(),
    part = { ...bill, key: randomUUID(), amount: 123 };
  await user("deposit", part, 403);
  await Promise.all([buyer("deposit", part), buyer("deposit", part)]);
  await buyer("deposit", { ...part, amount: 122 }, 409);
  const funds = async () =>
    (await buyer()).wallet.find((x) => x.currency === "USD").balance;
  assert.equal(await funds(), 5877);
  assert.equal((await buyer()).services.length, 0);
  await buyer("cancel", bill);
  await buyer("deposit", part);
  assert.equal(await funds(), 6000);
  for (const channel of ["pay", "balance"]) {
    const next = await buy();
    await buyer("deposit", { ...next, amount: 400, key: randomUUID() });
    if (channel === "pay")
      assert.equal((await buyer("intent", next)).amount, 834);
    await buyer(channel, next);
    const active = (await buyer()).services[0];
    assert.equal(active.effective.reset_day, -1);
    assert.equal(active.cycle_start, active.starts);
    await admin("refund", { ...next, note: "reverse instalment", ...pw });
    await admin("refund", { ...next, note: "duplicate", ...pw });
    assert.equal(await funds(), 6000);
  }
  console.log(
    "PASS diagnostic preservation, policy, reports, six months, partial wallet replay, mixed refunds",
  );
} finally {
  await rules();
  await setPolicy();
}

// Fixture only. Never write an import URL, QR payload or file body to logs.
async function checkPersistent({
  user,
  password,
  device,
  parent,
  parentPW,
  order,
}) {
  const args = { platform: "iOS", kind: "auto", transport: "vless", password };
  const issue = (data = {}, status = 200) =>
    user("prepareSubscription", { ...args, ...data }, status);
  await issue({ password: randomUUID() }, 403);
  const main = await issue({ device });
  assert.ok(
    main.url.startsWith(base + "/sub/") &&
      main.qr.startsWith("iVBOR") &&
      main.device === device,
  );
  const uid = (await user()).me[0].id;
  const read = async (url = main.url, status = 200, ua = "Shadowrocket") => {
    const res = await fetch(url, {
      redirect: "manual",
      headers: { "User-Agent": ua },
    });
    assert.equal(res.status, status);
    assert.ok(
      !res.headers.has("location") &&
        res.headers.get("cache-control").includes("no-store"),
    );
    if (status === 200) {
      assert.ok(
        /^upload=\d+; download=\d+; total=10485760; expire=\d+$/.test(
          res.headers.get("subscription-userinfo"),
        ),
      );
      assert.ok(
        Number(res.headers.get("profile-update-interval")) >= 1 &&
          res.headers.has("profile-title"),
      );
    }
    if (status === 429) assert.equal(res.headers.get("retry-after"), "60");
    return res.text();
  };
  const initial = await read();
  assert.ok(Buffer.from(initial, "base64").toString().includes("vless://"));
  for (const [ua, kind] of [
    ["Shadowrocket", "shadowrocket"],
    ["v2rayNG", "v2rayng"],
    ["OpenClash", "openclash"],
    ["Mihomo", "clash"],
    ["sing-box", "singbox"],
  ]) {
    const direct = await read(main.url + "/" + kind, 200, "unknown");
    assert.ok(direct === (await read(main.url, 200, ua)));
  }
  await read(main.url + "/clash?format=singbox", 403);
  await read(main.url + "/provider", 403);
  await read(main.url + "/", 404);
  await read(main.url + "?node=999999999", 409);
  await parent(
    "prepareSubscription",
    { ...args, device, password: parentPW },
    403,
  );
  const separate = await issue({
    purpose: "separate",
    key: randomUUID().replaceAll("-", ""),
    kind: "mihomo-live",
  });
  assert.ok(
    separate.device !== main.device &&
      (await read(separate.url)).includes("proxy-providers:"),
  );
  await user("revokeDevice", { device: separate.device, password });
  await read(separate.url, 403);
  const pause = { id: uid, note: "test pause", enabled: true, ...pw };
  await admin("pauseSubscription", { ...pause, password: randomUUID() }, 403);
  await admin("pauseSubscription", pause);
  await read(main.url, 403);
  await admin("pauseSubscription", { ...pause, enabled: false });
  const { Client } = await import("pg");
  const db = new Client({
    host: "127.0.0.1",
    port: 55835,
    user: "xpanel",
    database: "postgres",
    password: readFileSync(dir + "pg.txt", "utf8").trim(),
  });
  await db.connect();
  try {
    await db.query(
      "update devices set verified_until=now()-interval '1 day',import_until=now()-interval '1 day' where id=$1",
      [device],
    );
    await issue({ accepted: true, device, password: "" }, 403);
    assert.ok((await read()) === initial);
    // Modify only the loopback fixture. Preserve the original timestamp
    // exactly, including at month-end, even if the assertion fails.
    const prior = (
      await db.query("select ends::text from periods where oid=$1", [order.id])
    ).rows[0];
    try {
      await db.query(
        "update periods set ends=now()-interval '1 second' where oid=$1",
        [order.id],
      );
      await read(main.url, 403);
    } finally {
      await db.query("update periods set ends=$1 where oid=$2", [
        prior.ends,
        order.id,
      ]);
    }
    const local = (
      await db.query(
        "select id,display_name from nodes where port=4286 and enrolled and not revoked order by id limit 1",
      )
    ).rows[0];
    try {
      await db.query(
        "update nodes set display_name='RefreshProbe' where id=$1",
        [local.id],
      );
      assert.ok(
        Buffer.from(await read(), "base64")
          .toString()
          .includes("RefreshProbe"),
      );
    } finally {
      await db.query("update nodes set display_name=$1 where id=$2", [
        local.display_name,
        local.id,
      ]);
    }
    assert.ok((await read()) === initial);
    await db.query(
      "update devices set sub_window=now(),sub_hits=59 where id=$1",
      [device],
    );
    await read();
    await read(main.url, 429);
    assert.ok((await user()).devices.find((d) => d.id === device).sub_limited);
    await db.query(
      "update devices set sub_window=now()-interval '2 minutes' where id=$1",
      [device],
    );
  } finally {
    await db.end();
  }
  assert.ok((await issue()).url === main.url && (await read()) === initial);
  const another = await issue({ device: separate.device, kind: "clash" });
  await read(another.url);
  await read(separate.url, 403);
  const legacy = await user("feed", { kind: "resume", password, device });
  const ticket = await user("prepareImport", {
    ...args,
    device,
    kind: "v2ray",
  });
  await user("resetSubscription", { password: randomUUID() }, 403);
  await read();
  await user("resetSubscription", { password });
  await read(another.url, 403);
  await read(main.url, 403);
  await read(ticket.url, 403);
  assert.equal(
    (
      await fetch(legacy.url, {
        headers: { Authorization: "Bearer " + legacy.secret },
      })
    ).status,
    403,
  );
  const updated = await issue();
  assert.ok(
    updated.url !== main.url &&
      updated.device === device &&
      (await read(updated.url)) !== initial,
  );
  await read(main.url, 403);
  await read(ticket.url, 403);
  console.log(
    "PASS stable primary, client formats, renewal, expiry, headers, isolation, rate, pause and reset",
  );
}

async function checkImports({
  user,
  password,
  parent,
  parentPW,
  device,
  feed,
}) {
  const key = randomUUID().replaceAll("-", "");
  const args = {
    platform: "Android",
    kind: "mihomo-live",
    transport: "vless",
    password,
    key,
  };
  const issue = (v = {}, status = 200) =>
    user("prepareImport", { ...args, ...v }, status);
  await issue({ password: randomUUID() }, 403);
  await issue({ platform: "other" }, 400);
  await issue({ device, accepted: true, password: "" }, 403);
  await issue({ kind: "provider" }, 400);
  const a = await issue();
  assert.ok(
    a.device !== device &&
      a.url.startsWith(base + "/api/user/import/") &&
      a.qr.startsWith("iVBOR") &&
      !a.secret &&
      !a.token &&
      a.ttl === 600,
  );
  const read = async (url, status = 200) => {
    const r = await fetch(url, { redirect: "error" });
    assert.equal(r.status, status);
    assert.ok(r.headers.get("cache-control").includes("no-store"));
    return r.text();
  };
  const live = await read(a.url);
  assert.ok(
    live.includes("proxy-providers:") &&
      live.includes("Authorization:") &&
      !live.includes(feed.secret),
  );
  await read(a.url + "?format=json", 403);
  await parent(
    "prepareImport",
    { ...args, password: parentPW, device: a.device },
    403,
  );
  const b = await issue({ kind: "sing-box" });
  assert.equal(b.device, a.device);
  await read(a.url, 403);
  assert.ok(JSON.parse(await read(b.url)).outbounds.length > 0);
  const c = await issue({
    accepted: true,
    device: a.device,
    password: "",
    kind: "v2ray",
  });
  assert.ok(
    Buffer.from(await read(c.url), "base64")
      .toString()
      .includes("vless://"),
  );
  const { Client } = await import("pg");
  const db = new Client({
    host: "127.0.0.1",
    port: 55835,
    user: "xpanel",
    database: "postgres",
    password: readFileSync(dir + "pg.txt", "utf8").trim(),
  });
  await db.connect();
  try {
    assert.equal(
      (
        await db.query(
          "update devices set import_until=now()-interval '1 second',verified_until=now()-interval '1 second' where id=$1 and uid=$2",
          [a.device, (await user()).me[0].id],
        )
      ).rowCount,
      1,
    );
  } finally {
    await db.end();
  }
  await read(c.url, 403);
  await issue({ accepted: true, device: a.device, password: "" }, 403);
  const other = await issue({ platform: "iOS" });
  assert.notEqual(other.device, a.device);
  await issue({ platform: "Router" }, 409);
  await user("revokeDevice", { device: other.device, password });
  await read(other.url, 403);
  await user("remove", { id: other.device });
  await user("remove", { id: a.device });
  assert.equal((await user()).devices.length, 1);
  console.log(
    "PASS browser enrollment, platform separation, ticket scope, QR, auth expiry, quota and revocation",
  );
}
