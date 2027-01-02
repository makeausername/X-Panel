package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
	"xpanel.local/shared/agent"
)

func TestReadAhead(t *testing.T) {
	q := newReadQueue()
	buf := make([]byte, streamDepth*streamChunk)
	for i := range streamDepth {
		if <-q.free != nil {
			t.Fatal("allocated before the first read")
		}
		part := make([]byte, streamChunk)
		for j := range part {
			part[j] = byte(i + 1)
		}
		q.ready <- part
	}
	if n := len(q.next(buf)); n != len(buf) || len(q.free) != streamDepth {
		t.Fatal("batch size or credit leak")
	}
	for i := range streamDepth {
		if !bytes.Equal(buf[i*streamChunk:(i+1)*streamChunk], bytes.Repeat([]byte{byte(i + 1)}, streamChunk)) {
			t.Fatal("reordered")
		}
	}
	a, b := net.Pipe()
	defer a.Close()
	defer b.Close()
	go q.read(t.Context(), a)
	_ = b.SetWriteDeadline(time.Now().Add(time.Second))
	if _, err := b.Write([]byte("hi")); err != nil {
		t.Fatal(err)
	}
	if n := len(q.next(buf)); n != 2 || string(buf[:n]) != "hi" {
		t.Fatal("small writes must not wait for a full batch")
	}
	b.Close()
	if len(q.next(buf)) != 0 {
		t.Fatal("EOF")
	}
}
func BenchmarkQueuedReads(b *testing.B) {
	q := newReadQueue()
	buf := make([]byte, streamDepth*streamChunk)
	b.SetBytes(int64(len(buf)))
	b.ReportAllocs()
	for range streamDepth {
		<-q.free
		q.ready <- make([]byte, streamChunk)
	}
	_ = q.next(buf)
	b.ResetTimer()
	for b.Loop() {
		for range streamDepth {
			q.ready <- <-q.free
		}
		if len(q.next(buf)) != len(buf) {
			b.Fatal("short")
		}
	}
}

// Exercise the real read, permission, write, receipt and ACK loop. The reader
// writes fixed 64 KiB chunks. Hold the first response until the pipe reader
// has queued more data to make the test independent of machine speed.
func TestStreamRoundTrips(t *testing.T) {
	for _, enabled := range []bool{false, true} {
		t.Run(fmt.Sprintf("batch-%v", enabled), func(t *testing.T) { runStream(t, enabled) })
	}
}
func runStream(t *testing.T, enabled bool) {
	chunks := 16
	if os.Getenv("XP_LONG_STREAM") == "1" {
		chunks = 1 << 14
	}
	payload := bytes.Repeat([]byte("0123456789abcdef"), streamChunk/16)
	var mu sync.Mutex
	var grants, confirmed, combined int
	pending := map[string]int64{}
	caughtUp := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var msg agent.Report
		if json.NewDecoder(r.Body).Decode(&msg) != nil {
			t.Error("decode")
			w.WriteHeader(400)
			return
		}
		mu.Lock()
		defer mu.Unlock()
		switch r.URL.Path {
		case "/sync/v1/stream":
			if grants == 0 {
				select {
				case <-caughtUp:
				case <-time.After(2 * time.Second):
					t.Error("no read ahead")
				}
			}
			grants++
			if msg.Bytes > streamChunk*streamDepth || msg.Bytes < 1 || msg.Direction != "download" {
				t.Error("wrong claim")
			}
			batch := fmt.Sprintf("stream-%032x", grants)
			pending[batch] = msg.Bytes
			cfg := agent.Config{Speed: 10000, Scope: 819, Bytes: msg.Bytes, Batch: batch, BatchSupport: enabled}
			for _, receipt := range msg.Receipts {
				if !enabled || receipt.Bytes != pending[receipt.Batch] || receipt.Bytes == 0 || len(msg.Receipts) != 1 {
					t.Error("bad prior receipt")
				}
				combined++
				confirmed += int(receipt.Bytes)
				delete(pending, receipt.Batch)
				cfg.BatchAck = append(cfg.BatchAck, receipt.Batch)
			}
			json.NewEncoder(w).Encode(cfg)
		case "/sync/v1/complete":
			if msg.Bytes != pending[msg.Batch] || msg.Bytes == 0 {
				t.Error("wrong receipt")
			}
			confirmed += int(msg.Bytes)
			delete(pending, msg.Batch)
			json.NewEncoder(w).Encode(agent.Config{Ack: msg.Batch})
		default:
			t.Error("unexpected call")
		}
	}))
	defer srv.Close()
	t.Setenv("XP_LINK", "")
	t.Setenv("XP_ORIGIN", srv.URL)
	source, in := net.Pipe()
	sink, out := net.Pipe()
	defer in.Close()
	defer out.Close()
	defer sink.Close()
	defer source.Close()
	dir := t.TempDir()
	go func() {
		defer in.Close()
		for i := range chunks {
			if _, err := in.Write(payload); err != nil {
				return
			}
			if i == 3 {
				close(caughtUp)
			}
		}
	}()
	go func() {
		defer sink.Close()
		transferStream(t.Context(), sink, source, dir, strings.Repeat("a", 64), strings.Repeat("c", 32), "download")
	}()
	_ = out.SetReadDeadline(time.Now().Add(12*time.Second + time.Duration(chunks)*10*time.Millisecond))
	got := make([]byte, streamChunk)
	for range chunks {
		if _, err := io.ReadFull(out, got); err != nil || !bytes.Equal(got, payload) {
			t.Fatal("incorrect transfer", err)
		}
	}
	n, err := out.Read(got)
	mu.Lock()
	defer mu.Unlock()
	if err != io.EOF || n != 0 || len(pending) > 0 || confirmed != streamChunk*chunks || streamBacklog(dir) != 0 || grants >= chunks {
		t.Fatal("stream or accounting mismatch", len(got), confirmed, grants, err)
	}
	if enabled && combined == 0 {
		t.Fatal("queued data should piggyback at least one receipt")
	}
	t.Logf("%d MiB: %d panel requests, %d combined receipts", confirmed>>20, 2*grants-combined, combined)
}
