package main

import (
	"context"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/net/websocket"
	"xpanel.local/shared/agent"
)

// Only TCP to operator-selected hostnames. Never accept IP literals, arbitrary ports or UDP.
func streamRequest(r io.Reader) (credential, host string, port int, err error) {
	var h [23]byte
	if _, err = io.ReadFull(r, h[:]); err != nil {
		return
	}
	// Version, UUID, empty addons, TCP, big-endian port, domain type, length.
	if h[0] != 0 || h[17] != 0 || h[18] != 1 || h[21] != 2 || h[22] == 0 || h[22] > 253 {
		return "", "", 0, errors.New("unsupported request")
	}
	b := make([]byte, int(h[22]))
	if _, err = io.ReadFull(r, b); err != nil {
		return
	}
	return hex.EncodeToString(h[1:17]), strings.ToLower(string(b)), int(binary.BigEndian.Uint16(h[19:21])), nil
}

func destination(host string, port int) (string, bool) {
	base := os.Getenv("XP_ORIGIN")
	if os.Getenv("XP_LINK") == "https" {
		if !agent.Remote(base) || port != 443 {
			return "", false
		}
		list := os.Getenv("XP_STREAM_HOSTS")
		if list == "" {
			list = strings.TrimPrefix(base, "https://")
		}
		hosts := strings.Split(list, ",")
		if len(hosts) > 16 {
			return "", false
		}
		found := false
		for _, name := range hosts {
			if !agent.Remote("https://" + name) {
				return "", false
			}
			if name == host {
				found = true
			}
		}
		if !found {
			return "", false
		}
		return net.JoinHostPort(host, "443"), true
	}
	u, err := url.Parse(base)
	if err != nil || u.Scheme != "http" || u.Hostname() != "127.0.0.1" || u.Port() == "" || host != "xp.test" || port != 80 {
		return "", false
	}
	return u.Host, true
}

var slots = make(chan struct{}, 64)

func serveStream(w http.ResponseWriter, r *http.Request, dir, key string, s *snapshot) {
	if r.Method != "GET" || r.URL.RawQuery != "" || r.Header.Get("Origin") != "" || !strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
		w.WriteHeader(403)
		return
	}
	if s == nil || s.Maintenance || time.Since(s.Seen) > 45*time.Second || streamBacklog(dir) >= 100 {
		w.WriteHeader(503)
		return
	}
	select {
	case slots <- struct{}{}:
		defer func() { <-slots }()
	default:
		w.WriteHeader(503)
		return
	}
	websocket.Server{Handler: func(ws *websocket.Conn) {
		defer func() { _ = ws.SetWriteDeadline(time.Now().Add(time.Second)); _ = ws.Close() }()
		ws.PayloadType = websocket.BinaryFrame
		ws.MaxPayloadBytes = 1 << 20
		_ = ws.SetDeadline(time.Now().Add(8 * time.Second))
		client, token, host, port, err := openClient(ws, r.URL.Path, key)
		if err != nil {
			return
		}
		addr, ok := destination(host, port)
		if !ok {
			return
		}
		lease, release, err := beginStream(r.Context(), key, token, streamSource(r))
		if err != nil {
			return
		}
		defer release()
		ctx, cancel := context.WithCancel(lease)
		defer cancel()
		upstream, err := dialService(ctx, addr)
		if err != nil {
			return
		}
		defer upstream.Close()
		if r.URL.Path == "/connect" {
			if _, err = ws.Write([]byte{0, 0}); err != nil {
				return
			}
		}
		_ = ws.SetDeadline(time.Time{})
		done := make(chan struct{}, 2)
		copyOne := func(dst, src net.Conn, direction string) {
			transferStream(ctx, dst, src, dir, key, token, direction)
			done <- struct{}{}
		}
		go copyOne(client, upstream, "download")
		go copyOne(upstream, client, "upload")
		<-done
		cancel()
		_ = ws.SetDeadline(time.Now())
		_ = upstream.SetDeadline(time.Now())
		<-done
	}}.ServeHTTP(w, r)
}

func dialService(ctx context.Context, addr string) (net.Conn, error) {
	d := net.Dialer{Timeout: 5 * time.Second}
	if os.Getenv("XP_LINK") != "https" {
		return d.DialContext(ctx, "tcp", addr)
	}
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, 6*time.Second)
	defer cancel()
	ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
	if err != nil {
		return nil, err
	}
	for _, entry := range ips {
		ip := entry.IP
		if !ip.IsGlobalUnicast() || ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast() {
			continue
		}
		if conn, e := d.DialContext(ctx, "tcp", net.JoinHostPort(ip.String(), port)); e == nil {
			return conn, nil
		}
	}
	return nil, errors.New("no eligible service address")
}

// Share a send schedule across both directions and all connections of a user.
var pacing = struct {
	sync.Mutex
	next map[int64]time.Time
}{next: map[int64]time.Time{}}

func pace(ctx context.Context, id, n, speed int64) bool {
	if id <= 0 || speed < 1 {
		return false
	}
	now := time.Now()
	pacing.Lock()
	for k, end := range pacing.next {
		if !end.After(now) {
			delete(pacing.next, k)
		}
	}
	start := pacing.next[id]
	if start.Before(now) {
		start = now
	}
	end := start.Add(time.Duration(n * 8000 / speed))
	if end.Sub(now) > 5*time.Second {
		pacing.Unlock()
		return false
	}
	pacing.next[id] = end
	pacing.Unlock()
	select {
	case <-ctx.Done():
		return false
	case <-time.After(time.Until(end)):
		return true
	}
}

// Read ahead during panel round trips. The free list bounds memory and
// applies backpressure even when the panel is slow. No bytes cross the
// connection until the entire available batch has been authorized.
const streamChunk = 64 << 10
const streamDepth = 4

type readQueue struct {
	free  chan []byte
	ready chan []byte
}

func newReadQueue() *readQueue {
	q := &readQueue{make(chan []byte, streamDepth), make(chan []byte, streamDepth)}
	for range streamDepth {
		q.free <- nil
	}
	return q
}
func (q *readQueue) read(ctx context.Context, src net.Conn) {
	defer close(q.ready)
	for {
		var part []byte
		select {
		case <-ctx.Done():
			return
		case part = <-q.free:
			if part == nil {
				part = make([]byte, streamChunk)
			}
		}
		_ = src.SetReadDeadline(time.Now().Add(90 * time.Second))
		if ctx.Err() != nil {
			return
		}
		n, err := src.Read(part)
		if n > 0 {
			q.ready <- part[:n]
		}
		if err != nil || n == 0 {
			return
		}
	}
}

// Snapshot the depth before returning any credits to the reader. This
// bounds a grant even when the source continuously supplies new bytes.
func (q *readQueue) next(buf []byte) []byte {
	first, ok := <-q.ready
	if !ok {
		return nil
	}
	count := len(q.ready)
	capacity := (count + 1) * streamChunk
	if cap(buf) < capacity {
		buf = make([]byte, capacity)
	}
	buf = append(buf[:0], first...)
	q.free <- first[:cap(first)]
	for range count {
		part := <-q.ready
		buf = append(buf, part...)
		q.free <- part[:cap(part)]
	}
	return buf
}
func transferStream(ctx context.Context, dst, src net.Conn, dir, key, token, direction string) {
	ctx, cancel := context.WithCancel(ctx)
	q := newReadQueue()
	stopped := make(chan struct{})
	go func() { defer close(stopped); q.read(ctx, src) }()
	defer func() { cancel(); _ = src.SetReadDeadline(time.Now()); <-stopped }()
	var buf []byte
	var prior []agent.Receipt
	for ctx.Err() == nil {
		buf = q.next(buf)
		n := len(buf)
		if n == 0 || ctx.Err() != nil || streamBacklog(dir) >= 100 {
			return
		}
		c, e := streamPost(ctx, key, agent.Report{Token: token, Bytes: int64(n), Direction: direction, Receipts: prior})
		if e != nil || c.Bytes <= 0 || c.Bytes > int64(n) || !validStreamBatch(c.Batch) {
			return
		}
		if len(prior) > 0 {
			if len(c.BatchAck) == 1 && c.BatchAck[0] == prior[0].Batch {
				_ = os.Remove(filepath.Join(dir, prior[0].Batch+".receipt"))
			}
			// Unacknowledged files remain in the retry queue, even across downgrades.
			prior = nil
		}
		// Reserve disk space before the write. A crash between network IO and
		// receipt commit leaves an explicit unresolved marker, never a guessed bill.
		marker := filepath.Join(dir, c.Batch+".inflight")
		if e := os.WriteFile(marker, []byte(c.Batch), 0600); e != nil {
			log.Print("cannot stage delivery")
			return
		}
		sent := 0
		var writeErr error
		if waitGrant(ctx, c) {
			_ = dst.SetWriteDeadline(time.Now().Add(8 * time.Second))
			sent, writeErr = dst.Write(buf[:c.Bytes])
		}
		if !persistDelivery(dir, c.Batch, sent) {
			return
		}
		// Combine only when the next bytes are already waiting. Never delay
		// the final ACK on a quiet connection. Claims keep their original cap.
		if c.BatchSupport && sent == n && writeErr == nil && len(q.ready) > 0 {
			prior = []agent.Receipt{{Batch: c.Batch, Bytes: int64(sent)}}
			continue
		}
		if !sendDelivery(key, filepath.Join(dir, c.Batch+".receipt")) || sent != n || writeErr != nil {
			return
		}
	}
}

func validStreamBatch(b string) bool {
	if len(b) != 39 || !strings.HasPrefix(b, "stream-") {
		return false
	}
	_, err := hex.DecodeString(b[7:])
	return err == nil
}
func streamBacklog(dir string) int {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return 100
	}
	n := 0
	for _, e := range entries {
		name := e.Name()
		if strings.HasPrefix(name, "stream-") && (strings.HasSuffix(name, ".inflight") || strings.HasSuffix(name, ".receipt")) {
			n++
		}
	}
	return n
}
func streamQueue(dir string) []string {
	names, _ := filepath.Glob(filepath.Join(dir, "stream-*.receipt"))
	return names
}
func recordDelivery(dir, key, b string, sent int) bool {
	return persistDelivery(dir, b, sent) && sendDelivery(key, filepath.Join(dir, b+".receipt"))
}
func persistDelivery(dir, b string, sent int) bool {
	if !validStreamBatch(b) || sent < 0 || sent > 1<<20 {
		return false
	}
	file := filepath.Join(dir, b+".receipt")
	if err := save(file, sent); err != nil {
		log.Print("stream receipt persistence failed")
		return false
	}
	_ = os.Remove(filepath.Join(dir, b+".inflight"))
	return true
}
func sendDelivery(key, file string) bool {
	b := strings.TrimSuffix(filepath.Base(file), ".receipt")
	if !validStreamBatch(b) {
		return false
	}
	body, err := os.ReadFile(file)
	if err != nil {
		return os.IsNotExist(err)
	}
	size, err := strconv.ParseInt(string(body), 10, 64)
	if err != nil || size < 0 || size > 1<<20 {
		return false
	}
	ack, err := agent.Post("complete", key, agent.Report{Sample: agent.Sample{Batch: b}, Bytes: size})
	if err != nil || ack.Ack != b {
		return false
	}
	err = os.Remove(file)
	return err == nil || os.IsNotExist(err)
}
func flushStreams(dir, key string) {
	files := streamQueue(dir)
	files = files[:min(32, len(files))]
	if len(files) > 1 {
		group := make([]agent.Receipt, 0, len(files))
		for _, file := range files {
			batch := strings.TrimSuffix(filepath.Base(file), ".receipt")
			data, err := os.ReadFile(file)
			size, e := strconv.ParseInt(string(data), 10, 64)
			if !validStreamBatch(batch) || e != nil || err != nil || size < 0 || size > 1<<20 {
				break
			}
			group = append(group, agent.Receipt{Batch: batch, Bytes: size})
		}
		if len(group) == len(files) {
			ack, err := agent.Post("complete", key, agent.Report{Receipts: group})
			if err == nil && len(ack.BatchAck) == len(group) {
				for i, row := range group {
					if row.Batch != ack.BatchAck[i] {
						return
					}
				}
				for _, file := range files {
					_ = os.Remove(file)
				}
				return
			}
		}
	}
	for _, file := range files {
		if !sendDelivery(key, file) {
			return
		}
	}
}

func inflight(dir string) []string {
	names, _ := filepath.Glob(filepath.Join(dir, "stream-*.inflight"))
	var out []string
	for _, n := range names {
		b := strings.TrimSuffix(filepath.Base(n), ".inflight")
		if validStreamBatch(b) {
			out = append(out, b)
			if len(out) == 128 {
				break
			}
		}
	}
	return out
}
func clearConfirmed(dir string, pending, confirmed []string) {
	known := map[string]bool{}
	for _, b := range pending {
		known[b] = true
	}
	for _, b := range confirmed {
		if known[b] && validStreamBatch(b) {
			_ = os.Remove(filepath.Join(dir, b+".inflight"))
		}
	}
}
