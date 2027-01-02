import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { createHmac } from "node:crypto";
const { owner, secret, login } = JSON.parse(
  fs.readFileSync(".local/verify/browser.json", "utf8"),
);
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
test("invitation, password purpose and refresh", async ({ page }) => {
  const code = "i" + "f".repeat(32);
  await page.goto("/register?ref=" + code + "&lang=en-US");
  await expect(page.locator("[name=uidOpt]")).toHaveValue(code);
  await page.goto("/register?ref=42&lang=en-US");
  await expect(page.locator("[name=uidOpt]")).toHaveValue("42");
  await expect(page.locator("[name=password]")).toHaveAttribute(
    "autocomplete",
    "new-password",
  );
  await page.locator(".between button").first().click();
  await expect(page).toHaveURL(/\/login\?ref=42/);
  await page.reload();
  await expect(page.locator("[name=password]")).toHaveAttribute(
    "autocomplete",
    "current-password",
  );
  await page.locator(".between button").first().click();
  await expect(page.locator("[name=uidOpt]")).toHaveValue("42");
});
for (const scope of ["user", "admin"]) {
  test(scope + " bilingual routes + layout", async ({ page }) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const admin = scope === "admin";
    const url = admin ? "/admin" : "/dashboard";
    const account = admin ? owner : login;
    await page.goto(url);
    await expect(page.locator("form")).toBeVisible();
    await page.screenshot({ path: ".local/signin.png" });
    await page.locator("[name=email]").fill(account.email);
    await page.locator("[name=password]").fill(account.password);
    if (admin) await page.locator("[name=code]").fill(otp(secret));
    await page.locator("form .primary").click();
    if (admin) {
      await page.locator("nav,[role=alert]").first().waitFor();
      if (await page.locator("[role=alert]").count()) {
        await page.waitForTimeout(31000);
        await page.locator("[name=code]").fill(otp(secret));
        await page.locator("form .primary").click();
      }
    }
    await expect(page.locator("nav")).toBeVisible();
    const announcement = page.getByRole("dialog");
    const shown =
      !admin &&
      (await announcement.waitFor({ timeout: 1800 }).then(
        () => true,
        () => false,
      ));
    if (!admin && process.env.XP_EXPECT_NOTICE === "1")
      expect(shown).toBe(true);
    if (shown) {
      await expect(page.getByRole("dialog")).toContainText(
        /新版公告|Updated announcement/,
      );
      await page.locator("footer button").click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.reload();
      await expect(page.locator("nav")).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
    await page.setViewportSize({ width: 375, height: 812 });
    const toggle = page.locator("button.toggle");
    await toggle.click();
    await expect(page.locator("aside input")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.locator("aside :focus")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(toggle).toBeFocused();
    await page.setViewportSize({ width: 1280, height: 900 });
    if (admin) {
      await page.locator("nav button").nth(18).click();
      await page.locator("nav button").nth(19).click();
      await page.locator(".studio-pick.enterprise").click();
      await page.locator(".studio-pick.minimal").click();
      page.once("dialog", (d) => d.dismiss());
      await page.goBack();
      await expect(page.locator(".studio-pick.minimal")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      page.once("dialog", (d) => d.accept());
      await page.goBack();
      await expect(page.locator(".studio")).toHaveCount(0);
      // The old editor disappears before the destination query resolves.
      // Assert that back navigation actually returned to branding.
      await expect(page).toHaveURL(/#branding$/);
      await expect(page.locator("nav button").nth(18)).toHaveAttribute(
        "aria-current",
        "page",
      );
    }
    if (!admin) {
      await page.route("**/api/user/state?view=notice", async (route) => {
        const response = await route.fetch(),
          json = await response.json();
        json.events = [
          {
            kind: "redeem",
            message: "10000 CNY",
            id: 1,
            created: new Date().toISOString(),
          },
          {
            kind: "credit",
            message: "-2500 USD",
            id: 2,
            created: new Date().toISOString(),
          },
        ];
        await route.fulfill({ response, json });
      });
      await page.reload();
      await page.locator("nav button").nth(7).click();
      await expect(page.locator(".canvas")).toContainText("100.00");
      await expect(page.locator(".canvas")).toContainText("25.00");
      await expect(page.locator(".canvas")).not.toContainText("10000 CNY");
      await page.unroute("**/api/user/state?view=notice");
    }
    const size = await page.locator("nav button").count();
    expect(size).toBeGreaterThanOrEqual(admin ? 24 : 12);
    for (const language of ["zh-CN", "en-US"]) {
      if ((await page.locator("html").getAttribute("lang")) !== language) {
        await page.locator(".tools button").first().click();
        await expect(page.locator("html")).toHaveAttribute("lang", language);
      }
      for (const width of [1440, 946, 768, 360]) {
        await page.setViewportSize({ width, height: 900 });
        for (let i = 0; i < size; i++) {
          if (width <= 900) await page.locator("button.toggle").click();
          const tab = page.locator("nav button").nth(i);
          const title = await tab.textContent();
          await tab.click();
          await expect(page.locator(".top h1")).toHaveText(title);
          await expect(page.locator(".canvas")).toBeVisible();
          if (
            admin &&
            width === 360 &&
            language === "en-US" &&
            (await page
              .getByRole("button", { name: "Set access", exact: true })
              .count())
          ) {
            await page
              .getByRole("button", { name: "Set access", exact: true })
              .first()
              .click();
            await expect(page.locator("[name=level]")).toBeVisible();
            await expect(
              page.getByRole("checkbox", { name: "All groups" }),
            ).toBeVisible();
            await page.keyboard.press("Escape");
          }
          if (width <= 946) {
            const clipped = await page
              .locator(".tableWrap")
              .evaluateAll(
                (wrappers) =>
                  wrappers.filter(
                    (w) =>
                      w.querySelector("button") &&
                      w.scrollWidth > w.clientWidth + 1,
                  ).length,
              );
            expect(clipped, title + " " + language + " " + width).toBe(0);
          }
          if (!admin && i === 4) {
            const list = page.locator(".nodeOverview");
            await expect(list).toBeVisible();
            await expect(list.locator("table,button,input,select")).toHaveCount(
              0,
            );
            await expect(list.locator(".nodeSignal").first()).toBeVisible();
            const compact = await list
              .locator("li")
              .evaluateAll((rows) =>
                rows.every(
                  (r) =>
                    r.scrollWidth <= r.clientWidth + 1 &&
                    r.getBoundingClientRect().right <= innerWidth,
                ),
              );
            expect(compact).toBe(true);
          }
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          );
          expect(
            overflow,
            title + " " + language + " " + width,
          ).toBeLessThanOrEqual(1);
          if (i === 0 && width !== 768)
            await page.screenshot({
              path: ".local/" + scope + width + language + ".png",
            });
        }
      }
    }
    await page.setViewportSize({ width: 1280, height: 880 });
    if (admin) {
      await page.locator("nav button").first().click();
      await expect(
        page.locator(".canvas").getByText("1 / 1", { exact: true }),
      ).toBeVisible();
      await page.locator("nav button").nth(2).click();
      await page.locator(".panel>header .btn").first().click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.locator("[name=name]").fill("双语测试");
      await page.locator("[name=en]").fill("UI test");
      await expect(page.locator(".termGrid input").first()).toBeDisabled();
      await page.locator(".termGrid input").nth(1).fill("6900");
      await page.locator("[name=months]").fill("3");
      await expect(page.locator("[name=grid]")).toHaveValue("-");
      await page.locator("[name=months]").fill("1");
      await expect(page.locator("[name=grid]")).toHaveValue("3=6900");
      await page.locator("footer button").click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.getByText("UI test").first()).toBeVisible();
    } else {
      await page.locator("nav button").first().click();
      const setup = page.locator("#setupStart");
      const projected = await page.evaluate(async () => {
        const d = await (
          await fetch("/api/user/state?view=subscriptions")
        ).json();
        return (
          [
            "tickets",
            "ledger",
            "orders",
            "accesses",
            "usage",
            "sessions",
            "rollups",
            "traffic",
          ].every((k) => !d[k]?.length) &&
          !d.inviteCode &&
          !!d.locations?.length
        );
      });
      expect(projected).toBe(true);
      await setup.locator("[data-import=copy]").waitFor();
      if (!(await setup.locator(".connectionChoices").isVisible())) {
        await expect(setup.locator("[data-import=download]")).toBeHidden();
        await setup.locator(".clientSetup > summary").click();
      }
      await setup.locator("[data-import=download]").waitFor();
      if (
        (await setup.locator("[data-import=download]").isDisabled()) &&
        (await setup.locator("[data-slot=existing]").isVisible())
      )
        await setup.locator("[data-slot=existing]").selectOption({ index: 1 });
      await expect(setup.locator("[data-import=download]")).toBeEnabled();
      const choices = setup.locator(".connectionChoices select");
      const os = choices.first(),
        app = choices.last();
      await expect(choices).toHaveCount(2);
      await expect(os).toHaveValue(/^(Windows|Linux|macOS)$/);
      const detected = await os.inputValue();
      for (const [system, client] of [
        ["iOS", "shadowrocket"],
        ["Android", "mihomo-live"],
        ["Router", "mihomo-live"],
        [detected, "mihomo-live"],
      ]) {
        await os.selectOption(system);
        await expect(app).toHaveValue(client);
        await expect(setup.locator("[data-import=open]")).toHaveCount(
          system === "Router" ? 0 : 1,
        );
      }
      if (await setup.locator("[data-import=download]").isDisabled())
        await setup.locator("[data-slot=existing]").selectOption({ index: 1 });
      const retrieve = async () => {
        await setup.locator("[data-import=download]").click();
        await page
          .locator("[role=dialog] [name=password]")
          .fill(login.password);
        const [file] = await Promise.all([
          page.waitForEvent("download", { timeout: 12000 }),
          page.locator("footer button").click(),
        ]);
        try {
          const body = fs.readFileSync(await file.path(), "utf8");
          expect(
            body.includes("proxy-providers:") &&
              body.includes("Authorization:"),
          ).toBe(true);
          return createHmac("sha256", "profile test")
            .update(body)
            .digest("hex");
        } finally {
          await file.delete();
        }
      };
      const first = await retrieve();
      // Inspect the handoff without actually opening an external application.
      await page.evaluate(() => {
        const click = HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click = function () {
          if (this.protocol === "clash:") {
            const uri = new URL(this.href);
            window.validApp =
              uri.host === "install-config" &&
              uri.searchParams.get("url").startsWith(location.origin + "/sub/");
            return;
          }
          click.call(this);
        };
      });
      await setup.locator("[data-import=open]").click();
      expect(await page.evaluate(() => window.validApp)).toBe(true);
      await expect(setup.locator('a[href^="clash:"]')).toHaveCount(1);

      await setup.locator("[data-import=qr]").click();
      const image = setup.locator(".importQR img");
      await expect(image).toBeVisible();
      expect(
        await image.evaluate(async (img) => {
          await img.decode();
          return img.naturalWidth >= 160;
        }),
      ).toBe(true);
      // Verify clipboard semantics without exposing a private URL to the OS.
      await page.evaluate(() =>
        Object.defineProperty(navigator, "clipboard", {
          value: {
            writeText: async (x) => {
              window.correctImport =
                x.startsWith(location.origin + "/sub/") && !x.includes("?");
            },
          },
          configurable: true,
        }),
      );
      await setup.locator("[data-import=copy]").click();
      expect(await page.evaluate(() => window.correctImport)).toBe(true);
      expect(
        await page.evaluate(
          () => !JSON.stringify(localStorage).includes("/sub/"),
        ),
      ).toBe(true);
      await expect(image).toHaveCount(0);
      await page.evaluate(() =>
        Object.defineProperty(navigator, "clipboard", {
          value: undefined,
          configurable: true,
        }),
      );
      await setup.locator("[data-import=copy]").click();
      await expect(setup.locator("input[readonly]")).toHaveCount(1);
      await page.reload();
      await setup.locator("[data-import=copy]").waitFor();
      if (!(await setup.locator(".connectionChoices").isVisible())) {
        await expect(setup.locator("[data-import=download]")).toBeHidden();
        await setup.locator(".clientSetup > summary").click();
      }
      await setup.locator("[data-import=download]").waitFor();
      if (
        (await setup.locator("[data-import=download]").isDisabled()) &&
        (await setup.locator("[data-slot=existing]").isVisible())
      )
        await setup.locator("[data-slot=existing]").selectOption({ index: 1 });
      await expect(setup.locator("[data-import=download]")).toBeEnabled();
      expect(await retrieve()).toBe(first);
      await setup.getByText("Protocol and server", { exact: true }).click();
      const transport = setup.getByRole("combobox", {
        name: "Protocol",
        exact: true,
      });
      if (await transport.locator("option[value=vision]").count()) {
        await transport.selectOption("vision");
        const [native] = await Promise.all([
          page.waitForEvent("download"),
          setup.locator("[data-import=download]").click(),
        ]);
        try {
          const body = fs.readFileSync(await native.path(), "utf8");
          expect(body.includes("format=provider&protocol=vision")).toBe(true);
        } finally {
          await native.delete();
        }
      }
      await transport.selectOption("ss");
      await setup
        .getByRole("combobox", { name: "Server", exact: true })
        .selectOption({ index: 1 });
      const [scoped] = await Promise.all([
        page.waitForEvent("download"),
        setup.locator("[data-import=download]").click(),
      ]);
      try {
        const profile = fs.readFileSync(await scoped.path(), "utf8");
        expect(profile.includes("protocol=ss&node=")).toBe(true);
      } finally {
        await scoped.delete();
      }
      await page.locator("nav button").filter({ hasText: "My wallet" }).click();
      await page.getByRole("button", { name: "Simulate top-up" }).click();
      await page.locator("[name=amount]").fill("10");
      await page.locator("footer button").click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(
        page.getByText("Ledger", { exact: true }).first(),
      ).toBeVisible();
      await page
        .locator("nav button")
        .filter({ hasText: "Subscriptions" })
        .click();
      await expect(page.locator(".canvas .panel").first()).toBeVisible();
      await page
        .getByRole("button", { name: "Node list", exact: true })
        .click();
      await expect(page.locator("#nodeList")).toBeFocused();
      await expect(
        page.getByRole("button", { name: "Create profile" }),
      ).toHaveCount(0);
      await page
        .getByText("Advanced setup and testing", { exact: true })
        .click();
      await page
        .getByRole("button", { name: "Create profile" })
        .first()
        .click();
      await page.keyboard.press("Escape");
      await expect(
        page.getByRole("button", { name: "Create profile" }).first(),
      ).toBeFocused();
      await page
        .getByRole("button", { name: "Create profile" })
        .first()
        .click();
      await page.locator("[name=password]").fill(login.password);
      await page.locator("footer button").click();
      await page.getByRole("button", { name: "Test 1 MiB transfer" }).waitFor();
      await page.waitForTimeout(4000);
      await page.getByRole("button", { name: "Test 1 MiB transfer" }).click();
      await expect(page.getByText(/Received 1 MiB/)).toBeVisible();
      await page
        .getByRole("button", { name: "Close", exact: true })
        .last()
        .click();
      await page.locator("nav button").nth(1).click();
      await page
        .getByRole("button", { name: "Renew", exact: true })
        .first()
        .click();
      await page.locator("footer button").click();
      await expect(page.locator(".orderRow")).not.toHaveCount(0);
      await page.locator(".orderRow .primary").first().click();
      await page.locator("footer button").click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  });
}
