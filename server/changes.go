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
	valid(r.in.Purpose == "" || r.in.Purpose == "next")
	var active, oid, price, months, quota, speed, devices int64
	var currency, group string
	var level, reset int32
	var starts, ends, until, anchor time.Time
	err := r.row(`select plan,oid,currency,group_name,starts,ends,paid_until,cycle_start,
 (effective->>'price')::bigint,(effective->>'months')::int,(effective->>'quota')::bigint,speed,devices,coalesce((effective->>'level')::int,0),coalesce((effective->>'reset_day')::int,0) from active_service where uid=$1`, u).Scan(&active, &oid, &currency, &group, &starts, &ends, &until, &anchor, &price, &months, &quota, &speed, &devices, &level, &reset)
	if err == sql.ErrNoRows {
		require(!p.Addon && r.in.Purpose == "", 409, "limit")
		return "subscription", p.Price, 0, nil, nil
	}
	check(err)
	if r.in.Purpose == "next" {
		require(!p.Addon && !p.Trial && currency == p.Currency && until.Year() < 9999, 409, "otherplan")
		return "scheduled", p.Price, 0, oid, until
	}
	require(p.Addon || (until.Year() < 9999 && p.Product != "lifetime" && r.count("select count(*) from orders where uid=$1 and kind='scheduled' and status='paid' and id in (select oid from periods where starts>now())", u) == 0), 409, "otherplan")
	require(p.Addon || (p.Level >= level && p.ResetDay == reset), 409, "otherplan")
	if p.ID == active && !p.Addon {
		// A catalog edit must not silently downgrade an early renewal.
		require(p.Currency == currency && group == p.GroupName &&
			p.Quota >= quota && int64(p.Speed) >= speed && int64(p.Devices) >= devices, 409, "otherplan")
		return "subscription", p.Price, 0, nil, nil
	}
	require(currency == p.Currency && group == p.GroupName, 409, "otherplan")
	if p.Addon {
		if p.Product == "reset" {
			return "reset", p.Price, 0, oid, anchor
		}
		return "pack", p.Price, 0, oid, anchor
	}
	require(p.Price > price && int64(p.Months) == months && p.Quota >= quota && int64(p.Speed) >= speed && int64(p.Devices) >= devices && ends.Equal(until), 409, "otherplan")
	require(r.count("select count(*) from orders where parent=$1 and kind='upgrade' and status='paid'", oid) == 0, 409, "otherplan")
	due, offset := prorate(price, p.Price, ends.Unix()-time.Now().Unix(), ends.Unix()-starts.Unix())
	return "upgrade", due, offset, oid, anchor
}
func (r *request) validateTarget(id, uid, plan int64, kind string) {
	if kind == "scheduled" {
		require(r.count("select count(*) from orders o join active_service s on s.uid=o.uid and s.oid=o.parent and s.paid_until=o.cycle where o.id=$1", id) == 1, 409, "changed")
		return
	}
	if kind == "subscription" {
		// An unpaid renewal cannot outlive the service it was quoted against.
		// Legacy orders lack renewal_of and retain their original behavior.
		require(r.count(`select count(*) from orders o left join active_service s on s.uid=o.uid
 where o.id=$1 and o.uid=$2 and (s.plan is null or (s.plan=$3 and extract(year from s.paid_until)<9999 and not exists(select 1 from periods w join orders q on q.id=w.oid where w.uid=o.uid and not w.revoked and w.starts>now() and q.kind='scheduled')))
 and (not(o.snapshot ? 'renewal_of') or (o.snapshot->>'renewal_of')::bigint is not distinct from s.oid)`, id, uid, plan) == 1, 409, "otherplan")
		return
	}
	require(r.count(`select count(*) from orders o join active_service s on s.oid=o.parent and s.uid=o.uid and s.cycle_start=o.cycle
 where o.id=$1 and (o.kind in ('pack','reset') or (s.ends=s.paid_until and not exists(select 1 from orders x where x.parent=s.oid and x.kind='upgrade' and x.status='paid')))`, id) == 1, 409, "changed")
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
