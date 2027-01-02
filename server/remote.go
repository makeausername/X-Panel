package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"regexp"
	"strings"
)

var subscriptionPattern = regexp.MustCompile("^[a-f0-9]{64}$")

// Domain separation keeps the old provider header from granting the new URL.
// The random feed nonce changes on explicit reissue, never on refresh.
func (r *request) subscriptionToken(feed string) string {
	mac := hmac.New(sha256.New, []byte(r.setup))
	fmt.Fprint(mac, "xpanel/subscription/v1/", feed)
	return hex.EncodeToString(mac.Sum(nil))
}

func (r *request) selectPrimary(f fields) fields {
	valid(f.Purpose == "" || f.Purpose == "separate")
	uid := r.me.ID
	allowed(r.count("select count(*) from (select id from accounts where id=$1 and not suspended and not subscription_paused for update) a", uid) == 1)
	if f.Device == 0 && f.Purpose == "" {
		f.Device = r.count("select coalesce(max(id),0) from devices where uid=$1 and sub_primary", uid)
		if f.Device == 0 {
			// A primary can be shared between platforms. Keep its locator distinct
			// from H's per-browser slots even when upgrading the same browser.
			f.Key = hash(fmt.Sprintf("primary/%d", uid))[:32]
		}
	}
	return f
}

func (r *request) persistentImport(id int64, opt clientOptions, secret string, ready bool) M {
	token := r.subscriptionToken(secret)
	require(r.exec(`update devices set sub_digest=$1,import_feed=feed_digest,
 sub_primary=sub_primary or ($4 and not exists(select 1 from devices where uid=$2 and sub_primary))
 where uid=$2 and id=$3 and feed_digest=$5`, hash(token), r.me.ID, id, r.in.Purpose == "", hash(secret)) == 1, 409, "changed")
	kind := r.in.Kind
	link := r.portalOrigin() + "/sub/" + token
	if kind != "auto" {
		link += "/" + kind
	}
	if suffix := opt.suffix(); suffix != "" {
		link += "?" + suffix[1:]
	}
	out := M{"device": id, "url": link, "ttl": 600, "ready": ready}
	if !r.in.Compact {
		out["qr"] = base64.StdEncoding.EncodeToString(qrImage(link))
	}
	return out
}

// Commit the bounded counter independently, even for a refused refresh.
// A bad token never allocates a row, and one busy device cannot block others.
func (r *request) recordRefresh() {
	c := r.c
	c.Header("X-Robots-Tag", "noindex, nofollow")
	c.Header("Cache-Control", "private, no-store")
	token := c.Param("token")
	allowed(subscriptionPattern.MatchString(token) && c.Request.URL.RawPath == "" && !strings.EqualFold(c.GetHeader("Sec-Purpose"), "prefetch"))
	var hits int
	err := r.db.QueryRowContext(r.ctx, `update devices set sub_last=now(),
 sub_window=case when sub_window>now()-interval '1 minute' then sub_window else now() end,
 sub_limited=case when sub_window>now()-interval '1 minute' and sub_hits>=60 then now() else sub_limited end,
 sub_hits=case when sub_window>now()-interval '1 minute' then least(sub_hits+1,61) else 1 end
 where sub_digest=$1 and feed_digest is not null returning sub_hits`, hash(token)).Scan(&hits)
	if !errors.Is(err, sql.ErrNoRows) {
		check(err)
	}
	allowed(err == nil)
	if hits > 60 {
		c.Header("Retry-After", "60")
		panic(failure{429, "rate"})
	}
}

func (r *request) remoteSubscription() {
	c := r.c
	kind := c.Param("format")
	if kind == "" {
		kind = "auto"
	}
	allowed(kind != "provider" && !strings.ContainsAny(kind, "&=?+%;"))
	raw := "format=" + kind
	if q := c.Request.URL.RawQuery; q != "" {
		raw += "&" + q
	}
	opt := parseOptions(raw, c.Request.UserAgent())
	var uid, id int64
	var nonce, digest string
	allowed(r.row(`select uid,id,feed_nonce,feed_digest from devices where sub_digest=$1
 and feed_nonce is not null and stream_digest is not null`, hash(c.Param("token"))).Scan(&uid, &id, &nonce, &digest) == nil)
	secret := r.downloadKey(uid, id, nonce)
	allowed(hash(secret) == digest && hmac.Equal([]byte(r.subscriptionToken(secret)), []byte(c.Param("token"))))
	data := r.readFeed(secret)
	// Bind only on successful remote downloads, never on previews or invalid requests.
	hw := strings.TrimSpace(c.GetHeader("X-HWID"))
	require(len(hw) <= 256, 400, "invalid")
	fingerprint := ""
	if len(hw) >= 8 {
		fingerprint = hash(fmt.Sprintf("hardware/%d/%s/%s", id, hw, r.setup))
	}
	require(r.exec(`update devices d set client_family=$1,hardware=case when coalesce((s.effective->>'bind_hwid')::bool,false) then $2 else null end
 from active_service s where s.uid=d.uid and d.id=$3 and d.sub_digest=$4
 and (not coalesce((s.effective->>'bind_hwid')::bool,false) or ($2<>'' and (d.hardware is null or d.hardware=$2)))`, clientKind("auto", c.Request.UserAgent()), fingerprint, id, hash(c.Param("token"))) == 1, 403, "forbidden")
	data["nodes"] = opt.filter(data["nodes"].([]M))
	r.exportClient(data, opt, secret)
}

func (r *request) resetSubscription() {
	r.reauth()
	uid := r.me.ID
	r.count("select id from accounts where id=$1 for update", uid)
	r.exec(`update devices set profile_digest=null,feed_digest=null,stream_digest=null,feed_nonce=null,issued=null,
 hardware=null,client_family=null,sub_digest=null,import_session=null,verified_until=null,import_digest=null,import_feed=null,import_until=null,
 sub_window=null,sub_hits=0,sub_last=null,sub_limited=null where uid=$1`, uid)
	r.exec("update credentials set digest=$1,changed=now() where uid=$2", hash(random(32)), uid)
}
