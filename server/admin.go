package main

import (
	"encoding/base32"
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"time"
)

var safeCode = regexp.MustCompile("^[A-Za-z0-9_-]{1,40}$")
var color = regexp.MustCompile("^#[0-9a-fA-F]{6}$")

func (r *request) adminCommand() M {
	f := r.in
	switch r.action {
	case "settings":
		allowed(r.can(""))
		valid(len(f.Name) > 0 && len(f.Name) < 80 && color.MatchString(f.Color))
		_, err := time.LoadLocation(f.Zone)
		valid(err == nil && f.Zone != "")
		if f.Link != "" {
			u, err := url.Parse(f.Link)
			valid(err == nil && u.Scheme == "https" && u.Hostname() != "" && u.User == nil)
		}
		r.exec(`update settings set name=$1,color=$2,timezone=$3,contact=$4,notice=$5,notice_en=$6,guide=$7,guide_en=$8,link=$9`, f.Name, f.Color, f.Zone, f.Contact, f.Notice, f.NoticeEn, f.Guide, f.GuideEn, f.Link)
	case "registration", "payments", "license":
		allowed(r.can(""))
		r.reauth()
		switch r.action {
		case "registration":
			r.exec("update settings set registration=$1", f.Enabled)
		case "payments":
			r.exec("update settings set payments=$1", f.Enabled)
		case "license":
			valid(f.Kind == "offline" || f.Kind == "sandbox" || f.Kind == "expired" || f.Kind == "invalid")
			r.exec("update settings set license=$1", f.Kind)
		}
	case "plan":
		allowed(r.can("ops"))
		valid(f.Price > 0 && f.Price <= 100000000 && f.Name != "" && f.En != "" && (f.Currency == "CNY" || f.Currency == "USD") && (f.Months == 1 || f.Months == 3 || f.Months == 12) && f.Quota > 0 && f.Quota < 1e9 && f.Speed > 0 && f.Speed <= 1e6 && f.Devices > 0 && f.Devices <= 1000 && safeCode.MatchString(f.Group))
		if f.ID == 0 {
			id := r.count("insert into plans(name,en,price,currency,months,quota,devices,speed,group_name) values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id", f.Name, f.En, f.Price, f.Currency, f.Months, f.Quota, f.Devices, f.Speed, f.Group)
			return M{"id": id}
		}
		require(r.exec("update plans set name=$1,en=$2,price=$3,currency=$4,months=$5,quota=$6,devices=$7,speed=$8,group_name=$9,revision=revision+1 where id=$10 and revision=$11", f.Name, f.En, f.Price, f.Currency, f.Months, f.Quota, f.Devices, f.Speed, f.Group, f.ID, f.Revision) == 1, 409, "changed")
	case "publish":
		allowed(r.can("ops"))
		valid(r.exec("update plans set active=$1,revision=revision+1 where id=$2", f.Enabled, f.ID) == 1)
	case "suspend", "tag":
		allowed(r.can("ops"))
		valid(len(f.Note) > 0 && len(f.Note) < 300)
		if r.action == "tag" {
			valid(r.exec("update accounts set tag=$1 where id=$2 and role='user'", f.Note, f.ID) == 1)
		} else {
			valid(r.exec("update accounts set suspended=$1 where id=$2 and role='user'", f.Enabled, f.ID) == 1)
			r.event(f.ID, "suspend", f.Note)
		}
	case "staff":
		allowed(r.can(""))
		r.reauth()
		valid(strings.Contains(" ops finance support tech audit ", " "+f.Role+" ") && safeCode.MatchString(f.Role) && len(f.Secret) >= 10 && len(f.Secret) <= 256)
		key := random(20)
		secret := base32.StdEncoding.EncodeToString([]byte(key[:20]))
		r.exec("insert into accounts(email,pass_hash,role,mfa,lang) values($1,$2,$3,$4,$5)", email(f.Email), password(f.Secret, random(16)), f.Role, secret, language(f.Lang))
		return M{"secret": secret}
	case "disableStaff":
		allowed(r.can(""))
		r.reauth()
		valid(r.exec("update accounts set suspended=$1 where id=$2 and role not in ('owner','user')", f.Enabled, f.ID) == 1)
		r.exec("delete from sessions where uid=$1", f.ID)
	case "refund":
		allowed(r.can("finance"))
		r.refund()
	case "fulfill":
		allowed(r.can("finance"))
		return r.settle(true)
	case "credit":
		allowed(r.can("finance"))
		r.reauth()
		valid(len(f.Note) > 0 && f.Amount != 0 && f.Amount >= -100000000 && f.Amount <= 100000000 && (f.Currency == "USD" || f.Currency == "CNY"))
		r.count("select id from accounts where id=$1 and role='user' for update", f.ID)
		require(r.balance(f.ID, f.Currency)+f.Amount >= 0, 409, "funds")
		r.ledger(f.ID, 0, "credit", f.Amount, f.Currency, f.Note)
		r.event(f.ID, "credit", fmt.Sprint(f.Amount, " ", f.Currency))
	case "coupon":
		allowed(r.can("ops"))
		valid(safeCode.MatchString(f.Code) && f.Amount >= 1 && f.Amount <= 95 && f.Remaining > 0 && f.Remaining <= 100000)
		r.exec("insert into coupons(code,discount,remaining,expires) values($1,$2,$3,now()+interval '30 days')", strings.ToUpper(f.Code), f.Amount, f.Remaining)
	case "toggleCoupon":
		allowed(r.can("ops"))
		valid(r.exec("update coupons set active=$1 where code=$2", f.Enabled, f.Code) == 1)
	case "campaign":
		allowed(r.can("ops"))
		valid(f.Text != "" && f.En != "")
		n := r.exec("insert into events(uid,kind,message) select id,'campaign',case when lang='en-US' then $1 else $2 end from accounts where role='user' and marketing and not suspended", f.En, f.Text)
		return M{"count": n}
	case "node":
		allowed(r.can("tech"))
		r.reauth()
		valid(f.Name != "" && safeCode.MatchString(f.Group))
		token := random(32)
		id := r.count("insert into nodes(name,group_name,digest,expires) values($1,$2,$3,now()+interval '10 minutes') returning id", f.Name, f.Group, hash(token))
		return M{"secret": token, "id": id}
	case "maintenance", "revoke", "reconfigure":
		allowed(r.can("tech"))
		switch r.action {
		case "maintenance":
			valid(r.exec("update nodes set maintenance=$1,revision=revision+1 where id=$2 and not revoked", f.Enabled, f.ID) == 1)
		case "reconfigure":
			valid(safeCode.MatchString(f.Group))
			valid(r.exec("update nodes set group_name=$1,revision=revision+1 where id=$2 and not revoked", f.Group, f.ID) == 1)
		case "revoke":
			r.reauth()
			valid(r.exec("update nodes set revoked=true where id=$1 and name<>'Local 01' and not revoked", f.ID) == 1)
		}
	case "sample":
		allowed(r.can("tech"))
		valid(f.Amount > 0 && f.Amount < 1000000)
		require(r.exec(`insert into samples(node,uid,mib) select n.id,s.uid,$3 from nodes n join active_service s using(group_name) join accounts a on a.id=s.uid where n.id=$1 and s.uid=$2 and not a.suspended and s.used<s.quota and not n.revoked and not n.maintenance and n.heartbeat>now()-interval '45 seconds'`, f.ID, f.UID, f.Amount) == 1, 409, "offline")
	default:
		allowed(false)
	}
	return nil
}
