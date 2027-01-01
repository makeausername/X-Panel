package main

import (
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
 (select coalesce(sum(raw_bytes),0) from measured_usage where node=n.id and happened>=date_trunc('month',now()))+
 (select coalesce(sum(octets),0) from transfers where node=n.id and completed is null and expires>now()))`

func (r *request) endpoint(name string, port int) string {
	if r.edge != "" {
		require(r.allowsEdge(name) && port == 443, 409, "offline")
		return "https://" + name + "/content"
	}
	require(port == r.localPort(1) || port == r.localPort(2), 409, "offline")
	return fmt.Sprintf("http://127.0.0.1:%d/content", port)
}

func (r *request) issueFeed() M {
	r.reauth()
	secret := random(32)
	u, device := r.me.ID, r.in.Device
	require(r.count("select count(*) from (select id from accounts where id=$1 and not suspended for update) a", u) == 1, 403, "forbidden")
	r.exec("update credentials set digest=$1,changed=now() where uid=$2", hash(random(32)), u)
	require(r.exec("update devices set feed_digest=$1,profile_digest=$2,issued=now(),stream_digest=$5 where id=$3 and uid=$4", hash(secret), hash(accessKey(secret)), device, u, hash(streamKey(secret))) == 1, 403, "forbidden")
	// If the service isn't deliverable, the transaction restores the old key.
	data := r.readFeed(secret)
	base := r.origin
	if r.gateway != nil {
		base = "https://" + r.gateway.portal
	}
	data["secret"] = secret
	data["url"] = base + "/api/user/subscription"
	return data
}

func (r *request) subscription() M {
	secret, ok := strings.CutPrefix(r.c.GetHeader("Authorization"), "Bearer ")
	allowed(ok && len(secret) == 64)
	format := r.c.Query("format")
	raw := r.c.Request.URL.RawQuery
	allowed(raw == "" || (raw == "format="+format && (format == "mihomo" || format == "sing-box" || format == "vless")))
	r.c.Header("X-Robots-Tag", "noindex, nofollow")
	r.c.Header("Vary", "Authorization")
	data := r.readFeed(secret)
	if format != "" {
		r.exportClient(data, format, secret)
		return nil
	}
	return data
}

func (r *request) readFeed(secret string) M {
	var uid, device, quota, units, speed int64
	var stream bool
	var group string
	var end, until, start time.Time
	allowed(r.row(`select s.uid,d.id,s.group_name,s.quota,(s.units*1048576)::bigint,s.speed,s.ends,s.paid_until,s.cycle_start,d.stream_digest is not null
 from devices d join measured_service s using(uid) join accounts a on a.id=d.uid
 where d.feed_digest=$1 and d.profile_digest=$2 and not a.suspended and s.units<s.quota*100
 and (select count(*) from devices x where x.uid=d.uid and x.id<=d.id)<=s.devices
 and not exists(select 1 from incidents i where i.uid=d.uid and (i.status in ('restricted','upheld') or (i.status='appealed' and i.decision<>'')))`,
		hash(secret), hash(accessKey(secret))).Scan(&uid, &device, &group, &quota, &units, &speed, &end, &until, &start, &stream) == nil)
	rows, err := r.tx.QueryContext(r.ctx, `select n.id,n.name,n.port,n.rate,n.region,n.carrier,n.latency,n.build from nodes n
 where n.group_name=$1 and ($2='' or n.name=any(string_to_array($2,','))) and n.rate<=$3 and `+deliverable+` order by n.priority,n.id`, group, r.edge, quota*104857600-units)
	check(err)
	defer rows.Close()
	var nodes []M
	for rows.Next() {
		var id, rate int64
		var name, region, carrier, build string
		var port int
		var latency *int
		check(rows.Scan(&id, &name, &port, &rate, &region, &carrier, &latency, &build))
		nodes = append(nodes, M{"id": id, "name": name, "endpoint": r.endpoint(name, port), "rate": rate, "region": region, "carrier": carrier, "latency": latency, "stream": stream && build == "0.5.0"})
	}
	check(rows.Err())
	require(len(nodes) > 0, 409, "offline")
	if r.action == "feed" {
		r.exec("insert into accesses(uid,node,kind) values($1,$2,'feed')", uid, nodes[0]["id"])
	}
	return M{"version": 2, "device": device, "token": accessKey(secret), "nodes": nodes, "quota_mib": quota, "weighted_bytes": units, "used_hundredths": float64(units) / 1048576, "remaining_hundredths": float64(quota*104857600-units) / 1048576, "speed": speed, "cycle_start": start, "expires": end, "paid_until": until}
}
