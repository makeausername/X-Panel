package main

import (
	"context"
	"crypto/tls"
	"database/sql"
	"errors"
	"fmt"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"
)

type environment struct {
	edge                                  string
	gateway                               *gateway
	origin, addr, dsn, setup, node, probe string
	tlsConfig                             *tls.Config
}

var (
	invalidConfig = errors.New("invalid isolated environment / 隔离配置无效")
	dnsLabel      = regexp.MustCompile("^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$")
	secretText    = regexp.MustCompile("^[0-9a-f]{64}$")
)

func portNumber(port string) bool {
	n, err := strconv.Atoi(port)
	return err == nil && n >= 1024 && n <= 65535 && strconv.Itoa(n) == port
}

func rehearsalAddress(origin string) (string, error) {
	u, err := url.Parse(origin)
	if err != nil || u.Scheme != "https" || origin != "https://"+u.Host || !portNumber(u.Port()) {
		return "", invalidConfig
	}
	host := u.Hostname()
	if len(host) > 253 || net.ParseIP(host) != nil || !strings.Contains(host, ".") || u.Host != host+":"+u.Port() {
		return "", invalidConfig
	}
	for _, label := range strings.Split(host, ".") {
		if !dnsLabel.MatchString(label) {
			return "", invalidConfig
		}
	}
	return "127.0.0.1:" + u.Port(), nil
}

func readPrivate(path string) ([]byte, error) {
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() > 65536 || (runtime.GOOS != "windows" && info.Mode().Perm()&0077 != 0) {
		return nil, invalidConfig
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, invalidConfig
	}
	return b, nil
}

func config(command string) (environment, error) {
	get := os.Getenv
	e := environment{origin: get("XP_ORIGIN")}
	if get("XP_MODE") == "" && get("XP_LOCAL") == "1" && command == "serve" && get("XP_STAGE_DIR") == "" && get("XP_STAGE_PG_PORT") == "" {
		e.addr = strings.TrimPrefix(e.origin, "http://")
		host, port, err := net.SplitHostPort(e.addr)
		if err != nil || host != "127.0.0.1" || e.origin != "http://127.0.0.1:"+port || !portNumber(port) {
			return e, invalidConfig
		}
		switch get("XP_CONTAINER") {
		case "":
		case "1":
			if port != "4290" {
				return e, invalidConfig
			}
			e.addr = ":4290"
		default:
			return e, invalidConfig
		}
		e.dsn, e.node, e.probe, e.setup = get("XP_DB"), get("XP_NODE"), get("XP_PROBE"), get("XP_SETUP")
		if e.dsn == "" || len(e.node) < 32 || len(e.probe) < 32 || len(e.setup) < 32 || e.node == e.probe || e.setup == e.node || e.setup == e.probe {
			return e, invalidConfig
		}
		return e, nil
	}
	stage := get("XP_MODE") == "staging"
	e.edge = get("XP_EDGE_HOST")
	if e.edge != "" && !stage {
		return e, invalidConfig
	}
	if !stage && get("XP_MODE") != "rehearsal" {
		return e, invalidConfig
	}
	for _, key := range []string{"XP_LOCAL", "XP_CONTAINER", "XP_DB", "XP_SETUP", "XP_NODE", "XP_PROBE", "XP_INBOX", "XP_JOBS", "XP_VERIFY", "XP_INSTANCE", "PGSERVICE", "PGSERVICEFILE", "PGHOSTADDR", "PGOPTIONS"} {
		if get(key) != "" {
			return e, invalidConfig
		}
	}
	dir, port := get("XP_STAGE_DIR"), get("XP_STAGE_PG_PORT")
	dbhost, database := "127.0.0.1", "xpanel_rehearsal"
	if stage {
		g := &gateway{site: get("XP_SITE"), portal: get("XP_PORTAL"), admin: get("XP_ADMIN"), public: get("XP_PUBLIC_API")}
		if g.validate() != nil || dir != "/run/keys" || port != "" || e.origin != "" {
			return e, invalidConfig
		}
		if e.edge != "" {
			seen := map[string]bool{g.public: true, g.admin: true, g.portal: true, g.site: true}
			hosts := strings.Split(e.edge, ",")
			if len(hosts) > 16 || g.public == "" {
				return e, invalidConfig
			}
			for _, name := range hosts {
				if _, err := rehearsalAddress("https://" + name + ":8443"); err != nil || seen[name] {
					return e, invalidConfig
				}
				seen[name] = true
			}

			if command != "migrate" {
				raw, err := readPrivate("/run/probe-key")
				e.probe = strings.TrimSpace(string(raw))
				if err != nil || !secretText.MatchString(e.probe) {
					return e, invalidConfig
				}
			}
		}
		e.gateway = g
		e.addr = "/run/panel/http.sock"
		e.origin = "https://" + g.site
		dbhost, port, database = "db", "5432", "xpanel_stage"
	} else {
		addr, err := rehearsalAddress(e.origin)
		if err != nil || !filepath.IsAbs(dir) || !portNumber(port) || port == "55830" || addr == "127.0.0.1:"+port {
			return e, invalidConfig
		}
		e.addr = addr
	}
	role := "xp_runtime"
	switch command {
	case "migrate":
		role = "xp_migrate"
	case "serve", "preflight":
		setup, err := readPrivate(filepath.Join(dir, "setup.txt"))
		e.setup = strings.TrimSpace(string(setup))
		if err != nil || !secretText.MatchString(e.setup) {
			return e, invalidConfig
		}
		if stage {
			if e.probe == e.setup {
				return e, invalidConfig
			}
			break
		}
		cert, err := os.ReadFile(filepath.Join(dir, "tls.crt"))
		if err != nil {
			return e, invalidConfig
		}
		key, err := readPrivate(filepath.Join(dir, "tls.key"))
		if err != nil {
			return e, invalidConfig
		}
		host, _, _ := net.SplitHostPort(strings.TrimPrefix(e.origin, "https://"))
		pair, err := tls.X509KeyPair(cert, key)
		if err != nil || pair.Leaf == nil || time.Now().Before(pair.Leaf.NotBefore) || !time.Now().Before(pair.Leaf.NotAfter) || pair.Leaf.VerifyHostname(host) != nil {
			return e, invalidConfig
		}
		e.tlsConfig = &tls.Config{MinVersion: tls.VersionTLS12, Certificates: []tls.Certificate{pair}}
	default:
		return e, invalidConfig
	}
	data, err := readPrivate(filepath.Join(dir, role+".txt"))
	pass := strings.TrimSpace(string(data))
	if err != nil || !secretText.MatchString(pass) || pass == e.setup {
		return e, invalidConfig
	}
	// The DB is either loopback or on an internal-only Compose network.
	e.dsn = fmt.Sprintf("postgres://%s:%s@%s:%s/%s?sslmode=disable&timezone=UTC&connect_timeout=5", role, pass, dbhost, port, database)
	return e, nil
}

func prepareDatabase(ctx context.Context, db *sql.DB, mode, command string) error {
	budget := 30 * time.Second
	// Historical backfill runs once, under the migration role. Runtime role
	// checks and normal API requests keep their short deadlines.
	if command == "migrate" || mode != "rehearsal" && mode != "staging" {
		budget = 10 * time.Minute
	}
	ctx, cancel := context.WithTimeout(ctx, budget)
	defer cancel()
	migrations := schema + "\n" + usageSchema + "\n" + operationsSchema + "\n" + localSchema + "\n" + meteringSchema + "\n" + storefrontSchema + "\n" + deviceSchema + "\n" + commerceSchema + "\n" + byteSchema + "\n" + streamSchema + "\n" + downloadSchema + "\n" + groupSchema + "\n" + levelSchema + "\n" + businessSchema + "\n" + importSchema + "\n" + subscriptionSchema + "\n" + tradingSchema + "\n" + perfSchema
	if mode == "rehearsal" || mode == "staging" {
		var safe bool
		role := "xp_runtime"
		if command == "migrate" {
			role = "xp_migrate"
		}
		dbName := "xpanel_rehearsal"
		if mode == "staging" {
			dbName = "xpanel_stage"
		}
		err := db.QueryRowContext(ctx, `select current_database()::text=$2 and not (rolsuper or rolcreaterole or rolcreatedb or rolreplication or rolbypassrls) and current_user::text=$1 from pg_roles where rolname=current_user`, role, dbName).Scan(&safe)
		if err != nil || !safe {
			return invalidConfig
		}
		if command != "migrate" {
			for _, asset := range []string{"dist/index.html", "dist/admin/index.html", "dist/site/index.html"} {
				info, err := os.Stat(asset)
				if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
					return invalidConfig
				}
			}
			err = db.QueryRowContext(ctx, `select not has_schema_privilege('public','create')
    and not pg_has_role('xp_migrate','member')
    and not has_table_privilege('ledger','UPDATE')
    and has_table_privilege('settings','SELECT')
    and has_table_privilege('accounts','INSERT')
    and has_table_privilege('storefront','INSERT')`).Scan(&safe)
			if err != nil || !safe {
				return invalidConfig
			}
			return nil
		}
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, migrations); err != nil {
		return err
	}
	if mode == "rehearsal" || mode == "staging" {
		grants := `REVOKE CREATE ON SCHEMA public FROM PUBLIC;

 GRANT USAGE ON SCHEMA public TO xp_runtime;
 REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM xp_runtime;
 GRANT SELECT ON ALL TABLES IN SCHEMA public TO xp_runtime;
 GRANT INSERT ON accounts, sessions, events, audit, storefront TO xp_runtime;
 GRANT INSERT, UPDATE ON sync_versions TO xp_runtime;
 GRANT UPDATE(last_step,recovery) ON accounts TO xp_runtime;
 GRANT UPDATE(id) ON settings TO xp_runtime;
 GRANT DELETE ON sessions TO xp_runtime;
 GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO xp_runtime;`
		if mode == "staging" && os.Getenv("XP_EDGE_HOST") != "" {
			grants += integrationGrants
		} else {
			grants += " UPDATE settings SET registration=false,payments=false;"
		}
		_, err = tx.ExecContext(ctx, grants)
		if err != nil {
			return err
		}
	}
	return tx.Commit()
}

func rehearsalAction(area, action string) bool {
	if area != "admin" {
		return false
	}
	switch action {
	case "prepare", "setup", "login", "logout", "validateSite", "saveSite", "publishSite", "restoreSite":
		return true
	}
	return false
}
