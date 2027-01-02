package main

import (
	"fmt"
	"net"
	"net/url"
)

func nativeEntry(format, proto, secret, tag, host string, node M) (M, string) {
	id := publicServerID(nodePassword(secret, proto, node["id"].(int64)))
	port := 8443
	if format == "mihomo" || format == "provider" {
		port = 8444
	}
	sni := node["sni"].(string)
	pub := node["pub"].(string)
	sid := node["sid"].(string)
	flow := ""
	if proto == "vision" {
		flow = "xtls-rprx-vision"
	}
	switch format {
	case "mihomo", "provider":
		p := M{"name": tag, "type": "vless", "server": host, "port": port, "uuid": id, "network": "tcp", "tls": true, "servername": sni, "client-fingerprint": "chrome", "udp": true, "packet-encoding": "xudp", "reality-opts": M{"public-key": pub, "short-id": sid}}
		if flow != "" {
			p["flow"] = flow
		}
		return p, ""
	case "sing-box":
		p := M{"tag": tag, "type": "vless", "server": host, "server_port": port, "uuid": id, "packet_encoding": "xudp", "tls": M{"enabled": true, "server_name": sni, "utls": M{"enabled": true, "fingerprint": "chrome"}, "reality": M{"enabled": true, "public_key": pub, "short_id": sid}}}
		if flow != "" {
			p["flow"] = flow
		}
		return p, ""
	case "json":
		return M{"name": tag, "server": host, "port": port, "protocol": "vless", "network": "tcp", "security": "reality", "flow": flow, "uuid": id, "sni": sni, "public_key": pub, "short_id": sid, "region": node["region"], "rate": node["rate"]}, ""
	case "v2rayjson":
		return M{"tag": tag, "protocol": "vless", "settings": M{"address": host, "port": port, "id": id, "flow": flow, "encryption": "none"}, "streamSettings": M{"network": "raw", "security": "reality", "realitySettings": M{"fingerprint": "chrome", "serverName": sni, "password": pub, "shortId": sid}}}, ""
	default:
		q := url.Values{"type": {"tcp"}, "encryption": {"none"}, "security": {"reality"}, "sni": {sni}, "pbk": {pub}, "sid": {sid}, "fp": {"chrome"}}
		if flow != "" {
			q.Set("flow", flow)
		}
		link := url.URL{Scheme: "vless", User: url.User(id), Host: net.JoinHostPort(host, fmt.Sprint(port)), RawQuery: q.Encode(), Fragment: tag}
		return nil, link.String()
	}
}
