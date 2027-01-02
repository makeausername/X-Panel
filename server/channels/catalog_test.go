package channels

import (
	"strings"
	"testing"
)

func TestDriverSelection(t *testing.T) {
	k := strings.Repeat("k", 32)
	c := RelayConfig{"https://relay.invalid", k, "merchant", "https://pay.invalid", strings.Repeat("s", 32), "https://mail.invalid", k}
	if Supports("smtp", "Stripe") {
		t.Fatal("invalid driver accepted")
	}
	for _, p := range payments {
		for _, m := range mailers {
			d, err := c.Bind(p, m)
			if err != nil || d.Payments[p] == nil || d.Mail[m] == nil {
				t.Fatal(p, m, err)
			}
		}
	}
	if _, err := (RelayConfig{}).Bind("Stripe", ""); err == nil {
		t.Fatal("missing credentials")
	}
}
