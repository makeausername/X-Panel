package main

import (
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"os"
	"strings"
	"time"
)

type localGrant struct {
	Product, Instance string
	Expires           int64
}

func verifyGrant(pubKey, instance, token string, now time.Time) (localGrant, string) {
	var l localGrant
	pub, err := base64.RawURLEncoding.DecodeString(pubKey)
	if err != nil || len(pub) != ed25519.PublicKeySize {
		return l, "invalid"
	}
	encoded, signature, ok := strings.Cut(strings.TrimSpace(token), ".")
	if !ok || len(token) > 2048 {
		return l, "invalid"
	}
	payload, err := base64.RawURLEncoding.DecodeString(encoded)
	if err != nil {
		return l, "invalid"
	}
	sig, err := base64.RawURLEncoding.DecodeString(signature)
	if err != nil || !ed25519.Verify(pub, payload, sig) {
		return l, "invalid"
	}
	if json.Unmarshal(payload, &l) != nil || l.Product != "X-Panel/local" || l.Instance != instance {
		return localGrant{}, "invalid"
	}
	if l.Expires <= now.Unix() {
		return l, "expired"
	}
	return l, "verified"
}
func localInstance() string { return os.Getenv("XP_INSTANCE") }
func localVerification(token string) (localGrant, string) {
	return verifyGrant(os.Getenv("XP_VERIFY"), localInstance(), token, time.Now())
}
