package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

func (r *request) snapshot() M {
	uid := r.me.ID
	if r.area == "user" && uid > 0 && r.c.Query("view") == "live" {
		return M{"actor": uid, "locations": r.locations(uid)}
	}
	d := M{"integration": r.edge != "", "setup": r.count("select count(*) from accounts where role='owner'") == 0,
		"settings": r.list("select invite_days,invite_limit,profile_mode,refresh_hours,notice_version,branding,bonus,reward,first_only,reward_days,signup_invite,policy,policy_en,name,color,timezone,contact,notice,notice_en,guide,guide_en,link,registration,payments from settings"),
		"plans":    r.list("select * from plans where active and (segment='' or segment=(select segment from accounts where id=$1)) order by rank,price,id limit 200", uid),
		"time":     time.Now().UTC()}
	if r.gateway != nil {
		d["siteURL"] = "https://" + r.gateway.site + "/"
	}
	if uid == 0 {
		return d
	}
	raw, _ := r.c.Cookie("xp_" + r.area)
	d["me"] = r.section("me", "select a.id,notice_read,segment,read_until,closure_requested,email,role,suspended,subscription_paused,lang,zone,marketing,mfa<>'' as mfa, a.created from accounts a where id=$1", uid)
	d["sessions"] = r.section("sessions", "select sid,created,expires,digest=$1 as current from sessions where uid=$2 and expires>now() order by created desc limit 30", hash(raw), uid)
	d["events"] = r.section("events", "select id,kind,message,created from events where uid=$1 order by id desc limit 100", uid)
	admin := r.area == "admin"
	d["articles"] = r.section("articles", "select * from articles where active or $1 order by id desc limit 100", admin && r.can("support ops"))
	r.extendedState(d, admin)
	if !admin || r.can("support") {
		if admin && r.c.Query("view") == "home" {
			d["tickets"] = r.list("select status from tickets order by updated desc limit 100")
		} else {
			d["tickets"] = r.section("tickets", `select t.id,t.uid,t.updated,t.status,t.subject,case when $1 then t.assignee end as assignee, (select json_agg(x order by x.id) from (select r.id,r.body,r.attachment,r.internal,r.created,a.role from replies r join accounts a on a.id=r.uid where r.ticket=t.id and ($1 or not internal) order by r.id desc limit 100) x) as replies from tickets t where $1 or uid=$2 order by updated desc limit 100`, admin, uid)
		}
	}
	if !admin || r.can("finance support audit") {
		d["orders"] = r.section("orders", "select id,kind,uid,snapshot,amount,part_paid,currency,status,created,paid_at,coupon from orders where $1 or uid=$2 order by id desc limit 200", admin, uid)
	}
	if !admin || r.can("finance audit") {
		d["ledger"] = r.section("ledger", "select id,uid,oid,kind,amount,currency,created,case when $1 then note else '' end as note from ledger where $1 or uid=$2 order by id desc limit 200", admin, uid)
	}
	if !admin || r.can("tech") && !r.can("ops finance support audit") {
		d["services"] = r.section("services", "select *,coalesce((effective->>'level')::int,0) as level,units/100.0 billed from xp_meter where $1 or uid=$2 order by uid limit 200", admin, uid)
	}
	if !admin {
		d["wallet"] = r.section("wallet", "select currency,sum(amount) balance from ledger where uid=$1 and kind in ('balance','credit','return','reward','revoke','redeem','checkin','topup') group by currency", uid)
		d["devices"] = r.section("devices", "select id,label,created,issued,hardware is not null as bound,client_family,sub_primary,sub_last,sub_limited,sub_digest is not null as subscribed,feed_digest is not null as linked,feed_digest is not null and feed_nonce is not null as reusable from devices where uid=$1 order by id desc", uid)
		d["history"] = r.section("history", "select date(happened at time zone (select timezone from settings)) AS day,sum(weighted)*0.00000095367431640625/100 as mib from traffic_report where uid=$1 group by 1 order by 1 desc limit 31", uid)
		d["periods"] = r.section("periods", "select oid,starts,ends,revoked from periods where uid=$1 order by starts desc limit 100", uid)
		if r.wants("invites") {
			r.referralState(d)
			d["invites"] = r.count("select count(*) from accounts where invited_by=$1", uid)
		}
		return d
	}
	if r.can("ops finance support audit") {
		p, _ := strconv.Atoi(r.c.Query("page"))
		p = max(1, min(1000000, p))
		q := strings.TrimSpace(r.c.Query("q"))
		valid(len(q) <= 200)
		d["page"] = p
		d["accounts"] = r.section("accounts", "select id,closure_requested,email,tag,segment,suspended,subscription_paused,(select max(sub_limited) from devices where uid=accounts.id) as sub_limited,created,role from accounts where role='user' and position(lower($1) in lower(concat_ws(' ',email,tag,segment,id::text)))>0 order by id desc limit 200 offset $2", q, (p-1)*200)
		if r.wants("accounts") {
			d["customers"] = r.count("select count(*) from accounts where role='user' and position(lower($1) in lower(concat_ws(' ',email,tag,segment,id::text)))>0", q)
		}
		d["services"] = r.section("services", "select *,coalesce((effective->>'level')::int,0) as level,units/100.0 billed from xp_meter where uid in (select id from accounts where role='user' and position(lower($1) in lower(concat_ws(' ',email,tag,segment,id::text)))>0 order by id desc limit 200 offset $2)", q, (p-1)*200)
	}
	if r.can("ops audit") {
		d["plans"] = r.section("plans", "select * from plans order by id desc limit 200")
		d["coupons"] = r.section("coupons", "select * from coupons order by expires desc limit 100")
	}
	if r.can("finance audit") {
		d["payments"] = r.section("payments", "select * from transactions order by created desc limit 200")
		d["walletSales"] = r.section("walletSales", "select currency,sum(case when exists(select 1 from transactions t where t.oid=o.id and t.status='captured') then part_paid else amount end) total from orders o where status='paid' group by currency")
		d["revenue"] = r.section("revenue", "select currency,sum(amount) total from ledger where kind in ('payment','refund','extra','reverse') group by currency")
		d["daily"] = r.section("daily", "select date(created at time zone (select timezone from settings)) AS day,currency,sum(amount) total from ledger where kind in ('payment','refund','extra','reverse') group by 1,2 order by 1 desc limit 62")
	}
	if r.can("tech audit") {
		if r.edge != "" {
			hosts := strings.Split(r.edge, ",")
			d["edgeHost"] = hosts[0]
			d["edgeHosts"] = hosts
		}
		d["trends"] = r.section("trends", "select node,date(slot) AS day,count(*) samples,count(*) filter(where online) online,count(*) filter(where reachable) reachable,count(reachable) observed from observations group by node,date(slot) order by 2 desc,1 limit 100")
		d["alerts"] = r.section("alerts", "select id,node,created,resolved from alerts order by id desc limit 100")
		d["nodes"] = r.section("nodes", `select n.id,name,group_name,shared_groups,min_level,all_groups,native_overflow,cardinality(native_profiles) as native_count,native_ready,xray_ready,box_ready,connections,display_name,display_en,reset_day,native_key<>'' as native_enabled,enrolled,maintenance,revoked,revision,applied,heartbeat,checked,reachable,running,n.last_error,n.region,n.carrier,n.priority,n.cost,n.rate,n.capacity,n.retired_at,n.build,n.port,n.latency,n.memory,n.cpu_ms,n.disk_free,n.backlog,n.probe_source,
 coalesce(t.raw_mib,0) as raw_mib,
 (select count(distinct uid) from transfers where node=n.id and completed>now()-interval '5 minutes') as recent,
 coalesce(heartbeat>now()-interval '45 seconds',false) fresh,coalesce(checked>now()-interval '45 seconds',false) observed,
 (select count(*) from samples where node=n.id) pending,coalesce(t.billed,0) mib from nodes n left join (select h.node,sum(h.weighted)*0.00000095367431640625/100.0 billed,sum(h.raw_bytes) filter(where h.hr>=xp_node_start(b.reset_day,now()))*0.00000095367431640625 raw_mib from traffic_hours h join nodes b on b.id=h.node group by h.node) t on t.node=n.id order by n.id`)
	}
	if r.can("audit") {
		d["audit"] = r.section("audit", "select * from audit order by id desc limit 200")
	}
	if r.can("") {
		d["staff"] = r.section("staff", "select id,email,role,suspended from accounts where role<>'user' order by id")
		if jobs := os.Getenv("XP_JOBS"); jobs != "" && r.wants("system") {
			state := "notReady"
			var stamp time.Time
			req, _ := os.ReadFile(filepath.Join(jobs, "requested"))
			ack, _ := os.ReadFile(filepath.Join(jobs, "processed"))
			if string(req) != string(ack) {
				state = "processing"
			} else if b, err := os.ReadFile(filepath.Join(jobs, "backup-status")); err == nil {
				state = string(b)
				if info, e := os.Stat(filepath.Join(jobs, "backup-status")); e == nil {
					stamp = info.ModTime()
				}
			}
			d["backup"] = M{"state": state, "at": stamp}
		}
		if r.wants("system") && localInstance() != "" {
			var token string
			check(r.row("select grant_token from settings").Scan(&token))
			grant, status := localVerification(token)
			if token == "" {
				status = "notReady"
			}
			d["grant"] = M{"instance": localInstance(), "status": status, "expires": grant.Expires}
		}
		d["system"] = r.section("system", "select license,current_setting('server_version') dbversion,pg_database_size(current_database()) bytes from settings")
	}
	return d
}

// Projection is only a cost filter. Existing role predicates run before it.
// Keep empty lists for the role-derived admin navigation.
var viewSections = map[string]string{
	"sessions": "account", "events": "notice account", "articles": "tickets supportPage guide",
	"tickets": "home tickets supportPage", "orders": "portal orders account home financePage refundQueue reports",
	"ledger": "orders walletPage rewards account financePage", "wallet": "orders walletPage shop portal",
	"services": "portal subscriptions devices shop guide orders rewards account people nodes directory",
	"devices":  "devices portal subscriptions account", "history": "portal", "periods": "portal account",
	"invites": "rewards", "accounts": "directory people home", "coupons": "marketing plans catalog",
	"payments": "home financePage", "walletSales": "financePage", "revenue": "home financePage reports", "daily": "home financePage reports",
	"trends": "nodes", "alerts": "nodes", "nodes": "home fleet nodes system", "audit": "activity", "staff": "team",
	"system": "system home", "incidents": "reviews", "refunds": "orders refundQueue home",
	"rollups": "records fleet", "traffic": "records fleet", "activity": "subscriptions fleet", "accesses": "records fleet", "usage": "records fleet",
	"assets": "guide library tickets supportPage", "locations": "portal subscriptions records",
	"unconfirmed": "reports", "cards": "giftCards", "receipts": "reports", "sales": "reports", "growth": "reports", "lifecycle": "reports", "logins": "reports",
	"online": "fleet", "agents": "tickets library", "policySettings": "tasks branding", "tasks": "tasks system", "outbox": "tasks home",
}

func (r *request) wants(name string) bool {
	v := r.c.Query("view")
	pages, ok := viewSections[name]
	return v == "" || !ok || strings.Contains(" "+pages+" ", " "+v+" ")
}
func (r *request) section(name, query string, args ...any) json.RawMessage {
	if !r.wants(name) {
		return json.RawMessage("[]")
	}
	return r.list(query, args...)
}
