package main

import (
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"xpanel.local/shared/agent"
)

// The second engine receives only its own scoped clients. Never append them to
// ordinary user state, logs or the durable agent snapshot.
func (r *request) nativeSync(id int64, paused bool) ([]agent.Native, string) {
	f := r.in
	if f.Build != coreBuild || f.NativeKey == "" {
		r.exec("update nodes set native_key='',native_sid='',native_ready=false where id=$1 and native_key<>''", id)
		return nil, ""
	}
	pub, e := base64.RawURLEncoding.DecodeString(f.NativeKey)
	valid(e == nil && len(pub) == 32 && base64.RawURLEncoding.EncodeToString(pub) == f.NativeKey)
	sid, e := hex.DecodeString(f.NativeSID)
	valid(e == nil && len(sid) == 8 && len(f.AppliedSet) <= 64)
	var clients []agent.Native
	if !paused {
		rows, err := r.tx.QueryContext(r.ctx, `select s.uid,d.id,d.feed_nonce,d.feed_digest from measured_service s
 join nodes n on n.id=$1 and xp_route(n,s.group_name,coalesce((s.effective->>'level')::int,0))
 join accounts a on a.id=s.uid and not a.suspended
 cross join lateral (select id,feed_nonce,feed_digest,stream_digest from devices where uid=s.uid order by id limit s.devices) d
 where d.feed_nonce is not null and d.feed_digest is not null and d.stream_digest is not null and s.units<s.quota*100
 and not exists(select 1 from incidents i where i.uid=s.uid and (i.status in ('restricted','upheld') or (i.status='appealed' and i.decision<>'')))
 order by d.id limit 2049`, id)
		check(err)
		defer rows.Close()
		for rows.Next() {
			var uid, device int64
			var nonce, digest string
			check(rows.Scan(&uid, &device, &nonce, &digest))
			secret := r.downloadKey(uid, device, nonce)
			if hash(secret) != digest {
				continue
			}
			clients = append(clients, agent.Native{Raw: publicServerID(nodePassword(secret, "reality", id)), Vision: publicServerID(nodePassword(secret, "vision", id)), Proof: "native:" + routeLabel(secret, device, id) + ":" + hash(nodePassword(secret, "native", id))})
		}
		check(rows.Err())
		if len(clients) > 2048 {
			paused = true
			clients = nil
		}
	}
	raw, err := json.Marshal(clients)
	check(err)
	set := hash(string(raw))
	ready := !paused && set == f.AppliedSet
	r.exec("update nodes set native_key=$1,native_sid=$2,native_ready=$3 where id=$4", f.NativeKey, f.NativeSID, ready, id)
	if ready {
		return nil, set
	}
	return clients, set
}
