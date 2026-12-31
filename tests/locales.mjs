import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const load = (l) => JSON.parse(readFileSync("shared/" + l + ".json", "utf8"));
const en = load("en-US"),
  zh = load("zh-CN");
assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
for (const k of Object.keys(en)) {
  assert.ok(zh[k] && en[k]);
  assert.ok(!/[\u4e00-\u9fff]/.test(en[k]), k);
}
const zhSite = load("site/zh-CN"),
  enSite = load("site/en-US");
assert.deepEqual(Object.keys(zhSite).sort(), Object.keys(enSite).sort());
for (const [k, v] of Object.entries(zhSite))
  assert.ok(v && enSite[k] && !/[\u4e00-\u9fff]/.test(enSite[k]), k);
console.log(Object.keys(zhSite).length + " storefront keys matched");
for (const path of [
  "admin/main.tsx",
  "admin/Studio.tsx",
  "admin/operations.tsx",
  "admin/brand.tsx",
  "frontend/services.tsx",
  "shared/operations.tsx",
  "frontend/main.tsx",
  "shared/app.tsx",
  "shared/ui.tsx",
  "shared/pages.tsx",
]) {
  for (const m of readFileSync(path, "utf8").matchAll(
    /\bt\(["']([^"']+)["']\)/g,
  ))
    assert.ok(en[m[1]], path + " " + m[1]);
}
console.log(
  Object.keys(en).length + " bilingual entries, all static references present",
);
