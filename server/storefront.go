package main

import (
	"bytes"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"html"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"maps"
	"net/mail"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
)

//go:embed migrations/006_storefront.sql
var storefrontSchema string

//go:embed storefront.json
var defaults []byte

type copyPair struct {
	ZH string `json:"zh"`
	EN string `json:"en"`
}
type story struct {
	Title copyPair `json:"title"`
	Text  copyPair `json:"text"`
}
type design struct {
	Target    string              `json:"target"`
	Schema    int                 `json:"schema"`
	Enabled   bool                `json:"enabled"`
	Theme     string              `json:"theme"`
	Name      string              `json:"name"`
	Color     string              `json:"color"`
	Logo      string              `json:"logo"`
	Cover     string              `json:"cover"`
	Share     string              `json:"share"`
	Domain    string              `json:"domain"`
	Portal    string              `json:"portal"`
	Email     string              `json:"email"`
	Telegram  string              `json:"telegram"`
	Chat      string              `json:"chat"`
	Map       bool                `json:"map"`
	Featured  int64               `json:"featured"`
	Order     []int64             `json:"order"`
	Layout    []string            `json:"layout"`
	Hidden    []string            `json:"hidden"`
	Copy      map[string]copyPair `json:"copy"`
	Features  []story             `json:"features"`
	Questions []story             `json:"questions"`
	Custom    []story             `json:"custom"`
}

func (v copyPair) get(en bool) string {
	if en && v.EN != "" || v.ZH == "" {
		return v.EN
	}
	return v.ZH
}

var domainName = regexp.MustCompile(`^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$`)
var tgName = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9_]{4,31}$`)
var sections = []string{"hero", "notice", "benefits", "coverage", "plans", "guide", "downloads", "status", "faq"}

func raster(s string) ([]byte, string, bool) {
	if s == "" {
		return nil, "", true
	}
	prefix, data, ok := strings.Cut(s, ",")
	if !ok || (prefix != "data:image/png;base64" && prefix != "data:image/jpeg;base64") {
		return nil, "", false
	}
	b, err := base64.StdEncoding.DecodeString(data)
	if err != nil || len(b) > 240*1024 {
		return nil, "", false
	}
	c, format, err := image.DecodeConfig(bytes.NewReader(b))
	if err != nil || prefix != "data:image/"+format+";base64" || c.Width <= 0 || c.Height <= 0 || c.Width > 2000 || c.Height > 2000 {
		return nil, "", false
	}
	_, _, err = image.Decode(bytes.NewReader(b))
	return b, "image/" + format, err == nil
}
func safeDesign(v *design) bool {
	if !slices.Contains([]string{"", "/pricing", "/docs", "/download", "/login", "/dashboard", "/register"}, v.Target) {
		return false
	}
	if v.Schema != 1 || !slices.Contains([]string{"aurora", "minimal", "enterprise"}, v.Theme) || len(v.Name) > 120 || v.Color != "" && !color.MatchString(v.Color) || v.Featured < 0 || len(v.Order) > 200 || len(v.Features) > 9 || len(v.Custom) > 8 || len(v.Questions) > 25 {
		return false
	}
	if v.Layout == nil || v.Hidden == nil || v.Order == nil || v.Features == nil || v.Questions == nil || v.Custom == nil {
		return false
	}
	for _, s := range []string{v.Domain, v.Portal} {
		if s != "" && (!domainName.MatchString(s) || len(s) > 253) {
			return false
		}
	}
	if v.Email != "" {
		a, e := mail.ParseAddress(v.Email)
		if e != nil || a.Address != v.Email || strings.ContainsAny(v.Email, "?&#%") {
			return false
		}
	}
	if v.Telegram != "" && !tgName.MatchString(v.Telegram) {
		return false
	}
	if v.Chat != "" {
		u, e := url.Parse(v.Chat)
		if e != nil || u.Scheme != "https" || u.User != nil || !domainName.MatchString(u.Host) || u.RawQuery != "" || u.Fragment != "" || len(v.Chat) > 500 {
			return false
		}
	}
	for _, s := range []string{v.Logo, v.Share, v.Cover} {
		if _, _, ok := raster(s); !ok {
			return false
		}
	}
	keys := append(slices.Clone(sections), "headline", "intro", "cta", "title", "description", "footer", "terms", "privacy", "recommend")
	if len(v.Copy) != len(keys)-1 {
		return false
	}
	for _, key := range keys {
		if key == "hero" {
			continue
		}
		if _, ok := v.Copy[key]; !ok {
			return false
		}
	}
	if strings.TrimSpace(v.Copy["headline"].get(false)) == "" || strings.TrimSpace(v.Copy["cta"].get(false)) == "" {
		return false
	}
	all := slices.Clone(sections)
	for i := range v.Custom {
		all = append(all, "extra"+strconv.Itoa(i))
	}
	if len(v.Layout) != len(all) || len(v.Hidden) > len(all) {
		return false
	}
	for _, a := range [][]string{v.Layout, v.Hidden} {
		for i, k := range a {
			if !slices.Contains(all, k) || slices.Contains(a[:i], k) {
				return false
			}
		}
	}
	for i, id := range v.Order {
		if id < 1 || slices.Contains(v.Order[:i], id) {
			return false
		}
	}
	pairs := []copyPair{}
	for _, x := range v.Copy {
		pairs = append(pairs, x)
	}
	for _, a := range [][]story{v.Custom, v.Features, v.Questions} {
		for _, x := range a {
			pairs = append(pairs, x.Title, x.Text)
		}
	}
	for _, p := range append(pairs, copyPair{ZH: v.Name}) {
		for _, s := range []string{p.ZH, p.EN} {
			if len(s) > 6000 || strings.ContainsAny(s, "<>\x00") {
				return false
			}
		}
	}
	return true
}
func parseDesign(s string) (v design, ok bool) {
	if len(s) > 512*1024 {
		return
	}
	dec := json.NewDecoder(strings.NewReader(s))
	dec.DisallowUnknownFields()
	ok = dec.Decode(&v) == nil && dec.Decode(new(any)) == io.EOF && safeDesign(&v)
	return
}
func (r *request) readDesign(condition string, args ...any) (int64, design) {
	var id int64
	var payload []byte
	check(r.row("select id,design from (select id,design from storefront where "+condition+" union all select 0,'{}'::jsonb) x order by id desc limit 1", args...).Scan(&id, &payload))
	if id == 0 {
		payload = defaults
	}
	var d design
	check(json.Unmarshal(payload, &d))
	return id, d
}
func (r *request) editSite() M {
	allowed(r.can(""))
	f := r.in
	publish := r.action == "publishSite" || r.action == "restoreSite"
	if publish {
		r.reauth()
	}
	var d design
	if r.action != "restoreSite" {
		var ok bool
		d, ok = parseDesign(f.Design)
		require(ok, 400, "badDesign")
		if r.action == "validateSite" {
			return M{"design": d}
		}
	}
	r.count("select id from settings where id=1 for update")
	id := r.count("select coalesce(max(id),0) from storefront")
	require(id == f.Revision, 409, "siteConflict")
	if r.action == "restoreSite" {
		var got int64
		got, d = r.readDesign("published and id=$1", f.ID)
		require(got == f.ID && safeDesign(&d), 409, "siteConflict")
	}
	raw, err := json.Marshal(d)
	check(err)
	r.exec("insert into storefront(id,actor,design,published) values($1,$2,$3::jsonb,$4)", id+1, r.me.ID, string(raw), publish)
	r.in.ID = id + 1
	return M{"id": id + 1}
}

func (r *request) siteData(d design, studio bool) M {
	out := M{"integration": r.edge != "", "design": d, "base": r.list("select name,case when $1 then notice else '' end as notice,case when $1 then notice_en else '' end as notice_en,policy,policy_en,registration,payments,branding->>'icon' as icon from settings", studio || !slices.Contains(d.Hidden, "notice"))}
	if studio || !slices.Contains(d.Hidden, "plans") {
		out["plans"] = r.list(`select p.id,p.name,p.en,p.currency,p.price,p.months,p.reset_day,p.product,p.grid,p.quota,p.speed,p.devices,p.revision,p.category,p.category_en,p.trial,p.per_user,
 (p.stock>0 and p.stock<=(select count(*) from orders o where o.plan=p.id and o.status in ('pending','paid','processing'))) sold
 from plans p where p.active and p.segment='' and not p.addon order by p.rank,p.price,p.id limit 200`)
	}
	if studio || !slices.Contains(d.Hidden, "downloads") {
		out["clients"] = r.list("select id,name,en,platform,version,link,checksum,body,body_en from assets where kind='client' and active order by id desc limit 100")
	}
	if studio || !slices.Contains(d.Hidden, "guide") {
		out["articles"] = r.list("select id,name,en,body,body_en from articles where active order by id desc limit 100")
	}
	if studio || !slices.Contains(d.Hidden, "coverage") {
		out["regions"] = r.list("select distinct region from nodes n where region<>'' and enrolled and not revoked and not maintenance and (retired_at is null or retired_at>now()) and exists(select 1 from plans p where p.active and not p.addon and p.segment='' and xp_route(n,p.group_name,p.level)) order by region limit 80")
	}
	if studio || !slices.Contains(d.Hidden, "status") {
		out["health"] = r.list(`select case when count(*)=0 then 'unknown' when bool_or(not running or applied<>revision or (heartbeat<now()-interval '45 seconds') or (checked>now()-interval '45 seconds' and not reachable)) then 'degraded' when bool_and(coalesce(heartbeat>now()-interval '45 seconds' and checked>now()-interval '45 seconds' and reachable,false)) then 'normal' else 'unknown' end as state from nodes where enrolled and not maintenance and not revoked and (retired_at is null or retired_at>now())`)
	}
	return out
}
func (r *request) studio() M {
	allowed(r.area == "admin" && r.me.ID != 0 && r.can(""))
	id, d := r.readDesign("true")
	return M{"model": r.siteData(d, true), "revision": id, "defaults": json.RawMessage(defaults), "history": r.list("select id,created,actor,design->>'theme' as theme from storefront where published order by id desc limit 20")}
}

var routeSections = map[string]string{"/pricing": "plans", "/docs": "guide", "/download": "downloads", "/status": "status", "/terms": "terms"}
var paths = []string{"/", "/pricing", "/docs", "/download", "/status", "/terms"}

// The published shell is immutable for the lifetime of an image.
var siteShell = sync.OnceValues(func() ([]byte, error) { return os.ReadFile("dist/site/index.html") })

// A publication is append-only. Recheck its ID on every request and never
// share drafts, prices, availability or personalized responses.
type publishedDesign struct {
	sync.RWMutex
	id     int64
	value  design
	loaded bool
}

func (r *request) publishedDesign() design {
	id := r.count("select coalesce(max(id),0) from storefront where published")
	c := &r.site
	c.RLock()
	d, hit := c.value, c.loaded && c.id == id
	c.RUnlock()
	if !hit {
		id, d = r.readDesign("published")
		c.Lock()
		c.id, c.value, c.loaded = id, d, true
		c.Unlock()
	}
	// publicPage redacts hidden content in place.
	d.Copy = maps.Clone(d.Copy)
	d.Custom = slices.Clone(d.Custom)
	return d
}
func (r *request) publicPage() {
	c := r.c
	path := c.Request.URL.Path
	d := r.publishedDesign()
	if path == "/" {
		if ref := invitation(c.Query("ref")); ref != "" {
			c.Redirect(302, "/register?ref="+ref)
			return
		}
	}
	base := r.origin
	if d.Domain != "" && r.gateway == nil {
		base = "https://" + d.Domain
	}
	if path == "/robots.txt" {
		c.Data(200, "text/plain; charset=utf-8", []byte("User-agent: *\nDisallow: /admin\nDisallow: /dashboard\nDisallow: /api/\nSitemap: "+base+"/sitemap.xml\n"))
		return
	}
	if path == "/sitemap.xml" {
		s := `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`
		if d.Enabled {
			for _, p := range paths {
				if slices.Contains(d.Hidden, routeSections[p]) {
					continue
				}
				for _, l := range []string{"zh-CN", "en-US"} {
					s += "<url><loc>" + base + p + "?lang=" + l + "</loc></url>"
				}
			}
		}
		c.Data(200, "application/xml", []byte(s+"</urlset>"))
		return
	}
	if !d.Enabled {
		if slices.Contains(paths, path) {
			c.Redirect(302, "/dashboard")
		} else {
			c.Status(404)
		}
		return
	}
	if path == "/site-icon" || path == "/site-share" {
		pic := d.Logo
		if path == "/site-share" && d.Share != "" {
			pic = d.Share
		}
		if pic != "" {
			b, kind, ok := raster(pic)
			valid(ok)
			c.Data(200, kind, b)
			return
		}
		c.Data(200, "image/svg+xml", []byte(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#193995"/><path fill="white" d="M8 17h14l34 30H42zM8 47l14-14 7 6-8 8zm48-30L42 31l-7-6 8-8z"/></svg>`))
		return
	}
	for i := range d.Custom {
		if slices.Contains(d.Hidden, "extra"+strconv.Itoa(i)) {
			d.Custom[i] = story{}
		}
	}
	d.Share = ""
	if d.Logo != "" {
		d.Logo = "/site-icon"
	}
	if slices.Contains(d.Hidden, "faq") {
		d.Questions = []story{}
	}
	if slices.Contains(d.Hidden, "benefits") {
		d.Features = []story{}
	}
	if slices.Contains(d.Hidden, "hero") {
		d.Cover = ""
		d.Copy["headline"] = copyPair{}
		d.Copy["intro"] = copyPair{}
		d.Copy["cta"] = copyPair{}
	}
	if slices.Contains(d.Hidden, "plans") {
		d.Order = []int64{}
		d.Featured = 0
	}
	d.Portal = ""
	model := r.siteData(d, false)
	if path == "/api/public/site" {
		c.JSON(200, model)
		return
	}
	l := c.Query("lang")
	if l != "en-US" && l != "zh-CN" {
		l, _ = c.Cookie("xp_locale")
		if l != "en-US" && l != "zh-CN" {
			l = "zh-CN"
			if strings.HasPrefix(strings.ToLower(c.GetHeader("Accept-Language")), "en") {
				l = "en-US"
			}
		}
	}
	en := l == "en-US"
	var settings []struct {
		Name, Icon, Notice string
		NoticeEn           string `json:"notice_en"`
	}
	check(json.Unmarshal(model["base"].(json.RawMessage), &settings))
	brand := settings[0].Name
	if d.Name != "" {
		brand = d.Name
	}
	title := d.Copy["title"].get(en)
	if title == "" {
		title = brand
		if line := d.Copy["headline"].get(en); line != "" {
			title += " · " + line
		}
	}
	desc := d.Copy["description"].get(en)
	if desc == "" {
		desc = d.Copy["intro"].get(en)
	}
	key := routeSections[path]
	label := d.Copy[key].get(en)
	if key != "" {
		if slices.Contains(d.Hidden, key) {
			c.Header("X-Robots-Tag", "noindex")
		}
		if key == "terms" {
			label = copyPair{"条款与隐私", "Terms and privacy"}.get(en)
		}
		title = label + " · " + brand
	}
	raw, err := json.Marshal(model)
	check(err)
	shell, err := siteShell()
	check(err)
	esc := html.EscapeString
	theme := d.Theme
	if key != "" {
		theme += " inner"
	}
	mark := `<img src="/site-icon" alt="">`
	if settings[0].Icon != "" && d.Logo == "" {
		mark = "<span>" + esc(settings[0].Icon) + "</span>"
	}
	notice := copyPair{settings[0].Notice, settings[0].NoticeEn}.get(en)
	text := strings.NewReplacer(
		"XP_LANGUAGE", l, "XP_TITLE", esc(title), "XP_DESCRIPTION", esc(desc),
		"XP_CANONICAL", esc(base+path+"?lang="+l), "XP_ALTERNATE", esc(base+path), "XP_SOCIAL", esc(base+"/site-share"),
		"XP_MODEL", string(raw), "XP_THEME", esc(theme), "XP_MARK", mark, "XP_BRAND", esc(brand),
		"XP_OPENING", opening(d, key, label, notice, en), "XP_FALLBACK", fallback(model, d, key, en),
	).Replace(string(shell))
	c.Data(200, "text/html; charset=utf-8", []byte(text))
}
