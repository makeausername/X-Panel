package main

import (
	"errors"
	"net"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"
)

// An authenticated session always stays on its own UI host. The optional
// API hostname also accepts scoped agent requests in integration mode.
type gateway struct {
	site, portal, admin, public string
}

func (g gateway) validate() error {
	for _, name := range []string{g.site, g.portal, g.admin, g.public} {
		if name == "" {
			continue
		}
		if _, err := rehearsalAddress("https://" + name + ":8443"); err != nil {
			return invalidConfig
		}
	}
	if g.site == "" || g.portal == "" || g.admin == "" ||
		(g.public != "" && slices.Contains([]string{g.site, g.portal, g.admin}, g.public)) {
		return invalidConfig
	}
	return nil
}

func (g gateway) route(c *gin.Context, integration bool) bool {
	r := c.Request
	host, p := r.Host, r.URL.Path
	if r.Header.Get("X-Forwarded-Proto") != "https" || host == "" || !slices.Contains([]string{g.site, g.admin, g.portal, g.public}, host) {
		c.AbortWithStatus(http.StatusForbidden)
		return false
	}
	// Pages may redirect. Never redirect state, credentials or POST requests.
	ok := false
	dest := ""
	switch {
	case p == "/health":
		ok = true
	case p == "/api/public/site":
		ok = host == g.site || host == g.public
	case integration && strings.HasPrefix(p, "/sync/v1/"):
		ok = host == g.public && r.Method == http.MethodPost
	case host == g.public:
	case strings.HasPrefix(p, "/api/admin/"):
		ok = host == g.admin
	case strings.HasPrefix(p, "/api/user/"):
		ok = host == g.portal
	case strings.HasPrefix(p, "/api/"):
	case strings.HasPrefix(p, "/assets/") || strings.HasPrefix(p, "/_astro/") || p == "/site-icon" || p == "/site-share":
		ok = true
	case p == "/admin":
		dest = g.admin
	case p == "/dashboard" || p == "/login" || p == "/register":
		dest = g.portal
	case p == "/" && host != g.site:
		target := "/dashboard"
		if host == g.portal {
			if ref, err := strconv.ParseInt(r.URL.Query().Get("ref"), 10, 64); err == nil && ref > 0 {
				target = "/register?ref=" + strconv.FormatInt(ref, 10)
			}
		}
		if host == g.admin {
			target = "/admin"
		}
		if r.Method == http.MethodGet {
			c.Redirect(http.StatusFound, target)
			c.Abort()
			return false
		}
	case slices.Contains(paths, p) || p == "/robots.txt" || p == "/sitemap.xml":
		dest = g.site
	default:
		ok = true // unmatched paths and disabled sync return router 404
	}
	if dest != "" {
		ok = host == dest
		if !ok && r.Method == http.MethodGet {
			// Only constant, registered paths and fixed configuration can form the destination.
			target := "https://" + dest + p
			if r.URL.RawQuery != "" {
				target += "?" + r.URL.RawQuery
			}
			c.Redirect(http.StatusFound, target)
			c.Abort()
			return false
		}
	}
	if !ok {
		c.AbortWithStatus(http.StatusForbidden)
	}
	return ok
}

// Only the gateway and the panel mount this directory. There is no TCP
// listener or externally routable app port in staging.
func privateListener(path string) (net.Listener, error) {
	info, err := os.Lstat(path)
	if err == nil {
		if info.Mode()&os.ModeSocket == 0 {
			return nil, invalidConfig
		}
		conn, dialErr := net.DialTimeout("unix", path, time.Second)
		if dialErr == nil {
			conn.Close()
			return nil, invalidConfig
		}
		if !errors.Is(dialErr, syscall.ECONNREFUSED) {
			return nil, invalidConfig
		}
		if err = os.Remove(path); err != nil {
			return nil, err
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	listener, err := net.Listen("unix", path)
	if err != nil {
		return nil, err
	}
	if err = os.Chmod(path, 0600); err != nil {
		listener.Close()
		return nil, err
	}
	return listener, nil
}
