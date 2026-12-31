package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestDesignGuard(t *testing.T) {
	v, ok := parseDesign(string(defaults))
	if !ok {
		t.Fatal("default design")
	}
	for _, bad := range []func(*design){
		func(d *design) { d.Chat = "javascript:alert(1)" }, func(d *design) { d.Logo = "data:image/svg+xml;base64,AA" }, func(d *design) { d.Layout[1] = "hero" }, func(d *design) { d.Domain = "https://other.invalid/" }, func(d *design) { d.Theme = "invalid" }, func(d *design) { d.Copy["headline"] = copyPair{"<img>", ""} }, func(d *design) { d.Order = []int64{2, 2} },
	} {
		var copy design
		check(json.Unmarshal(defaults, &copy))
		bad(&copy)
		if safeDesign(&copy) {
			t.Fatal("accepted invalid field")
		}
	}
	if _, ok = parseDesign(strings.Replace(string(defaults), "schema", "script", 1)); ok || v.Theme != "aurora" {
		t.Fatal("schema")
	}
}
