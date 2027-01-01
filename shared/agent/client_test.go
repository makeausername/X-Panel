package agent

import "testing"

func TestSyncTargets(t *testing.T) {
	t.Setenv("XP_LINK", "")
	if target("https://api.test") || !target("http://127.0.0.1:4280") {
		t.Fatal("sandbox boundary")
	}
	t.Setenv("XP_LINK", "https")
	if !target("https://api.test") {
		t.Fatal("valid integration host")
	}
	for _, v := range []string{"http://127.0.0.1:4280", "http://api.test", "https://a@api.test", "https://127.0.0.1", "https://localhost", "https://api.test:8080", "https://api.test/x", "https://api.test?x", "https://api.test#x"} {
		if target(v) {
			t.Fatal(v)
		}
	}
}
