package main

import (
	"database/sql"
	"fmt"
	"time"
	"xpanel.local/server/store"
)

// All local quotes use the order's currency and UTC billing boundaries.
func (r *request) quote(p store.Plan) (kind string, amount, credit int64, parent, cycle any) {
	u := r.me.ID
	var active, oid, price, months, quota, speed, devices int64
	var currency, group string
	var level, reset int32
	var starts, ends, until, anchor time.Time
	err := r.row(`select plan,oid,currency,group_name,starts,ends,paid_until,cycle_start,
 (effective->>'price')::bigint,(effective->>'months')::int,(effective->>'quota')::bigint,speed,devices,coalesce((effective->>'level')::int,0),coalesce((effective->>'reset_day')::int,0) from active_service where uid=$1`, u).Scan(&active, &oid, &currency, &group, &starts, &ends, &until, &anchor, &price, &months, &quota, &speed, &devices, &level, &reset)
	if err == sql.ErrNoRows {
		require(!p.Addon, 409, "limit")
		return "subscription", p.Price, 0, nil, nil
	}
	check(err)
	require(p.Addon || (p.Level >= level && p.ResetDay == reset), 409, "otherplan")
	if p.ID == active && !p.Addon {
		// A catalog edit must not silently downgrade an early renewal.
		require(p.Currency == currency && group == p.GroupName && int64(p.Months) == months &&
			p.Quota >= quota && int64(p.Speed) >= speed && int64(p.Devices) >= devices, 409, "otherplan")
		return "subscription", p.Price, 0, nil, nil
	}
	require(currency == p.Currency && group == p.GroupName, 409, "otherplan")
	if p.Addon {
		return "pack", p.Price, 0, oid, anchor
	}
	require(p.Price > price && int64(p.Months) == months && p.Quota >= quota && int64(p.Speed) >= speed && int64(p.Devices) >= devices && ends.Equal(until), 409, "otherplan")
	require(r.count("select count(*) from orders where parent=$1 and kind='upgrade' and status='paid'", oid) == 0, 409, "otherplan")
	// Whole remaining minutes, rounded up to a cent. Bounded by catalog limits.
	m := max(1, int64(time.Until(ends)/time.Minute))
	total := max(1, int64(ends.Sub(starts)/time.Minute))
	m = min(m, total)
	due := max(1, ((p.Price-price)*m+total-1)/total)
	return "upgrade", due, (p.Price*m+total-1)/total - due, oid, anchor
}
func (r *request) validateTarget(id, uid, plan int64, kind string) {
	if kind == "subscription" {
		// An unpaid renewal cannot outlive the service it was quoted against.
		// Legacy orders lack renewal_of and retain their original behavior.
		require(r.count(`select count(*) from orders o left join active_service s on s.uid=o.uid
 where o.id=$1 and o.uid=$2 and (s.plan is null or s.plan=$3)
 and (not(o.snapshot ? 'renewal_of') or (o.snapshot->>'renewal_of')::bigint is not distinct from s.oid)`, id, uid, plan) == 1, 409, "otherplan")
		return
	}
	require(r.count(`select count(*) from orders o join active_service s on s.oid=o.parent and s.uid=o.uid and s.cycle_start=o.cycle
 where o.id=$1 and (o.kind='pack' or (s.ends=s.paid_until and not exists(select 1 from orders x where x.parent=s.oid and x.kind='upgrade' and x.status='paid')))`, id) == 1, 409, "changed")
}

// Exercise duplicate real receipts separately from delivery of the same event.
func (r *request) reconcile() {
	allowed(r.can("finance"))
	r.reauth()
	f := r.in
	valid(f.Note != "")
	var uid, amount int64
	var currency, status string
	check(r.row("select uid,amount-part_paid,currency,status from orders where id=$1 for update", f.ID).Scan(&uid, &amount, &currency, &status))
	ref := "exception-" + fmt.Sprint(f.ID)
	if r.action == "extra" {
		require(status == "paid" || status == "closed", 409, "conflict")
		if r.exec("insert into transactions(reference,oid,amount,currency,status,reason) values($1,$2,$3,$4,'review',$5) on conflict do nothing", ref, f.ID, amount, currency, f.Note) > 0 {
			r.ledger(uid, f.ID, "extra", amount, currency, f.Note)
		}
	} else {
		if r.exec("update transactions set status='refunded' where reference=$1 and status='review'", ref) > 0 {
			r.ledger(uid, f.ID, "reverse", -amount, currency, f.Note)
		}
	}
}
