package main

func (r *request) extendedState(d M, admin bool) {
	uid := r.me.ID
	if !admin || r.can("finance audit") {
		d["refunds"] = r.section("refunds", "select * from refund_cases where $1 or uid=$2 order by created desc limit 200", admin, uid)
	}
	if !admin || r.can("ops audit") {
		d["incidents"] = r.section("incidents", "select * from incidents where $1 or uid=$2 order by updated desc limit 200", admin, uid)
	}
	if !admin || r.can("tech audit") {
		d["rollups"] = r.section("rollups", rollupSQL, admin, uid)
		d["activity"] = r.section("activity", "select count(*) as streams,count(distinct uid) as accounts,count(distinct device) as profiles,count(distinct nullif(origin_hash,'')) as sources from stream_slots where until_at>now() and ($1 or uid=$2)", admin, uid)
		d["traffic"] = r.section("traffic", `select date(b.happened at time zone s.timezone) as day,b.node,
 coalesce(sum(raw_mib) filter(where direction='upload'),0) uploaded,
 coalesce(sum(raw_mib) filter(where direction='download'),0) downloaded,
 sum(raw_bytes) raw_bytes,sum(raw_mib) raw_mib,sum(hundredths)/100.0 billed,sum(batches) batches
 from (select happened,node,uid,direction,raw_bytes,raw_bytes*0.00000095367431640625 raw_mib,weighted*0.00000095367431640625 hundredths,batches from traffic_report) b cross join settings s where ($1 or uid=$2)
 and happened >= ((date(now() at time zone s.timezone)-30)::timestamp at time zone s.timezone)
 group by 1,2 order by 1 desc,2 limit 3100`, admin, uid)
		d["accesses"] = r.section("accesses", "select * from accesses where $1 or uid=$2 order by id desc limit 100", admin, uid)
		d["usage"] = r.section("usage", "select node,uid,device,direction,case when batch like 'stream-%' then 'clientTraffic' else source end as source,raw_bytes,raw_mib,hundredths/100.0 as mib,rate,happened,created from measured_usage where $1 or uid=$2 order by created desc limit 100", admin, uid)
	}
	d["assets"] = r.section("assets", "select * from assets where (kind='client' and (active or $1)) or (kind='snippet' and $2) order by id desc limit 200", admin && r.can("ops"), admin && r.can("support"))
	if !admin {
		if r.wants("locations") {
			d["locations"] = r.locations(uid)
		}
		return
	}
	if r.can("finance audit") {
		d["unconfirmed"] = r.section("unconfirmed", `select batch,node,uid,device,claimed,octets,rate,direction,transport,reviewer,review_note,delivered from transfers where (completed is null and expires<=now() and batch like 'stream-%') or reviewer is not null order by completed nulls first,claimed desc limit 100`)
		d["cards"] = r.section("cards", "select id,amount,currency,expires,disabled,uid,redeemed,created from gift_cards order by id desc limit 200")
		d["receipts"] = r.section("receipts", "select * from receipts order by created desc limit 200")
		d["sales"] = r.section("sales", "select plan,currency,count(*) as sold,sum(amount) as total,count(distinct uid) as buyers from orders where status='paid' group by plan,currency order by total desc limit 200")
	}
	if r.can("ops audit") {
		d["lifecycle"] = r.section("lifecycle", `select a.id,max(p.ends) as expired from accounts a join periods p on p.uid=a.id where a.role='user' and not p.revoked
 and not exists (select 1 from orders where uid=a.id and status in ('processing','pending'))
 and not exists (select 1 from ledger where uid=a.id and kind in ('balance','credit','return','reward','revoke','redeem','checkin','topup') group by currency having sum(amount)<>0)
 and not exists (select 1 from tickets where uid=a.id and status<>'closed')
 and not exists (select 1 from refund_cases where uid=a.id and resolved is null)
 and not exists (select 1 from incidents where uid=a.id and status in ('open','restricted','appealed'))
 group by a.id having max(p.ends)<now()-interval '90 days' order by 2 limit 100`)
		d["growth"] = r.section("growth", "select date(created at time zone (select timezone from settings)) as day,count(*) as joined,count(*) filter(where suspended) as paused from accounts where role='user' group by 1 order by 1 desc limit 31")
		d["logins"] = r.section("logins", "select uid,created from events where kind='login' order by id desc limit 100")
	}
	if r.can("tech audit") {
		d["online"] = r.section("online", "select node,uid,device,max(completed) as seen from transfers where completed>now()-interval '5 minutes' group by node,uid,device order by seen desc limit 200")
	}
	if r.can("support") {
		d["agents"] = r.section("agents", "select id,email from accounts where role in ('owner','support') and not suspended order by id")
	}
	if r.can("") {
		d["policySettings"] = r.section("policySettings", "select gateway,mailer,reward,first_only,reward_days,bonus,threshold,signup_group,signup_invite,channels,previous_brand is not null as rollback from settings")
		d["tasks"] = r.section("tasks", "select * from tasks order by name")
		d["outbox"] = r.section("outbox", "select * from outbox order by id desc limit 150")
		if r.wants("tasks") {
			d["cleanupCount"] = r.count("select count(*) from outbox where sent<now()-interval '30 days'")
		}
	}
}

// Compare the same UTC window in one MVCC snapshot. Never repair a receipt
// or adjust customer balances on the strength of a reporting difference.
const trafficCheck = `
with facts as (select uid,node,device,proto,direction,sum(raw_bytes) bytes,sum(weighted) rated,count(*) n
from traffic_source where happened>=$1::timestamptz and happened<$1::timestamptz+interval '1 hour' group by 1,2,3,4,5),
summary as (select * from traffic_hours where hr=$1)
select count(*) from facts f full join summary h using(uid,node,device,proto,direction)
where (f.bytes,f.rated,f.n) is distinct from (h.raw_bytes,h.weighted,h.batches)`

const rollupSQL = `
with source as (
 select date_trunc('hour',happened) hr,to_char(happened at time zone s.timezone,'YYYY-MM') mon,uid,nullif(device,0) device,node,proto,direction,raw_bytes,weighted*0.00000095367431640625 as hundredths,batches
 from traffic_report cross join settings s where ($1 or uid=$2) and happened>=((date_trunc('month',now() at time zone s.timezone)-interval '11 months') at time zone s.timezone)
), totals as (
 select case when grouping(hr)=0 then 'hourUTC' when grouping(mon)=0 then 'month'
 when grouping(proto)=0 then 'protocol' when grouping(device)=0 then 'device'
 when grouping(node)=0 then 'node' else 'user' end as dimension,
 coalesce(to_char(hr at time zone 'UTC','YYYY-MM-DD HH24:MI'),mon,proto,device::text,node::text,uid::text,'-') as bucket,
 sum(raw_bytes) as bytes,sum(hundredths)/100.0 as billed,
 coalesce(sum(raw_bytes) filter(where direction='upload'),0) as uploaded,
 coalesce(sum(raw_bytes) filter(where direction='download'),0) as downloaded,sum(batches) as batches
 from source group by grouping sets ((hr),(mon),(proto),(device),(node),(uid))
 having (grouping(hr)=1 or hr>=date_trunc('hour',now())-interval '23 hours') and (grouping(uid)=1 or $1)
) select * from (select totals.*,row_number() over(partition by dimension order by billed desc,bucket) ranking from totals) x where ranking<=50 order by dimension,case when dimension in ('hourUTC','month') then bucket end desc,ranking`

func (r *request) locations(uid int64) any {
	return r.list("select n.id,n.name,n.region,n.carrier,n.latency,n.probe_source,n.rate,n.build in ('0.5.0','0.6.0','0.7.0','0.8.0','0.9.0') as stream,n.build in ('0.7.0','0.8.0','0.9.0') as multi,n.native_ready,n.xray_ready,n.box_ready,n.display_name,n.display_en,n.native_key<>'' and coalesce((s.effective->>'ip_cap')::int,0)=0 as native_enabled,n.min_level,coalesce("+deliverable+",false) and (s.quota*100-s.units)*1048576>=n.rate and exists(select 1 from accounts a where a.id=s.uid and not suspended and not subscription_paused) and not exists(select 1 from incidents i where i.uid=s.uid and (status in ('restricted','upheld') or (status='appealed' and decision<>''))) as available,n.maintenance,n.reachable,coalesce(n.checked>now()-interval '45 seconds',false) as observed,n.applied=n.revision as synced,n.checked,n.heartbeat>now()-interval '45 seconds' and n.running and (n.retired_at is null or n.retired_at>now()) as fresh from nodes n join xp_meter s on xp_route(n,s.group_name,coalesce((s.effective->>'level')::int,0)) where s.uid=$1 and n.enrolled and not n.revoked order by priority,n.id", uid)
}
