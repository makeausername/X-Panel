// This tool is limited to the loopback-only PostgreSQL used by local.mjs.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { freshName } from "./instance.mjs";
import { resolve } from "node:path";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { Client } from "pg";
const test = process.argv.includes("--test"),
  fresh = process.argv.includes("--fresh"),
  dir = resolve(
    fresh ? ".local/" + freshName() : test ? ".local/verify" : ".local/work",
  );
const command = process.argv[2];
const tables = [
  "settings",
  "accounts",
  "plans",
  "coupons",
  "orders",
  "transactions",
  "ledger",
  "periods",
  "devices",
  "credentials",
  "tickets",
  "replies",
  "events",
  "audit",
  "nodes",
  "usage_batches",
  "reminders",
  "samples",
  "alerts",
  "articles",
  "observations",
];
const legacy = [...tables];
tables.push(
  "wallet_ops",
  "gift_cards",
  "refund_cases",
  "receipts",
  "transfers",
  "accesses",
  "incidents",
  "tasks",
  "outbox",
  "assets",
);
const v2 = [...tables];
tables.push("storefront");
const v3 = [...tables];
tables.push("referral_days");
const validName = /^xp-[0-9]{13}\.xpb$/;
const name = command === "save" ? "xp-" + Date.now() + ".xpb" : process.argv[3];
if (
  !validName.test(name) ||
  !["save", "verify", "restore-copy"].includes(command)
)
  throw Error("save | verify <file> | restore-copy <file>");
const dest = resolve(dir, "backups");
mkdirSync(dest, { recursive: true, mode: 0o700 });
const path = resolve(dest, name),
  keyPath = resolve(dir, "backup.key");
if (command === "save" && !existsSync(keyPath))
  writeFileSync(keyPath, randomBytes(32), { mode: 0o600, flag: "wx" });
const key = readFileSync(keyPath);
const options = {
  host: "127.0.0.1",
  port: fresh ? 55837 : test ? 55835 : 55830,
  user: "xpanel",
  password: readFileSync(resolve(dir, "pg.txt"), "utf8").trim(),
  database: "postgres",
  connectionTimeoutMillis: 5000,
};
async function connect(opt) {
  const c = new Client(opt);
  await c.connect();
  return c;
}
async function snapshot() {
  const c = await connect(options);
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const modern = (
      await c.query("select to_regclass('public.tasks') is not null as ready")
    ).rows[0].ready;
    const live = (
      await c.query(
        "select to_regclass('public.storefront') is not null as ready",
      )
    ).rows[0].ready;
    const ops = (
      await c.query(
        "select to_regclass('public.referral_days') is not null as ready",
      )
    ).rows[0].ready;
    const sized = (
      await c.query(
        "select to_regclass('public.measured_service') is not null as ready",
      )
    ).rows[0].ready;
    const streams = (
      await c.query(
        "select to_regclass('public.stream_device') is not null as ready",
      )
    ).rows[0].ready;
    const downloads = (
      await c.query(
        "select exists(select 1 from information_schema.columns where table_schema='public' and table_name='devices' and column_name='feed_nonce') as ready",
      )
    ).rows[0].ready;
    const data = {
      version: (
        await c.query(
          "select exists(select 1 from information_schema.columns where table_schema='public' and table_name='devices' and column_name='sub_digest') as ready",
        )
      ).rows[0].ready
        ? (
            await c.query(
              "select to_regclass('public.traffic_hours') is not null as ready",
            )
          ).rows[0].ready
          ? (
              await c.query(
                "select to_regclass('public.xp_meter') is not null as ready",
              )
            ).rows[0].ready
            ? 14
            : 13
          : 12
        : (
              await c.query(
                "select exists(select 1 from information_schema.columns where table_schema='public' and table_name='devices' and column_name='import_digest') as ready",
              )
            ).rows[0].ready
          ? 11
          : (
                await c.query(
                  "select exists(select 1 from information_schema.columns where table_schema='public' and table_name='orders' and column_name='part_paid') as ready",
                )
              ).rows[0].ready
            ? 10
            : (
                  await c.query(
                    "select exists(select 1 from information_schema.columns where table_schema='public' and table_name='nodes' and column_name='min_level') as ready",
                  )
                ).rows[0].ready
              ? 9
              : (
                    await c.query(
                      "select exists(select 1 from information_schema.columns where table_schema='public' and table_name='nodes' and column_name='shared_groups') as ready",
                    )
                  ).rows[0].ready
                ? 8
                : downloads
                  ? 7
                  : streams
                    ? 6
                    : sized
                      ? 5
                      : ops
                        ? 4
                        : live
                          ? 3
                          : modern
                            ? 2
                            : 1,
      tables: {},
    };
    for (const n of ops ? tables : live ? v3 : modern ? v2 : legacy) {
      const r = await c.query(
        "SELECT row_to_json(t)::text AS item FROM " + n + " t",
      );
      data.tables[n] = r.rows.map((v) => v.item);
    }
    await c.query("COMMIT");
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(data)),
      cipher.final(),
    ]);
    writeFileSync(path, Buffer.concat([iv, cipher.getAuthTag(), ciphertext]), {
      flag: "wx",
      mode: 0o600,
    });
    console.log(name);
  } finally {
    await c.end();
  }
}
async function verify() {
  const b = readFileSync(path);
  const cipher = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
  cipher.setAuthTag(b.subarray(12, 28));
  const data = JSON.parse(
    Buffer.concat([cipher.update(b.subarray(28)), cipher.final()]).toString(),
  );
  const included =
    data.version === 1
      ? legacy
      : data.version === 2
        ? v2
        : data.version === 3
          ? v3
          : tables;
  if (
    ![1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].includes(data.version) ||
    included.some((n) => !Array.isArray(data.tables[n]))
  )
    throw Error("Unsupported snapshot");
  if (command === "verify") {
    console.log("Verified / 校验通过", name);
    return;
  }
  const database = "xp_restore_" + Date.now();
  const original = await connect(options);
  try {
    await original.query("CREATE DATABASE " + database);
  } finally {
    await original.end();
  }
  const c = await connect({ ...options, database });
  try {
    await c.query("BEGIN");
    for (const file of [
      "001_local",
      "002_usage",
      "003_operations",
      "004_local",
      "005_metering",
      "006_storefront",
      "007_device_keys",
      "008_operations",
      ...(data.version >= 5 ? ["009_bytes"] : []),
      ...(data.version >= 6 ? ["010_streams"] : []),
      ...(data.version >= 7 ? ["011_downloads"] : []),
      ...(data.version >= 8 ? ["012_groups"] : []),
      ...(data.version >= 9 ? ["013_levels"] : []),
      ...(data.version >= 10 ? ["014_business"] : []),
      ...(data.version >= 11 ? ["015_import"] : []),
      ...(data.version >= 12 ? ["016_subscription"] : []),
      ...(data.version >= 13 ? ["017_operations"] : []),
      ...(data.version >= 14 ? ["018_performance"] : []),
    ])
      await c.query(readFileSync("server/migrations/" + file + ".sql", "utf8"));
    await c.query("DELETE FROM settings");
    if (data.version >= 2) await c.query("DELETE FROM tasks");
    for (const n of included) {
      const rows = data.tables[n];
      const columns = rows.length
        ? Object.keys(JSON.parse(rows[0]))
            .map((k) => {
              if (!/^[a-z_]+$/.test(k)) throw Error("column");
              return '"' + k + '"';
            })
            .join(",")
        : "";
      const result = await c.query(
        "INSERT INTO " +
          n +
          (columns ? " (" + columns + ")" : "") +
          " OVERRIDING SYSTEM VALUE SELECT " +
          (columns || "*") +
          " FROM json_populate_recordset(NULL::" +
          n +
          ", $1::json)",
        ["[" + rows.join(",") + "]"],
      );
      if (result.rowCount !== rows.length) throw Error("Count mismatch " + n);
      if (
        rows.length &&
        Object.hasOwn(JSON.parse(rows[0]), "id") &&
        n !== "settings" &&
        n !== "storefront"
      )
        await c.query(
          "select setval(pg_get_serial_sequence('" +
            n +
            "','id'),max(id)) from " +
            n,
        );
    }
    for (const n of [
      "ledger",
      "orders",
      "periods",
      "usage_batches",
      ...(data.version >= 3 ? ["storefront"] : []),
      ...(data.version >= 4
        ? ["referral_days", "transfers", "devices", "accounts"]
        : []),
    ]) {
      const result = await c.query(
        "SELECT row_to_json(t)::text AS item FROM (SELECT " +
          (data.version === 1 && n === "usage_batches"
            ? "node,batch,uid,mib,happened,created"
            : "*") +
          " FROM " +
          n +
          ") t",
      );
      if (
        JSON.stringify(result.rows.map((x) => x.item).sort()) !==
        JSON.stringify(data.tables[n].sort())
      )
        throw Error("Restore mismatch " + n);
    }
    if (data.version < 4)
      await c.query(
        readFileSync("server/migrations/008_operations.sql", "utf8"),
      );
    if (data.version < 5)
      await c.query(readFileSync("server/migrations/009_bytes.sql", "utf8"));
    if (data.version < 6)
      await c.query(readFileSync("server/migrations/010_streams.sql", "utf8"));
    if (data.version < 7)
      await c.query(
        readFileSync("server/migrations/011_downloads.sql", "utf8"),
      );
    if (data.version < 8)
      await c.query(readFileSync("server/migrations/012_groups.sql", "utf8"));
    if (data.version < 9)
      await c.query(readFileSync("server/migrations/013_levels.sql", "utf8"));
    if (data.version < 10)
      await c.query(readFileSync("server/migrations/014_business.sql", "utf8"));
    if (data.version < 11)
      await c.query(readFileSync("server/migrations/015_import.sql", "utf8"));
    if (data.version < 12)
      await c.query(
        readFileSync("server/migrations/016_subscription.sql", "utf8"),
      );
    if (data.version >= 13) await c.query("truncate traffic_hours");
    await c.query(readFileSync("server/migrations/017_operations.sql", "utf8"));
    await c.query(
      readFileSync("server/migrations/018_performance.sql", "utf8"),
    );
    if (
      (
        await c.query(
          "select 1 from measured_service m full join xp_meter k using(uid) where m.units is distinct from k.units or m.used is distinct from k.used limit 1",
        )
      ).rowCount
    )
      throw Error("Usage reconciliation failed");
    await c.query("COMMIT");
    console.log("Restored isolated copy / 已还原到独立数据库", database);
  } finally {
    await c.end();
  }
}
try {
  if (command === "save") await snapshot();
  else await verify();
} catch (err) {
  console.error("Backup operation failed / 备份操作失败", err.code ?? err.name);
  process.exitCode = 1;
}
