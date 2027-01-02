package main

import (
	"encoding/base32"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"xpanel.local/server/channels"
)

var safeCode = regexp.MustCompile("^[A-Za-z0-9_-]{1,40}$")
var color = regexp.MustCompile("^#[0-9a-fA-F]{6}$")

func (r *request) adminCommand() M {
	f := r.in
	switch r.action {
	case "auditTraffic":
		allowed(r.can("tech audit finance"))
		hour, err := time.Parse("2006-01-02 15:04", f.Happened)
		valid(err == nil && hour.Minute() == 0 && !hour.After(time.Now()))
		return M{"count": r.count(trafficCheck, hour)}
	case "channelSetup":
		allowed(r.can(""))
		r.reauth()
		if f.Gateway == "unconfigured" {
			f.Gateway = ""
		}
		if f.Mailer == "unconfigured" {
			f.Mailer = ""
		}
		valid(channels.Supports(f.Gateway, f.Mailer))
		r.exec("update settings set gateway=$1,mailer=$2", f.Gateway, f.Mailer)
	case "testCode":
		return r.testCode()
	case "validateSite", "saveSite", "publishSite", "restoreSite":
		return r.editSite()
	case "reconcileStream":
		return r.reviewStream()
	case "businessPolicy":
		allowed(r.can("ops"))
		r.reauth()
		valid(f.Days >= 0 && f.Days <= 3650 && f.Remaining >= 0 && f.Remaining <= 100000 && f.Hours >= 1 && f.Hours <= 168 && (f.Kind == "region" || f.Kind == "select"))
		r.exec("update settings set invite_limit=$1,invite_days=$2,profile_mode=$3,refresh_hours=$4", f.Remaining, f.Days, f.Kind, f.Hours)
	case "nodeAccess", "shareGroups", "metadata", "cloneNode", "renewNode":
		return r.manageNode()
	case "catalog", "batch", "issue", "voidCard", "declineRefund":
		return r.tradeAdmin()
	case "verifyGrant":
		allowed(r.can(""))
		r.reauth()
		_, status := localVerification(f.Token)
		require(status == "verified", 409, "invalidLicense")
		r.exec("update settings set grant_token=$1,license='verified'", strings.TrimSpace(f.Token))
	case "backupNow":
		allowed(r.can(""))
		r.reauth()
		jobs := os.Getenv("XP_JOBS")
		require(jobs != "", 409, "notReady")
		check(os.WriteFile(filepath.Join(jobs, "requested"), []byte(r.trace), 0600))
	case "extra", "reverse":
		r.reconcile()
	case "settings":
		allowed(r.can(""))
		valid(len(f.Name) > 0 && len(f.Name) < 80 && color.MatchString(f.Color))
		_, err := time.LoadLocation(f.Zone)
		valid(err == nil && f.Zone != "")
		if f.Link != "" {
			u, err := url.Parse(f.Link)
			valid(err == nil && u.Scheme == "https" && u.Hostname() != "" && u.User == nil)
		}
		r.exec(`update settings set previous_brand=jsonb_build_object('branding',branding,'name',name,'color',color,'notice',notice,'notice_en',notice_en,'policy',policy,'policy_en',policy_en),notice_version=notice_version+case when notice is distinct from $5 or notice_en is distinct from $6 then 1 else 0 end,name=$1,color=$2,timezone=$3,contact=$4,notice=$5,notice_en=$6,guide=$7,guide_en=$8,link=$9,policy=$10,policy_en=$11`, f.Name, f.Color, f.Zone, f.Contact, f.Notice, f.NoticeEn, f.Guide, f.GuideEn, f.Link, f.Policy, f.PolicyEn)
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
		valid(f.Level == nil || (*f.Level >= 0 && *f.Level <= 65535))
		valid(f.ResetDay == nil || (*f.ResetDay >= -1 && *f.ResetDay <= 31))
		valid(f.Price > 0 && f.Price <= 100000000 && f.Name != "" && f.En != "" && (f.Currency == "CNY" || f.Currency == "USD") && term(f.Months) && f.Quota > 0 && f.Quota < 1e9 && f.Speed > 0 && f.Speed <= 1e6 && f.Devices > 0 && f.Devices <= 1000 && safeCode.MatchString(f.Group))
		if f.Product == "quotaReset" {
			f.Product = "reset"
		}
		if f.Product == "reset" {
			f.Addon = true
		}
		if f.ID == 0 {
			id := r.count("insert into plans(name,en,price,currency,months,quota,devices,speed,group_name,addon,level,reset_day) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,coalesce($11::int,0),coalesce($12::int,0)) returning id", f.Name, f.En, f.Price, f.Currency, f.Months, f.Quota, f.Devices, f.Speed, f.Group, f.Addon, f.Level, f.ResetDay)
			r.saveTerms(id)
			return M{"id": id}
		}
		require(r.exec("update plans set name=$1,en=$2,price=$3,currency=$4,months=$5,quota=$6,devices=$7,speed=$8,group_name=$9,level=coalesce($12::int,level),reset_day=coalesce($13::int,reset_day),revision=revision+1 where id=$10 and revision=$11", f.Name, f.En, f.Price, f.Currency, f.Months, f.Quota, f.Devices, f.Speed, f.Group, f.ID, f.Revision, f.Level, f.ResetDay) == 1, 409, "changed")
		r.saveTerms(f.ID)
	case "publish":
		allowed(r.can("ops"))
		valid(r.exec("update plans set active=$1,revision=revision+1 where id=$2", f.Enabled, f.ID) == 1)
	case "pauseSubscription":
		allowed(r.can("ops"))
		r.reauth()
		valid(len(strings.TrimSpace(f.Note)) > 0 && len(f.Note) < 300)
		valid(r.exec("update accounts set subscription_paused=$1 where id=$2 and role='user'", f.Enabled, f.ID) == 1)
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
		key := random(32)
		secret := base32.StdEncoding.EncodeToString([]byte(key[:30]))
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
	case "article":
		allowed(r.can("support ops"))
		valid(f.Name != "" && f.En != "" && len(f.Name) < 180 && len(f.En) < 180 && f.Text != "" && f.GuideEn != "")
		r.exec("insert into articles(name,en,body,body_en) values($1,$2,$3,$4)", f.Name, f.En, f.Text, f.GuideEn)
	case "articleState":
		allowed(r.can("support ops"))
		valid(r.exec("update articles set active=$1 where id=$2", f.Enabled, f.ID) == 1)
	case "coupon":
		if f.Days == 0 {
			f.Days = 30
		}
		valid(f.Days > 0 && f.Days <= 365)
		allowed(r.can("ops"))
		valid(safeCode.MatchString(f.Code) && f.Amount >= 1 && f.Amount <= 95 && f.Remaining > 0 && f.Remaining <= 100000)
		r.exec("insert into coupons(code,discount,remaining,expires,renewal) values($1,$2,$3,now()+make_interval(days=>$4),$5)", strings.ToUpper(f.Code), f.Amount, f.Remaining, f.Days, f.Enabled)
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
		valid(f.Name != "" && safeCode.MatchString(f.Group) && (r.edge == "" || r.allowsEdge(f.Name)))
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
			valid(r.exec("update nodes set group_name=$1,shared_groups='',revision=revision+1 where id=$2 and not revoked", f.Group, f.ID) == 1)
		case "revoke":
			require(r.count("select count(*) from transfers where node=$1 and completed is null and (expires>now() or batch like 'stream-%')", f.ID) == 0, 409, "conflict")
			r.reauth()
			require(r.count("select count(*) from samples where node=$1", f.ID) == 0, 409, "conflict")
			valid(r.exec("update nodes set revoked=true where id=$1 and name<>'Local 01' and not revoked", f.ID) == 1)
		}
	case "sample":
		require(r.count("select count(*) from samples where node=$1", f.ID) < 100, 409, "limit")
		allowed(r.can("tech"))
		valid(f.Amount > 0 && f.Amount < 1000000)
		require(r.exec(`insert into samples(node,uid,mib) select n.id,s.uid,$3 from nodes n join measured_service s on xp_route(n,s.group_name,coalesce((s.effective->>'level')::int,0)) join accounts a on a.id=s.uid where n.id=$1 and s.uid=$2 and not a.suspended and s.units<s.quota*100 and not n.revoked and not n.maintenance and n.heartbeat>now()-interval '45 seconds'`, f.ID, f.UID, f.Amount) == 1, 409, "offline")
	default:
		return r.operate()
	}
	return nil
}
