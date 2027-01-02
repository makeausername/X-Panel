package main

import (
	"net/url"
	"strconv"
	"strings"
)

type clientOptions struct {
	format, proto string
	node          int64
}

func parseOptions(raw, ua string) clientOptions {
	if raw == "" {
		return clientOptions{}
	}
	q, err := url.ParseQuery(raw)
	allowed(err == nil && !strings.ContainsAny(raw, "%+;") && !strings.Contains(raw, "&&") && !strings.HasSuffix(raw, "&") && !strings.HasPrefix(raw, "&") && q.Get("format") != "")
	for k, v := range q {
		allowed(len(v) == 1 && v[0] != "" && (k == "format" || k == "protocol" || k == "node"))
	}
	opt := clientOptions{format: clientKind(q.Get("format"), ua), proto: q.Get("protocol")}
	if q.Has("node") {
		opt.node, err = strconv.ParseInt(q.Get("node"), 10, 64)
		allowed(err == nil && opt.node > 0 && strconv.FormatInt(opt.node, 10) == q.Get("node"))
	}
	fixed := ""
	switch opt.format {
	case "ss", "sip002", "sip008":
		fixed = "ss"
	case "trojan":
		fixed = "trojan"
	case "vless", "v2ray":
		if opt.proto == "vision" || opt.proto == "reality" {
			break
		}
		fixed = "vless"
	}
	if fixed != "" {
		allowed(opt.proto == "" || opt.proto == fixed)
		opt.proto = fixed
	}
	if opt.proto == "" {
		opt.proto = "vless"
	}
	allowed(opt.proto == "vision" || opt.proto == "reality" || opt.proto == "vless" || opt.proto == "trojan" || opt.proto == "ss" && opt.format != "v2rayjson")
	return opt
}
func (o clientOptions) filter(nodes []M) []M {
	var out []M
	for _, n := range nodes {
		if (o.proto == "reality" || o.proto == "vision") && (n["native"] != true || !engineAvailable(n, o.format)) {
			continue
		}
		if n["stream"] == true && (o.node == 0 || n["id"] == o.node) && (o.proto == "vless" || n["multi"] == true) {
			out = append(out, n)
		}
	}
	require(len(out) > 0, 409, "offline")
	return out
}
func (o clientOptions) suffix() string {
	var s string
	if o.proto != "vless" {
		s += "&protocol=" + o.proto
	}
	if o.node > 0 {
		s += "&node=" + strconv.FormatInt(o.node, 10)
	}
	return s
}

func engineAvailable(n M, format string) bool {
	if format == "mihomo" || format == "mihomo-live" || format == "provider" {
		return n["box"] == true
	}
	return n["xray"] == true
}
