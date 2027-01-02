package main

import (
	"bytes"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"os"
	"os/exec"
	"testing"
	"xpanel.local/shared/agent"
)

func TestRestrictedPackets(t *testing.T) {
	header := []byte{0, 0, 0, 3, 8, 'u', 'd', 'p', '.', 't', 'e', 's', 't', 20, 180}
	msg := append(header, bytes.Repeat([]byte{1}, 1201)...)
	for i := 0; i <= len(msg); i++ {
		off, ok := echoPayload(msg[:i])
		if ok != (i > len(header) && i < len(msg)) || ok && off != len(header) {
			t.Fatalf("invalid bounds at %d", i)
		}
	}
	for i := range header {
		copy := bytes.Clone(msg[:len(header)+1])
		copy[i]++
		if _, ok := echoPayload(copy); ok {
			t.Fatalf("mutated header accepted %d", i)
		}
	}
}
func TestCompanionConfig(t *testing.T) {
	k, e := ecdh.X25519().GenerateKey(rand.Reader)
	if e != nil {
		t.Fatal(e)
	}
	c := companion{private: base64.RawURLEncoding.EncodeToString(k.Bytes()), sni: "xp.test", target: "127.0.0.1:8043", sid: "1234567890abcdef", adapter: 9000}
	data, e := c.config(8000, []agent.Native{{Raw: "15be42ad-4847-4444-b331-e8d451fa1438", Vision: "c87a33ef-5731-4be7-941b-cda06d24b287", Proof: "native:example"}})
	if e != nil || bytes.Contains(data, []byte("freedom")) || !bytes.Contains(data, []byte("blackhole")) {
		t.Fatal("unsafe config")
	}
	if bin := os.Getenv("XP_XRAY"); bin != "" {
		test := exec.Command(bin, "run", "-test", "-format", "json", "-config", "stdin:")
		test.Stdin = bytes.NewReader(data)
		if e := test.Run(); e != nil {
			t.Fatal("rejected synthetic config")
		}
	}
}
