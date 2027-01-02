package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strconv"
	"strings"
	"time"
	"xpanel.local/server/store"
)

func currencyOK(c string) bool { return c == "CNY" || c == "USD" }

func (r *request) reserve(p store.Plan) {
	if p.Segment != "" {
		require(r.count("select count(*) from accounts where id=$1 and segment=$2", r.me.ID, p.Segment) > 0, 409, "limit")
	}
	if p.Stock > 0 {
		require(r.count("select count(*) from orders where plan=$1 and status in ('pending','processing','paid')", p.ID) < int64(p.Stock), 409, "soldOut")
	}
	if p.PerUser > 0 {
		require(r.count("select count(*) from orders where plan=$1 and uid=$2 and status in ('pending','processing','paid')", p.ID, r.me.ID) < int64(p.PerUser), 409, "limit")
	}
	if p.Trial {
		require(!p.Addon && r.count("select count(*) from orders where uid=$1 and status<>'closed'", r.me.ID) == 0, 409, "trialUsed")
	}
}

// A local payment round trip. The sandbox signs the order read from PostgreSQL,
// never arbitrary client amounts. This signing key has no external authority.
func (r *request) receiptSignature(oid, uid, amount int64, currency, ref string) string {
	h := hmac.New(sha256.New, []byte(r.setup))
	fmt.Fprintf(h, "local-shop/v1/%d/%d/%d/%s/%s", oid, uid, amount, currency, ref)
	return hex.EncodeToString(h.Sum(nil))
}
func (r *request) checkout() M {
	f := r.in
	var amount int64
	var currency, status string
	allowed(r.row("select amount-part_paid,currency,status from orders where id=$1 and uid=$2 for update", f.ID, r.me.ID).Scan(&amount, &currency, &status) == nil)
	ref := "sandbox-" + strconv.FormatInt(f.ID, 10)
	if r.action == "intent" {
		require(status == "pending" && r.count("select count(*) from orders where id=$1 and created>now()-case when kind='upgrade' then interval '15 minutes' else interval '30 minutes' end", f.ID) == 1, 409, "closed")
		return M{"id": f.ID, "reference": ref, "amount": amount, "currency": currency, "signature": r.receiptSignature(f.ID, r.me.ID, amount, currency, ref)}
	}
	if r.action == "confirm" {
		allowed(f.Reference == ref && hmac.Equal([]byte(f.Signature), []byte(r.receiptSignature(f.ID, r.me.ID, f.Amount, f.Currency, ref))))
		require(f.Amount == amount && f.Currency == currency, 409, "review")
	}
	result := r.settle(false)
	r.exec("insert into receipts(reference,oid,status,amount,currency) values($1,$2,'verified',$3,$4) on conflict do nothing", ref, f.ID, amount, currency)
	return result
}

func (r *request) wallet() M {
	f, u := r.in, r.me.ID
	r.count("select id from accounts where id=$1 for update", u)
	var ref string
	switch r.action {
	case "redeem":
		var id int64
		require(r.row("update gift_cards set uid=$1,redeemed=now() where digest=$2 and uid is null and not disabled and expires>now() returning id,amount,currency", u, hash(strings.TrimSpace(f.Code))).Scan(&id, &f.Amount, &f.Currency) == nil, 409, "cardInvalid")
		ref = fmt.Sprintf("gift/%d", id)
	case "topup":
		valid(f.Amount > 0 && f.Amount <= 100000000 && currencyOK(f.Currency) && len(f.Key) >= 12 && len(f.Key) <= 80)
		require(r.count("select count(*) from settings where payments") == 1, 409, "channel")
		ref = fmt.Sprintf("sandbox/%d/%s", u, f.Key)
	case "checkin":
		f.Amount = r.count("select bonus from settings")
		require(f.Amount > 0, 409, "disabled")
		f.Currency = "CNY"
		ref = fmt.Sprintf("daily/%d/%s", u, time.Now().UTC().Format(time.DateOnly))
	}
	if r.exec("insert into wallet_ops(uid,reference,amount,currency,kind) values($1,$2,$3,$4,$5) on conflict do nothing", u, ref, f.Amount, f.Currency, r.action) == 0 {
		require(r.action == "topup" && r.count("select count(*) from wallet_ops where reference=$1 and uid=$2 and amount=$3 and currency=$4", ref, u, f.Amount, f.Currency) > 0, 409, "alreadyUsed")
		return M{"status": "paid"}
	}
	r.ledger(u, 0, r.action, f.Amount, f.Currency, ref)
	r.event(u, r.action, fmt.Sprint(f.Amount, " ", f.Currency))
	return M{"status": "paid"}
}

func (r *request) tradeAdmin() M {
	f := r.in
	switch r.action {
	case "issue":
		allowed(r.can("finance"))
		r.reauth()
		valid(f.Amount > 0 && f.Amount <= 100000000 && currencyOK(f.Currency) && f.Days > 0 && f.Days <= 3650 && f.Remaining >= 1 && f.Remaining <= 50)
		codes := []string{}
		for i := int64(0); i < f.Remaining; i++ {
			code := "XP-" + random(16)
			r.exec("insert into gift_cards(digest,amount,currency,expires) values($1,$2,$3,now()+$4*interval '1 day')", hash(code), f.Amount, f.Currency, f.Days)
			codes = append(codes, code)
		}
		return M{"secret": strings.Join(codes, "\n")}
	case "voidCard":
		allowed(r.can("finance"))
		r.reauth()
		require(r.exec("update gift_cards set disabled=true where id=$1 and not disabled and uid is null", f.ID) == 1, 409, "changed")
	case "declineRefund":
		allowed(r.can("finance"))
		r.reauth()
		valid(len(strings.TrimSpace(f.Note)) > 0 && len(f.Note) < 600)
		uid := r.count("update refund_cases set decision=$1,status='declined',resolved=now() where oid=$2 and status='pending' returning uid", f.Note, f.ID)
		r.event(uid, "declined", f.Note)
	case "catalog":
		allowed(r.can("ops"))
		valid(len(f.Category) <= 80 && len(f.CategoryEn) <= 80 && (f.Segment == "" || safeCode.MatchString(f.Segment)) && f.Stock >= 0 && f.Stock <= 1000000 && f.PerUser >= 0 && f.PerUser <= 10000 && f.Rank >= 0 && f.Rank <= 10000)
		require(r.exec("update plans set category=$1,category_en=$2,stock=$3,per_user=$4,rank=$5,segment=$6,trial=$7,revision=revision+1 where id=$8 and revision=$9 and not((addon or product<>'standard' or grid<>'-') and $7)", f.Category, f.CategoryEn, f.Stock, f.PerUser, f.Rank, f.Segment, f.Trial, f.ID, f.Revision) == 1, 409, "changed")
	case "batch":
		allowed(r.can("ops"))
		r.reauth()
		ids := strings.Split(f.IDs, ",")
		valid(len(ids) > 0 && len(ids) <= 200 && safeCode.MatchString(f.Segment) && len(f.Note) < 80)
		seen := map[int64]bool{}
		for _, v := range ids {
			id, err := strconv.ParseInt(strings.TrimSpace(v), 10, 64)
			valid(err == nil && id > 0 && !seen[id])
			seen[id] = true
			require(r.exec("update accounts set segment=$1,tag=$2 where id=$3 and role='user'", f.Segment, f.Note, id) == 1, 409, "changed")
			r.exec("insert into audit(actor,action,target,trace) values($1,'batchMember',$2,$3)", r.me.ID, v, r.trace)
		}
		return M{"count": len(ids)}
	}
	return nil
}
