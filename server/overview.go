package main

func (r *request) extendedState(d M, admin bool) {
	uid := r.me.ID
	if !admin || r.can("finance audit") {
		d["refunds"] = r.list("select * from refund_cases where $1 or uid=$2 order by created desc limit 200", admin, uid)
	}
	if !admin || r.can("ops audit") {
		d["incidents"] = r.list("select * from incidents where $1 or uid=$2 order by updated desc limit 200", admin, uid)
	}
	if !admin || r.can("tech audit") {
		d["traffic"] = r.list(`select date(b.happened at time zone s.timezone) as day,b.node,
 coalesce(sum(raw_mib) filter(where direction='upload'),0) uploaded,
 coalesce(sum(raw_mib) filter(where direction='download'),0) downloaded,
 sum(raw_bytes) raw_bytes,sum(raw_mib) raw_mib,sum(hundredths)/100.0 billed,count(*) batches
 from measured_usage b cross join settings s where ($1 or uid=$2)
 and happened >= ((date(now() at time zone s.timezone)-30)::timestamp at time zone s.timezone)
 group by 1,2 order by 1 desc,2 limit 3100`, admin, uid)
		d["accesses"] = r.list("select * from accesses where $1 or uid=$2 order by id desc limit 100", admin, uid)
		d["usage"] = r.list("select node,uid,device,direction,case when batch like 'stream-%' then 'clientTraffic' else source end as source,raw_bytes,raw_mib,hundredths/100.0 as mib,rate,happened,created from measured_usage where $1 or uid=$2 order by created desc limit 100", admin, uid)
	}
	d["assets"] = r.list("select * from assets where (kind='client' and (active or $1)) or (kind='snippet' and $2) order by id desc limit 200", admin && r.can("ops"), admin && r.can("support"))
	if !admin {
		d["locations"] = r.list("select n.id,n.name,n.region,n.carrier,n.rate,n.build in ('0.5.0','0.6.0','0.7.0','0.8.0') as stream,n.build in ('0.7.0','0.8.0') as multi,n.native_ready,n.native_key<>'' as native_enabled,n.min_level,coalesce("+deliverable+",false) and (s.quota*100-s.units)*1048576>=n.rate as available,n.maintenance,n.reachable,coalesce(n.checked>now()-interval '45 seconds',false) as observed,n.applied=n.revision as synced,n.checked,n.heartbeat>now()-interval '45 seconds' and n.running and (n.retired_at is null or n.retired_at>now()) as fresh from nodes n join measured_service s on xp_route(n,s.group_name,coalesce((s.effective->>'level')::int,0)) where s.uid=$1 and n.enrolled and not n.revoked order by priority,n.id", uid)
		return
	}
	if r.can("finance audit") {
		d["cards"] = r.list("select id,amount,currency,expires,disabled,uid,redeemed,created from gift_cards order by id desc limit 200")
		d["receipts"] = r.list("select * from receipts order by created desc limit 200")
		d["sales"] = r.list("select plan,currency,count(*) as sold,sum(amount) as total,count(distinct uid) as buyers from orders where status='paid' group by plan,currency order by total desc limit 200")
	}
	if r.can("ops audit") {
		d["growth"] = r.list("select date(created at time zone (select timezone from settings)) as day,count(*) as joined,count(*) filter(where suspended) as paused from accounts where role='user' group by 1 order by 1 desc limit 31")
		d["logins"] = r.list("select uid,created from events where kind='login' order by id desc limit 100")
	}
	if r.can("tech audit") {
		d["online"] = r.list("select node,uid,device,max(completed) as seen from transfers where completed>now()-interval '5 minutes' group by node,uid,device order by seen desc limit 200")
	}
	if r.can("support") {
		d["agents"] = r.list("select id,email from accounts where role in ('owner','support') and not suspended order by id")
	}
	if r.can("") {
		d["policySettings"] = r.list("select reward,first_only,reward_days,bonus,threshold,signup_group,signup_invite,channels,previous_brand is not null as rollback from settings")
		d["tasks"] = r.list("select * from tasks order by name")
		d["outbox"] = r.list("select * from outbox order by id desc limit 150")
		d["cleanupCount"] = r.count("select count(*) from outbox where sent<now()-interval '30 days'")
	}
}
