package main

import (
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/url"
	"strings"
)

func (r *request) operate() M {
	f := r.in
	switch r.action {
	case "incident":
		allowed(r.can("ops"))
		valid(len(strings.TrimSpace(f.Note)) > 0 && len(f.Note) <= 500)
		r.count("select id from accounts where role='user' and id=$1", f.UID)
		id := r.count("insert into incidents(uid,reason,rule) values($1,$2,'manualReview') returning id", f.UID, f.Note)
		r.event(f.UID, "incident", fmt.Sprint(id))
	case "decide":
		allowed(r.can("ops"))
		r.reauth()
		valid((f.Kind == "cleared" || f.Kind == "restricted" || f.Kind == "upheld") && len(strings.TrimSpace(f.Note)) > 0 && len(f.Note) < 600)
		var uid int64
		var status string
		check(r.row("select uid,status from incidents where id=$1 for update", f.ID).Scan(&uid, &status))
		require(status == "open" || status == "appealed" || status == "restricted" || status == "upheld", 409, "changed")
		require(f.Kind != "upheld" || status == "appealed", 409, "changed")
		r.exec("update incidents set status=$1,decision=$2,updated=now() where id=$3", f.Kind, f.Note, f.ID)
		r.event(uid, "decide", f.Note)
	case "asset", "snippet":
		if r.action == "snippet" {
			allowed(r.can("support"))
			f.Kind = "snippet"
			f.Link = ""
			f.Platform = ""
			f.Version = ""
			f.Checksum = ""
		} else {
			allowed(r.can("ops"))
			f.Kind = "client"
			u, err := url.Parse(f.Link)
			valid(err == nil && u.Scheme == "https" && u.Hostname() != "" && u.User == nil && len(f.Link) <= 500 && u.RawQuery == "" && u.Fragment == "")
			_, err = hex.DecodeString(f.Checksum)
			valid(err == nil && len(f.Checksum) == 64 && len(f.Version) > 0 && len(f.Version) < 40)
			valid(f.Platform == "Windows" || f.Platform == "macOS" || f.Platform == "Android" || f.Platform == "iOS" || f.Platform == "Linux")
		}
		valid(f.Name != "" && len(f.Name) < 100 && f.En != "" && len(f.En) < 100 && len(f.Text) <= 4000 && len(f.GuideEn) <= 4000 && f.Text != "" && f.GuideEn != "")
		r.exec("insert into assets(kind,name,en,platform,version,link,checksum,body,body_en) values($1,$2,$3,$4,$5,$6,$7,$8,$9)", f.Kind, f.Name, f.En, f.Platform, f.Version, f.Link, f.Checksum, f.Text, f.GuideEn)
	case "assetState":
		require(r.exec("update assets set active=$1 where id=$2 and ((kind='client' and $3) or (kind='snippet' and $4))", f.Enabled, f.ID, r.can("ops"), r.can("support")) == 1, 403, "forbidden")
	case "assign":
		allowed(r.can("support"))
		require(r.exec("update tickets set assignee=$1 where id=$2 and exists(select 1 from accounts where id=$1 and role in ('support','owner') and not suspended)", f.UID, f.ID) == 1, 409, "changed")
	default:
		allowed(r.can(""))
		r.reauth()
		switch r.action {
		case "branding":
			valid(len(f.Headline) <= 140 && len(f.HeadlineEn) <= 180 && len([]rune(f.Icon)) <= 3 && color.MatchString(f.Color) && len(f.Name) > 0 && len(f.Name) < 80)
			data, err := json.Marshal(M{"headline": f.Headline, "headline_en": f.HeadlineEn, "icon": f.Icon, "compact": f.Enabled})
			check(err)
			r.exec("update settings set previous_brand=jsonb_build_object('branding',branding,'name',name,'color',color,'notice',notice,'notice_en',notice_en,'policy',policy,'policy_en',policy_en),branding=$1::jsonb,color=$2,name=$3,notice_version=notice_version+case when $4 and (notice<>$5 or notice_en<>$6) then 1 else 0 end,notice=case when $4 then $5 else notice end,notice_en=case when $4 then $6 else notice_en end,policy=case when $4 then $7 else policy end,policy_en=case when $4 then $8 else policy_en end", string(data), f.Color, f.Name, f.Kind == "site", f.Notice, f.NoticeEn, f.Policy, f.PolicyEn)
		case "rollbackBrand":
			require(r.exec("update settings set branding=previous_brand->'branding',name=previous_brand->>'name',color=previous_brand->>'color',notice_version=notice_version+case when notice<>previous_brand->>'notice' or notice_en<>previous_brand->>'notice_en' then 1 else 0 end,notice=coalesce(previous_brand->>'notice',notice),notice_en=coalesce(previous_brand->>'notice_en',notice_en),policy=coalesce(previous_brand->>'policy',policy),policy_en=coalesce(previous_brand->>'policy_en',policy_en),previous_brand=null where previous_brand is not null") == 1, 409, "changed")
		case "policySettings":
			valid(f.Threshold >= 1 && f.Threshold <= 100 && f.Reward >= 0 && f.Reward <= 100 && f.Bonus >= 0 && f.Bonus <= 10000 && safeCode.MatchString(f.Segment) && (f.Channel == "mail" || f.Channel == "telegram"))
			valid(f.RewardDays == nil || *f.RewardDays >= 0 && *f.RewardDays <= 365)
			r.exec("update settings set threshold=$1,reward=$2,bonus=$3,signup_group=$4,signup_invite=$5,channels=$6,first_only=coalesce($7,first_only),reward_days=coalesce($8,reward_days)", f.Threshold, f.Reward, f.Bonus, f.Segment, f.InviteOnly, f.Channel, f.FirstOnly, f.RewardDays)
		case "job", "schedule":
			_, ok := taskSQL[f.Kind]
			valid(ok)
			if r.action == "schedule" {
				valid(f.Amount > 0 && f.Amount <= 43200)
				r.exec("update tasks set enabled=$1,minutes=$2::int,due=now()+$2::int*interval '1 minute',failures=0 where name=$3", f.Enabled, f.Amount, f.Kind)
			} else {
				n, err := runTask(r.ctx, r.tx, f.Kind, true)
				check(err)
				return M{"count": n}
			}
		case "retryMail":
			require(r.exec("update outbox set status='pending',sent=null where id=$1 and attempts<5 and status<>'pending'", f.ID) == 1, 409, "limit")
		case "testDelivery":
			r.enqueue(r.me.ID, "testDelivery", "X-Panel")
		default:
			allowed(false)
		}
	}
	return nil
}
