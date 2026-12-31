package main

import (
	"strings"
	"time"
)

func (r *request) syncAgent(kind string) M {
	token, ok := strings.CutPrefix(r.c.GetHeader("Authorization"), "Bearer ")
	allowed(ok && len(token) >= 32)
	f := r.in
	switch kind {
	case "probe":
		allowed(hash(token) == hash(r.probe))
		r.exec("update nodes set checked=now(),reachable=$1 where name='Local 01' and not revoked", f.Reachable)
		return nil
	case "enroll":
		secret := random(32)
		allowed(r.exec("update nodes set enrolled=true,digest=$1 where digest=$2 and expires>now() and not enrolled and not revoked", hash(secret), hash(token)) == 1)
		return M{"token": secret}
	case "node":
		var id, rev int64
		var group string
		var paused bool
		allowed(r.row("select id,revision,group_name,maintenance from nodes where digest=$1 and enrolled and not revoked for update", hash(token)).Scan(&id, &rev, &group, &paused) == nil)
		valid(f.Revision >= 0 && f.Revision <= rev)
		r.exec("update nodes set heartbeat=now(),running=$1,applied=$2 where id=$3", f.Running, f.Revision, id)
		if f.Batch != "" {
			ts, err := time.Parse(time.RFC3339Nano, f.Happened)
			valid(err == nil && len(f.Batch) <= 64 && f.Mib > 0 && f.Mib < 1000000 && ts.Before(time.Now().Add(time.Second)))
			if r.count("select count(*) from usage_batches where node=$1 and batch=$2", id, f.Batch) > 0 {
				require(r.count("select count(*) from usage_batches where node=$1 and batch=$2 and uid=$3 and mib=$4 and happened=$5", id, f.Batch, f.UID, f.Mib, ts) == 1, 409, "conflict")
			} else {
				// Sandbox only consumes samples issued to this exact node.
				allowed(r.exec("delete from samples where node=$1 and id::text=$2 and uid=$3 and mib=$4 and happened=$5", id, f.Batch, f.UID, f.Mib, ts) == 1)
				r.exec("insert into usage_batches(node,batch,uid,mib,happened) values($1,$2,$3,$4,$5)", id, f.Batch, f.UID, f.Mib, ts)
			}
		}
		return M{"revision": rev, "maintenance": paused, "ack": f.Batch, "users": r.list(`select s.uid,s.ends,s.quota-s.used remaining,s.speed,s.devices,c.digest credential from active_service s join accounts a on s.uid=a.id left join credentials c using(uid) where not $1 and s.group_name=$2 and not a.suspended and s.used<s.quota order by s.uid`, paused, group),
			"samples": r.list("select id::text batch,uid,mib,happened from samples where node=$1 order by id limit 1", id)}
	default:
		valid(false)
	}
	return nil
}
