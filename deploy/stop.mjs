import { readFileSync, writeFileSync } from "node:fs";
import { freshName } from "./instance.mjs";
const dir = process.argv.includes("--fresh")
  ? freshName()
  : process.argv.includes("--test")
    ? "verify"
    : "work";
const runner = readFileSync(".local/" + dir + "/runner", "utf8");
writeFileSync(".local/" + dir + "/stop", runner);
