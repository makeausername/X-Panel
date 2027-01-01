import { chromium, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createHmac, randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
const { owner, secret, login } = JSON.parse(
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
const baseURL = "http://127.0.0.1:4285";
const browser = await chromium.launch({
  channel: process.env.XP_CHROMIUM === "1" ? undefined : "chrome",
});
const ctx = await browser.newContext({
  baseURL,
  locale: "en-US",
  reducedMotion: "reduce",
});
ctx.setDefaultTimeout(6000);
const errors = [],
  external = [];
ctx.on("page", (p) => p.on("pageerror", (err) => errors.push(err.message)));
await ctx.route("**/*", (route) => {
  if (new URL(route.request().url()).origin !== baseURL) {
    external.push("nonlocal request");
    return route.abort();
  }
  return route.continue();
});
const api = ctx.request,
  get = async (p) => (await api.get(p)).json();
const post = async (key, body = {}, code = 200) => {
  const r = await api.post("/api/admin/action/" + key, {
    headers: { "X-Panel": "local" },
    data: body,
  });
  const reply = await r.json();
  if (code)
    assert.equal(
      r.status(),
      code,
      key + " " + (reply.error ?? "") + " " + (reply.trace ?? ""),
    );
  return { ...reply, http: r.status() };
};
const state = () => get("/api/admin/state?studio=1"),
  live = () => get("/api/public/site");
// Pause only the storefront module so this assertion sees the actual first
// paint. A normal goto waits for the module and would miss the flash.
async function checkOpening(path, language, theme, width) {
  const page = await ctx.newPage();
  const gate = Promise.withResolvers();
  try {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/_astro/*.js", async (route) => {
      await gate.promise;
      await route.continue();
    });
    await page.goto(path + "?lang=" + language, { waitUntil: "commit" });
    const initial = page.locator("[data-first-paint]." + theme);
    await expect(initial.locator(".bar")).toHaveCSS("display", "flex");
    await expect(page.locator("#store nav")).toHaveCount(0);
    await expect(page.locator("#store > h1, #store > p")).toHaveCount(0);
    const title = page.locator("main h1");
    await expect(title).toBeVisible();
    const text = await title.innerText();
    const before = await title.boundingBox();
    gate.resolve();
    await expect(initial).toHaveCount(0);
    await expect(title).toHaveText(text);
    const after = await title.boundingBox();
    for (const dim of ["x", "y", "width", "height"]) {
      assert.ok(
        Math.abs(before[dim] - after[dim]) <= 1,
        [path, language, theme, width, dim, before[dim], after[dim]].join(" "),
      );
    }
  } finally {
    gate.resolve();
    await page.close();
  }
}
const pw = { password: owner.password };
let reset;
try {
  assert.equal((await api.get("/api/admin/state?studio=1")).status(), 403);
  await post("saveSite", {}, 401);
  if ((await post("login", { ...owner, code: otp() }, 0)).http !== 200) {
    await wait(31000);
    await post("login", { ...owner, code: otp() });
  }
  const initial = await state();
  reset = initial.history[0]?.id ?? 0;
  const d = initial.defaults;
  let revision = initial.revision;
  const publish = async (design) => {
    revision = (
      await post("publishSite", {
        revision,
        design: JSON.stringify(design),
        ...pw,
      })
    ).id;
  };
  const design = JSON.stringify({ ...d, name: "Private studio draft" });
  await post(
    "saveSite",
    { revision, design: JSON.stringify({ ...d, chat: "javascript:foo()" }) },
    400,
  );
  await post(
    "validateSite",
    { design: JSON.stringify({ ...d, name: "<svg>" }) },
    400,
  );
  await post("publishSite", { revision, design, password: randomUUID() }, 403);
  const saved = await post("saveSite", { revision, design });
  await post("saveSite", { revision, design }, 409);
  revision = saved.id;
  assert.equal((await state()).model.design.name, "Private studio draft");
  assert.notEqual((await live()).design.name, "Private studio draft");
  await publish({ ...d, enabled: false });
  assert.equal((await api.get("/api/public/site")).status(), 404);
  assert.equal((await api.get("/", { maxRedirects: 0 })).status(), 302);
  await publish({
    ...d,
    hidden: ["plans", "downloads", "coverage", "notice", "status"],
  });
  const hidden = await live();
  assert.ok(
    !(await (await api.get("/sitemap.xml")).text()).includes("/pricing"),
  );
  for (const k of [
    "plans",
    "clients",
    "regions",
    "health",
    "accounts",
    "draft",
    "nodes",
    "me",
    "history",
  ])
    assert.equal(hidden[k], undefined);
  assert.equal(hidden.base[0].notice, "");
  console.log(
    "PASS permissions, malicious imports, stale writes, reauthentication, draft isolation, disabled site and hidden sections",
  );
  const a = await ctx.newPage();
  await a.setViewportSize({ width: 1440, height: 960 });
  await a.goto("/admin#studio");
  await a.locator(".studio-pick.minimal").click();
  const frame = a.frameLocator(".studio-view iframe");
  await expect(frame.locator(".website.minimal")).toBeVisible();
  await a.locator(".studio-bar select").last().selectOption("en");
  await a.locator(".studio-bar button").nth(2).click();
  await expect(a.locator(".studio-view iframe")).toHaveCSS("width", "360px");
  await frame.locator("h1").click();
  await a.locator("fieldset input").first().fill("Travel further");
  await expect(frame.locator("h1")).toHaveText("Travel further");
  await a.locator("fieldset button").first().click();
  await a.locator("[data-block=faq] button").nth(1).click();
  await a.locator("[data-block=status] button").last().click();
  await a.locator("fieldset .btn").last().click();
  await a.locator("fieldset textarea").fill("A custom block");
  await a.locator(".studio-actions .btn").nth(-2).click();
  await expect(a.locator(".studio>p[role=status]")).toBeVisible();
  const draft = (await state()).model.design;
  assert.equal(draft.custom.at(-1).text.en, "A custom block");
  assert.equal(draft.layout[7], "faq");
  assert.equal(draft.hidden.includes("status"), false);
  assert.notEqual((await live()).design.copy.headline.en, "Travel further");
  await a.locator(".studio-actions .btn").last().click();
  await a.locator("[name=password]").fill(owner.password);
  await a.locator("footer button").click();
  await expect(a.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(async () => (await live()).design.copy.headline.en)
    .toBe("Travel further");
  const pub = (await state()).revision;
  revision = pub;
  await a.locator(".studio-tabs button").last().click();
  const dl = a.waitForEvent("download");
  await a.locator(".studio-controls fieldset .btn").first().click();
  const exported = await dl;
  await a.locator("input[type=file]").setInputFiles(await exported.path());
  await expect(a.locator(".studio>p[role=status]")).toBeVisible();
  await a.locator(".studio-tabs button").first().click();
  await a.locator(".studio-pick.enterprise").click();
  await a.locator(".studio-bar button").first().click();
  await expect(frame.locator(".website.enterprise")).toBeVisible();
  await expect
    .poll(() =>
      a.locator(".studio-view iframe").evaluate((el) => {
        const b = el.getBoundingClientRect(),
          p = el.parentElement.getBoundingClientRect();
        return b.left >= p.left - 1 && b.right <= p.right + 1 && b.width > 300;
      }),
    )
    .toBe(true);
  await a.screenshot({ path: ".local/studio.png" });
  await a.locator(".studio-tabs button").nth(2).click();
  const picture = await a.locator(".studio-pick").count();
  assert.equal(picture, 0);
  const png = await a.locator(".top h1").screenshot();
  await a
    .locator("fieldset input[type=file]")
    .first()
    .setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png });
  await expect(a.locator(".studio-file img")).toHaveCount(1);
  await a.locator(".studio-actions .btn").nth(-2).click();
  await expect(a.locator(".studio>p[role=status]")).toBeVisible();
  const withLogo = await state();
  revision = withLogo.revision;
  assert.ok(withLogo.model.design.logo.startsWith("data:image/png;base64,"));
  await publish(withLogo.model.design);
  assert.equal(
    (await api.get("/site-icon")).headers()["content-type"],
    "image/png",
  );
  await a.close({ runBeforeUnload: false });
  console.log(
    "PASS interactive editor, iframe, device, bilingual copy, reordering, visibility, custom block, draft, publish and JSON round trip",
  );
  const p = await ctx.newPage();
  const plan = (await state()).model.plans.find((x) => !x.sold && !x.trial);
  assert.ok(plan);
  for (const theme of ["aurora", "minimal", "enterprise"]) {
    const copy = structuredClone(d.copy);
    copy.title.en = "Network & Travel";
    copy.description.en = "Set up on any device";
    await publish({
      ...d,
      theme,
      copy,
      featured: plan.id,
      order: [plan.id],
      domain: "example.invalid",
    });
    for (const language of ["en-US", "zh-CN"]) {
      for (const width of [390, 1440]) {
        await checkOpening("/", language, theme, width);
        await checkOpening("/docs", language, theme, width);
      }
      for (const width of [1440, 768, 360]) {
        await p.setViewportSize({ width, height: 920 });
        await p.goto("/?lang=" + language);
        await expect(p.locator(".website." + theme)).toBeVisible();
        await expect(p.locator("html")).toHaveAttribute("lang", language);
        await expect(p.locator(".products article").first()).toHaveClass(
          "featured",
        );
        if (language === "en-US")
          await expect(p).toHaveTitle("Network & Travel");
        assert.equal(
          await p.locator("link[rel=canonical]").getAttribute("href"),
          "https://example.invalid/?lang=" + language,
        );
        assert.ok(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          theme + " " + width,
        );
        if (width !== 768)
          await p.screenshot({
            path: ".local/" + theme + width + language + ".png",
          });
        if (width === 360) {
          await p.locator(".hamb").click();
          await expect(p.locator("nav")).toBeVisible();
        }
      }
    }
    console.log(
      "PASS " + theme + " desktop, tablet, mobile in Chinese and English",
    );
  }
  for (const path of ["/pricing", "/download", "/docs", "/status", "/terms"]) {
    await p.goto(path + "?lang=en-US");
    await expect(p.locator("main h1")).toHaveCount(1);
    await expect(p.locator("main h1")).toBeVisible();
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      path,
    );
    if (path === "/docs") {
      await p.getByRole("searchbox").fill("unfindable-qa");
      await expect(p.getByText(/No articles match/)).toBeVisible();
    }
    if (path === "/download") {
      await p.getByRole("button", { name: "iOS" }).click();
      await expect(p.getByRole("button", { name: "iOS" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    }
  }
  const noJS = await browser.newPage({ baseURL, javaScriptEnabled: false });
  await noJS.goto("/pricing?lang=en-US");
  await expect(
    noJS.locator("#store .basic h2").filter({ hasText: plan.en }).first(),
  ).toBeVisible();
  await expect(noJS.locator("#store nav a[href^='/docs']")).toBeVisible();
  await noJS.close();
  const sitemap = await (await api.get("/sitemap.xml")).text();
  assert.equal(sitemap.match(/<loc>/g).length, 12);
  assert.ok(!sitemap.includes("/admin"));
  assert.equal(
    (await api.get("/?ref=12", { maxRedirects: 0 })).headers().location,
    "/register?ref=12",
  );
  await p.goto("/pricing?lang=en-US");
  await p.locator("[data-plan]").first().click();
  await p.locator("[name=email]").fill(randomUUID() + "@example.invalid");
  await p.locator("[name=password]").fill(randomUUID());
  await p.locator("#send").click();
  await p.locator("[role=status]").waitFor();
  await p
    .locator("[name=code]")
    .fill(
      readFileSync(".local/verify/inbox.txt", "utf8").trim().split(" ").at(-1),
    );
  await p.locator("form .primary").click();
  await expect(p.getByRole("dialog")).toContainText(plan.en);
  assert.equal((await get("/api/user/state")).orders.length, 0);
  await p.locator("footer button").click();
  await expect(p.locator(".orderRow").first()).toBeVisible();
  assert.equal((await get("/api/user/state")).orders[0].status, "pending");
  await p.goto("/login?plan=" + plan.id + "&rev=999999");
  await expect(p.locator(".plan").first()).toBeVisible();
  assert.equal((await get("/api/user/state")).orders.length, 1);
  await ctx.clearCookies({ name: "xp_user" });
  await p.goto("/login?lang=en-US&plan=" + plan.id + "&rev=" + plan.revision);
  await p.locator("[name=email]").fill(login.email);
  await p.locator("[name=password]").fill(login.password);
  await p.locator("form .primary").click();
  await expect(p.getByRole("dialog")).toContainText(plan.en);
  await post("restoreSite", { revision, id: pub, ...pw });
  assert.equal((await live()).design.copy.headline.en, "Travel further");
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log(
    "PASS SEO, catalog, downloads, search, invitations, signup, login, explicit checkout, stale selection and historical restore",
  );
} finally {
  try {
    if (reset !== undefined)
      await post("restoreSite", {
        revision: (await state()).revision,
        id: reset,
        ...pw,
      });
  } finally {
    await browser.close();
  }
}
