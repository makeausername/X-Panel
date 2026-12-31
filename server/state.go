package main

import "time"

func (r *request) snapshot() M {
	uid := r.me.ID
	d := M{"setup": r.count("select count(*) from accounts where role='owner'") == 0,
		"settings": r.list("select name,color,timezone,contact,notice,notice_en,guide,guide_en,link,registration,payments from settings"),
		"plans":    r.list("select * from plans where active order by price limit 100"),
		"time":     time.Now().UTC()}
	if uid == 0 {
		return d
	}
	raw, _ := r.c.Cookie("xp_" + r.area)
	d["me"] = r.list("select a.id,email,role,suspended,lang,zone,marketing,mfa<>'' as mfa, a.created from accounts a where id=$1", uid)
	d["sessions"] = r.list("select created,expires,digest=$1 as current from sessions where uid=$2 and expires>now() order by created desc limit 30", hash(raw), uid)
	d["events"] = r.list("select id,kind,message,created from events where uid=$1 order by id desc limit 100", uid)
	admin := r.area == "admin"
	if !admin || r.can("support") {
		d["tickets"] = r.list(`select t.*, (select json_agg(x order by x.id) from (select r.id,r.body,r.internal,r.created,a.role from replies r join accounts a on a.id=r.uid where r.ticket=t.id and ($1 or not internal) order by r.id desc limit 100) x) as replies from tickets t where $1 or uid=$2 order by updated desc limit 100`, admin, uid)
	}
	if !admin || r.can("finance support audit") {
		d["orders"] = r.list("select id,uid,snapshot,amount,currency,status,created,paid_at,coupon from orders where $1 or uid=$2 order by id desc limit 200", admin, uid)
	}
	if !admin || r.can("finance audit") {
		d["ledger"] = r.list("select id,uid,oid,kind,amount,currency,created,case when $1 then note else '' end as note from ledger where $1 or uid=$2 order by id desc limit 200", admin, uid)
	}
	if !admin || r.can("ops support tech finance") {
		d["services"] = r.list("select * from active_service where $1 or uid=$2 order by uid limit 200", admin, uid)
	}
	if !admin {
		d["wallet"] = r.list("select currency,sum(amount) balance from ledger where uid=$1 and kind in ('balance','credit','return','reward','revoke') group by currency", uid)
		d["devices"] = r.list("select id,label,created from devices where uid=$1 order by id desc", uid)
		d["history"] = r.list("select day,sum(mib) mib from (select date(happened) AS day,mib from usage_batches where uid=$1) x group by day order by day desc limit 31", uid)
		d["periods"] = r.list("select oid,starts,ends,revoked from periods where uid=$1 order by starts desc limit 100", uid)
		d["invites"] = r.count("select count(*) from accounts where invited_by=$1", uid)
		return d
	}
	if r.can("ops finance support audit") {
		d["accounts"] = r.list("select id,email,tag,suspended,created,role from accounts where role='user' order by id desc limit 200")
		d["customers"] = r.count("select count(*) from accounts where role='user'")
	}
	if r.can("ops audit") {
		d["plans"] = r.list("select * from plans order by id desc limit 200")
		d["coupons"] = r.list("select * from coupons order by expires desc limit 100")
	}
	if r.can("finance audit") {
		d["payments"] = r.list("select * from transactions order by created desc limit 200")
		d["revenue"] = r.list("select currency,sum(amount) total from ledger where kind in ('payment','refund') group by currency")
		d["daily"] = r.list("select date(created at time zone (select timezone from settings)) AS day,currency,sum(amount) total from ledger where kind in ('payment','refund') group by 1,2 order by 1 desc limit 62")
	}
	if r.can("tech audit") {
		d["nodes"] = r.list(`select n.id,name,group_name,enrolled,maintenance,revoked,revision,applied,heartbeat,checked,reachable,running,last_error,
 coalesce(heartbeat>now()-interval '45 seconds',false) fresh,coalesce(checked>now()-interval '45 seconds',false) observed,
 (select count(*) from samples where node=n.id) pending,(select coalesce(sum(mib),0) from usage_batches where node=n.id) mib from nodes n order by id`)
	}
	if r.can("audit") {
		d["audit"] = r.list("select * from audit order by id desc limit 200")
	}
	if r.can("") {
		d["staff"] = r.list("select id,email,role,suspended from accounts where role<>'user' order by id")
		d["system"] = r.list("select license,current_setting('server_version') dbversion,pg_database_size(current_database()) bytes from settings")
	}
	return d
}
