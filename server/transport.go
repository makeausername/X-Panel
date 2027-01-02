package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"fmt"
	"strconv"
	"strings"
)

const multiBuild = "0.7.0"
const previousCore = "0.8.0"
const coreBuild = "0.9.0"

func routeLabel(secret string, device, node int64) string {
	return fmt.Sprintf("%d-%s", device, hash(fmt.Sprintf("route/%d/%s", node, secret))[:24])
}
func nodePassword(secret, proto string, node int64) string {
	return hash(fmt.Sprintf("transport/v1/%s/%d/%s", proto, node, secret))
}

// A route label can be public. Only an authenticated agent for this node
// can obtain its SS key, and it never receives the original feed secret.
func (r *request) transportAuth(token string, node int64) (int64, int64, string) {
	parts := strings.Split(token, ":")
	allowed(len(parts) == 3)
	kind, label, proof := parts[0], parts[1], parts[2]
	allowed(kind == "ss" || kind == "trojan" || kind == "setup" || kind == "native")
	raw, _, ok := strings.Cut(label, "-")
	device, err := strconv.ParseInt(raw, 10, 64)
	allowed(ok && err == nil && device > 0)
	var uid int64
	var nonce, digest string
	allowed(r.row(`select a.id,d.feed_nonce,d.feed_digest from accounts a join devices d on d.uid=a.id
 where d.id=$1 and d.stream_digest is not null and d.feed_digest is not null and d.feed_nonce is not null
 and not a.suspended and exists(select 1 from nodes where id=$2 and build in ($3,$4,$6) and ($5::text<>'native' or (build in ($4,$6) and native_key<>''))) for update of a,d`, device, node, multiBuild, coreBuild, kind, previousCore).Scan(&uid, &nonce, &digest) == nil)
	secret := r.downloadKey(uid, device, nonce)
	allowed(hash(secret) == digest && routeLabel(secret, device, node) == label)
	if kind == "setup" {
		allowed(proof == "" && r.in.Bytes == 0)
		return uid, device, nodePassword(secret, "ss", node)
	}
	pw := nodePassword(secret, kind, node)
	expected := hash(pw)
	if kind == "trojan" {
		expected = fmt.Sprintf("%x", sha256.Sum224([]byte(pw)))
	}
	allowed(hmac.Equal([]byte(proof), []byte(expected)))
	return uid, device, ""
}
