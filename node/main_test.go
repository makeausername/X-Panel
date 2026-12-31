package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"xpanel.local/shared/agent"
)

func TestPendingSurvivesUntilValidAcknowledgement(t *testing.T) {
	previous := current.Load()
	t.Cleanup(func() { current.Store(previous) })
	path := filepath.Join(t.TempDir(), "state.json")
	pending := agent.Sample{UID: 7, Mib: 13, Batch: "12", Happened: "2026-01-01T10:00:00Z"}
	old := snapshot{Revision: 3, Pending: pending, Users: []agent.User{{UID: 7, Remaining: 40, Ends: time.Now().Add(time.Hour)}}}
	if err := save(path, old); err != nil {
		t.Fatal(err)
	}
	reload := func() *snapshot {
		t.Helper()
		b, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		var s snapshot
		if err = json.Unmarshal(b, &s); err != nil {
			t.Fatal(err)
		}
		return &s
	}
	var attempts atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var report agent.Report
		if r.URL.Path != "/sync/v1/node" || json.NewDecoder(r.Body).Decode(&report) != nil || report.Sample != pending || report.Revision != 3 {
			t.Error("unexpected replay")
			w.WriteHeader(400)
			return
		}
		cfg := agent.Config{Revision: 4, Ack: pending.Batch}
		switch attempts.Add(1) {
		case 1:
			w.WriteHeader(503)
			return
		case 2:
			cfg.Ack = ""
		case 3:
			cfg.Revision = 2
		case 4:
			cfg.Users = []agent.User{{UID: 7, Remaining: -1}}
		case 5:
			cfg.Samples = []agent.Sample{{UID: 7, Mib: 3, Batch: "13", Happened: "2026-01-01T10:00:01Z"}}
		}
		_ = json.NewEncoder(w).Encode(cfg)
	}))
	defer srv.Close()
	t.Setenv("XP_ORIGIN", srv.URL)
	key := strings.Repeat("t", 32)
	for i := 0; i < 4; i++ {
		before := reload()
		current.Store(before)
		if syncOnce(path, key) == nil {
			t.Fatalf("accepted failed sync %d", i)
		}
		after := reload()
		if current.Load() != before || after.Revision != 3 || after.Pending != pending || len(after.Users) != 1 || after.Users[0].Remaining != 40 {
			t.Fatal("lost unacknowledged sample or last working snapshot")
		}
	}
	current.Store(reload())
	if err := syncOnce(path, key); err != nil {
		t.Fatal(err)
	}
	after := reload()
	if after.Revision != 4 || after.Pending.Batch != "13" || len(after.Users) != 0 || current.Load().Pending != after.Pending || attempts.Load() != 5 {
		t.Fatal("valid acknowledgement did not replace the pending batch and revoke old user")
	}
}
