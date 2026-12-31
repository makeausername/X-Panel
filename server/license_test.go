package main

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"testing"
	"time"
)

func TestGrant(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	msg := []byte(`{"Product":"X-Panel/local","Instance":"lab","Expires":1000}`)
	enc := base64.RawURLEncoding.EncodeToString
	token := enc(msg) + "." + enc(ed25519.Sign(priv, msg))
	for _, tc := range []struct {
		instance, token string
		at              int64
		want            string
	}{
		{"lab", token, 999, "verified"}, {"lab", token, 1000, "expired"}, {"other", token, 900, "invalid"}, {"lab", "A" + token, 900, "invalid"}, {"lab", "", 900, "invalid"},
	} {
		if _, got := verifyGrant(enc(pub), tc.instance, tc.token, time.Unix(tc.at, 0)); got != tc.want {
			t.Errorf("got %s, want %s", got, tc.want)
		}
	}
}
