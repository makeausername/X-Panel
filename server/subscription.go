package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"
	"time"
)

// The feed credential never reaches a node. Re-reading a feed must not
// rotate its access key or interrupt another device.
func accessKey(secret string) string { return hash("xpanel/device/v2/" + secret) }

const deliverable = `n.enrolled and not n.revoked and not n.maintenance and n.running
 and n.heartbeat>now()-interval '45 seconds' and n.checked>now()-interval '45 seconds'
 and n.reachable and n.applied=n.revision and (n.retired_at is null or n.retired_at>now())
 and (n.capacity=0 or n.capacity*1048576>
 (select coalesce(sum(raw_bytes),0) from measured_usage where node=n.id and happened>=xp_node_start(n.reset_day,now()))+
 (select coalesce(sum(octets),0) from transfers where node=n.id and claimed>=xp_node_start(n.reset_day,now()) and completed is null and (expires>now() or batch like 'stream-%')))`

func (r *request) endpoint(name string, port int) string {
	if r.edge != "" {
		require(r.allowsEdge(name) && port == 443, 409, "offline")
		return "https://" + name + "/content"
	}
	require(port == r.localPort(1) || port == r.localPort(2), 409, "offline")
	return fmt.Sprintf("http://127.0.0.1:%d/content", port)
}

func (r *request) downloadKey(uid, device int64, nonce string) string {
	require(len(r.setup) >= 32 && len(nonce) == 64, 409, "changed")
	mac := hmac.New(sha256.New, []byte(r.setup))
	fmt.Fprintf(mac, "xpanel/download/v1/%d/%d/%s", uid, device, nonce)
	return hex.EncodeToString(mac.Sum(nil))
}
func (r *request) issueFeed() M {
	r.reauth()
	return r.deviceFeed()
}
func (r *request) deviceFeed() M {
	valid(r.in.Kind == "" || r.in.Kind == "resume")
	u, device := r.me.ID, r.in.Device
	if device == 0 {
		valid(r.in.Kind == "")
		device = r.addDevice(u)
	}
	require(r.count("select count(*) from (select id from accounts where id=$1 and not suspended for update) a", u) == 1, 403, "forbidden")
	var nonce, secret string
	if r.in.Kind == "resume" {
		var digest string
		allowed(r.row("select feed_nonce,feed_digest from devices where id=$1 and uid=$2 and feed_nonce is not null and feed_digest is not null and stream_digest is not null for update", device, u).Scan(&nonce, &digest) == nil)
		secret = r.downloadKey(u, device, nonce)
		require(hash(secret) == digest, 409, "changed")
	} else {
		nonce = random(32)
		secret = r.downloadKey(u, device, nonce)
		r.exec("update credentials set digest=$1,changed=now() where uid=$2", hash(random(32)), u)
		require(r.exec("update devices set import_digest=null,import_until=null,hardware=null,client_family=null,sub_digest=null,sub_hits=0,sub_window=null,sub_limited=null,sub_last=null,feed_digest=$1,profile_digest=$2,issued=now(),stream_digest=$5,feed_nonce=$6 where id=$3 and uid=$4", hash(secret), hash(accessKey(secret)), device, u, hash(streamKey(secret)), nonce) == 1, 403, "forbidden")
	}
	data := r.readFeed(secret)
	base := r.portalOrigin()
	data["secret"] = secret
	data["url"] = base + "/api/user/subscription"
	return data
}

func (r *request) subscription() M {
	secret, ok := strings.CutPrefix(r.c.GetHeader("Authorization"), "Bearer ")
	allowed(ok && len(secret) == 64)
	opt := parseOptions(r.c.Request.URL.RawQuery, r.c.Request.UserAgent())
	r.c.Header("X-Robots-Tag", "noindex, nofollow")
	r.c.Header("Vary", "Authorization")
	data := r.readFeed(secret)
	if opt.format != "" {
		data["nodes"] = opt.filter(data["nodes"].([]M))
		r.exportClient(data, opt, secret)
		return nil
	}
	return data
}

func (r *request) readFeed(secret string) M {
	var uid, device, quota, units, speed, uploaded int64
	var stream, reusable, strict bool
	var group string
	var tier int32
	var end, until, start time.Time
	allowed(r.row(`select s.uid,d.id,s.group_name,coalesce((s.effective->>'level')::int,0),s.quota,(s.units*1048576)::bigint,s.speed,s.ends,s.paid_until,s.cycle_start,d.stream_digest is not null,d.feed_nonce is not null,coalesce((s.effective->>'ip_cap')::int,0)>0,
 (select coalesce(sum(raw_bytes::numeric*rate),0)::bigint from measured_usage m where m.uid=s.uid and m.happened>=s.cycle_start and m.happened<s.ends and m.direction='upload')
 from devices d join measured_service s using(uid) join accounts a on a.id=d.uid
 where d.feed_digest=$1 and d.profile_digest=$2 and not a.suspended and not a.subscription_paused and s.units<s.quota*100
 and (select count(*) from devices x where x.uid=d.uid and x.id<=d.id)<=s.devices
 and not exists(select 1 from incidents i where i.uid=d.uid and (i.status in ('restricted','upheld') or (i.status='appealed' and i.decision<>'')))`,
		hash(secret), hash(accessKey(secret))).Scan(&uid, &device, &group, &tier, &quota, &units, &speed, &end, &until, &start, &stream, &reusable, &strict, &uploaded) == nil)
	rows, err := r.tx.QueryContext(r.ctx, `select n.id,n.name,n.port,n.rate,n.region,n.carrier,n.latency,n.build,n.native_key,n.native_sid,n.display_name,n.display_en,n.xray_ready,n.box_ready,coalesce(n.heartbeat>=(select issued from devices where id=$5),false) from nodes n
 where xp_route(n,$1,$4) and ($2='' or n.name=any(string_to_array($2,','))) and n.rate<=$3::bigint and `+deliverable+` order by n.priority,n.id`, group, r.edge, quota*104857600-units, tier, device)
	check(err)
	defer rows.Close()
	var nodes []M
	for rows.Next() {
		var id, rate int64
		var name, region, carrier, build string
		var port int
		var pub, sid string
		var ready, xr, box bool
		var label, en string
		var latency *int
		check(rows.Scan(&id, &name, &port, &rate, &region, &carrier, &latency, &build, &pub, &sid, &label, &en, &xr, &box, &ready))
		sni := "xp.test"
		if r.gateway != nil {
			sni = name
		}
		nodes = append(nodes, M{"display": label, "displayEn": en, "xray": xr, "box": box, "native": !strict && ready && stream && reusable && (build == coreBuild || build == previousCore) && pub != "", "pub": pub, "sid": sid, "sni": sni, "id": id, "name": name, "endpoint": r.endpoint(name, port), "rate": rate, "region": region, "carrier": carrier, "latency": latency, "multi": stream && reusable && (build == multiBuild || (build == coreBuild || build == previousCore)), "stream": stream && (build == "0.5.0" || build == "0.6.0" || build == multiBuild || (build == coreBuild || build == previousCore))})
	}
	check(rows.Err())
	require(len(nodes) > 0, 409, "offline")
	if r.action == "feed" || r.action == "prepareImport" || r.action == "prepareSubscription" {
		r.exec("insert into accesses(uid,node,kind) values($1,$2,'feed')", uid, nodes[0]["id"])
	}
	var brand, mode string
	var hours int
	check(r.row("select name,profile_mode,refresh_hours from settings").Scan(&brand, &mode, &hours))
	if r.action == "" {
		r.profileHeaders(units, uploaded, quota, until, brand, hours)
	}
	return M{"brand": brand, "mode": mode, "hours": hours, "level": tier, "version": 2, "device": device, "token": accessKey(secret), "nodes": nodes, "quota_mib": quota, "weighted_bytes": units, "upload_bytes": uploaded / 100, "used_hundredths": float64(units) / 1048576, "remaining_hundredths": float64(quota*104857600-units) / 1048576, "speed": speed, "cycle_start": start, "expires": end, "paid_until": until}
}
