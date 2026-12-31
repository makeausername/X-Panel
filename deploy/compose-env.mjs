import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
mkdirSync(".local", { recursive: true });
writeFileSync(
  ".local/compose.env",
  ["XP_PG", "XP_SETUP", "XP_NODE", "XP_PROBE"]
    .map((k) => k + "=" + randomBytes(32).toString("hex"))
    .join("\n") + "\n",
  { mode: 0o600, flag: "wx" },
);
