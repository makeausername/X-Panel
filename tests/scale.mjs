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
  const perf = read("server/migrations/018_performance.sql");
  await sql(perf);
  await sql(perf);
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
  const [optimized] = await timed(
    "K allowance",
    "select used from xp_meter where uid=$1",
    [size],
  );
  assert.equal(optimized.used, user.used);
  // Compare an exact UTC boundary, a reset in a partial hour, and a
  // service ending in that same hour. Include a one-byte fractional rate.
  await sql("savepoint edges");
  await sql(
    "update orders set snapshot=snapshot||'{\"reset_day\":-1}'::jsonb where uid=1",
  );
  await sql(
    "insert into transfers(token_hash,batch,node,uid,device,rate,mib,expires,claimed,completed,direction,octets) values('fraction','fraction',1,1,1,33,1,now(),now(),now(),'upload',1)",
  );
  await sql(
    "insert into usage_batches(node,batch,uid,mib,happened,rate,source) values(1,'fraction',1,1,now(),33,'transfer')",
  );
  for (const [start, end] of [
    ["-4 hours", "1 hour"],
    ["-4 hours 11 minutes", "10 hours 13 minutes"],
    ["0 hours", "1 hour"],
  ]) {
    await sql(
      "update periods set starts=date_trunc('hour',now())+$1::interval,ends=date_trunc('hour',now())+$2::interval where uid=1",
      [start, end],
    );
    const { rows } = await sql(
      "select a.units=b.units and a.used=b.used and b.uploaded=33 as exact from measured_service a join xp_meter b using(uid) where a.uid=1",
    );
    assert.equal(rows[0]?.exact, true);
  }
  for (const tz of ["Asia/Shanghai", "Asia/Kathmandu", "America/New_York"]) {
    await sql("update settings set timezone=$1", [tz]);
    const diff = await sql(
      "with old as (select date(happened at time zone $1) as local_day,sum(hundredths) units from measured_usage where uid=1 group by 1), optimized as (select date(happened at time zone $1) as local_day,sum(weighted)*0.00000095367431640625 units from traffic_report where uid=1 group by 1) select local_day from old full join optimized using(local_day) where old.units is distinct from optimized.units",
      [tz],
    );
    assert.equal(diff.rowCount, 0, tz);
  }
  await sql("rollback to edges");
  const rollup = read("server/overview.go")
    .split("const rollupSQL = " + String.fromCharCode(96))[1]
    .split(String.fromCharCode(96))[0];
  for (const admin of [false, true])
    await timed(admin ? "Admin trend" : "User trend", rollup, [admin, size]);
  const page = await timed(
    "Second page",
    "select uid,used from xp_meter where uid in (select id from accounts order by id desc limit 200 offset 200)",
  );
  assert.equal(page.length, 200);
  assert.ok(page.every((x) => x.uid <= size - 200 && x.uid > size - 400));
} finally {
  await sql("rollback");
  await c.end();
}
