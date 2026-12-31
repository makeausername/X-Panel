package main

import (
	"encoding/json"
	"html"
	"strings"
)

// The static shell exposes real, escaped text and internal links even when
// JavaScript is disabled. The interactive view replaces it after loading.
func fallback(m M, d design, key string, en bool) string {
	var b strings.Builder
	l := "zh-CN"
	if en {
		l = "en-US"
	}
	esc := html.EscapeString
	b.WriteString("<nav>")
	for _, p := range paths {
		label := d.Copy[routeSections[p]].get(en)
		if p == "/" {
			label = copyPair{"首页", "Home"}.get(en)
		}
		if p == "/terms" {
			label = copyPair{"条款与隐私", "Terms and privacy"}.get(en)
		}
		if label != "" && !(routeSections[p] != "" && hidden(d, routeSections[p])) {
			b.WriteString("<a href=\"" + p + "?lang=" + l + "\">" + esc(label) + "</a> ")
		}
	}
	b.WriteString("<a href=\"/dashboard\">" + copyPair{"用户中心", "Dashboard"}.get(en) + "</a></nav>")
	for _, id := range d.Layout {
		if key != "" && id != key || hidden(d, id) {
			continue
		}
		var rows []story
		switch id {
		case "benefits":
			rows = d.Features
		case "faq":
			rows = d.Questions
		case "plans", "downloads", "guide":
			source := map[string]string{"plans": "plans", "downloads": "clients", "guide": "articles"}[id]
			if raw, ok := m[source].(json.RawMessage); ok {
				var items []struct {
					Name, EN, Body string
					BodyEn         string `json:"body_en"`
				}
				check(json.Unmarshal(raw, &items))
				for _, x := range items {
					rows = append(rows, story{copyPair{x.Name, x.EN}, copyPair{x.Body, x.BodyEn}})
				}
			}
		}
		for _, x := range rows {
			b.WriteString("<h2>" + esc(x.Title.get(en)) + "</h2><p>" + esc(x.Text.get(en)) + "</p>")
		}
	}
	if key == "terms" {
		b.WriteString("<p>" + esc(d.Copy["terms"].get(en)) + "</p><p>" + esc(d.Copy["privacy"].get(en)) + "</p>")
	}
	return b.String()
}
func hidden(d design, id string) bool {
	for _, item := range d.Hidden {
		if item == id {
			return true
		}
	}
	return false
}
