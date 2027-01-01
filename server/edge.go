package main

import (
	"encoding/json"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"time"
)

func (r *request) localPort(offset int) int {
	u, err := url.Parse(r.origin)
	check(err)
	p, err := strconv.Atoi(u.Port())
	check(err)
	if p == 4290 {
		p = 4280
	}
	return p + offset
}

// Every bounded transfer has a separate reservation. A node cannot choose
// a user or a charge, or report a batch issued to another instance.
func (r *request) claim(identity string) M {
	f := r.in
	valid(f.Device > 0 && len(f.Token) == 64)
	if f.Direction == "" {
		f.Direction = "download"
	}
	valid(f.Direction == "download" || f.Direction == "upload")
	if f.Bytes == 0 {
		f.Bytes = 1 << 20
	}
	valid(f.Bytes > 0 && f.Bytes <= 1<<20)
	var node, rate, capacity int64
	var group string
	allowed(r.row("select id,group_name,rate,capacity from nodes where digest=$1 and enrolled and not maintenance and not revoked and running and heartbeat>now()-interval '45 seconds' and (retired_at is null or retired_at>now()) for update", hash(identity)).Scan(&node, &group, &rate, &capacity) == nil)
	require(r.count("select count(*) from nodes n where id=$1 and "+deliverable, node) == 1, 409, "offline")
	var uid, speed, available int64
	allowed(r.row("select a.id from accounts a join devices d on d.uid=a.id left join credentials c on c.uid=a.id where d.id=$2 and coalesce(d.profile_digest,c.digest)=$1 and not a.suspended for update of a,d", hash(f.Token), f.Device).Scan(&uid) == nil)
	allowed(r.row("select speed,((quota*100-units)*1048576)::bigint from measured_service s where uid=$1 and group_name=$2 and exists(select 1 from devices d where d.uid=s.uid and d.id=$3 and (select count(*) from devices x where x.uid=s.uid and x.id<=d.id)<=s.devices)", uid, group, f.Device).Scan(&speed, &available) == nil)
	allowed(r.count("select count(*) from incidents where uid=$1 and (status in ('restricted','upheld') or (status='appealed' and decision<>''))", uid) == 0)
	pending := r.count("select coalesce(sum(octets::bigint*rate),0)::bigint from transfers where uid=$1 and completed is null and expires>now()", uid)
	require(available-pending >= rate*f.Bytes, 409, "limit")
	require(r.count("select count(*) from transfers where uid=$1 and completed is null and expires>now()", uid) == 0, 409, "busyTransfer")
	if capacity > 0 {
		require(r.nodeLoad(node)+f.Bytes <= capacity*1048576, 409, "limit")
	}
	batch := "local-" + random(16)
	r.exec("insert into transfers(token_hash,batch,node,uid,device,rate,mib,expires,claimed,direction,octets) values($1,$2,$3,$4,$5,$6,1,now()+interval '2 minutes',now(),$7,$8)", hash(batch), batch, node, uid, f.Device, rate, f.Direction, f.Bytes)
	r.exec("insert into accesses(uid,node,kind) values($1,$2,'transfer')", uid, node)
	return M{"batch": batch, "speed": speed, "bytes": f.Bytes}
}
func (r *request) nodeLoad(id int64) int64 {
	return r.count("select (coalesce(sum(raw_bytes),0)+(select coalesce(sum(octets),0) from transfers where node=$1 and completed is null and expires>now()))::bigint from measured_usage where node=$1 and happened>=date_trunc('month',now())", id)
}
func (r *request) finishTransfer(identity string) M {
	var id int64
	allowed(r.row("select id from nodes where digest=$1 and enrolled and not revoked for update", hash(identity)).Scan(&id) == nil)
	b := r.in.Batch
	allowed(strings.HasPrefix(b, "local-") && r.count("select count(*) from transfers where node=$1 and batch=$2", id, b) == 1)
	r.exec("insert into usage_batches(node,batch,uid,mib,happened,raw_mib,rate,source) select node,batch,uid,(mib*rate+99)/100,claimed,mib,rate,'transfer' from transfers where node=$1 and batch=$2 on conflict do nothing", id, b)
	r.exec("update transfers set completed=coalesce(completed,now()) where node=$1 and batch=$2", id, b)
	return M{"ack": b}
}
func (r *request) profile() M {
	f, u := r.in, r.me.ID
	r.reauth()
	valid(f.Kind == "json" || f.Kind == "yaml")
	var port int
	var name, group string
	var ends time.Time
	allowed(r.row("select n.port,n.name,s.ends,n.group_name from nodes n join measured_service s using(group_name) join devices d on d.uid=s.uid where d.id=$1 and n.id=$2 and s.uid=$3 and (s.quota*100-s.units)*1048576>=n.rate and (select count(*) from devices candidate where candidate.uid=s.uid and candidate.id<=d.id)<=s.devices and n.enrolled and not n.revoked and not n.maintenance and n.running and n.heartbeat>now()-interval '45 seconds' and (n.retired_at is null or n.retired_at>now())", f.Device, f.Node, u).Scan(&port, &name, &ends, &group) == nil)
	r.requireEdge(group)
	require(r.count("select count(*) from nodes n where id=$1 and "+deliverable, f.Node) == 1, 409, "offline")
	allowed(r.count("select count(*) from incidents where uid=$1 and (status in ('restricted','upheld') or (status='appealed' and decision<>''))", u) == 0)
	r.count("select id from accounts where id=$1 for update", u)
	address := r.endpoint(name, port)
	token := random(32)
	// Retire legacy account-wide profiles once, without invalidating sibling devices.
	r.exec("update credentials set digest=$1,changed=now() where uid=$2", hash(random(32)), u)
	require(r.exec("update devices set profile_digest=$1,feed_digest=null,issued=now() where uid=$2 and id=$3", hash(token), u, f.Device) == 1, 409, "changed")
	r.exec("insert into accesses(uid,node,kind) values($1,$2,$3)", u, f.Node, f.Kind)
	profile := M{"version": 1, "node": name, "endpoint": address, "device": f.Device, "token": token, "expires": ends.UTC().Format(time.RFC3339)}
	raw, err := json.MarshalIndent(profile, "", "  ")
	check(err)
	if f.Kind == "yaml" {
		var b strings.Builder
		for _, k := range []string{"version", "node", "endpoint", "device", "token", "expires"} {
			v, err := json.Marshal(profile[k])
			check(err)
			fmt.Fprintf(&b, "%s: %s\n", k, v)
		}
		raw = []byte(b.String())
	}
	return M{"secret": string(raw), "endpoint": address, "token": token, "device": f.Device}
}
func (r *request) manageNode() M {
	f := r.in
	allowed(r.can("tech"))
	r.reauth()
	switch r.action {
	case "metadata":
		valid(len(f.Region) <= 60 && len(f.Carrier) <= 80 && f.Rate >= 1 && f.Rate <= 10000 && f.Cost >= 0 && f.Cost <= 100000000 && f.Rank >= 0 && f.Rank <= 10000 && f.Capacity >= 0 && f.Capacity <= 1000000000 && f.Days >= 0 && f.Days <= 3650)
		require(r.exec("update nodes set region=$1,carrier=$2,priority=$3,rate=$4,cost=$5,capacity=$6,retired_at=case when $7::int>0 then now()+$7*interval '1 day' end,revision=revision+1 where id=$8 and not revoked", f.Region, f.Carrier, f.Rank, f.Rate, f.Cost, f.Capacity, f.Days, f.ID) == 1, 409, "changed")
	case "cloneNode", "renewNode":
		token := random(32)
		if r.action == "cloneNode" {
			valid(len(f.Name) > 0 && len(f.Name) < 80)
			r.count("insert into nodes(name,group_name,digest,expires,region,carrier,priority,rate,cost,capacity) select $1,group_name,$2,now()+interval '10 minutes',region,carrier,priority,rate,cost,capacity from nodes where id=$3 returning id", f.Name, hash(token), f.ID)
		} else {
			require(r.exec("update nodes set digest=$1,expires=now()+interval '10 minutes',enrolled=false,revoked=false,heartbeat=null,checked=null,port=0,running=false,revision=revision+1 where id=$2 and name<>'Local 01' and (not revoked or name=any(string_to_array($3,','))) and not exists(select 1 from transfers where node=$2 and completed is null and expires>now())", hash(token), f.ID, r.edge) == 1, 409, "changed")
		}
		return M{"secret": token}
	}
	return nil
}
