package main

import (
	"encoding/json"
	"net"
	"strconv"
	"strings"

	"xpanel.local/shared/agent"
)

// Mihomo profiles use this separate listener. No user-selected target is
// passed to a direct outbound, including when the user list is empty.
func (c *companion) boxConfig(port int, clients []agent.Native) ([]byte, error) {
	host, raw, err := net.SplitHostPort(c.target)
	if err != nil {
		return nil, err
	}
	dest, err := strconv.Atoi(raw)
	if err != nil {
		return nil, err
	}
	users := []params{}
	rules := []params{}
	exits := []params{{"type": "block", "tag": "deny"}}
	for i, u := range clients {
		if len(u.Raw) != 36 || len(u.Vision) != 36 || !strings.HasPrefix(u.Proof, "native:") || len(u.Proof) > 140 {
			return nil, badFrame
		}
		tag := "device" + strconv.Itoa(i)
		a, b := tag+"a", tag+"b"
		users = append(users, params{"name": a, "uuid": u.Raw}, params{"name": b, "uuid": u.Vision, "flow": "xtls-rprx-vision"})
		rules = append(rules, params{"auth_user": []string{a, b}, "action": "route", "outbound": tag})
		exits = append(exits, params{"tag": tag, "type": "socks", "server": "127.0.0.1", "server_port": c.adapter, "version": "5", "username": "xp", "password": u.Proof})
	}
	handshake := params{"server": host, "server_port": dest}
	reality := params{"enabled": true, "handshake": handshake, "private_key": c.private, "short_id": []string{c.sid}}
	in := params{"listen": "127.0.0.1", "listen_port": port, "type": "vless", "users": users, "tls": params{"enabled": true, "server_name": c.sni, "reality": reality}}
	return json.Marshal(params{"log": params{"disabled": true}, "inbounds": []params{in}, "outbounds": exits, "route": params{"final": "deny", "rules": rules}})
}
