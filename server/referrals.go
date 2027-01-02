package main

import (
	"database/sql"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var inviteCode = regexp.MustCompile("^i[0-9a-f]{32}$")

func invitation(raw string) string {
	code := strings.ToLower(strings.TrimSpace(raw))
	if inviteCode.MatchString(code) {
		return code
	}
	if n, err := strconv.ParseInt(code, 10, 64); err == nil && n > 0 {
		return strconv.FormatInt(n, 10)
	}
	return ""
}

func (r *request) inviter() any {
	f := r.in
	code := invitation(f.Ref)
	required := r.count("select count(*) from settings where signup_invite") != 0
	if f.Ref == "" && f.UID == 0 {
		require(!required, 403, "inviteRequired")
		return nil
	}
	if f.UID != 0 {
		valid(f.UID > 0 && (f.Ref == "" || code == strconv.FormatInt(f.UID, 10)))
		code = strconv.FormatInt(f.UID, 10)
	}
	require(code != "" && (!required || inviteCode.MatchString(code)), 403, "inviteRequired")
	var uid int64
	legacy, _ := strconv.ParseInt(code, 10, 64)
	err := r.row("select id from accounts where role='user' and not suspended and (invite_code=$1 or (legacy_invite and id=$2)) for update", code, legacy).Scan(&uid)
	require(err != sql.ErrNoRows, 403, "inviteRequired")
	check(err)
	require(r.count(`select count(*) from accounts a cross join settings s where a.id=$1
 and (s.invite_days=0 or coalesce(a.invite_since,a.created)+s.invite_days*interval '1 day'>now())
 and (s.invite_limit=0 or (select count(*) from accounts i where i.invited_by=a.id and i.created>=coalesce(a.invite_since,a.created))<s.invite_limit)`, uid) == 1, 403, "inviteRequired")
	return uid
}

func (r *request) referralState(d M) {
	u := r.me.ID
	var code string
	check(r.row("select coalesce(invite_code,'') from accounts where id=$1", u).Scan(&code))
	d["inviteCode"] = code
	d["invitation"] = r.list(`select x.used, x.until_date,(x.until_date is null or x.until_date>now()) and (x.maximum=0 or x.used<x.maximum) as active from
 (select s.invite_limit maximum, case when s.invite_days>0 then coalesce(a.invite_since,a.created)+s.invite_days*interval '1 day' end until_date,
 (select count(*) from accounts i where i.invited_by=a.id and i.created>=coalesce(a.invite_since,a.created)) used from accounts a cross join settings s where a.id=$1) x`, u)
	d["referralDays"] = r.list(`select date(a.created at time zone s.timezone) as day,count(*) as joined,
    count(*) filter(where exists(select 1 from orders o where o.uid=a.id and o.status='paid' and o.amount>0 and o.kind='subscription')) as converted
    from accounts a cross join settings s where a.invited_by=$1 group by 1 order by 1 desc limit 31`, u)
	d["conversions"] = r.count("select count(*) from accounts a where a.invited_by=$1 and exists(select 1 from orders o where o.uid=a.id and o.kind='subscription' and o.amount>0 and o.status='paid')", u)
	d["rewardTotals"] = r.list("select currency,sum(amount) total from ledger where uid=$1 and kind in ('reward','revoke') group by currency", u)
	d["dayCredits"] = r.list("select sum(days) total, applied is not null as redeemed from referral_days where inviter=$1 and not revoked group by 2", u)
}

// Snapshot the policy at checkout. Zero-priced trials, packs and upgrades
// cannot consume a first paid subscription reward.
func (r *request) award(oid, uid, amount int64, currency string) {
	if amount <= 0 {
		return
	}
	var inviter sql.NullInt64
	var days, pct int64
	var first bool
	var kind string
	check(r.row(`select a.invited_by,o.kind,coalesce((snapshot->>'reward_days')::int,0),coalesce((snapshot->>'first_only')::bool,false),coalesce((snapshot->>'reward_pct')::int,s.reward)
 from orders o join accounts a on a.id=o.uid cross join settings s where o.id=$1`, oid).Scan(&inviter, &kind, &days, &first, &pct))
	if !inviter.Valid || inviter.Int64 >= uid {
		return
	}
	if days > 0 || first {
		if kind != "subscription" || r.count("select count(*) from orders where uid=$1 and id<>$2 and status='paid' and amount>0 and kind='subscription'", uid, oid) != 0 {
			return
		}
	}
	if r.count("select count(*) from (select id from accounts where id=$1 and not suspended and role='user' for update) x", inviter.Int64) != 1 {
		return
	}
	if days > 0 {
		r.exec("insert into referral_days(source,inviter,invitee,days) values($1,$2,$3,$4)", oid, inviter.Int64, uid, days)
	} else if reward := amount * pct / 100; reward > 0 {
		r.ledger(inviter.Int64, oid, "reward", reward, currency, "")
	}
}

// Serialize a manual claim with purchases, refunds and other day awards.
func (r *request) claimDays(uid int64) {
	require(r.count("select count(*) from (select id from accounts where id=$1 and not suspended for update) a", uid) == 1, 403, "forbidden")
	var oid int64
	var end time.Time
	err := r.row(`select p.oid,p.ends from periods p join orders o on o.id=p.oid
 where p.uid=$1 and not p.revoked and p.ends>now() and o.status='paid' and o.amount>0
 and exists(select 1 from active_service s where s.uid=p.uid and s.paid_until=p.ends)
 order by p.ends desc limit 1 for update of p`, uid).Scan(&oid, &end)
	require(err != sql.ErrNoRows, 409, "limit")
	check(err)
	next := r.applyDays(uid, oid, end.UTC())
	require(next.After(end), 409, "alreadyUsed")
	require(r.exec("update periods set ends=$1 where oid=$2 and ends=$3 and not revoked", next, oid, end) == 1, 409, "changed")
}

// Redemption is atomic with a paid term. Keep the order tail and calendar
// anchors distinct so an early renewal never resets the current quota.
func (r *request) applyDays(uid, oid int64, end time.Time) time.Time {
	days := r.count(`with due as (update referral_days set applied=$1 where source in (select source from referral_days
 where inviter=$2 and not revoked and applied is null order by source limit 10 for update) returning days)
 select coalesce(sum(days),0) from due`, oid, uid)
	return end.AddDate(0, 0, int(days))
}
