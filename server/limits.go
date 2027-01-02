package main

import (
	"fmt"
	"net/netip"
)

// Admission runs under the same account lock as byte reservations, across nodes.
func (r *request) admit(uid, node, device int64, stream bool) bool {
	var ips, conns int
	var shared bool
	check(r.row(`select coalesce((effective->>'ip_cap')::int,0),coalesce((effective->>'connection_cap')::int,0),coalesce((effective->>'shared_speed')::bool,false)
 from active_service where uid=$1`, uid).Scan(&ips, &conns, &shared))
	f := r.in
	if f.Flow == "" || !stream {
		require(ips == 0 && conns == 0 && !shared, 409, "limit")
		return false
	}
	valid(len(f.Flow) == 32 && safeCode.MatchString(f.Flow))
	origin := ""
	if addr, err := netip.ParseAddr(f.Source); err == nil && addr.Zone() == "" && !addr.IsUnspecified() {
		origin = hash(fmt.Sprintf("source/%d/%s/%s", uid, addr.Unmap(), r.setup))
	}
	require(ips == 0 || origin != "", 409, "limit")
	if ips == 0 {
		origin = ""
	}
	require(r.exec(`insert into stream_slots(node,flow,uid,device,origin_hash,until_at) values($1,$2,$3,$4,$5,now()+interval '90 seconds')
 on conflict(node,flow) do update set until_at=excluded.until_at where stream_slots.uid=$3 and stream_slots.device=$4 and stream_slots.origin_hash=$5`, node, f.Flow, uid, device, origin) == 1, 409, "changed")
	if ips > 0 || conns > 0 {
		var sources, total int
		check(r.row("select count(distinct origin_hash),count(*) from stream_slots where uid=$1 and until_at>now()", uid).Scan(&sources, &total))
		require((ips == 0 || sources <= ips) && (conns == 0 || total <= conns), 409, "limit")
	}
	return shared
}
func (r *request) reserveSpeed(uid, n, speed int64) int64 {
	var micros int64
	check(r.row(`insert into speed_slots as s(uid,next_at) values($1,clock_timestamp()+$2::bigint*interval '1 microsecond')
 on conflict(uid) do update set next_at=greatest(s.next_at,clock_timestamp())+$2::bigint*interval '1 microsecond'
 returning (extract(epoch from (next_at-clock_timestamp()))*1000000)::bigint`, uid, (n*8+speed-1)/speed).Scan(&micros))
	require(micros <= 5000000, 409, "busyTransfer")
	return max(1, micros)
}
