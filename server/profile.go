package main

import (
	"encoding/base64"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/goccy/go-yaml"
)

func (r *request) portalOrigin() string {
	if r.gateway != nil {
		return "https://" + r.gateway.portal
	}
	return r.origin
}

func clientKind(kind, ua string) string {
	switch kind {
	case "json", "ss", "trojan", "sip002", "sip008", "v2rayjson", "", "mihomo", "provider", "mihomo-live", "vless", "sing-box", "v2ray":
		return kind
	case "shadowrocket", "v2rayng":
		return "v2ray"
	case "clash", "openclash":
		return "mihomo"
	case "singbox":
		return "sing-box"
	case "auto":
		ua = strings.ToLower(ua)
		switch {
		case strings.Contains(ua, "sing-box"), strings.Contains(ua, "singbox"):
			return "sing-box"
		case strings.Contains(ua, "mihomo"), strings.Contains(ua, "clash"), strings.Contains(ua, "flclash"):
			return "mihomo"
		default:
			return "v2ray"
		}
	default:
		panic(failure{403, "forbidden"})
	}
}

// The provider URL contains no credential. Derive its cache namespace from
// the device and issuance so profiles cannot share another account's cache.
func liveProfile(nodes []M, origin, secret string, device int64, suffix string, hours int, mode string) []byte {
	ready := false
	for _, n := range nodes {
		if n["stream"] == true {
			ready = true
			break
		}
	}
	require(ready, 409, "offline")
	name := fmt.Sprintf("XP-%d-%s", device, hash("cache/" + secret + suffix)[:12])
	provider := M{
		"type": "http", "url": origin + "/api/user/subscription?format=provider" + suffix,
		"interval": hours * 3600, "path": "./providers/" + name + ".yaml", "proxy": "DIRECT",
		"header": M{"Authorization": []string{"Bearer " + secret}},
	}
	body, err := yaml.Marshal(M{"mixed-port": 2080, "bind-address": "127.0.0.1", "allow-lan": false, "log-level": "silent", "mode": "rule",
		"proxy-providers": M{name: provider}, "proxy-groups": selectorGroups(nodes, mode, name, nil), "rules": []string{"MATCH,XP"}})
	check(err)
	return body
}

func (r *request) profileHeaders(units, upload, quota int64, paid time.Time, brand string, hours int) {
	// Split only after summing fixed-point weights. Charge fractional carry
	// once, including historical samples that predate direction tracking.
	up := upload / 100
	info := fmt.Sprintf("upload=%d; download=%d; total=%d", up, units/100-up, quota*1048576)
	if paid.Year() < 9999 {
		info += fmt.Sprintf("; expire=%d", paid.Unix())
	}
	r.c.Header("Subscription-Userinfo", info)
	r.c.Header("Profile-Update-Interval", strconv.Itoa(hours))
	r.c.Header("Profile-Web-Page-Url", r.portalOrigin()+"/dashboard#subscriptions")
	r.c.Header("Profile-Title", "base64:"+base64.StdEncoding.EncodeToString([]byte(brand)))
	r.c.Header("Vary", "Authorization, User-Agent")
}

// The primary selector always includes new provider entries. Regional
// shortcuts use immutable numeric suffixes, never merchant-supplied regexes.
func selectorGroups(nodes []M, mode, provider string, names []string) []M {
	main := M{"name": "XP", "type": "select"}
	if provider != "" {
		main["use"] = []string{provider}
	} else {
		main["proxies"] = names
	}
	groups := []M{main}
	if mode != "region" {
		return groups
	}
	var regions []string
	byRegion := map[string][]M{}
	for _, node := range nodes {
		region, _ := node["region"].(string)
		if region == "" || node["stream"] != true || strings.ContainsAny(region, "\n\r") {
			continue
		}
		if len(byRegion[region]) == 0 {
			regions = append(regions, region)
		}
		byRegion[region] = append(byRegion[region], node)
	}
	sort.Strings(regions)
	var choices []string
	for _, region := range regions {
		title := "XP / " + region
		group := M{"name": title, "type": "select"}
		var entries, ids []string
		for _, node := range byRegion[region] {
			entries = append(entries, nodeTitle(node))
			ids = append(ids, fmt.Sprint(node["id"]))
		}
		if provider != "" {
			group["use"] = []string{provider}
			group["filter"] = "XP-(" + strings.Join(ids, "|") + ")$"
		} else {
			group["proxies"] = entries
		}
		choices = append(choices, title)
		groups = append(groups, group)
	}
	if len(choices) > 0 {
		main["proxies"] = append(append([]string{}, names...), choices...)
	}
	return groups
}
