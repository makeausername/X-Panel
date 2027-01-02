package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"io"
	"net"
	"os"
	"path/filepath"
	"strings"
	"time"

	"xpanel.local/shared/agent"
)

// The companion must authenticate to the loopback adapter even on the same host.
func bridgeLogin(c net.Conn) (string, error) {
	var h [2]byte
	var b [255]byte
	if _, e := io.ReadFull(c, h[:]); e != nil || h[0] != 5 || h[1] == 0 {
		return "", badFrame
	}
	methods := b[:h[1]]
	if _, e := io.ReadFull(c, methods); e != nil || !bytes.Contains(methods, []byte{2}) {
		return "", badFrame
	}
	if _, e := c.Write([]byte{5, 2}); e != nil {
		return "", e
	}
	if _, e := io.ReadFull(c, h[:]); e != nil || h[0] != 1 || h[1] != 2 {
		return "", badFrame
	}
	if _, e := io.ReadFull(c, b[:3]); e != nil || string(b[:2]) != "xp" || b[2] > 140 {
		return "", badFrame
	}
	pw := b[:b[2]]
	if _, e := io.ReadFull(c, pw); e != nil || !strings.HasPrefix(string(pw), "native:") {
		return "", badFrame
	}
	return string(pw), nil
}

func (c *companion) bridge(conn net.Conn) {
	s := current.Load()
	if s == nil || s.Maintenance || time.Since(s.Seen) > 45*time.Second || streamBacklog(c.dir) >= 100 {
		return
	}
	select {
	case slots <- struct{}{}:
		defer func() { <-slots }()
	default:
		return
	}
	_ = conn.SetDeadline(time.Now().Add(10 * time.Second))
	token, err := bridgeLogin(conn)
	if err != nil {
		return
	}
	if _, err = agent.Post("stream", c.key, agent.Report{Token: token}); err != nil {
		return
	}
	if _, err = conn.Write([]byte{1, 0}); err != nil {
		return
	}
	var cmd [3]byte
	if _, err = io.ReadFull(conn, cmd[:]); err != nil || cmd[0] != 5 || cmd[2] != 0 {
		return
	}
	if cmd[1] == 3 {
		c.associate(conn, token)
		return
	}
	if cmd[1] != 1 {
		return
	}
	host, port, err := domainAddress(conn, false)
	if err != nil {
		return
	}
	addr, ok := destination(host, port)
	if !ok {
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	peer, err := dialService(ctx, addr)
	if err != nil {
		return
	}
	defer peer.Close()
	if _, err = conn.Write([]byte{5, 0, 0, 1, 127, 0, 0, 1, 0, 0}); err != nil {
		return
	}
	_ = conn.SetDeadline(time.Time{})
	done := make(chan struct{}, 2)
	copyOne := func(dst, src net.Conn, dir string) {
		transferStream(ctx, dst, src, c.dir, c.key, token, dir)
		done <- struct{}{}
	}
	go copyOne(peer, conn, "upload")
	go copyOne(conn, peer, "download")
	<-done
	cancel()
	_ = conn.SetDeadline(time.Now())
	_ = peer.SetDeadline(time.Now())
	<-done
}

// UDP associations have a private socket, one loopback peer and one fixed test
// responder. The requested address is never used as an arbitrary dial target.
func (c *companion) associate(ctrl net.Conn, token string) {
	var typ [1]byte
	if _, err := io.ReadFull(ctrl, typ[:]); err != nil {
		return
	}
	size := 0
	switch typ[0] {
	case 1:
		size = 4
	case 4:
		size = 16
	case 3:
		if _, err := io.ReadFull(ctrl, typ[:]); err != nil {
			return
		}
		size = int(typ[0])
	default:
		return
	}
	if _, err := io.CopyN(io.Discard, ctrl, int64(size+2)); err != nil {
		return
	}
	relay, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		return
	}
	defer relay.Close()
	reply := []byte{5, 0, 0, 1, 127, 0, 0, 1, 0, 0}
	binary.BigEndian.PutUint16(reply[8:], uint16(relay.LocalAddr().(*net.UDPAddr).Port))
	if _, err = ctrl.Write(reply); err != nil {
		return
	}
	_ = ctrl.SetDeadline(time.Now().Add(2 * time.Minute))
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go func() { var b [1]byte; _, _ = ctrl.Read(b[:]); cancel(); _ = relay.Close() }()
	var client *net.UDPAddr
	var packet [1500]byte
	for {
		_ = relay.SetReadDeadline(time.Now().Add(20 * time.Second))
		n, addr, e := relay.ReadFromUDP(packet[:])
		if e != nil {
			return
		}
		if !addr.IP.IsLoopback() || client != nil && addr.Port != client.Port {
			continue
		}
		offset, ok := echoPayload(packet[:n])
		if !ok {
			continue
		}
		client = addr
		// A connected socket limits replies to this exact loopback responder.
		out, err := net.DialUDP("udp4", nil, c.echo)
		if err != nil {
			return
		}
		ok = c.packet(ctx, token, "upload", n-offset, func() (int, error) { return out.Write(packet[offset:n]) })
		if !ok {
			out.Close()
			return
		}
		_ = out.SetReadDeadline(time.Now().Add(2 * time.Second))
		m, err := out.Read(packet[offset:])
		out.Close()
		if err != nil || m != n-offset {
			return
		}
		if !c.packet(ctx, token, "download", m, func() (int, error) { sent, e := relay.WriteToUDP(packet[:n], client); return max(0, sent-offset), e }) {
			return
		}
	}
}
func echoPayload(packet []byte) (int, bool) {
	if len(packet) < 9 || !bytes.Equal(packet[:3], []byte{0, 0, 0}) {
		return 0, false
	}
	// Some clients require an IP literal in SOCKS UDP replies. The TEST-NET
	// alias is consumed here only, never used as a network destination.
	if bytes.HasPrefix(packet[3:], []byte{1, 192, 0, 2, 1, 20, 180}) {
		return 10, len(packet) > 10 && len(packet) <= 1210
	}
	r := bytes.NewReader(packet[3:])
	host, port, err := domainAddress(r, false)
	if err != nil || host != "udp.test" || port != 5300 || r.Len() < 1 || r.Len() > 1200 {
		return 0, false
	}
	return len(packet) - r.Len(), true
}
func (c *companion) packet(ctx context.Context, token, dir string, n int, send func() (int, error)) bool {
	if ctx.Err() != nil || streamBacklog(c.dir) >= 100 {
		return false
	}
	grant, err := agent.Post("stream", c.key, agent.Report{Transport: "udp", Token: token, Direction: dir, Bytes: int64(n)})
	if err != nil || !validStreamBatch(grant.Batch) {
		return false
	}
	if err = os.WriteFile(filepath.Join(c.dir, grant.Batch+".inflight"), []byte(grant.Batch), 0600); err != nil {
		return false
	}
	sent := 0
	if grant.Bytes == int64(n) && pace(ctx, grant.Scope, grant.Bytes, grant.Speed) && ctx.Err() == nil {
		sent, err = send()
	}
	return recordDelivery(c.dir, c.key, grant.Batch, sent) && err == nil && sent == n
}
func loopEcho(sock *net.UDPConn) {
	defer sock.Close()
	var buf [1201]byte
	for {
		n, addr, e := sock.ReadFromUDP(buf[:])
		if e != nil {
			return
		}
		if n > 0 && n <= 1200 && addr.IP.IsLoopback() {
			_, _ = sock.WriteToUDP(buf[:n], addr)
		}
	}
}
