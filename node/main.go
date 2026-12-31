package main

import (
	"encoding/json"
	"errors"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sync/atomic"
	"time"
	"xpanel.local/shared/agent"
)

type snapshot struct {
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
	cfg, err := agent.Post("node", key, agent.Report{Sample: s.Pending, Revision: s.Revision, Running: true})
	if err != nil {
		return err
	}
	if cfg.Revision < s.Revision || cfg.Revision == 0 || cfg.Ack != s.Pending.Batch {
		return errors.New("version/ack mismatch")
	}
	for _, u := range cfg.Users {
		if u.UID <= 0 || u.Remaining <= 0 || u.Ends.IsZero() {
			return errors.New("invalid user")
		}
	}
	next := &snapshot{Revision: cfg.Revision, Maintenance: cfg.Maintenance, Users: cfg.Users, Seen: time.Now()}
	if len(cfg.Samples) > 0 {
		next.Pending = cfg.Samples[0]
	}
	if err = save(path, next); err != nil {
		return err
	}
	current.Store(next)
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
	if enroll := os.Getenv("XP_ENROLL"); enroll != "" {
		cfg, err := agent.Post("enroll", enroll, agent.Report{})
		if err != nil {
			log.Fatal(err)
		}
		if err = os.WriteFile(filepath.Join(dir, "identity"), []byte(cfg.Token), 0600); err != nil {
			log.Fatal(err)
		}
		key = cfg.Token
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
	current.Store(&s)
	socket, err := net.Listen("tcp", "127.0.0.1:"+os.Getenv("XP_PORT"))
	if err != nil {
		log.Fatal(err)
	}
	srv := http.Server{ReadHeaderTimeout: 3 * time.Second, WriteTimeout: 4 * time.Second, IdleTimeout: 10 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s := current.Load()
		if r.URL.Path != "/health" {
			w.WriteHeader(404)
			return
		}
		if s.Maintenance || time.Since(s.Seen) > 5*time.Minute {
			w.WriteHeader(503)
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
		if err := syncOnce(path, key); err != nil {
			log.Print("sync: ", err)
		}
		time.Sleep(3 * time.Second)
	}
}
