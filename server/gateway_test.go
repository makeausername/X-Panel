package main

import (
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestGatewayBoundaries(t *testing.T) {
	g := gateway{"site.test", "portal.test", "admin.test", "api.test"}
	if g.validate() != nil {
		t.Fatal("valid")
	}
	for _, bad := range []gateway{
		{"", "p.test", "a.test", ""},
		{"site.test", "p.test", "a.test", "p.test"},
		{"site.test", "p.test:8080", "a.test", ""},
		{"site.test", "p.test", "bad.test\nfoo", ""},
	} {
		if bad.validate() == nil {
			t.Error("invalid gateway accepted")
		}
	}
	h := (&app{rehearsal: true, gateway: &g, origin: "https://site.test"}).router()
	for _, tt := range []struct {
		host, path, proto, method string
		want                      int
		location                  string
	}{
		{"site.test", "/dashboard?lang=en-US", "https", "GET", 302, "https://portal.test/dashboard?lang=en-US"},
		{"site.test", "/admin", "https", "GET", 302, "https://admin.test/admin"},
		{"portal.test", "/", "https", "GET", 302, "/dashboard"},
		{"portal.test", "/?ref=22", "https", "GET", 302, "/register?ref=22"},
		{"portal.test", "/?ref=-1", "https", "GET", 302, "/dashboard"},
		{"admin.test", "/", "https", "GET", 302, "/admin"},
		{"admin.test", "/pricing", "https", "GET", 302, "https://site.test/pricing"},
		{"portal.test", "/api/admin/state", "https", "GET", 403, ""},
		{"admin.test", "/api/user/state", "https", "GET", 403, ""},
		{"api.test", "/api/admin/action/login", "https", "POST", 403, ""},
		{"site.test", "/api/admin/action/setup", "https", "POST", 403, ""},
		{"other.test", "/health", "https", "GET", 403, ""},
		{"site.test", "/health", "http", "GET", 403, ""},
		{"site.test", "/health", "", "GET", 403, ""},
		{"admin.test", "/api/admin/action/setup", "https", "POST", 403, ""},
		{"site.test", "/sync/v1/node", "https", "POST", 404, ""},
	} {
		req := httptest.NewRequest(tt.method, "http://"+tt.host+tt.path, nil)
		req.Header.Set("X-Panel", "local")
		req.Header.Set("Origin", "https://site.test")
		req.Header.Set("X-Forwarded-Proto", tt.proto)
		req.Header.Set("X-Forwarded-Host", "admin.test")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		if w.Code != tt.want || w.Header().Get("Location") != tt.location {
			t.Errorf("%v got %d %s", tt, w.Code, w.Header().Get("Location"))
		}
	}
}
func TestSocketSafety(t *testing.T) {
	p := filepath.Join(t.TempDir(), "socket")
	if err := os.WriteFile(p, []byte("fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := privateListener(p); err == nil {
		t.Fatal("regular file replaced")
	}
	if b, err := os.ReadFile(p); err != nil || string(b) != "fixture" {
		t.Fatal("file lost")
	}

}
