package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgconn"
	_ "github.com/jackc/pgx/v5/stdlib"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"time"
	_ "time/tzdata"
	"xpanel.local/server/store"
	"xpanel.local/shared/agent"
)

//go:embed migrations/001_local.sql
var schema string

//go:embed migrations/002_usage.sql
var usageSchema string

//go:embed migrations/003_operations.sql
var operationsSchema string

//go:embed migrations/004_local.sql
var localSchema string

//go:embed migrations/007_device_keys.sql
var deviceSchema string

//go:embed migrations/008_operations.sql
var commerceSchema string

//go:embed migrations/009_bytes.sql
var byteSchema string

//go:embed migrations/010_streams.sql
var streamSchema string

//go:embed migrations/011_downloads.sql
var downloadSchema string

//go:embed migrations/012_groups.sql
var groupSchema string

//go:embed migrations/013_levels.sql
var levelSchema string

//go:embed migrations/014_business.sql
var businessSchema string

//go:embed migrations/015_import.sql
var importSchema string

//go:embed migrations/016_subscription.sql
var subscriptionSchema string

//go:embed migrations/017_operations.sql
var tradingSchema string

//go:embed migrations/018_performance.sql
var perfSchema string

//go:embed migrations/005_metering.sql
var meteringSchema string

type M = map[string]any
type app struct {
	site                        publishedDesign
	edge                        string
	gateway                     *gateway
	rehearsal                   bool
	db                          *sql.DB
	setup, probe, agent, origin string
	writes                      writeWindow
}
type request struct {
	*app
	ctx                 context.Context
	tx                  *sql.Tx
	q                   *store.Queries
	c                   *gin.Context
	me                  store.IdentityRow
	area, action, trace string
	in                  fields
	session             string
}
type fields struct {
	Compact    bool
	Stamp      string
	Receipts   []agent.Receipt
	Confirmed  *int64
	Unresolved []string
	Design     string
	Bytes      int64
	Direction  string
	FirstOnly  *bool
	RewardDays *int

	CpuMs, DiskFree                  int64
	Summary                          []string
	Known                            map[int64]string
	Level                            *int
	ResetDay                         *int
	DisplayName, DisplayEn           *string
	XraySet, BoxSet, Transport       string
	Connections, Hours               int
	NativeKey, NativeSID, AppliedSet string

	Port, Latency, Memory, Backlog int64
	Build                          string

	Days                                                                                                                                                     int
	Rank, Stock, PerUser, Rate, Cost, Capacity, Threshold, Reward, Bonus, Device                                                                             int64
	Segment, Category, CategoryEn, Region, Carrier, Platform, Version, Checksum, IDs, Icon, Headline, HeadlineEn, Channel, NewPassword, Reference, Signature string
	Trial, InviteOnly                                                                                                                                        bool

	Addon, Accepted                                                                                                                                                                                         bool
	Policy, PolicyEn, Attachment                                                                                                                                                                            string
	Grid, Product, Flow, Source, Gateway, Mailer                                                                                                                                                            string
	IPCap, ConnectionCap                                                                                                                                                                                    int
	BindHWID, SharedSpeed                                                                                                                                                                                   bool
	ID, Amount, Price, Months, Quota, Devices, Speed, Revision, UID, Remaining, Node, Mib                                                                                                                   int64
	Email, Password, Code, Secret, Role, Name, En, Lang, Currency, Group, Key, Ref, Coupon, Text, Note, Zone, Color, Contact, Link, Guide, GuideEn, Notice, NoticeEn, Kind, Token, Batch, Happened, Purpose string
	Enabled, Internal, Marketing, Running, Reachable                                                                                                                                                        bool
}
type failure struct {
	code   int
	reason string
}

func require(ok bool, code int, reason string) {
	if !ok {
		panic(failure{code, reason})
	}
}
func valid(ok bool)   { require(ok, 400, "invalid") }
func allowed(ok bool) { require(ok, 403, "forbidden") }

// A failed statement aborts the entire request transaction. No response is
// written until commit succeeds. SQL errors are never sent to the client.
func check(err error) {
	if err != nil {
		panic(err)
	}
}
func (r *request) exec(query string, args ...any) int64 {
	result, err := r.tx.ExecContext(r.ctx, query, args...)
	check(err)
	n, err := result.RowsAffected()
	check(err)
	return n
}
func (r *request) row(query string, args ...any) *sql.Row {
	return r.tx.QueryRowContext(r.ctx, query, args...)
}
func (r *request) count(query string, args ...any) int64 {
	var n int64
	check(r.row(query, args...).Scan(&n))
	return n
}
func (r *request) list(query string, args ...any) json.RawMessage {
	var b []byte
	check(r.row("SELECT coalesce(json_agg(t),'[]') FROM ("+query+") t", args...).Scan(&b))
	return b
}
func (r *request) event(uid int64, kind, message string) {
	if kind != "login" {
		r.enqueue(uid, kind, message)
	}
	check(r.q.AccountNotice(r.ctx, store.AccountNoticeParams{Uid: uid, Kind: kind, Message: message}))
}
func random(n int) string {
	b := make([]byte, n)
	_, err := rand.Read(b)
	check(err)
	return hex.EncodeToString(b)
}
func hash(s string) string { v := sha256.Sum256([]byte(s)); return hex.EncodeToString(v[:]) }
func (r *request) can(roles string) bool {
	return r.me.Role == "owner" || strings.Contains(" "+roles+" ", " "+r.me.Role+" ")
}
func (r *request) identify() {
	raw, _ := r.c.Cookie("xp_" + r.area)
	if raw == "" {
		return
	}
	u, err := r.q.Identity(r.ctx, store.IdentityParams{Digest: hash(raw), Area: r.area})
	if errors.Is(err, sql.ErrNoRows) {
		return
	}
	check(err)
	if (u.Role == "user") != (r.area == "user") || u.Suspended && r.area == "admin" {
		return
	}
	r.me = u
}
func (a *app) handle(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 12*time.Second)
	defer cancel()
	r := &request{app: a, ctx: ctx, c: c, area: c.Param("area"), action: c.Param("action"), trace: random(8)}
	defer func() {
		if v := recover(); v != nil {
			status, msg := 500, "internal"
			switch f := v.(type) {
			case failure:
				status, msg = f.code, f.reason
			case error:
				var pg *pgconn.PgError
				if errors.Is(f, sql.ErrNoRows) {
					status, msg = 404, "missing"
				} else if errors.As(f, &pg) {
					log.Print(r.trace, " db ", pg.Code, " ", pg.ConstraintName)
					switch pg.Code {
					case "23505", "40001", "40P01":
						status, msg = 409, "conflict"
					case "23514", "22003", "23503":
						status, msg = 400, "invalid"
					}
				} else {
					log.Printf("%s failed %T", r.trace, f)
				}
			default:
				log.Printf("%s panic %T", r.trace, v)
			}
			if r.area != "" && c.Request.Method == "POST" && r.me.ID != 0 {
				_, err := a.db.ExecContext(ctx, "insert into audit(actor,action,target,trace,result) values($1,$2,$3,$4,$5)", r.me.ID, r.action, fmt.Sprint(r.in.ID), r.trace, msg)
				if err != nil {
					log.Printf("audit %T", err)
				}
			}
			c.JSON(status, M{"error": msg, "trace": r.trace})
		}
	}()
	write := c.Request.Method == "POST"
	if write {
		limit := int64(65536)
		if r.area == "" && c.Param("kind") == "node" {
			limit = 512 << 10
		}
		if r.area == "admin" && (r.action == "validateSite" || r.action == "saveSite" || r.action == "publishSite") {
			limit = 768 << 10
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, limit)
		if r.area != "" {
			if a.edge != "" {
				allowed(integrationAction(r.area, r.action))
			} else {
				allowed(!a.rehearsal || rehearsalAction(r.area, r.action) || (a.gateway != nil && r.area == "user" && (r.action == "login" || r.action == "logout")))
			}
			origin := a.origin
			if a.gateway != nil {
				origin = "https://" + c.Request.Host
			}
			allowed(c.GetHeader("X-Panel") == "local" && (c.GetHeader("Origin") == origin || !a.rehearsal && c.GetHeader("Origin") == "") && c.GetHeader("Sec-Fetch-Site") != "cross-site")
		}
		valid(c.ShouldBindJSON(&r.in) == nil)
	}
	if !write && c.Param("token") != "" {
		r.recordRefresh()
	}
	tx, err := a.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: !write && c.Param("token") == ""})
	check(err)
	defer tx.Rollback()
	r.tx = tx
	r.q = store.New(tx)
	var data M
	if r.area == "" {
		if !write && c.Param("token") != "" {
			r.remoteSubscription()
			check(tx.Commit())
			return
		}
		if !write && c.Param("ticket") != "" {
			r.importFile(c.Param("ticket"))
			check(tx.Commit())
			return
		}
		if !write && c.Request.URL.Path == "/api/user/subscription" {
			data = r.subscription()
			if data == nil {
				check(tx.Commit())
				return
			}
		} else if !write {
			r.publicPage()
			return
		}
		if write {
			data = r.syncAgent(c.Param("kind"))
		}
	} else {
		valid(r.area == "admin" || r.area == "user")
		r.identify()
		if write {
			bucket := fmt.Sprintf("%s/%d", r.area, r.me.ID)
			if !a.writes.allow(bucket, 120) {
				c.Header("Retry-After", "60")
				panic(failure{429, "rate"})
			}
			data = r.command()
			check(r.q.WriteAudit(ctx, store.WriteAuditParams{Actor: sql.NullInt64{Int64: r.me.ID, Valid: r.me.ID != 0}, Action: r.action, Target: fmt.Sprint(r.in.ID), Trace: r.trace}))
		} else {
			if c.Query("qr") != "" {
				r.shareQR(c.Query("qr"))
				return
			}
			if c.Query("studio") == "1" {
				data = r.studio()
			} else {
				data = r.snapshot()
			}
		}
	}
	check(tx.Commit())
	if r.session != "" {
		age := 86400
		if r.session == "-" {
			age = -1
		}
		http.SetCookie(c.Writer, &http.Cookie{Name: "xp_" + r.area, Value: r.session, Path: "/api/" + r.area, MaxAge: age, HttpOnly: true, Secure: a.rehearsal, SameSite: http.SameSiteStrictMode})
	}
	if data == nil {
		data = M{"ok": true}
	}
	c.JSON(200, data)
}
func (a *app) router() http.Handler {
	gin.SetMode(gin.ReleaseMode)
	g := gin.New()
	g.RedirectTrailingSlash = false
	check(g.SetTrustedProxies(nil))
	var overload writeWindow
	g.Use(func(c *gin.Context) {
		scheme, connect := "http://", "'self' http://127.0.0.1:*"
		if a.rehearsal {
			scheme, connect = "https://", "'self'"
			if a.gateway == nil && c.Request.TLS == nil {
				c.AbortWithStatus(403)
				return
			}
		}
		c.Header("Cache-Control", "no-store")
		c.Header("Referrer-Policy", "no-referrer")
		if a.gateway != nil {
			if a.edge != "" && c.Request.Host == a.gateway.portal {
				connect += " https://" + strings.ReplaceAll(a.edge, ",", " https://")
			}
			if !a.gateway.route(c, a.edge != "") {
				return
			}
		} else if scheme+c.Request.Host != a.origin {
			c.AbortWithStatus(403)
			return
		}
		c.Header("X-Content-Type-Options", "nosniff")
		c.Header("Content-Security-Policy", "default-src 'self'; connect-src "+connect+"; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
		if c.Request.Method == "POST" && strings.HasPrefix(c.Request.URL.Path, "/api/") {
			if !overload.allow("all", 1200) {
				c.Header("Retry-After", "60")
				c.AbortWithStatusJSON(429, M{"error": "rate"})
				return
			}
		}
		c.Next()
	})
	g.GET("/health", func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), time.Second)
		defer cancel()
		if a.db.PingContext(ctx) != nil {
			c.Status(503)
			return
		}
		version := "local-0.3"
		if a.rehearsal {
			version = "rehearsal-0.3"
			if a.gateway != nil {
				version = "staging-0.3"
				if a.edge != "" {
					version = "integration-0.4"
				}
			}
		}
		c.JSON(200, M{"version": version, "database": "ok"})
	})
	g.GET("/api/:area/state", a.handle)
	g.POST("/api/:area/action/:action", a.handle)
	if !a.rehearsal || a.edge != "" {
		g.POST("/sync/v1/:kind", a.handle)
		g.GET("/api/user/subscription", a.handle)
		g.GET("/api/user/import/:ticket", a.handle)
		g.GET("/sub/:token", a.handle)
		g.GET("/sub/:token/:format", a.handle)
	}
	g.Static("/assets", "./dist/assets")
	for _, p := range append([]string{"/api/public/site", "/site-icon", "/site-share", "/sitemap.xml", "/robots.txt"}, paths...) {
		g.GET(p, a.handle)
	}
	g.Static("/_astro", "./dist/site/_astro")
	for _, p := range []string{"/login", "/register", "/dashboard"} {
		g.GET(p, func(c *gin.Context) { c.File("./dist/index.html") })
	}
	g.GET("/admin", func(c *gin.Context) { c.File("./dist/admin/index.html") })
	return g
}
func (a *app) upkeep(ctx context.Context) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			c, cancel := context.WithTimeout(ctx, 10*time.Second)
			for _, stmt := range []string{

				`insert into observations select id,date_trunc('minute',now()),heartbeat>now()-interval '45 seconds',case when checked>now()-interval '45 seconds' then reachable end from nodes where enrolled and not revoked on conflict do nothing`,
				`delete from observations where slot<now()-interval '30 days'`,
				`WITH opened AS (INSERT INTO alerts(node) SELECT id FROM nodes WHERE enrolled AND NOT revoked AND NOT maintenance AND expires<now()-interval '1 minute' AND (heartbeat IS NULL OR heartbeat<now()-interval '45 seconds' OR NOT running OR checked is null OR checked<now()-interval '45 seconds' OR NOT reachable OR backlog>=80) ON CONFLICT DO NOTHING RETURNING node)
  INSERT INTO outbox(uid,kind,channel,lang,message) SELECT a.id,'nodeAlert',s.channels,a.lang,opened.node::text FROM opened CROSS JOIN accounts a CROSS JOIN settings s WHERE a.role in ('tech','owner') and not a.suspended`,
				`WITH closed AS (UPDATE alerts a SET resolved=now() FROM nodes n WHERE a.node=n.id AND resolved IS NULL AND (n.revoked OR (n.running AND n.backlog<80 AND n.heartbeat>now()-interval '45 seconds' AND n.reachable AND n.checked>now()-interval '45 seconds')) RETURNING a.node)
  INSERT INTO outbox(uid,kind,channel,lang,message) SELECT a.id,'alertClosed',s.channels,a.lang,closed.node::text FROM closed CROSS JOIN accounts a CROSS JOIN settings s WHERE a.role in ('tech','owner') and not a.suspended`,
				"delete from sessions where expires<=now()", "delete from mailbox where expires<=now()",
				`WITH expired_slots AS (DELETE FROM stream_slots WHERE until_at<=now()), old AS (UPDATE orders SET status='closed' WHERE status='pending' AND created<now()-case when kind='upgrade' then interval '15 minutes' else interval '30 minutes' end RETURNING coupon,uid,id,part_paid,currency), released AS (INSERT INTO ledger(uid,oid,kind,amount,currency,note) SELECT uid,id,'return',part_paid,currency,'expired' FROM old WHERE part_paid>0)
  UPDATE coupons SET remaining=remaining+x.n FROM (SELECT coupon,count(*) n FROM old GROUP BY coupon) x WHERE code=x.coupon`,
				`WITH soon AS (INSERT INTO reminders SELECT uid,oid FROM periods WHERE NOT revoked AND ends BETWEEN now() AND now()+interval '3 days' AND NOT EXISTS(SELECT 1 FROM periods p WHERE p.uid=periods.uid AND NOT p.revoked AND p.ends>periods.ends) ON CONFLICT DO NOTHING RETURNING uid,oid), added AS (INSERT INTO events(uid,kind,message) SELECT uid,'expiring',oid::text FROM soon RETURNING uid,message)
  INSERT INTO outbox(uid,kind,channel,lang,message) SELECT a.id,'expiring',s.channels,a.lang,x.message FROM added x JOIN accounts a ON a.id=x.uid CROSS JOIN settings s`,
			} {
				if _, err := a.db.ExecContext(c, stmt); err != nil {
					log.Printf("maintenance %T", err)
				}
			}
			cancel()
		}
	}
}
func main() {
	command := "serve"
	if len(os.Args) > 1 {
		if len(os.Args) != 2 || (os.Args[1] != "--preflight" && os.Args[1] != "--migrate") {
			log.Fatal(invalidConfig)
		}
		command = strings.TrimPrefix(os.Args[1], "--")
	}
	env, err := config(command)
	if err != nil {
		log.Fatal(invalidConfig)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	db, err := sql.Open("pgx", env.dsn)
	if err != nil {
		log.Fatal(invalidConfig)
	}
	defer db.Close()
	db.SetMaxOpenConns(10)
	if err = prepareDatabase(ctx, db, os.Getenv("XP_MODE"), command); err != nil {
		log.Fatal("database, migration or role check failed / 数据库、迁移或角色检查失败")
	}
	if command != "serve" {
		log.Print("OK / 通过 ", command)
		return
	}
	a := app{edge: env.edge, db: db, origin: env.origin, setup: env.setup, agent: env.node, probe: env.probe, gateway: env.gateway, rehearsal: env.tlsConfig != nil || env.gateway != nil}
	if !a.rehearsal {
		_, err = db.ExecContext(ctx, "INSERT INTO nodes(name,group_name,digest,enrolled,expires) VALUES('Local 01','default',$1,true,now()) ON CONFLICT(name) DO NOTHING", hash(a.agent))
		check(err)
	}
	if !a.rehearsal || a.edge != "" {
		go a.upkeep(ctx)
		go a.jobs(ctx)
	}
	srv := http.Server{Addr: env.addr, TLSConfig: env.tlsConfig, Handler: a.router(), ReadHeaderTimeout: 4 * time.Second, ReadTimeout: 12 * time.Second, WriteTimeout: 18 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 16384}
	done := make(chan struct{})
	go func() {
		defer close(done)
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdown)
	}()
	log.Print("X-Panel ", env.origin)
	if a.gateway != nil {
		listener, listenErr := privateListener(env.addr)
		if listenErr != nil {
			log.Fatal("private socket unavailable / 内部套接字不可用")
		}
		err = srv.Serve(listener)
	} else if a.rehearsal {
		err = srv.ListenAndServeTLS("", "")
	} else {
		err = srv.ListenAndServe()
	}
	if err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal("listener failed / 监听失败")
	}
	stop()
	<-done
}

// Account buckets use the authenticated identity, never a caller-provided ID.
type writeWindow struct {
	mu     sync.Mutex
	end    time.Time
	counts map[string]int
}

func (w *writeWindow) allow(key string, limit int) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	now := time.Now()
	if !now.Before(w.end) {
		w.end = now.Add(time.Minute)
		w.counts = make(map[string]int)
	}
	if w.counts[key] >= limit {
		return false
	}
	w.counts[key]++
	return true
}
