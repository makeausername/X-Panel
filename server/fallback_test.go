package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestStoreOpening(t *testing.T) {
	var d design
	if err := json.Unmarshal(defaults, &d); err != nil {
		t.Fatal(err)
	}
	d.Copy["headline"] = copyPair{"首屏", "Food & Travel"}
	home := opening(d, "", "", "", true)
	if !strings.Contains(home, "<h1>Food &amp; Travel</h1>") || strings.Contains(home, "<nav") {
		t.Fatal("expected localized hero without fallback links")
	}
	guide := opening(d, "guide", "A < B", "<news>", true)
	if !strings.Contains(guide, "&lt;news&gt;") || !strings.Contains(guide, "A &lt; B") || strings.Index(guide, "<aside>") > strings.Index(guide, "<h1") {
		t.Fatal("guide notice and heading must be escaped and in display order")
	}
	d.Hidden = []string{"hero", "notice"}
	if strings.Contains(opening(d, "", "", "", false), "首屏") || strings.Contains(opening(d, "guide", "Help", "notice", true), "<aside>") {
		t.Fatal("hidden sections must not appear during loading")
	}
	d.Hidden = []string{"guide"}
	if opening(d, "guide", "Help", "notice", true) != "" {
		t.Fatal("hidden page must not show its title or notice")
	}
}
