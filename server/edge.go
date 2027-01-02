package main

import (
	"encoding/json"
	"fmt"
	"net/url"
	"regexp"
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
func (r *request) claim(identity string, stream bool) M {
	f := r.in
	if stream {
		valid(len(f.Token) > 0 && len(f.Token) <= 140 && f.Device == 0 && f.Bytes >= 0)
	} else {
		valid(f.Device > 0 && len(f.Token) == 64)
	}
	if f.Direction == "" {
		f.Direction = "download"
	}
	valid(f.Direction == "download" || f.Direction == "upload")
	if f.Bytes == 0 && !stream {
		f.Bytes = 1 << 20
	}
	valid(f.Bytes >= 0 && f.Bytes <= 1<<20)
	var node, rate, capacity int64
	allowed(r.row("select id,rate,capacity from nodes where digest=$1 and enrolled and not maintenance and not revoked and running and heartbeat>now()-interval '45 seconds' and (retired_at is null or retired_at>now()) for update", hash(identity)).Scan(&node, &rate, &capacity) == nil)
	var confirmed []string
	if len(f.Receipts) > 0 {
		valid(stream && len(f.Receipts) == 1 && f.Bytes > 0)
		confirmed = r.finishGroup(node)
	}
	require(r.count("select count(*) from nodes n where id=$1 and "+deliverable, node) == 1, 409, "offline")
	var uid, speed, available int64
	var cycle time.Time
	var transportKey string
	if stream && len(f.Token) != 32 {
		uid, f.Device, transportKey = r.transportAuth(f.Token, node)
	} else if stream {
		allowed(r.row("select a.id,d.id from accounts a join devices d on d.uid=a.id where d.stream_digest=$1 and d.feed_digest is not null and not a.suspended for update of a,d", hash(f.Token)).Scan(&uid, &f.Device) == nil)
	} else {
		allowed(r.row("select a.id from accounts a join devices d on d.uid=a.id left join credentials c on c.uid=a.id where d.id=$2 and coalesce(d.profile_digest,c.digest)=$1 and not a.suspended for update of a,d", hash(f.Token), f.Device).Scan(&uid) == nil)
	}
	allowed(r.row("select cycle_start,speed,((quota*100-units)*1048576)::bigint from xp_meter s where uid=$1 and exists(select 1 from nodes n where n.id=$2 and xp_route(n,s.group_name,coalesce((s.effective->>'level')::int,0))) and exists(select 1 from devices d where d.uid=s.uid and d.id=$3 and (select count(*) from devices x where x.uid=s.uid and x.id<=d.id)<=s.devices)", uid, node, f.Device).Scan(&cycle, &speed, &available) == nil)
	allowed(r.count("select count(*) from incidents where uid=$1 and (status in ('restricted','upheld') or (status='appealed' and decision<>''))", uid) == 0)
	pending := r.count("select coalesce(sum(octets::bigint*rate),0)::bigint from transfers where uid=$1 and claimed>=$2 and completed is null and (expires>now() or batch like 'stream-%')", uid, cycle)
	room := (available - pending) / rate
	if capacity > 0 {
		room = min(room, capacity*1048576-r.nodeLoad(node))
	}
	require(room > 0, 409, "limit")
	if transportKey != "" {
		return M{"token": transportKey}
	}
	shared := r.admit(uid, node, f.Device, stream)
	prefix := "local-"
	if stream {
		if f.Bytes == 0 {
			r.exec("insert into accesses(uid,node,kind) values($1,$2,'clientTraffic')", uid, node)
			return M{"speed": speed}
		}
		prefix = "stream-"
		// The account lock covers all nodes and earlier, larger legacy grants.
		// Count unresolved receipts even across quota resets.
		var outstanding, held int64
		check(r.row("select count(*),coalesce(sum(octets),0) from transfers where uid=$1 and completed is null and (expires>now() or batch like 'stream-%')", uid).Scan(&outstanding, &held))
		require(outstanding < 32 && held < 8<<20, 409, "busyTransfer")
		f.Bytes = min(f.Bytes, room, (8<<20)-held)
	} else {
		require(room >= f.Bytes, 409, "limit")
		require(r.count("select count(*) from transfers where uid=$1 and completed is null and (expires>now() or batch like 'stream-%')", uid) == 0, 409, "busyTransfer")
	}
	batch := prefix + random(16)
	transport := "diagnostic"
	if stream {
		transport = "vless-ws"
		if k, _, ok := strings.Cut(f.Token, ":"); ok {
			transport = k + "-ws"
			if k == "native" {
				transport = "native-tcp"
				if f.Transport == "udp" {
					transport = "native-udp"
				}
			}
		}
	}
	r.exec("insert into transfers(token_hash,batch,node,uid,device,rate,mib,expires,claimed,direction,octets,transport) values($1,$2,$3,$4,$5,$6,1,now()+interval '2 minutes',now(),$7,$8,$9)", hash(batch), batch, node, uid, f.Device, rate, f.Direction, f.Bytes, transport)
	if !stream {
		r.exec("insert into accesses(uid,node,kind) values($1,$2,'transfer')", uid, node)
	}
	var delay int64
	if shared {
		delay = r.reserveSpeed(uid, f.Bytes, speed)
	}
	return M{"batchSupport": stream, "batchAck": confirmed, "waitMicros": delay, "batch": batch, "speed": speed, "bytes": f.Bytes, "scope": uid}
}
func (r *request) nodeLoad(id int64) int64 {
	return r.count("select (coalesce(sum(raw_bytes),0)+(select coalesce(sum(octets),0) from transfers where node=$1 and claimed>=xp_node_start((select reset_day from nodes where id=$1),now()) and completed is null and (expires>now() or batch like 'stream-%')))::bigint from measured_usage where node=$1 and happened>=xp_node_start((select reset_day from nodes where id=$1),now())", id)
}
func (r *request) finishTransfer(identity string) M {
	var id int64
	allowed(r.row("select id from nodes where digest=$1 and enrolled and not revoked for update", hash(identity)).Scan(&id) == nil)
	if r.in.Receipts != nil {
		return M{"batchAck": r.finishGroup(id)}
	}
	return r.finishAtNode(id)
}

var streamID = regexp.MustCompile("^stream-[0-9a-f]{32}$")

// Lock the node first, then every affected account in a deterministic
// order. A mismatched or missing receipt rolls back the entire request.
func (r *request) finishGroup(node int64) []string {
	items := r.in.Receipts
	valid(len(items) > 0 && len(items) <= 32 && r.in.Batch == "")
	ack := make([]string, 0, len(items))
	seen := make(map[string]bool, len(items))
	for _, it := range items {
		valid(streamID.MatchString(it.Batch) && !seen[it.Batch] && it.Bytes >= 0 && it.Bytes <= 1<<20)
		seen[it.Batch] = true
		ack = append(ack, it.Batch)
	}
	r.exec("select id from accounts where id in (select uid from transfers where node=$1 and batch=any($2::text[])) order by id for update", node, ack)
	original := r.in
	defer func() { r.in = original }()
	for _, it := range items {
		r.in.Batch = it.Batch
		r.in.Bytes = it.Bytes
		r.finishAtNode(node)
	}
	return ack
}
func (r *request) finishAtNode(id int64) M {
	b := r.in.Batch
	// Serialize settlement with claims from another node so that an in-flight
	// reservation cannot disappear between reading used and reserved amounts.
	allowed(r.count(`select count(*) from (select a.id from accounts a join transfers t on t.uid=a.id
 where t.batch=$1 and t.node=$2 for update of a) locked`, b, id) == 1)
	if strings.HasPrefix(b, "stream-") {
		n := r.in.Bytes
		valid(n >= 0 && n <= 1<<20)
		// Keep zero-byte receipts for replay protection without booking usage.
		require(r.exec(`update transfers set delivered=$3,octets=case when $3=0 then octets else $3 end,
 completed=coalesce(completed,now()) where node=$1 and batch=$2 and $3<=octets and (delivered is null or delivered=$3)`, id, b, n) == 1, 409, "conflict")
		if n == 0 {
			return M{"ack": b}
		}
	} else {
		allowed(r.in.Bytes == 0 && strings.HasPrefix(b, "local-") && r.count("select count(*) from transfers where node=$1 and batch=$2", id, b) == 1)
	}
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
	var tier int32
	var ends time.Time
	allowed(r.row("select n.port,n.name,s.ends,s.group_name,coalesce((s.effective->>'level')::int,0) from nodes n join xp_meter s on xp_route(n,s.group_name,coalesce((s.effective->>'level')::int,0)) join devices d on d.uid=s.uid where d.id=$1 and n.id=$2 and s.uid=$3 and (s.quota*100-s.units)*1048576>=n.rate and (select count(*) from devices candidate where candidate.uid=s.uid and candidate.id<=d.id)<=s.devices and n.enrolled and not n.revoked and not n.maintenance and n.running and n.heartbeat>now()-interval '45 seconds' and (n.retired_at is null or n.retired_at>now())", f.Device, f.Node, u).Scan(&port, &name, &ends, &group, &tier) == nil)
	r.requireEdge(group, tier)
	require(r.count("select count(*) from nodes n where id=$1 and "+deliverable, f.Node) == 1, 409, "offline")
	allowed(r.count("select count(*) from incidents where uid=$1 and (status in ('restricted','upheld') or (status='appealed' and decision<>''))", u) == 0)
	r.count("select id from accounts where id=$1 for update", u)
	address := r.endpoint(name, port)
	// A diagnostic must not rotate an existing subscription.
	var nonce, feed, profileDigest string
	allowed(r.row("select coalesce(feed_nonce,''),coalesce(feed_digest,''),coalesce(profile_digest,'') from devices where uid=$1 and id=$2 for update", u, f.Device).Scan(&nonce, &feed, &profileDigest) == nil)
	token := random(32)
	if feed != "" {
		secret := r.downloadKey(u, f.Device, nonce)
		token = accessKey(secret)
		require(hash(secret) == feed && hash(token) == profileDigest, 409, "changed")
	} else {
		r.exec("update credentials set digest=$1,changed=now() where uid=$2", hash(random(32)), u)
		require(r.exec("update devices set profile_digest=$1,issued=now() where uid=$2 and id=$3", hash(token), u, f.Device) == 1, 409, "changed")
	}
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
	case "nodeAccess":
		valid(f.Level != nil && *f.Level >= 0 && *f.Level <= 65535)
		require(r.exec("update nodes set min_level=$1,all_groups=$2,revision=revision+1 where id=$3 and revision=$4 and not revoked", *f.Level, f.Enabled, f.ID, f.Revision) == 1, 409, "changed")
	case "shareGroups":
		var primary string
		require(r.row("select group_name from nodes where id=$1 and revision=$2 and not revoked for update", f.ID, f.Revision).Scan(&primary) == nil, 409, "changed")
		seen := map[string]bool{primary: true}
		var names []string
		if strings.TrimSpace(f.Text) != "" {
			for _, v := range strings.Split(f.Text, ",") {
				v = strings.TrimSpace(v)
				valid(safeCode.MatchString(v) && !seen[v] && len(names) < 16)
				seen[v] = true
				names = append(names, v)
			}
			valid(r.count("select count(distinct group_name) from plans where group_name=any(string_to_array($1,','))", strings.Join(names, ",")) == int64(len(names)))
		}
		r.exec("update nodes set shared_groups=$1,revision=revision+1 where id=$2", strings.Join(names, ","), f.ID)
	case "metadata":
		valid(f.ResetDay == nil || (*f.ResetDay >= 1 && *f.ResetDay <= 31))
		for _, v := range []*string{f.DisplayName, f.DisplayEn} {
			if v != nil {
				valid(len(*v) <= 80 && !strings.ContainsAny(*v, "\r\n\t"))
				*v = strings.TrimSpace(*v)
			}
		}
		valid(!strings.ContainsAny(f.Region+f.Carrier, "\n\r\t") && len(f.Region) <= 60 && len(f.Carrier) <= 80 && f.Rate >= 1 && f.Rate <= 10000 && f.Cost >= 0 && f.Cost <= 100000000 && f.Rank >= 0 && f.Rank <= 10000 && f.Capacity >= 0 && f.Capacity <= 1000000000 && f.Days >= 0 && f.Days <= 3650)
		require(r.exec("update nodes set display_name=coalesce($9,display_name),display_en=coalesce($10,display_en),reset_day=coalesce($11,reset_day),region=$1,carrier=$2,priority=$3,rate=$4,cost=$5,capacity=$6,retired_at=case when $7::int>0 then now()+$7*interval '1 day' end,revision=revision+1 where id=$8 and not revoked", f.Region, f.Carrier, f.Rank, f.Rate, f.Cost, f.Capacity, f.Days, f.ID, f.DisplayName, f.DisplayEn, f.ResetDay) == 1, 409, "changed")
	case "cloneNode", "renewNode":
		token := random(32)
		if r.action == "cloneNode" {
			valid(len(f.Name) > 0 && len(f.Name) < 80 && (r.edge == "" || r.allowsEdge(f.Name)))
			id := r.count("insert into nodes(name,group_name,digest,expires,region,carrier,priority,rate,cost,capacity,min_level) select $1,group_name,$2,now()+interval '10 minutes',region,carrier,priority,rate,cost,capacity,min_level from nodes where id=$3 and not revoked returning id", f.Name, hash(token), f.ID)
			return M{"secret": token, "id": id}
		} else {
			require(r.exec("update nodes set digest=$1,expires=now()+interval '10 minutes',enrolled=false,revoked=false,heartbeat=null,checked=null,port=0,running=false,revision=revision+1 where id=$2 and name<>'Local 01' and (not revoked or name=any(string_to_array($3,','))) and not exists(select 1 from transfers where node=$2 and completed is null and (expires>now() or batch like 'stream-%'))", hash(token), f.ID, r.edge) == 1, 409, "changed")
		}
		return M{"secret": token}
	}
	return nil
}

func (r *request) reviewStream() M {
	allowed(r.can("finance"))
	r.reauth()
	f := r.in
	valid(f.Confirmed != nil && *f.Confirmed >= 0 && *f.Confirmed <= 1<<20 && len(strings.TrimSpace(f.Note)) > 0 && len(f.Note) <= 500 && strings.HasPrefix(f.Batch, "stream-"))
	require(r.count("select count(*) from (select id from nodes where id=$1 for update) n", f.ID) == 1, 404, "missing")
	require(r.exec("update transfers set reviewer=$3,review_note=$4 where node=$1 and batch=$2 and expires<=now() and completed is null and octets>=$5", f.ID, f.Batch, r.me.ID, strings.TrimSpace(f.Note), *f.Confirmed) == 1, 409, "conflict")
	r.in.Bytes = *f.Confirmed
	return r.finishAtNode(f.ID)
}
