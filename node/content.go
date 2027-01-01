package main

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"xpanel.local/shared/agent"
)

func queued(dir string) []string {
	paths, _ := filepath.Glob(filepath.Join(dir, "local-*.ack"))
	return paths
}
func flushTransfers(dir, key string) {
	for i, file := range queued(dir) {
		if i >= 32 {
			return
		}
		batch := strings.TrimSuffix(filepath.Base(file), ".ack")
		cfg, err := agent.Post("complete", key, agent.Report{Sample: agent.Sample{Batch: batch}})
		if err != nil || cfg.Ack != batch {
			return
		}
		if err = os.Remove(file); err != nil {
			log.Print("pending receipt cleanup failed")
			return
		}
	}
}

// Serve a bounded, locally generated test object. No target address or remote
// input is accepted. A disconnected client is never charged a partial object.
func serveContent(w http.ResponseWriter, r *http.Request, dir, key string, s *snapshot) {
	if origin := r.Header.Get("Origin"); origin != "" {
		allowedOrigin := os.Getenv("XP_ORIGIN")
		if os.Getenv("XP_LINK") == "https" {
			allowedOrigin = os.Getenv("XP_PORTAL_URL")
		}
		if origin != allowedOrigin {
			w.WriteHeader(403)
			return
		}
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Access-Control-Allow-Headers", "Authorization,X-Device,X-Transfer-Bytes")
		w.Header().Set("Access-Control-Allow-Methods", "POST, OPTIONS")
		if r.Method == "OPTIONS" {
			w.WriteHeader(204)
			return
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	device, err := strconv.ParseInt(r.Header.Get("X-Device"), 10, 64)
	if !ok || len(token) != 64 || r.Method != "POST" || err != nil || device <= 0 {
		w.WriteHeader(403)
		return
	}
	if s.Maintenance || time.Since(s.Seen) > 5*time.Minute || len(queued(dir)) >= 100 {
		w.WriteHeader(503)
		return
	}
	digest := sha256.Sum256([]byte(token))
	found := false
	for _, u := range s.Users {
		key := u.DeviceKeys[device]
		if key == "" && u.Credential != nil {
			key = *u.Credential
		}
		if u.Remaining > 0 && u.Ends.After(time.Now()) && subtle.ConstantTimeCompare([]byte(hex.EncodeToString(digest[:])), []byte(key)) == 1 {
			found = true
			break
		}
	}
	if !found {
		w.WriteHeader(403)
		return
	}
	size := int64(1 << 20)
	if v := r.Header.Get("X-Transfer-Bytes"); v != "" {
		size, err = strconv.ParseInt(v, 10, 64)
		if err != nil || size < 1 || size > 1<<20 {
			w.WriteHeader(400)
			return
		}
	}
	upload := r.ContentLength == size
	if !upload && r.ContentLength != 0 {
		w.WriteHeader(400)
		return
	}
	direction := "download"
	if upload {
		direction = "upload"
	}
	report := agent.Report{Device: device, Token: token, Direction: direction}
	if size != 1<<20 {
		report.Bytes = size
	}
	cfg, err := agent.Post("claim", key, report)
	if err != nil || cfg.Speed < 1 || (size != 1<<20 && cfg.Bytes != size) || !strings.HasPrefix(cfg.Batch, "local-") || len(cfg.Batch) != 38 {
		w.WriteHeader(409)
		return
	}
	if _, err = hex.DecodeString(cfg.Batch[6:]); err != nil {
		w.WriteHeader(503)
		return
	}
	// Pre-allocate the receipt before writing the body. Atomic rename makes
	// completed receipts visible to the independently retrying reporter.
	temp := filepath.Join(dir, cfg.Batch+".partial")
	if err = os.WriteFile(temp, []byte(cfg.Batch), 0600); err != nil {
		w.WriteHeader(503)
		return
	}
	defer os.Remove(temp)
	w.Header().Set("Content-Type", "application/octet-stream")
	if !upload {
		w.Header().Set("Content-Length", strconv.FormatInt(size, 10))
	}
	buf := make([]byte, 32768)
	start := time.Now()
	for sent := int64(0); sent < size; {
		buf = buf[:min(int64(len(buf)), size-sent)]
		sent += int64(len(buf))
		due := start.Add(time.Duration(sent * 8000 / cfg.Speed))
		if d := time.Until(due); d > 0 {
			select {
			case <-r.Context().Done():
				return
			case <-time.After(d):
			}
		}
		if upload {
			if _, err := io.ReadFull(r.Body, buf); err != nil {
				w.WriteHeader(400)
				return
			}
		} else if n, err := w.Write(buf); err != nil || n != len(buf) {
			return
		}
	}
	if err = os.Rename(temp, filepath.Join(dir, cfg.Batch+".ack")); err != nil {
		log.Print("receipt promotion failed")
		if upload {
			w.WriteHeader(503)
		}
		return
	}
	if upload {
		w.WriteHeader(204)
	}
}
