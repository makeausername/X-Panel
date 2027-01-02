package main

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync/atomic"
	"time"
	"xpanel.local/shared/agent"
)

type snapshot struct {
	Poll        uint64
	Stamp       string `json:"-"`
	Revision    int64
	Maintenance bool
	Users       []agent.User
	Seen        time.Time
	Pending     agent.Sample
}

var current atomic.Pointer[snapshot]

func save(path string, s any) error {
	b, err := json.Marshal(s)
	if err != nil {
		return err
	}
	if err = os.WriteFile(path+".new", b, 0600); err != nil {
		return err
	}
	return os.Rename(path+".new", path)
}
func syncOnce(path, key string) error {
	s := current.Load()
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	port, _ := strconv.Atoi(os.Getenv("XP_PORT"))
	var known map[int64]string
	var summary []string
	stamp := s.Stamp
	if s.Poll%20 == 0 || s.Pending.Batch != "" {
		stamp = ""
	}
	if s.Poll%20 != 0 && stamp == "" {
		if len(s.Users) > 1000 {
			summary = agent.Summary(s.Users)
		} else {
			known = agent.Inventory(s.Users)
		}
	}
	cpu, free := resources(filepath.Dir(path))
	build := "0.9.0"
	public, short, applied := runtimeStatus()
	var xr, box string
	if side != nil {
		xr, box = side.running(), side.compat.running()
	}
	if os.Getenv("XP_LINK") == "https" {
		port = 443
	}
	pending := inflight(filepath.Dir(path))
	cfg, err := agent.Post("node", key, agent.Report{Stamp: stamp, Unresolved: pending, Name: os.Getenv("XP_EDGE_HOST"), NativeKey: public, NativeSID: short, AppliedSet: applied, XraySet: xr, BoxSet: box, Connections: len(slots), Known: known, Summary: summary, CpuMs: cpu, DiskFree: free, Build: build, Memory: int64(mem.Alloc), Port: int64(port), Backlog: int64(len(queued(filepath.Dir(path))) + streamBacklog(filepath.Dir(path))), Sample: s.Pending, Revision: s.Revision, Running: true})
	if err != nil {
		return err
	}
	if cfg.Revision < s.Revision || cfg.Revision == 0 || cfg.Ack != s.Pending.Batch {
		return errors.New("version/ack mismatch")
	}
	if cfg.Unchanged {
		if stamp == "" || stamp != cfg.Stamp || s.Revision != cfg.Revision || s.Maintenance != cfg.Maintenance || len(pending) > 0 {
			return errors.New("invalid sync acknowledgement")
		}
		next := *s
		next.Seen = time.Now()
		next.Poll++
		current.Store(&next)
		return nil
	}
	clearConfirmed(filepath.Dir(path), pending, cfg.Resolved)
	users, err := agent.Apply(s.Users, cfg)
	if err != nil {
		return err
	}
	next := &snapshot{Stamp: cfg.Stamp, Poll: s.Poll + 1, Revision: cfg.Revision, Maintenance: cfg.Maintenance, Users: users, Seen: time.Now()}
	if len(cfg.Samples) > 0 {
		next.Pending = cfg.Samples[0]
	}
	if err = save(path, next); err != nil {
		return err
	}
	current.Store(next)
	if side != nil {
		side.apply(cfg)
		side.compat.apply(cfg)
	}
	return nil
}
func main() {
	key := os.Getenv("XP_NODE")
	dir := os.Getenv("XP_DATA")
	if dir == "" {
		log.Fatal("XP_DATA required")
	}
	path := filepath.Join(dir, "state.json")
	if err := os.MkdirAll(dir, 0700); err != nil {
		log.Fatal(err)
	}
	bind := "127.0.0.1:"
	enroll := os.Getenv("XP_ENROLL")
	enrollmentFile := filepath.Join(dir, "enroll")
	if os.Getenv("XP_LINK") == "https" {
		if key != "" || enroll != "" || !agent.Remote(os.Getenv("XP_ORIGIN")) || !agent.Remote(os.Getenv("XP_PORTAL_URL")) || os.Getenv("XP_PORT") != "4281" {
			log.Fatal("Invalid network configuration / 网络配置无效")
		}
		bind = "0.0.0.0:"
		// Only an explicit reenroll operation may replace an existing identity.
		_, replaceErr := os.Stat(filepath.Join(dir, "replace"))
		if replaceErr == nil {
			enrollmentFile = filepath.Join(dir, "replace")
		} else if !os.IsNotExist(replaceErr) {
			log.Fatal(replaceErr)
		}
		if _, err := os.Stat(filepath.Join(dir, "identity")); os.IsNotExist(err) || replaceErr == nil {
			raw, err := os.ReadFile(enrollmentFile)
			if err != nil {
				log.Fatal("Missing enrollment / 缺少注册码")
			}
			enroll = strings.TrimSpace(string(raw))
		}
	}
	if enroll != "" {
		cfg, err := agent.Post("enroll", enroll, agent.Report{Name: os.Getenv("XP_EDGE_HOST")})
		if err != nil {
			log.Fatal(err)
		}
		if len(cfg.Token) != 64 {
			log.Fatal("Enrollment failed / 注册失败")
		}
		if err = os.WriteFile(filepath.Join(dir, "identity.new"), []byte(cfg.Token), 0600); err == nil {
			err = os.Rename(filepath.Join(dir, "identity.new"), filepath.Join(dir, "identity"))
		}
		if err != nil {
			log.Fatal(err)
		}
		key = cfg.Token
		if os.Getenv("XP_LINK") == "https" {
			if err = os.Remove(enrollmentFile); err != nil {
				log.Fatal("Enrollment cleanup failed / 注册码清理失败")
			}
		}
	} else if key == "" {
		b, err := os.ReadFile(filepath.Join(dir, "identity"))
		if err != nil {
			log.Fatal(err)
		}
		key = string(b)
	}
	var s snapshot
	if b, err := os.ReadFile(path); err == nil {
		if err = json.Unmarshal(b, &s); err != nil {
			log.Fatal(err)
		}
	} else if !os.IsNotExist(err) {
		log.Fatal(err)
	}
	s.Poll = 0
	current.Store(&s)
	startCompanion(dir, key)
	socket, err := net.Listen("tcp", bind+os.Getenv("XP_PORT"))
	if err != nil {
		log.Fatal(err)
	}
	srv := http.Server{ReadTimeout: 15 * time.Second, ReadHeaderTimeout: 3 * time.Second, WriteTimeout: 16 * time.Second, IdleTimeout: 10 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s := current.Load()
		if streamRoute(r.URL.Path) {
			serveStream(w, r, dir, key, s)
			return
		}
		if r.URL.Path == "/content" {
			serveContent(w, r, dir, key, s)
			return
		}
		if os.Getenv("XP_LINK") == "https" && (r.URL.Path != "/health" || r.Method != "GET") {
			w.WriteHeader(404)
			return
		}
		if r.URL.Path != "/health" && r.URL.Path != "/check" {
			w.WriteHeader(404)
			return
		}
		if s.Maintenance || time.Since(s.Seen) > 5*time.Minute {
			w.WriteHeader(503)
			return
		}
		if r.URL.Path == "/check" {
			w.Header().Set("Cache-Control", "no-store")
			token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
			if !ok || r.Method != "POST" {
				w.WriteHeader(403)
				return
			}
			digest := sha256.Sum256([]byte(token))
			for _, u := range s.Users {
				if u.Credential != nil && u.Ends.After(time.Now()) && u.Remaining > 0 && subtle.ConstantTimeCompare([]byte(hex.EncodeToString(digest[:])), []byte(*u.Credential)) == 1 {
					_ = json.NewEncoder(w).Encode(map[string]int64{"remaining": u.Remaining, "devices": u.Devices, "speed": u.Speed})
					return
				}
			}
			w.WriteHeader(403)
			return
		}
		if os.Getenv("XP_LINK") == "https" {
			w.WriteHeader(200)
			return
		}
		active := 0
		for _, u := range s.Users {
			if u.Ends.After(time.Now()) {
				active++
			}
		}
		_ = json.NewEncoder(w).Encode(map[string]int{"active": active})
	})}
	go func() { log.Fatal(srv.Serve(socket)) }()
	for {
		flushTransfers(dir, key)
		flushStreams(dir, key)
		if err := syncOnce(path, key); err != nil {
			log.Print("sync: ", err)
		}
		time.Sleep(3 * time.Second)
	}
}
