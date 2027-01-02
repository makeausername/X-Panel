package main

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"
	"xpanel.local/shared/agent"
)

func (r *request) syncAgent(kind string) M {
	token, ok := strings.CutPrefix(r.c.GetHeader("Authorization"), "Bearer ")
	allowed(ok && len(token) >= 32)
	f := r.in
	switch kind {
	case "release":
		valid(len(f.Flow) == 32)
		r.exec("delete from stream_slots where flow=$1 and node=(select id from nodes where digest=$2 and not revoked)", f.Flow, hash(token))
		return M{}
	case "claim", "stream":
		return r.claim(token, kind == "stream")
	case "complete":
		return r.finishTransfer(token)
	case "probe":
		allowed(hash(token) == hash(r.probe))
		valid(f.Latency >= 0 && f.Latency <= 60000)
		if r.edge != "" {
			r.edgeProbe()
			return nil
		}
		if f.Port == 0 {
			f.Port = int64(r.localPort(1))
		}
		valid(int(f.Port) == r.localPort(1) || int(f.Port) == r.localPort(2))
		r.exec("update nodes set checked=now(),reachable=$1,latency=$2,probe_source='loopback' where port=$3 and not revoked", f.Reachable, f.Latency, f.Port)
		return nil
	case "enroll":
		if r.edge != "" {
			return r.enrollEdge(token)
		}
		// Only one secondary listener is available in the loopback launcher.
		allowed(r.count("select count(*) from nodes where digest=$1 and expires>now() and not enrolled and not revoked", hash(token)) == 1)
		r.count("select id from nodes where digest=$1 for update", hash(r.agent))
		require(r.count("select count(*) from nodes where enrolled and not revoked and digest<>$1", hash(r.agent)) == 0, 409, "limit")
		secret := random(32)
		allowed(r.exec("update nodes set enrolled=true,expires=now(),digest=$1 where digest=$2 and expires>now() and not enrolled and not revoked", hash(secret), hash(token)) == 1)
		return M{"token": secret}
	case "node":
		var id, rev int64
		var paused bool
		allowed(r.row("select id,revision,maintenance from nodes where digest=$1 and enrolled and not revoked for update", hash(token)).Scan(&id, &rev, &paused) == nil)
		valid(f.Revision >= 0 && f.Revision <= rev && len(f.Stamp) <= 64)
		valid(f.Connections >= 0 && f.Connections <= 65535 && f.CpuMs >= 0 && f.DiskFree >= 0 && len(f.Known) <= 10000 && len(f.Build) < 50 && f.Memory >= 0 && f.Backlog >= 0)
		if r.edge != "" {
			valid(f.Port == 443 && f.Batch == "")
			allowed(r.count("select count(*) from nodes where id=$1 and name=$2", id, r.reportHost()) == 1)
		} else if f.Port > 0 {
			if hash(token) == hash(r.agent) {
				allowed(int(f.Port) == r.localPort(1))
			} else {
				allowed(int(f.Port) == r.localPort(2))
			}
		}
		r.exec("update nodes set heartbeat=now(),running=$1,applied=$2,build=$4,port=$5,memory=$6,backlog=$7,connections=case when $4='0.9.0' then $10::int end,cpu_ms=$8,disk_free=$9 where id=$3", f.Running, f.Revision, id, f.Build, f.Port, f.Memory, f.Backlog, f.CpuMs, f.DiskFree, f.Connections)
		paused = paused || r.count("select count(*) from nodes where id=$1 and retired_at<=now()", id) > 0
		capacity := r.count("select capacity from nodes where id=$1", id)
		if capacity > 0 && r.nodeLoad(id) >= capacity*1048576 {
			paused = true
		}
		if f.Batch != "" {
			ts, err := time.Parse(time.RFC3339Nano, f.Happened)
			valid(err == nil && len(f.Batch) <= 64 && f.Mib > 0 && f.Mib < 1000000 && ts.Before(time.Now().Add(time.Second)))
			if r.count("select count(*) from usage_batches where node=$1 and batch=$2", id, f.Batch) > 0 {
				require(r.count("select count(*) from usage_batches where node=$1 and batch=$2 and uid=$3 and coalesce(raw_mib,mib)=$4 and happened=$5", id, f.Batch, f.UID, f.Mib, ts) == 1, 409, "conflict")
			} else {
				// Sandbox only consumes samples issued to this exact node.
				allowed(r.exec("delete from samples where node=$1 and id::text=$2 and uid=$3 and mib=$4 and happened=$5", id, f.Batch, f.UID, f.Mib, ts) == 1)
				r.exec("insert into usage_batches(node,batch,uid,mib,happened,raw_mib,rate) select id,$2,$3,($4::bigint*rate+99)/100,$5,$4,rate from nodes where id=$1", id, f.Batch, f.UID, f.Mib, ts)
			}
		}
		// Read the invalidation stamp before the expensive scan. A change
		// committed during the scan forces a refresh on the next heartbeat.
		stamp := r.accessStamp(id, rev, paused)
		if f.Stamp == stamp && f.Revision == rev && f.Batch == "" && len(f.Unresolved) == 0 && r.count("select count(*) from samples where node=$1", id) == 0 {
			return M{"unchanged": true, "stamp": stamp, "revision": rev, "maintenance": paused}
		}
		raw := r.list(`select s.uid,s.ends,s.quota-floor(s.units/100)::bigint remaining,s.speed,s.devices,c.digest credential,
 (select json_object_agg(k.id,k.profile_digest) filter(where k.profile_digest is not null) from
 (select id,profile_digest from devices where uid=s.uid order by id limit s.devices) k) as "deviceKeys" from xp_meter s join accounts a on s.uid=a.id left join credentials c using(uid) where not $1 and exists(select 1 from nodes n where n.id=$2 and xp_route(n,s.group_name,coalesce((s.effective->>'level')::int,0))) and not a.suspended and not exists(select 1 from incidents i where i.uid=s.uid and (i.status in ('restricted','upheld') or (i.status='appealed' and i.decision<>''))) and s.units<s.quota*100 order by s.uid`, paused, id)
		var users []agent.User
		check(json.Unmarshal(raw, &users))
		delta := len(f.Known) > 0
		changed, removed := agent.Changes(users, f.Known)
		var replace []int
		if len(f.Summary) == agent.Partitions && !delta {
			delta = true
			changed, replace = agent.Differences(users, f.Summary)
		}
		native, set := r.nativeSync(id, paused)
		if !paused && set != "" {
			xr, box := coreStatus(f.Build, set, f.AppliedSet, f.XraySet, f.BoxSet, false)
			// Retry failed applies even when eligibility is unchanged.
			if !xr || !box {
				stamp = ""
			}
		}
		valid(len(f.Unresolved) <= 128)
		var resolved []string
		if len(f.Unresolved) > 0 {
			for _, b := range f.Unresolved {
				valid(strings.HasPrefix(b, "stream-") && len(b) == 39 && !strings.Contains(b, ","))
			}
			var matches []struct{ Batch string }
			check(json.Unmarshal(r.list("select batch from transfers where node=$1 and completed is not null and batch=any(string_to_array($2,','))", id, strings.Join(f.Unresolved, ",")), &matches))
			for _, m := range matches {
				resolved = append(resolved, m.Batch)
			}
		}
		return M{"stamp": stamp, "resolved": resolved, "native": native, "nativeSet": set, "revision": rev, "maintenance": paused, "ack": f.Batch, "users": changed, "delta": delta, "replace": replace, "removed": removed,
			"samples": r.list("select id::text batch,uid,mib,happened from samples where node=$1 order by id limit 1", id)}
	default:
		valid(false)
	}
	return nil
}

// Do not carry an unchanged result across a service transition or UTC
// reset minute. Stream grants always re-check current database state.
func (r *request) accessStamp(id, rev int64, paused bool) string {
	var epoch string
	check(r.row(`select concat_ws('/',
 (select coalesce(sum(generation),0) from sync_versions),
 (select max(starts) from periods where not revoked and starts<=now()),
 (select max(ends) from periods where not revoked and ends<=now()),
 date_trunc('minute',now()))`).Scan(&epoch))
	f := r.in
	return hash(fmt.Sprint([]any{id, rev, paused, epoch, f.Build, f.NativeKey, f.NativeSID, f.AppliedSet, f.XraySet, f.BoxSet}))
}
