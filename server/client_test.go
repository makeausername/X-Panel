package main

import (
	"encoding/json"
	"github.com/goccy/go-yaml"
	"strings"
	"testing"
)

func TestClientProfiles(t *testing.T) {
	nodes := []M{{"id": int64(1), "endpoint": "https://a.shop.test/content", "stream": true}, {"id": int64(2), "endpoint": "https://b.shop.test/content", "stream": true}, {"id": int64(3), "endpoint": "https://legacy.shop.test/content", "stream": false}}
	secret := strings.Repeat("d", 64)
	for _, format := range []string{"mihomo", "sing-box", "vless"} {
		b, ext := clientFile(nodes, format, secret)
		s := string(b)
		if strings.Contains(s, "legacy") || strings.Contains(s, secret) || !strings.Contains(s, "a.shop.test") || !strings.Contains(s, "b.shop.test") || !strings.Contains(s, "tls") {
			t.Fatal(format)
		}
		var cfg M
		switch ext {
		case "json":
			if json.Unmarshal(b, &cfg) != nil || len(cfg["outbounds"].([]any)) != 3 {
				t.Fatal("json")
			}
		case "yaml":
			if yaml.Unmarshal(b, &cfg) != nil || len(cfg["proxies"].([]any)) != 2 {
				t.Fatal("yaml")
			}
		case "txt":
			if strings.Count(s, "vless://") != 2 || strings.Count(s, "security=tls") != 2 {
				t.Fatal("link")
			}
		}
	}
}
