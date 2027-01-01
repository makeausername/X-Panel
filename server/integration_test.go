package main

import "testing"

func TestIntegrationBoundary(t *testing.T) {
	for _, action := range []string{"sample", "pay", "confirm", "topup", "intent", "extra", "reverse", "license", "code", "unknown"} {
		if integrationAction("admin", action) || integrationAction("user", action) {
			t.Fatalf("allowed %s", action)
		}
	}
	for _, action := range []string{"testCode", "node", "plan", "credit", "refund", "issue"} {
		if !integrationAction("admin", action) || integrationAction("user", action) || rehearsalAction("admin", action) {
			t.Fatal(action)
		}
	}
	for _, action := range []string{"register", "order", "balance", "redeem", "profile", "device"} {
		if integrationAction("admin", action) || !integrationAction("user", action) || rehearsalAction("user", action) {
			t.Fatal(action)
		}
	}
}
