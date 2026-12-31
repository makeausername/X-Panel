package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestRehearsalOrigin(t *testing.T) {
	address, err := rehearsalAddress("https://panel.example.test:8443")
	if err != nil || address != "127.0.0.1:8443" {
		t.Fatal(address, err)
	}
	for _, origin := range []string{
		"http://panel.example:8443", "https://panel.example", "https://127.0.0.1:8443",
		"https://panel.example:8443/", "https://a@panel.example:8443",
		"https://panel.example:8443?q=x", "https://panel.example:8443#foo",
		"https://panel..example:8443", "https://-bad.test:8443",
		"https://panel.example:443", "https://panel.example:67000", "https://panel.example:08443",
	} {
		if _, err := rehearsalAddress(origin); err == nil {
			t.Errorf("accepted %s", origin)
		}
	}
}

func TestModeIsolation(t *testing.T) {
	for _, key := range []string{"XP_MODE", "XP_CONTAINER", "XP_LOCAL", "XP_SETUP", "XP_NODE", "XP_PROBE", "XP_DB", "XP_ORIGIN"} {
		t.Setenv(key, "")
	}
	if _, err := config("serve"); err == nil {
		t.Fatal("missing mode accepted")
	}
	t.Setenv("XP_LOCAL", "1")
	t.Setenv("XP_DB", "fixture")
	t.Setenv("XP_ORIGIN", "http://127.0.0.1:4280")
	t.Setenv("XP_NODE", random(32))
	t.Setenv("XP_PROBE", random(32))
	t.Setenv("XP_SETUP", random(32))
	if _, err := config("serve"); err != nil {
		t.Fatal(err)
	}
	for _, s := range []string{"http://127.0.0.1:4280@other.test", "http://0.0.0.0:4280", "127.0.0.1:4280", "http://127.0.0.1:4280/x"} {
		t.Setenv("XP_ORIGIN", s)
		if _, err := config("serve"); err == nil {
			t.Fatal("accepted invalid local address")
		}
	}
	t.Setenv("XP_ORIGIN", "http://127.0.0.1:4280")
	t.Setenv("XP_MODE", "rehearsal")
	if _, err := config("serve"); err == nil {
		t.Fatal("mixed modes")
	}
	if runtime.GOOS != "windows" {
		path := filepath.Join(t.TempDir(), "secret")
		if err := os.WriteFile(path, []byte("test"), 0600); err != nil {
			t.Fatal(err)
		}
		if err := os.Chmod(path, 0644); err != nil {
			t.Fatal(err)
		}
		if _, err := readPrivate(path); err == nil {
			t.Fatal("accepted world readable secret")
		}
	}
}

func TestRehearsalRejectsBeforeDatabase(t *testing.T) {
	const origin = "https://panel.example.test:8443"
	h := (&app{origin: origin, rehearsal: true}).router()
	for _, tc := range []struct {
		url, from string
		status    int
	}{
		{origin + "/api/admin/action/login", "", 403},
		{origin + "/api/admin/action/setup", "https://other.test:8443", 403},
		{origin + "/api/user/action/pay", origin, 403},
		{origin + "/api/user/action/code", origin, 403},
		{origin + "/api/admin/action/verifyGrant", origin, 403},
		{origin + "/api/admin/action/backupNow", origin, 403},
		{origin + "/sync/v1/node", origin, 404},
		{"http://panel.example.test:8443/api/admin/action/login", origin, 403},
		{"https://other.test:8443/api/admin/action/login", origin, 403},
	} {
		req := httptest.NewRequest(http.MethodPost, tc.url, strings.NewReader("{}"))
		req.Header.Set("X-Panel", "local")
		req.Header.Set("Origin", tc.from)
		req.Header.Set("X-Forwarded-Host", "panel.example.test:8443")
		req.Header.Set("X-Forwarded-Proto", "https")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		if w.Code != tc.status || strings.Contains(w.Header().Get("Content-Security-Policy"), "127.0.0.1") {
			t.Errorf("unexpected response for %s %d", tc.url, w.Code)
		}
	}
}
