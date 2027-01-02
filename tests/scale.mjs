// Opt-in only. Isolate synthetic records in a disposable transaction and a
// private schema on the loopback verification instance. No production URL.
import { Client } from "pg";
import { readFileSync, readdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
const c = new Client({
  host: "127.0.0.1",
  port: 55835,
  user: "xpanel",
  database: "postgres",
  password: readFileSync(".local/verify/pg.txt", "utf8").trim(),
});
const size = process.argv.includes("--full") ? 100000 : 1000;
const schema = "bench_" + randomBytes(8).toString("hex");
const sql = async (stmt, params) => c.query(stmt, params);
const timed = async (label, stmt, params) => {
  const t = Date.now();
  const x = await sql(stmt, params);
  console.log(label, Date.now() - t, "ms", x.rowCount);
  return x.rows;
};
const read = (f) => readFileSync(f, "utf8");
await c.connect();
try {
  await sql("begin");
  await sql(
    "create schema " +
      schema +
      ";set local search_path=" +
      schema +
      ";set local work_mem='96MB';set local statement_timeout='600s'",
  );
  for (const f of readdirSync("server/migrations")
    .sort()
    .filter((x) => /^0(0[1-9]|1[0-6])_.*sql$/.test(x)))
    await sql(read("server/migrations/" + f));
  await sql(
    "insert into accounts(email,pass_hash,role,lang) select i||'@example.invalid','disabled','user','en-US' from generate_series(1,$1::int)i",
    [size],
  );
  await sql(
    "insert into nodes(name,group_name,digest,expires) select 'test'||i,'default','unused'||i,now() from generate_series(1,100)i",
  );
  await sql(
    "insert into plans(name,en,price,currency,months,quota,devices,speed,group_name) values('sample','sample',100,'USD',1,2048,2,100,'default')",
  );
  await sql(
    "insert into orders(uid,request_key,plan,snapshot,amount,currency,status) select a.id,'one',p.id,to_jsonb(p),100,'USD','paid' from accounts a cross join plans p",
  );
  await sql(
    "insert into periods(oid,uid,starts,ends,anchor_day) select id,uid,now()-interval '2 days',now()+interval '25 days',extract(day from now()-interval '2 days')::int from orders",
  );
  const start = Date.now();
  for (let k = 0; k < 100; k++) {
    await sql(
      "insert into usage_batches(node,batch,uid,mib,happened,raw_mib,rate) select 1+i%100,i::text||'-'||$2::text,i,1,now()-($2::int%5)*interval '1 hour',1,50+($2::int%2)*100 from generate_series(1,$1::int)i",
      [size, k],
    );
    if (k % 25 === 24)
      console.log(
        "Historical samples",
        size * (k + 1),
        Date.now() - start,
        "ms",
      );
  }
  for (const table of ["usage_batches", "periods", "orders", "accounts"])
    await sql("analyze " + table);
  await timed(
    "Upgrade and backfill",
    read("server/migrations/017_operations.sql"),
  );
  await sql("analyze traffic_hours");
  const [total] = await timed(
    "Reconcile",
    "select sum(raw_bytes)::text bytes,sum(weighted)::text rated,sum(batches)::text batches from traffic_hours",
  );
  assert.equal(+total.batches, size * 100);
  assert.equal(+total.bytes, size * 100 * 1048576);
  assert.equal(+total.rated, +total.bytes * 100);
  const [user] = await timed(
    "Current allowance",
    "select used from measured_service where uid=$1",
    [size],
  );
  assert.equal(+user.used, 100);
  const rollup = read("server/overview.go")
    .split("const rollupSQL = " + String.fromCharCode(96))[1]
    .split(String.fromCharCode(96))[0];
  for (const admin of [false, true])
    await timed(admin ? "Admin trend" : "User trend", rollup, [admin, size]);
  const page = await timed(
    "Second page",
    "select uid,used from measured_service where uid in (select id from accounts order by id desc limit 200 offset 200)",
  );
  assert.equal(page.length, 200);
  assert.ok(page.every((x) => x.uid <= size - 200 && x.uid > size - 400));
} finally {
  await sql("rollback");
  await c.end();
}
