package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestManualRecoveryRequiresExactReceipt(t *testing.T) {
	dir := t.TempDir()
	a, b := "stream-"+strings.Repeat("a", 32), "stream-"+strings.Repeat("b", 32)
	for _, n := range []string{a, b} {
		if err := os.WriteFile(filepath.Join(dir, n+".inflight"), nil, 0600); err != nil {
			t.Fatal(err)
		}
	}
	clearConfirmed(dir, []string{a}, []string{b, "../other"})
	if len(inflight(dir)) != 2 {
		t.Fatal("unreported receipt cleared")
	}
	clearConfirmed(dir, inflight(dir), []string{a})
	if left := inflight(dir); len(left) != 1 || left[0] != b {
		t.Fatal("wrong receipt removed")
	}
}
