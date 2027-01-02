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

func publicServerID(raw string) string {
	h := streamKey(raw)
	return strings.Join([]string{h[:8], h[8:12], h[12:16], h[16:20], h[20:]}, "-")
}
func clientFile(nodes []M, format, secret string) ([]byte, string) {
	return renderClient(nodes, clientOptions{format: format, proto: "vless"}, secret, 0, nil)
}
func renderClient(nodes []M, opt clientOptions, secret string, device int64, metadata M) ([]byte, string) {
	format, proto := opt.format, opt.proto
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
		tag := nodeTitle(node)
		names = append(names, tag)
		if proto == "vision" || proto == "reality" {
			entry, link := nativeEntry(format, proto, secret, tag, host, node)
			if entry != nil {
				entries = append(entries, entry)
			} else {
				links = append(links, link)
			}
			continue
		}
		id := node["id"].(int64)
		path := "/connect"
		if proto != "vless" {
			path = "/" + proto + "/" + routeLabel(secret, device, id)
		}
		pw := nodePassword(secret, proto, id)
		plugin := "mode=websocket;host=" + host + ";path=" + path + ";mux=0"
		if tls {
			plugin += ";tls"
		}
		const cipher = "aes-256-gcm"
		switch format {
		case "mihomo", "provider":
			p := M{"name": tag, "type": "vless", "server": host, "port": port, "uuid": uuid, "network": "ws", "tls": tls, "udp": false, "ws-opts": M{"path": path}}
			if tls {
				p["servername"] = host
			}
			if proto == "trojan" {
				p["type"] = "trojan"
				p["password"] = pw
				delete(p, "uuid")
				delete(p, "tls")
				p["sni"] = host
				delete(p, "servername")
			}
			if proto == "ss" {
				p = M{"name": tag, "type": "ss", "server": host, "port": port, "cipher": cipher, "password": pw, "udp": false, "plugin": "v2ray-plugin", "plugin-opts": M{"mode": "websocket", "host": host, "path": path, "tls": tls, "mux": false}}
			}
			entries = append(entries, p)
		case "sing-box":
			p := M{"type": "vless", "tag": tag, "server": host, "server_port": port, "uuid": uuid, "network": "tcp", "transport": M{"type": "ws", "path": path}}
			if tls {
				p["tls"] = M{"enabled": true, "server_name": host}
			}
			if proto == "trojan" {
				p["type"] = "trojan"
				p["password"] = pw
				delete(p, "uuid")
			}
			if proto == "ss" {
				p = M{"type": "shadowsocks", "tag": tag, "server": host, "server_port": port, "method": cipher, "password": pw, "network": "tcp", "plugin": "v2ray-plugin", "plugin_opts": plugin}
			}
			entries = append(entries, p)
		case "json":
			entry := M{"name": tag, "server": host, "port": port, "protocol": proto, "tls": tls, "path": path, "network": "ws", "region": node["region"], "rate": node["rate"]}
			if proto == "vless" {
				entry["uuid"] = uuid
			} else {
				entry["password"] = pw
			}
			if proto == "ss" {
				entry["method"] = cipher
				entry["plugin"] = "v2ray-plugin"
				entry["plugin_opts"] = plugin
			}
			entries = append(entries, entry)
		case "v2rayjson":
			settings := M{"vnext": []M{{"address": host, "port": port, "users": []M{{"id": uuid, "encryption": "none"}}}}}
			if proto == "trojan" {
				settings = M{"servers": []M{{"address": host, "port": port, "password": pw}}}
			}
			transport := M{"network": "ws", "wsSettings": M{"path": path}}
			if tls {
				transport["security"] = "tls"
				transport["tlsSettings"] = M{"serverName": host}
			}
			entries = append(entries, M{"tag": tag, "protocol": proto, "settings": settings, "streamSettings": transport})
		case "sip008":
			entries = append(entries, M{"id": publicServerID(nodePassword(secret, "sip008", id)), "remarks": tag, "server": host, "server_port": port, "password": pw, "method": cipher, "plugin": "v2ray-plugin", "plugin_opts": plugin})
		case "sip002", "ss":
			link := url.URL{Scheme: "ss", User: url.User(base64.RawURLEncoding.EncodeToString([]byte(cipher + ":" + pw))), Host: net.JoinHostPort(host, strconv.Itoa(port)), Path: "/", RawQuery: url.Values{"plugin": {"v2ray-plugin;" + plugin}}.Encode(), Fragment: tag}
			links = append(links, link.String())
		case "trojan":
			q := url.Values{"type": {"ws"}, "path": {path}, "security": {"none"}}
			if tls {
				q.Set("security", "tls")
				q.Set("sni", host)
			}
			link := url.URL{Scheme: "trojan", User: url.User(pw), Host: net.JoinHostPort(host, strconv.Itoa(port)), RawQuery: q.Encode(), Fragment: tag}
			links = append(links, link.String())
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
		mode, _ := metadata["mode"].(string)
		data, err = yaml.Marshal(M{"mixed-port": 2080, "allow-lan": false, "bind-address": "127.0.0.1", "mode": "rule", "log-level": "silent", "proxies": entries, "proxy-groups": selectorGroups(nodes, mode, "", names), "rules": []string{"MATCH,XP"}})
		check(err)
		return data, "yaml"
	case "sing-box":
		selector := M{"type": "selector", "tag": "XP", "outbounds": names}
		data, err = json.MarshalIndent(M{"log": M{"disabled": true}, "inbounds": []M{{"type": "mixed", "listen": "127.0.0.1", "listen_port": 2080}}, "outbounds": append([]M{selector}, entries...), "route": M{"final": "XP"}}, "", "  ")
		check(err)
		return data, "json"
	case "json", "sip008", "v2rayjson":
		result := M{"version": 1, "servers": entries}
		for k, v := range metadata {
			result[k] = v
		}
		if format == "v2rayjson" {
			result = M{"outbounds": entries, "inbounds": []M{{"listen": "127.0.0.1", "port": 2080, "protocol": "socks", "settings": M{"auth": "noauth", "udp": proto == "vision" || proto == "reality"}}}}
		}
		data, err = json.MarshalIndent(result, "", "  ")
		check(err)
		return data, "json"
	case "v2ray", "ss":
		return []byte(base64.StdEncoding.EncodeToString([]byte(strings.Join(links, "\n")))), "txt"
	default:
		return []byte(strings.Join(links, "\n") + "\n"), "txt"
	}
}

func (r *request) exportClient(data M, opt clientOptions, secret string) {
	format := opt.format
	var body []byte
	var ext string
	if format == "mihomo-live" {
		body = liveProfile(data["nodes"].([]M), r.portalOrigin(), secret, data["device"].(int64), opt.suffix(), data["hours"].(int), data["mode"].(string))
		ext = "yaml"
	} else {
		metadata := M{}
		if format == "mihomo" {
			metadata["mode"] = data["mode"]
		}
		if format == "json" || format == "sip008" {
			used, total := data["weighted_bytes"].(int64)/100, data["quota_mib"].(int64)*1048576
			metadata["bytes_used"] = used
			metadata["bytes_remaining"] = total - used
			if format == "json" {
				up := data["upload_bytes"].(int64)
				metadata["version"] = 4
				metadata["class"] = data["level"]
				metadata["sub_name"] = data["brand"]
				metadata["class_expire_date"] = data["paid_until"]
				metadata["total_traffic"] = total
				metadata["used_upload_traffic"] = up
				metadata["used_download_traffic"] = used - up
				root := r.portalOrigin() + "/api/user/subscription?format="
				metadata["sub_url"] = M{"sing-box": root + "singbox" + opt.suffix(), "clash": root + "clash" + opt.suffix()}
				if token := r.c.Param("token"); token != "" {
					base := r.portalOrigin() + "/sub/" + token + "/"
					suffix := strings.Replace(opt.suffix(), "&", "?", 1)
					metadata["sub_url"] = M{"sing-box": base + "singbox" + suffix, "clash": base + "clash" + suffix}
				}
			}
		}
		body, ext = renderClient(data["nodes"].([]M), opt, secret, data["device"].(int64), metadata)
	}
	r.clientResponse(data, format, ext, body)
}
func (r *request) clientResponse(data M, format, ext string, body []byte) {
	r.c.Header("Content-Disposition", "attachment; filename=xpanel-"+format+"."+ext)
	r.c.Header("Cache-Control", "private, no-store")
	r.c.Header("X-Subscription-Expires", data["paid_until"].(time.Time).UTC().Format(time.RFC3339))
	r.c.Data(200, "application/octet-stream", body)
}

func nodeTitle(node M) string {
	parts := []string{}
	for _, k := range []string{"display", "displayEn"} {
		if v, _ := node[k].(string); v != "" && (len(parts) == 0 || parts[0] != v) {
			parts = append(parts, v)
		}
	}
	if len(parts) == 0 {
		for _, k := range []string{"region", "carrier"} {
			if v, _ := node[k].(string); v != "" && !strings.ContainsAny(v, "\n\r") {
				parts = append(parts, v)
			}
		}
	}
	return strings.Join(append(parts, fmt.Sprintf("XP-%d", node["id"])), " · ")
}
