package main

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/goccy/go-yaml"
)

// Derive separate client credentials without persisting plaintext UUIDs.
func streamKey(secret string) string {
	b := []byte(hash("xpanel/vless/v1/" + secret)[:32])
	b[12] = '4'
	b[16] = "89ab"[b[16]%4]
	return string(b)
}

func clientFile(nodes []M, format, secret string) ([]byte, string) {
	h := streamKey(secret)
	uuid := strings.Join([]string{h[:8], h[8:12], h[12:16], h[16:20], h[20:]}, "-")
	var entries []M
	var names, links []string
	for _, node := range nodes {
		if node["stream"] != true {
			continue
		}
		u, err := url.Parse(node["endpoint"].(string))
		check(err)
		tls := u.Scheme == "https"
		host := u.Hostname()
		port := 443
		if !tls {
			port, err = strconv.Atoi(u.Port())
			check(err)
		}
		tag := fmt.Sprintf("XP-%d", node["id"])
		names = append(names, tag)
		switch format {
		case "mihomo", "provider":
			p := M{"name": tag, "type": "vless", "server": host, "port": port, "uuid": uuid, "network": "ws", "tls": tls, "udp": false, "ws-opts": M{"path": "/connect"}}
			if tls {
				p["servername"] = host
			}
			entries = append(entries, p)
		case "sing-box":
			p := M{"type": "vless", "tag": tag, "server": host, "server_port": port, "uuid": uuid, "network": "tcp", "transport": M{"type": "ws", "path": "/connect"}}
			if tls {
				p["tls"] = M{"enabled": true, "server_name": host}
			}
			entries = append(entries, p)
		case "vless", "v2ray":
			q := url.Values{"type": {"ws"}, "path": {"/connect"}, "encryption": {"none"}, "security": {"none"}}
			if tls {
				q.Set("security", "tls")
				q.Set("sni", host)
			}
			link := url.URL{Scheme: "vless", User: url.User(uuid), Host: net.JoinHostPort(host, strconv.Itoa(port)), RawQuery: q.Encode(), Fragment: tag}
			links = append(links, link.String())
		}
	}
	require(len(names) > 0, 409, "offline")
	var data []byte
	var err error
	switch format {
	case "provider":
		data, err = yaml.Marshal(M{"proxies": entries})
		check(err)
		return data, "yaml"
	case "mihomo":
		data, err = yaml.Marshal(M{"mixed-port": 2080, "allow-lan": false, "bind-address": "127.0.0.1", "mode": "rule", "log-level": "silent", "proxies": entries, "proxy-groups": []M{{"name": "XP", "type": "select", "proxies": names}}, "rules": []string{"MATCH,XP"}})
		check(err)
		return data, "yaml"
	case "sing-box":
		selector := M{"type": "selector", "tag": "XP", "outbounds": names}
		data, err = json.MarshalIndent(M{"log": M{"disabled": true}, "inbounds": []M{{"type": "mixed", "listen": "127.0.0.1", "listen_port": 2080}}, "outbounds": append([]M{selector}, entries...), "route": M{"final": "XP"}}, "", "  ")
		check(err)
		return data, "json"
	case "v2ray":
		return []byte(base64.StdEncoding.EncodeToString([]byte(strings.Join(links, "\n")))), "txt"
	default:
		return []byte(strings.Join(links, "\n") + "\n"), "txt"
	}
}

func (r *request) exportClient(data M, format, secret string) {
	var body []byte
	var ext string
	if format == "mihomo-live" {
		body = liveProfile(data["nodes"].([]M), r.portalOrigin(), secret, data["device"].(int64))
		ext = "yaml"
	} else {
		body, ext = clientFile(data["nodes"].([]M), format, secret)
	}
	r.c.Header("Content-Disposition", "attachment; filename=xpanel-"+format+"."+ext)
	r.c.Header("Cache-Control", "private, no-store")
	r.c.Header("X-Subscription-Expires", data["paid_until"].(time.Time).UTC().Format(time.RFC3339))
	r.c.Data(200, "application/octet-stream", body)
}
