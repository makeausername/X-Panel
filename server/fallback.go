package main

import (
	"encoding/json"
	"html"
	"strings"
)

// Match the first visible section of Store without using the SEO title or
// exposing the no-script navigation while the interactive bundle downloads.
func opening(d design, key, label, notice string, en bool) string {
	esc := html.EscapeString
	copyText := func(id string) string { return esc(d.Copy[id].get(en)) }
	section := func(id, content string) string {
		return `<section class="part ` + esc(id) + `"><div class="inside">` + content + `</div></section>`
	}
	const pending = `<span class="pending" aria-hidden="true"></span>`
	if key != "" && hidden(d, key) {
		return ""
	}
	parts := d.Layout
	if key == "guide" {
		parts = []string{"notice", key}
	} else if key != "" {
		parts = []string{key}
	}
	var first string
	for _, id := range parts {
		if hidden(d, id) {
			continue
		}
		switch id {
		case "notice":
			if notice != "" {
				first += section(id, "<aside><b>"+copyText(id)+"</b><p>"+esc(notice)+"</p></aside>")
			}
			continue
		case "hero":
			return first + section(id, `<div class="intro"><div class="art"></div><div class="introText"><h1>`+
				copyText("headline")+"</h1><p>"+copyText("intro")+`</p><div class="ctas">`+pending+"</div></div></div>")
		}
		if key != "" {
			return first + section(id, `<h1 class="subTitle">`+esc(label)+"</h1>"+pending)
		}
		// Reordered home pages may start with data-dependent or custom blocks.
		return first + section(id, pending)
	}
	return first
}

// Only parsed as navigation and readable content when scripting is disabled.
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
