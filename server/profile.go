package main

import (
	"fmt"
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
	case "clash":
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
func liveProfile(nodes []M, origin, secret string, device int64, suffix string) []byte {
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
		"interval": 21600, "path": "./providers/" + name + ".yaml", "proxy": "DIRECT",
		"header": M{"Authorization": []string{"Bearer " + secret}},
	}
	body, err := yaml.Marshal(M{"mixed-port": 2080, "bind-address": "127.0.0.1", "allow-lan": false, "log-level": "silent", "mode": "rule",
		"proxy-providers": M{name: provider}, "proxy-groups": []M{{"name": "XP", "type": "select", "use": []string{name}}}, "rules": []string{"MATCH,XP"}})
	check(err)
	return body
}

func (r *request) profileHeaders(units, upload, quota int64, paid time.Time) {
	// Split only after summing fixed-point weights. Charge fractional carry
	// once, including historical samples that predate direction tracking.
	up := upload / 100
	r.c.Header("Subscription-Userinfo", fmt.Sprintf("upload=%d; download=%d; total=%d; expire=%d", up, units/100-up, quota*1048576, paid.Unix()))
	r.c.Header("Profile-Update-Interval", "6")
	r.c.Header("Profile-Web-Page-Url", r.portalOrigin()+"/dashboard#subscriptions")
	r.c.Header("Profile-Title", "X-Panel")
	r.c.Header("Vary", "Authorization, User-Agent")
}
