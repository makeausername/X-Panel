package main

import (
	"testing"
	"time"
)

func TestCatalogDurations(t *testing.T) {
	for _, s := range []string{"1=9", "6=0", "36=-1", "7=100", "3=1,3=2", "24=100000001", "6="} {
		if _, ok := prices(1, 1, s); ok {
			t.Fatal(s)
		}
	}
	g, ok := prices(1, 900, "3=2000,6=3500,12=6700,24=12000,36=18000")
	if !ok || g[36] != 18000 || len(g) != 6 {
		t.Fatal(g)
	}
	amount, credit := prorate(100, 200, 1, 3)
	if amount != 34 || credit != 33 || orderWindow("upgrade") != 15*time.Minute || orderWindow("pack") != 30*time.Minute {
		t.Fatal(amount, credit)
	}
}
