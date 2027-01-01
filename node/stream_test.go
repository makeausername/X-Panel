package main

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestStreamBoundaries(t *testing.T) {
	t.Setenv("XP_LINK", "https")
	t.Setenv("XP_STREAM_HOSTS", "")
	t.Setenv("XP_ORIGIN", "https://api.shop.test")
	v := make([]byte, 23)
	v[18] = 1
	v[19] = 1
	v[20] = 187
	v[21] = 2
	v[22] = 13
	v = append(v, "api.shop.test"...)
	id, h, p, err := streamRequest(bytes.NewReader(v))
	if err != nil || len(id) != 32 || p != 443 || h != "api.shop.test" {
		t.Fatal("header")
	}
	if addr, ok := destination(h, p); !ok || addr != "api.shop.test:443" {
		t.Fatal("target")
	}
	for _, host := range []string{"other.test", "127.0.0.1", "api.shop.test.", "api.shop.test@other.test", "xp.test"} {
		if _, ok := destination(host, 443); ok {
			t.Fatal("destination escaped")
		}
	}
	t.Setenv("XP_STREAM_HOSTS", "a.example.org,b.example.org")
	if _, ok := destination("b.example.org", 443); !ok {
		t.Fatal("explicit allowlist")
	}
	if _, ok := destination(h, 443); ok {
		t.Fatal("unexpected default")
	}
	t.Setenv("XP_STREAM_HOSTS", "a.example.org,*")
	if _, ok := destination("a.example.org", 443); ok {
		t.Fatal("invalid allowlist")
	}
	if _, ok := destination(h, 80); ok {
		t.Fatal("insecure port")
	}
	for pos, val := range map[int]byte{0: 1, 17: 2, 18: 2, 21: 1, 22: 200} {
		b := bytes.Clone(v)
		b[pos] = val
		if _, _, _, err := streamRequest(bytes.NewReader(b)); err == nil {
			t.Fatal("accepted malformed frame", pos)
		}
	}
	for _, s := range []string{"/connect?token=x", "/connect"} {
		r := httptest.NewRequest("GET", s, nil)
		r.Header.Set("Upgrade", "websocket")
		if s == "/connect" {
			r.Header.Set("Origin", "https://other.test")
		}
		w := httptest.NewRecorder()
		serveStream(w, r, "", "", nil)
		if w.Code != 403 {
			t.Fatal("unsafe handshake")
		}
	}
}
func TestStreamPaceAndRecovery(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if pace(ctx, 98, 65536, 1) {
		t.Fatal("cancelled transfer")
	}
	start := time.Now()
	if !pace(t.Context(), 99, 10000, 1) || time.Since(start) < 75*time.Millisecond {
		t.Fatal("rate")
	}
	key := strings.Repeat("a", 64)
	batch := "stream-" + strings.Repeat("b", 32)
	dir := t.TempDir()
	t.Setenv("XP_LINK", "")
	t.Setenv("XP_ORIGIN", "")
	if recordDelivery(dir, key, batch, 75) || len(streamQueue(dir)) != 1 {
		t.Fatal("receipt not kept")
	}
	data, err := os.ReadFile(filepath.Join(dir, batch+".receipt"))
	if err != nil || string(data) != "75" {
		t.Fatal("partial count")
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/sync/v1/complete" || r.Header.Get("Authorization") != "Bearer "+key {
			t.Error("bad replay")
		}
		_, _ = w.Write([]byte(`{"ack":"` + batch + `"}`))
	}))
	defer srv.Close()
	t.Setenv("XP_ORIGIN", srv.URL)
	flushStreams(dir, key)
	if len(streamQueue(dir)) != 0 {
		t.Fatal("acknowledged receipt persisted")
	}
}
