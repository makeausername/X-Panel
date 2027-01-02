package main

import (
	"database/sql"
	"fmt"
	"strings"
	"time"
)

func nextMonth(start time.Time, months, anchor int) time.Time {
	last := time.Date(start.Year(), start.Month()+time.Month(months)+1, 0, start.Hour(), start.Minute(), start.Second(), start.Nanosecond(), start.Location())
	return last.AddDate(0, 0, min(last.Day(), anchor)-last.Day())
}
func (r *request) userCommand() M {
	f, u := r.in, r.me.ID
	if r.action != "cancel" && r.action != "remove" && r.action != "requestRefund" && r.action != "appeal" {
		allowed(!r.me.Suspended)
	}
	switch r.action {
	case "appeal":
		valid(len(strings.TrimSpace(f.Note)) > 0 && len(f.Note) <= 1000)
		require(r.exec("update incidents set appeal=$1,status='appealed',updated=now() where id=$2 and uid=$3 and status in ('open','restricted')", f.Note, f.ID, u) == 1, 409, "changed")
	case "claimDays":
		r.reauth()
		r.claimDays(u)
	case "rotateInvite":
		r.reauth()
		r.exec("update accounts set invite_code=$1,invite_since=now(),legacy_invite=false where id=$2", "i"+random(16), u)
	case "revokeDevice":
		r.reauth()
		require(r.exec("update devices set hardware=null,client_family=null,sub_digest=null,profile_digest=null,feed_digest=null,stream_digest=null,feed_nonce=null,issued=null where id=$1 and uid=$2", f.Device, u) == 1, 404, "missing")
	case "resetSubscription":
		r.resetSubscription()
	case "prepareImport", "prepareSubscription":
		return r.prepareImport()
	case "feed":
		return r.issueFeed()
	case "profile":
		return r.profile()
	case "redeem", "checkin", "topup":
		return r.wallet()
	case "requestRefund":
		valid(len(strings.TrimSpace(f.Note)) > 0 && len(f.Note) < 600)
		r.count("select id from orders where id=$1 and uid=$2 and status in ('paid','processing') for update", f.ID, u)
		require(r.exec("insert into refund_cases(oid,uid,reason) values($1,$2,$3) on conflict do nothing", f.ID, u, f.Note) == 1, 409, "alreadyUsed")
	case "deposit":
		return r.deposit()
	case "quote":
		p, err := r.q.ActivePlan(r.ctx, f.ID)
		check(err)
		p = r.selectTerm(p)
		require(int64(p.Revision) == f.Revision, 409, "changed")
		kind, amount, credit, _, _ := r.quote(p)
		if p.Trial {
			amount = 0
		}
		return M{"kind": kind, "amount": amount, "credit": credit, "currency": p.Currency}
	case "order":
		r.count("select id from accounts where id=$1 for update", u)
		valid(len(f.Key) >= 12 && len(f.Key) <= 80)
		var id, prior, revision int64
		var priorCoupon, priorPurpose string
		var priorMonths int64
		err := r.row("select id,plan,coalesce(coupon,''),(snapshot->>'revision')::int,coalesce(snapshot->>'purpose',''),coalesce((snapshot->>'request_months')::int,0) from orders where request_key=$1 and uid=$2", f.Key, u).Scan(&prior, &id, &priorCoupon, &revision, &priorPurpose, &priorMonths)
		if err == nil {
			require(priorMonths == f.Months && priorPurpose == f.Purpose && id == f.ID && f.Revision == revision && priorCoupon == strings.ToUpper(strings.TrimSpace(f.Coupon)), 409, "conflict")
			return M{"id": prior}
		}
		if err != sql.ErrNoRows {
			check(err)
		}
		p, err := r.q.ActivePlan(r.ctx, f.ID)
		check(err)
		p = r.selectTerm(p)
		r.reserve(p)
		require(int64(p.Revision) == f.Revision, 409, "changed")
		require(r.count("select count(*) from settings where payments") == 1, 409, "channel")
		level := p.Level
		if p.Addon {
			level = int32(r.count("select coalesce(max((effective->>'level')::int),0) from active_service where uid=$1", u))
		}
		require(r.count("select count(*) from nodes n where xp_route(n,$1,$2) and enrolled and not revoked and not maintenance and running and (retired_at is null or retired_at>now()) and heartbeat>now()-interval '45 seconds'", p.GroupName, level) > 0, 409, "offline")
		r.requireEdge(p.GroupName, level)
		kind, amount, credit, parent, cycle := r.quote(p)
		coupon := strings.ToUpper(strings.TrimSpace(f.Coupon))
		if p.Trial {
			valid(coupon == "" && kind == "subscription")
			amount = 0
		}
		base := amount
		if coupon != "" {
			var pct int64
			err = r.row("update coupons set remaining=remaining-1 where active and code=$1 and remaining>0 and expires>now() and (not renewal or ($2::text='subscription' and exists(select 1 from active_service where uid=$3 and plan=$4))) returning discount", coupon, kind, u, f.ID).Scan(&pct)
			if err == sql.ErrNoRows {
				panic(failure{409, "coupon"})
			}
			check(err)
			amount = discount(amount, pct)
		}
		id = r.count(`insert into orders(uid,request_key,plan,snapshot,amount,currency,coupon,kind,parent,cycle)
 select $1,$2,id,to_jsonb(p)||(select jsonb_build_object('months',$12::int,'price',$13::bigint,'purpose',$14::text,'request_months',$15::int,'before_coupon',$10::bigint,'upgrade_credit',$11::bigint,'level',$9::int,'reward_pct',reward,'first_only',first_only,'reward_days',reward_days,'renewal_of',(select oid from active_service where uid=$1)) from settings),$3,currency,nullif($4,''),$6,$7,$8 from plans p where id=$5 returning id`, u, f.Key, amount, coupon, f.ID, kind, parent, cycle, level, base, credit, p.Months, p.Price, f.Purpose, f.Months)
		return M{"id": id}
	case "cancel":
		require(r.exec("update orders set status='closed' where uid=$1 and id=$2 and status='pending'", u, f.ID) == 1, 409, "conflict")
		r.exec("insert into ledger(uid,oid,kind,amount,currency,note) select uid,id,'return',part_paid,currency,'cancel' from orders where id=$1 and part_paid>0", f.ID)
		r.exec("update coupons set remaining=remaining+1 where code=(select coupon from orders where id=$1)", f.ID)
	case "pay", "intent", "confirm":
		return r.checkout()
	case "balance":
		return r.settle(false)
	case "device":
		r.addDevice(u)
	case "remove":
		var subscribed bool
		require(r.row("select sub_digest is not null from devices where uid=$1 and id=$2 for update", u, f.ID).Scan(&subscribed) == nil, 404, "missing")
		if subscribed {
			r.reauth()
		}
		require(r.exec("delete from devices where id=$1 and uid=$2", f.ID, u) == 1, 404, "missing")
	case "credential":
		r.reauth()
		require(r.count("select count(*) from measured_service where uid=$1 and units<quota*100", u) == 1, 409, "limit")
		r.count("select id from accounts where id=$1 for update", u)
		r.exec("update devices set hardware=null,client_family=null,sub_digest=null,profile_digest=null,feed_digest=null,stream_digest=null,feed_nonce=null,issued=null where uid=$1", u)
		token := random(32)
		r.exec("insert into credentials(uid,digest) values($1,$2) on conflict(uid) do update set digest=excluded.digest,changed=now()", u, hash(token))
		return M{"secret": token}
	default:
		allowed(false)
	}
	return nil
}
func discount(amount, pct int64) int64 { return max(1, (amount*(100-pct)+50)/100) }
func (r *request) ledger(uid, oid int64, kind string, amount int64, currency, note string) {
	r.exec("insert into ledger(uid,oid,kind,amount,currency,note) values($1,nullif($2,0),$3,$4,$5,$6)", uid, oid, kind, amount, currency, note)
}
func (r *request) balance(uid int64, currency string) int64 {
	return r.count("select coalesce(sum(amount),0) from ledger where uid=$1 and currency=$2 and kind in ('balance','credit','return','reward','revoke','redeem','checkin','topup')", uid, currency)
}

// Local sandbox confirmations are computed from the locked order. They cannot
// be enabled as a live merchant webhook.
func (r *request) settle(retry bool) M {
	f := r.in
	var uid, part, amount, months, plan int64
	var status, currency, targetGroup string
	var level int32
	var created time.Time
	var kind string
	check(r.row(`select uid,amount,part_paid,status,currency,created,(snapshot->>'months')::int,plan,kind,snapshot->>'group_name',coalesce((snapshot->>'level')::int,0) from orders where id=$1 for update`, f.ID).Scan(&uid, &amount, &part, &status, &currency, &created, &months, &plan, &kind, &targetGroup, &level))
	allowed(retry || uid == r.me.ID)
	// Follow the node -> account lock order used by transfer claims.
	if !retry && status == "pending" && r.action == "balance" && time.Since(created) < orderWindow(kind) {
		r.requireEdge(targetGroup, level)
	}
	r.count("select id from accounts where id=$1 for update", uid)
	if !retry {
		if status == "paid" || status == "processing" || status == "refunded" {
			return M{"status": status}
		}
		require(status == "pending" && time.Since(created) < orderWindow(kind), 409, "closed")
		require(r.count("select count(*) from settings where payments") == 1, 409, "channel")
		r.validateTarget(f.ID, uid, plan, kind)
		if r.action == "balance" {
			require(r.balance(uid, currency) >= amount-part, 409, "funds")
			r.ledger(uid, f.ID, "balance", part-amount, currency, "")
		} else {
			r.exec("insert into transactions(reference,oid,amount,currency,status) values($1,$2,$3,$4,'captured')", "sandbox-"+fmt.Sprint(f.ID), f.ID, amount-part, currency)
			r.ledger(uid, f.ID, "payment", amount-part, currency, "")
		}
		r.exec("update orders set paid_at=now(),status='processing' where id=$1", f.ID)
		if r.edge == "" && f.Kind == "delay" && kind == "subscription" {
			r.event(uid, "processing", fmt.Sprint(f.ID))
			return M{"status": "processing"}
		}
	} else {
		require(status == "processing", 409, "conflict")
	}
	r.validateTarget(f.ID, uid, plan, kind)
	if kind == "subscription" || kind == "scheduled" {
		var start time.Time
		var anchor int
		err := r.row("select ends,case when exists(select 1 from referral_days d where d.applied=periods.oid and not d.revoked) then extract(day from ends)::int else anchor_day end from periods where uid=$1 and not revoked and ends>now() order by ends desc limit 1", uid).Scan(&start, &anchor)
		if err == sql.ErrNoRows {
			start = time.Now().UTC()
			anchor = start.Day()
		} else {
			check(err)
		}
		end := nextMonth(start.UTC(), int(months), anchor)
		if r.count("select count(*) from orders where id=$1 and snapshot->>'product'='lifetime'", f.ID) > 0 {
			end = time.Date(9999, 12, 31, 0, 0, 0, 0, time.UTC)
		} else if amount > 0 {
			end = r.applyDays(uid, f.ID, end)
		}
		r.exec("insert into periods(oid,uid,starts,ends,anchor_day) values($1,$2,$3,$4,$5)", f.ID, uid, start, end, anchor)
	}
	r.exec("update orders set status='paid' where id=$1", f.ID)
	r.award(f.ID, uid, amount, currency)
	r.event(uid, "paid", fmt.Sprint(f.ID))
	return M{"status": "paid"}
}
func (r *request) refund() {
	f := r.in
	r.reauth()
	valid(len(strings.TrimSpace(f.Note)) > 0)
	var uid, part, amount int64
	var currency, status string
	check(r.row("select uid,amount,part_paid,currency,status from orders where id=$1 for update", f.ID).Scan(&uid, &amount, &part, &currency, &status))
	if status == "refunded" {
		return
	}
	require(status == "paid" || status == "processing", 409, "conflict")
	r.count("select id from accounts where id=$1 for update", uid)
	require(r.count("select count(*) from periods p join periods x on x.uid=p.uid and x.starts>=p.ends and not x.revoked where p.oid=$1", f.ID) == 0, 409, "later")
	require(r.count("select count(*) from orders where parent=$1 and status='paid'", f.ID) == 0, 409, "later")
	require(r.count("select count(*) from orders o join orders x on x.parent=o.parent and x.paid_at>=o.paid_at and x.id<>o.id where o.id=$1 and o.kind in ('reset','upgrade') and x.status='paid'", f.ID) == 0, 409, "later")
	r.exec("update referral_days set applied=null where applied=$1", f.ID)
	r.exec("update referral_days set revoked=true where source=$1 and applied is null", f.ID)
	require(r.count("select count(*) from referral_days where source=$1 and not revoked", f.ID) == 0, 409, "review")
	r.exec("update periods set revoked=true where oid=$1", f.ID)
	r.exec("update orders set status='refunded' where id=$1", f.ID)
	if r.exec("update transactions set status='refunded' where oid=$1 and status='captured'", f.ID) > 0 {
		r.ledger(uid, f.ID, "refund", part-amount, currency, f.Note)
		if part > 0 {
			r.ledger(uid, f.ID, "return", part, currency, f.Note)
		}
	} else {
		r.ledger(uid, f.ID, "return", amount, currency, f.Note)
	}
	var inviter, reward int64
	err := r.row("select uid,amount from ledger where oid=$1 and kind='reward'", f.ID).Scan(&inviter, &reward)
	if err == nil {
		r.count("select id from accounts where id=$1 for update", inviter)
		require(r.balance(inviter, currency) >= reward, 409, "review")
		r.ledger(inviter, f.ID, "revoke", -reward, currency, f.Note)
	} else if err != sql.ErrNoRows {
		check(err)
	}
	r.exec("update refund_cases set status='refunded',decision=$2,resolved=now() where oid=$1", f.ID, f.Note)
	r.event(uid, "refunded", fmt.Sprint(f.ID))
}

func (r *request) addDevice(u int64) int64 {
	f := r.in
	valid(len(strings.TrimSpace(f.Name)) > 0 && len(f.Name) <= 80)
	r.count("select id from accounts where id=$1 for update", u)
	require(r.count("select count(*) from measured_service where uid=$1 and units<quota*100 and devices>(select count(*) from devices where uid=$1)", u) == 1, 409, "limit")
	return r.count("insert into devices(uid,label) values($1,$2) returning id", u, strings.TrimSpace(f.Name))
}

// Lock the order before the wallet. A request key represents one debit even
// when its original acknowledgement arrives after cancellation or payment.
func (r *request) deposit() M {
	f, u := r.in, r.me.ID
	valid(f.Amount > 0 && len(f.Key) >= 12 && safeCode.MatchString(f.Key))
	ref := fmt.Sprintf("deposit-%d-%s", f.ID, f.Key)
	var plan, left int64
	var currency, kind string
	var pending bool
	allowed(r.row("select plan,kind,currency,amount-part_paid,status='pending' and created>now()-case when kind='upgrade' then interval '15 minutes' else interval '30 minutes' end from orders where uid=$1 and id=$2 for update", u, f.ID).Scan(&plan, &kind, &currency, &left, &pending) == nil)
	if r.exec("insert into wallet_ops(uid,reference,amount,currency,kind) values($1,$2,$3,$4,'deposit') on conflict do nothing", u, ref, f.Amount, currency) == 0 {
		require(r.count("select count(*) from wallet_ops where reference=$1 and uid=$2 and amount=$3 and currency=$4 and kind='deposit'", ref, u, f.Amount, currency) == 1, 409, "conflict")
		return M{"id": f.ID}
	}
	require(pending && f.Amount < left, 409, "conflict")
	require(r.count("select count(*) from settings where payments") == 1, 409, "channel")
	r.count("select id from accounts where id=$1 for update", u)
	r.validateTarget(f.ID, u, plan, kind)
	require(r.balance(u, currency) >= f.Amount, 409, "funds")
	r.ledger(u, 0, "balance", -f.Amount, currency, ref)
	r.exec("update orders set part_paid=part_paid+$1 where id=$2", f.Amount, f.ID)
	return M{"id": f.ID}
}
