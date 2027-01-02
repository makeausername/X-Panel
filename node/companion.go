package main

import (
	"bytes"
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"xpanel.local/shared/agent"
)

type params map[string]any
type worker struct {
	addr, set string
	cmd       *exec.Cmd
	done      chan struct{}
	inUse     atomic.Int32
}
type companion struct {
	compat                                           *companion
	isBox                                            bool
	draining                                         atomic.Int32
	bin, dir, key, target, sni, public, private, sid string
	echo                                             *net.UDPAddr
	adapter                                          int
	active                                           atomic.Pointer[worker]
}

var side *companion

func (c *companion) running() string {
	if c != nil {
		if w := c.active.Load(); w != nil {
			select {
			case <-w.done:
			default:
				return w.set
			}
		}
	}
	return ""
}
func runtimeStatus() (string, string, string) {
	if side == nil {
		return "", "", ""
	}
	w := side.active.Load()
	if w != nil {
		select {
		case <-w.done:
		default:
			if side.compat.running() == w.set {
				return side.public, side.sid, w.set
			}
		}
	}
	return side.public, side.sid, ""
}

// The path is operator-owned. The panel never supplies process arguments.
func startCompanion(dir, key string) {
	path := os.Getenv("XP_XRAY")
	if path == "" {
		return
	}
	c := &companion{bin: path, dir: dir, key: key}
	if err := c.init(); err != nil {
		log.Printf("独立内核未启用 / Companion unavailable: %T", err)
		return
	}
	side = c
}
func (c *companion) init() error {
	if !filepath.IsAbs(c.bin) {
		return badFrame
	}
	link := os.Getenv("XP_LINK") == "https"
	bind := "127.0.0.1:8443"
	if link {
		if c.bin != "/opt/xray/xray" {
			return badFrame
		}
		bind = "0.0.0.0:8443"
		c.sni = os.Getenv("XP_EDGE_HOST")
		if !agent.Remote("https://" + c.sni) {
			return badFrame
		}
		c.target = "gateway:443"
	} else {
		if os.Getenv("XP_LOCAL") != "1" || os.Getenv("XP_PORT") != "4286" {
			return badFrame
		}
		c.sni = "xp.test"
	}
	box := os.Getenv("XP_BOX")
	if !filepath.IsAbs(box) || link && box != "/opt/xray/sing-box" {
		return badFrame
	}
	// A failed version check disables only that executable. Never execute an
	// unchecked binary, including when the other engine is healthy.
	if !matchesBuild(c.bin, "Xray 26.12.31 ") {
		c.bin = ""
	}
	if !matchesBuild(box, "sing-box version 1.14.13") {
		box = ""
	}
	if c.bin == "" && box == "" {
		return badFrame
	}
	file := filepath.Join(c.dir, "native.identity")
	raw, err := os.ReadFile(file)
	if errors.Is(err, os.ErrNotExist) {
		raw = make([]byte, 40)
		if _, err = rand.Read(raw); err != nil {
			return err
		}
		if err = os.WriteFile(file+".new", raw, 0600); err != nil {
			return err
		}
		if err = os.Rename(file+".new", file); err != nil {
			return err
		}
	} else if err != nil {
		return err
	}
	if len(raw) != 40 {
		return badFrame
	}
	private, err := ecdh.X25519().NewPrivateKey(raw[:32])
	if err != nil {
		return err
	}
	c.public = base64.RawURLEncoding.EncodeToString(private.PublicKey().Bytes())
	c.private = base64.RawURLEncoding.EncodeToString(private.Bytes())
	c.sid = hex.EncodeToString(raw[32:])
	if !link {
		c.target, err = localHandshake()
		if err != nil {
			return err
		}
	}
	listener, err := net.Listen("tcp", bind)
	if err != nil {
		return err
	}
	adapter, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		listener.Close()
		return err
	}
	responder, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		listener.Close()
		adapter.Close()
		return err
	}
	c.echo = responder.LocalAddr().(*net.UDPAddr)
	compat, err := net.Listen("tcp", strings.TrimSuffix(bind, "8443")+"8444")
	if err != nil {
		listener.Close()
		adapter.Close()
		responder.Close()
		return err
	}
	go loopEcho(responder)
	c.adapter = adapter.Addr().(*net.TCPAddr).Port
	c.compat = &companion{bin: box, isBox: true, adapter: c.adapter, private: c.private, target: c.target, sni: c.sni, sid: c.sid}
	go boundedServe(compat, c.compat.forward)
	go boundedServe(listener, c.forward)
	go boundedServe(adapter, c.bridge)
	return nil
}
func boundedServe(l net.Listener, fn func(net.Conn)) {
	defer l.Close()
	limit := make(chan struct{}, 64)
	for {
		conn, err := l.Accept()
		if err != nil {
			return
		}
		select {
		case limit <- struct{}{}:
			go func() { defer func() { <-limit }(); defer conn.Close(); fn(conn) }()
		default:
			conn.Close()
		}
	}
}
func (c *companion) forward(conn net.Conn) {
	w := c.active.Load()
	s := current.Load()
	if c.running() == "" || w == nil || s == nil || s.Maintenance || time.Since(s.Seen) > 45*time.Second {
		return
	}
	w.inUse.Add(1)
	defer w.inUse.Add(-1)
	if c.active.Load() != w {
		return
	}
	peer, err := net.DialTimeout("tcp", w.addr, 2*time.Second)
	if err != nil {
		return
	}
	defer peer.Close()
	extend := func() {
		until := time.Now().Add(5 * time.Minute)
		_ = conn.SetDeadline(until)
		_ = peer.SetDeadline(until)
	}
	extend()
	done := make(chan struct{}, 2)
	cp := func(dst, src net.Conn) { _, _ = io.Copy(dst, activityReader{src, extend}); done <- struct{}{} }
	go cp(peer, conn)
	go cp(conn, peer)
	<-done
	_ = peer.Close()
	_ = conn.Close()
	<-done
}
func (c *companion) config(port int, clients []agent.Native) ([]byte, error) {
	users := []params{}
	rules := []params{}
	exits := []params{{"tag": "deny", "protocol": "blackhole"}}
	for i, u := range clients {
		if len(u.Raw) != 36 || len(u.Vision) != 36 || !strings.HasPrefix(u.Proof, "native:") || len(u.Proof) > 140 {
			return nil, badFrame
		}
		tag := "device" + strconv.Itoa(i)
		a, b := tag+"a@xp.test", tag+"b@xp.test"
		users = append(users, params{"id": u.Raw, "email": a}, params{"id": u.Vision, "email": b, "flow": "xtls-rprx-vision"})
		rules = append(rules, params{"type": "field", "user": []string{a, b}, "outboundTag": tag})
		server := params{"address": "127.0.0.1", "port": c.adapter, "user": "xp", "pass": u.Proof}
		exits = append(exits, params{"tag": tag, "protocol": "socks", "settings": server})
	}
	reality := params{"target": c.target, "serverNames": []string{c.sni}, "privateKey": c.private, "shortIds": []string{c.sid}}
	in := params{"listen": "127.0.0.1", "port": port, "protocol": "vless", "settings": params{"clients": users, "decryption": "none"}, "streamSettings": params{"network": "raw", "security": "reality", "realitySettings": reality}}
	return json.Marshal(params{"log": params{"loglevel": "none"}, "inbounds": []params{in}, "outbounds": exits, "routing": params{"domainStrategy": "AsIs", "rules": rules}})
}
func (c *companion) apply(cfg agent.Config) {
	if c.bin == "" || len(cfg.NativeSet) != 64 || len(cfg.Native) > 2048 {
		return
	}
	running := c.running()
	if c.draining.Load() >= 2 || running == cfg.NativeSet {
		return
	}
	raw, err := json.Marshal(cfg.Native)
	if err != nil || fmt.Sprintf("%x", sha256.Sum256(raw)) != cfg.NativeSet {
		return
	}
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return
	}
	addr, port := l.Addr().String(), l.Addr().(*net.TCPAddr).Port
	_ = l.Close()
	build := c.config
	if c.isBox {
		build = c.boxConfig
	}
	body, err := build(port, cfg.Native)
	if err != nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
	defer cancel()
	test := exec.CommandContext(ctx, c.bin, "run", "-test", "-format", "json", "-config", "stdin:")
	if c.isBox {
		test = exec.CommandContext(ctx, c.bin, "check", "-c", "stdin")
	}
	test.Stdin = bytes.NewReader(body)
	if err = test.Run(); err != nil {
		log.Print("独立内核配置未通过 / Core validation failed")
		return
	}
	cmd := exec.Command(c.bin, "run", "-format", "json", "-config", "stdin:")
	if c.isBox {
		cmd = exec.Command(c.bin, "run", "-c", "stdin")
	}
	cmd.Stdin = bytes.NewReader(body)

	w := &worker{addr: addr, set: cfg.NativeSet, cmd: cmd, done: make(chan struct{})}
	if err = startWorker(cmd); err != nil {
		log.Print("独立内核启动失败 / Core start failed")
		return
	}
	go func() { _ = cmd.Wait(); close(w.done) }()
	for range 45 {
		select {
		case <-w.done:
			return
		case <-time.After(80 * time.Millisecond):
		}
		if probe, e := net.DialTimeout("tcp", addr, 120*time.Millisecond); e == nil {
			_ = probe.Close()
			if old := c.active.Swap(w); old != nil {
				c.draining.Add(1)
				go func() { defer c.draining.Add(-1); old.drain() }()
			}
			return
		}
	}
	_ = cmd.Process.Kill()
}
func (w *worker) drain() {
	for range 900 {
		if w.inUse.Load() == 0 {
			break
		}
		select {
		case <-w.done:
			return
		case <-time.After(time.Second):
		}
	}
	_ = w.cmd.Process.Kill()
}

// Only an idle connection should time out while a generation is active.
type activityReader struct {
	source  io.Reader
	refresh func()
}

func (a activityReader) Read(buf []byte) (int, error) {
	n, err := a.source.Read(buf)
	if n > 0 {
		a.refresh()
	}
	return n, err
}

func matchesBuild(bin, prefix string) bool {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	banner, err := exec.CommandContext(ctx, bin, "version").Output()
	if err != nil || !bytes.HasPrefix(banner, []byte(prefix)) {
		return false
	}
	return strings.HasSuffix(prefix, " ") || len(banner) == len(prefix) || strings.ContainsRune(" \r\n", rune(banner[len(prefix)]))
}
