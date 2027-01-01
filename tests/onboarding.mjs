import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import { otp } from "./otp.mjs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
const baseURL = "http://127.0.0.1:4287";
import { freshName } from "../deploy/instance.mjs";
const dir = ".local/" + freshName() + "/";
const browser = await chromium.launch({
  channel: process.env.XP_CHROMIUM === "1" ? undefined : "chrome",
});
try {
  const a = await browser.newPage({ locale: "zh-CN", baseURL });
  a.setDefaultTimeout(9500);
  await a.goto("/admin");
  const fill = (page, k, v) => page.locator('[name="' + k + '"]').fill(v);
  const submit = (page) => page.locator("form .primary").click();
  const ownerPassword = randomUUID();
  await fill(a, "email", "local@example.invalid");
  await fill(a, "key", readFileSync(dir + "setup.txt", "utf8").trim());
  await submit(a);
  const factor = await a.locator(".secret code").textContent();
  await fill(a, "password", ownerPassword);
  await fill(a, "code", otp(factor));
  await submit(a);
  await a.getByRole("button", { name: "确认", exact: true }).click();
  await a.locator("nav").waitFor();
  await a.locator("nav").getByText("商品套餐").click();
  await a.getByRole("button", { name: "新增" }).click();
  await fill(a, "name", "远航");
  await fill(a, "en", "Voyage");
  await submit(a);
  await a.getByText("Voyage").waitFor();
  await a.locator("nav").getByText("系统维护").click();
  await a.getByRole("button", { name: "加密备份" }).click();
  await fill(a, "password", ownerPassword);
  await submit(a);
  await a
    .locator(".badge")
    .getByText("操作成功")
    .or(a.locator(".badge").filter({ hasText: "操作成功" }))
    .first()
    .waitFor({ timeout: 18000 });
  const p = await browser.newPage({
    locale: "en-US",
    baseURL,
    viewport: { width: 360, height: 800 },
  });
  p.setDefaultTimeout(9500);
  for (const url of ["/admin", "/dashboard"]) {
    await p.goto(url);
    await p.locator(".signin form").waitFor();
    assert.equal(await p.locator(".signin h2").innerText(), "Sign in");
    assert.equal(await p.locator("html").getAttribute("lang"), "en-US");
  }
  await p.goto("/pricing?lang=en-US");
  await p.getByRole("link", { name: "Choose plan" }).click();
  await p.locator("#send").waitFor();
  await p.goto("/dashboard");
  await p.getByRole("button", { name: "Sign up" }).click();
  await fill(p, "email", "phone@example.invalid");
  await fill(p, "password", randomUUID());
  await p.locator("#send").click();
  await p.locator("[role=status]").waitFor();
  await fill(
    p,
    "code",
    readFileSync(dir + "inbox.txt", "utf8")
      .trim()
      .split(" ")
      .at(-1),
  );
  await submit(p);
  await p.locator(".hero .primary").click();
  await p.locator(".plan button").click();
  await submit(p);
  await p.locator(".orderRow .primary").click();
  await submit(p);
  await p.locator(".orderRow .badge.ok").waitFor();
  await p.goto("/dashboard#portal");
  await p.locator(".hero h2").waitFor();
  assert.equal(await p.locator(".hero h2").textContent(), "Voyage");
  await p.screenshot({ path: ".local/onboard.png" });
  for (const [page, area] of [
    [p, "user"],
    [a, "admin"],
  ]) {
    if (await page.locator("button.toggle").isVisible())
      await page.locator("button.toggle").click();
    const path = "/api/" + area + "/action/logout";
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url() === baseURL + path),
      page.locator(".profile button").click(),
    ]);
    assert.equal(response.status(), 200);
    assert.deepEqual(response.request().postDataJSON(), {});
    await page.locator(".signin form").waitFor();
    const state = await page.request.get("/api/" + area + "/state");
    assert.equal(state.status(), 200);
    assert.equal((await state.json()).me?.length ?? 0, 0);
  }
  console.log(
    "PASS fresh Chinese owner + MFA → product + encrypted backup → English login pages → mobile registration → checkout → active service → user and admin logout",
  );
} finally {
  await browser.close();
}
