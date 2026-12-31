import { readFileSync, writeFileSync } from "node:fs";
const dir = process.argv.includes("--fresh")
  ? "first-run"
  : process.argv.includes("--test")
    ? "verify"
    : "work";
const runner = readFileSync(".local/" + dir + "/runner", "utf8");
writeFileSync(".local/" + dir + "/stop", runner);
