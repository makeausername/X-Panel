package main

import (
	"strings"
	"testing"
)

func TestIndependentEngineStatus(t *testing.T) {
	set := strings.Repeat("1", 64)
	for _, v := range []struct {
		build, all, x, b string
		pause, rx, rb    bool
	}{
		{previousCore, set, "", "", false, true, true}, {coreBuild, set, set, "", false, true, false}, {coreBuild, "", "", set, false, false, true}, {coreBuild, set, set, set, true, false, false}, {"unknown", set, set, set, false, false, false},
	} {
		x, b := coreStatus(v.build, set, v.all, v.x, v.b, v.pause)
		if x != v.rx || b != v.rb {
			t.Fatal(v.build, "unexpected readiness")
		}
	}
	if !engineAvailable(M{"box": true}, "provider") || engineAvailable(M{"box": true}, "sing-box") {
		t.Fatal("wrong core route")
	}
}
func TestRegionalSelectors(t *testing.T) {
	nodes := []M{{"stream": true, "id": int64(11), "display": "West", "displayEn": "West", "region": "A.*"}, {"stream": true, "id": int64(2), "region": "B"}}
	names := []string{nodeTitle(nodes[0]), nodeTitle(nodes[1])}
	if names[0] != "West · XP-11" {
		t.Fatal(names)
	}
	grouped := selectorGroups(nodes, "region", "origin", nil)
	if len(grouped) != 3 || grouped[1]["filter"] != "XP-(11)$" || grouped[2]["filter"] != "XP-(2)$" {
		t.Fatal("region filters")
	}
	if len(selectorGroups(nodes, "select", "", names)) != 1 || len(selectorGroups(nodes, "region", "", names)[0]["proxies"].([]string)) != 4 {
		t.Fatal("missing choices")
	}
}
