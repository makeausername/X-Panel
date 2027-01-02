package main

import (
	"encoding/base64"
	"fmt"
	"regexp"
	"strings"
)

var locatorPattern = regexp.MustCompile("^[a-f0-9]{32}$")
var ticketPattern = regexp.MustCompile("^[a-f0-9]{48}$")

func importOptions(f fields) clientOptions {
	switch f.Platform {
	case "Windows", "macOS", "Linux", "iOS", "Android", "Router":
	default:
		valid(false)
	}
	switch f.Kind {
	case "mihomo-live", "mihomo", "sing-box", "v2ray", "vless", "v2rayjson", "ss", "sip002", "sip008", "trojan", "json":
	default:
		valid(false)
	}
	switch f.Transport {
	case "ss", "trojan", "vless", "vision", "reality":
	default:
		valid(false)
	}
	valid(f.Node >= 0)
	o := clientOptions{format: f.Kind, proto: f.Transport, node: f.Node}
	return parseOptions("format="+o.format+o.suffix(), "")
}

// The random locator chooses an enrollment slot only after reauthentication.
// Serialize creation across tabs, and never assume an old label proves identity.
func (r *request) importDevice(f fields) (int64, bool) {
	u := r.me.ID
	require(r.count("select count(*) from (select id from accounts where id=$1 and not suspended for update) a", u) == 1, 403, "forbidden")
	id := f.Device
	if id == 0 {
		valid(locatorPattern.MatchString(f.Key))
	}
	scope := hash(fmt.Sprintf("browser/%d/%s/%s", u, f.Platform, f.Key))
	if id == 0 {
		id = r.count("select coalesce(max(id),0) from devices where uid=$1 and auto_scope=$2", u, scope)
	}
	if id != 0 {
		var linked, reusable bool
		allowed(r.row("select issued is not null,feed_nonce is not null and feed_digest is not null and stream_digest is not null from devices where uid=$1 and id=$2 for update", u, id).Scan(&linked, &reusable) == nil)
		require(!linked || reusable, 409, "oldProtocol")
		return id, reusable
	}
	var label string
	check(r.row(`select label from (select case when n=1 then $2::text else $2::text || ' ' || n end as label,n from generate_series(1,1001) n) names
 where not exists(select 1 from devices d where d.uid=$1 and d.label=names.label) order by n limit 1`, u, f.Platform).Scan(&label))
	r.in.Name = label
	id = r.addDevice(u)
	r.exec("update devices set auto_scope=$1 where uid=$2 and id=$3", scope, u, id)
	return id, false
}

func (r *request) prepareImport() M {
	f := r.in
	persistent := r.action == "prepareSubscription"
	if persistent {
		switch f.Kind {
		case "shadowrocket", "v2rayng", "auto":
			f.Kind = "v2ray"
		case "openclash", "clash":
			f.Kind = "mihomo"
		case "singbox":
			f.Kind = "sing-box"
		}
	}
	opt := importOptions(f)
	cookie, err := r.c.Cookie("xp_user")
	allowed(err == nil && cookie != "")
	session := hash(cookie)
	if !f.Accepted {
		r.reauth()
	} else {
		allowed(f.Device > 0)
	}
	if persistent {
		f = r.selectPrimary(f)
	}
	id, reuse := r.importDevice(f)
	if !f.Accepted {
		r.exec("update devices set verified_until=now()+interval '10 minutes',import_session=$1 where uid=$2 and id=$3", session, r.me.ID, id)
	} else {
		require(r.count("select count(*) from devices where id=$1 and uid=$2 and import_session=$3 and verified_until>now() and import_feed=feed_digest", id, r.me.ID, session) == 1, 403, "password")
	}
	r.in.Device = id
	kind := r.in.Kind
	r.in.Kind = ""
	if reuse {
		r.in.Kind = "resume"
	}
	data := r.deviceFeed()
	native := opt.proto == "reality" || opt.proto == "vision"
	ready, eligible := false, false
	for _, n := range data["nodes"].([]M) {
		if n["stream"] != true || (opt.node != 0 && n["id"] != opt.node) || (opt.proto != "vless" && n["multi"] != true) {
			continue
		}
		if native && n["pub"] == "" {
			continue
		}
		eligible = true
		if !native || n["native"] == true && engineAvailable(n, opt.format) {
			ready = true
		}
	}
	require(eligible, 409, "offline")
	if persistent {
		r.in.Kind = kind
		return r.persistentImport(id, opt, data["secret"].(string), ready)
	}
	ticket := random(24)
	raw := "format=" + opt.format + opt.suffix()
	require(r.exec(`update devices set import_digest=$1, import_feed=feed_digest, import_options=$2, import_until=now()+interval '10 minutes'
 where uid=$3 and id=$4 and feed_digest is not null`, hash(ticket), raw, r.me.ID, id) == 1, 409, "changed")
	link := r.portalOrigin() + "/api/user/import/" + ticket
	return M{"device": id, "url": link, "ttl": 600, "ready": ready, "qr": base64.StdEncoding.EncodeToString(qrImage(link))}
}

func (r *request) importFile(ticket string) {
	c := r.c
	c.Header("Referrer-Policy", "no-referrer")
	c.Header("X-Robots-Tag", "noindex, nofollow")
	c.Header("Cache-Control", "private, no-store")
	allowed(ticketPattern.MatchString(ticket) && c.Request.URL.RawQuery == "" && c.Request.URL.RawPath == "" && !strings.EqualFold(c.GetHeader("Sec-Purpose"), "prefetch"))
	var uid, id int64
	var nonce, digest, raw string
	allowed(r.row(`select uid,id,feed_nonce,feed_digest,import_options from devices where import_digest=$1 and import_until>now()
 and import_feed=feed_digest and feed_nonce is not null and stream_digest is not null`, hash(ticket)).Scan(&uid, &id, &nonce, &digest, &raw) == nil)
	secret := r.downloadKey(uid, id, nonce)
	allowed(hash(secret) == digest)
	opt := parseOptions(raw, "")
	data := r.readFeed(secret)
	data["nodes"] = opt.filter(data["nodes"].([]M))
	r.exportClient(data, opt, secret)
}
