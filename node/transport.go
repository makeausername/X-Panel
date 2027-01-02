package main

import (
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"regexp"
	"strings"

	"github.com/shadowsocks/go-shadowsocks2/core"
	"xpanel.local/shared/agent"
)

var clientRoute = regexp.MustCompile(`^/(trojan|ss)/([1-9][0-9]{0,18}-[0-9a-f]{24})$`)
var badFrame = errors.New("invalid client frame")

func streamRoute(path string) bool { return path == "/connect" || clientRoute.MatchString(path) }

// The library's Writer counts plaintext read even on a failed frame.
// Account only for whole, successfully written AEAD records.
type recordConn struct{ net.Conn }

func (c recordConn) Write(p []byte) (int, error) {
	total := 0
	for len(p) > 0 {
		n := min(16383, len(p))
		written, err := c.Conn.Write(p[:n])
		if err != nil {
			return total, err
		}
		if written != n {
			return total, io.ErrShortWrite
		}
		total += n
		p = p[n:]
	}
	return total, nil
}
func openClient(conn net.Conn, path, key string) (net.Conn, string, string, int, error) {
	if path == "/connect" {
		token, host, port, err := streamRequest(conn)
		return conn, token, host, port, err
	}
	m := clientRoute.FindStringSubmatch(path)
	if m == nil {
		return nil, "", "", 0, badFrame
	}
	proto, label := m[1], m[2]
	var proof string
	if proto == "ss" {
		cfg, err := agent.Post("stream", key, agent.Report{Token: "setup:" + label + ":"})
		if err != nil || len(cfg.Token) != 64 {
			return nil, "", "", 0, badFrame
		}
		cipher, err := core.PickCipher("AES-256-GCM", nil, cfg.Token)
		if err != nil {
			return nil, "", "", 0, err
		}
		conn = recordConn{cipher.StreamConn(conn)}
		proof = fmt.Sprintf("%x", sha256.Sum256([]byte(cfg.Token)))
	} else {
		var buf [59]byte
		if _, err := io.ReadFull(conn, buf[:]); err != nil || string(buf[56:]) != "\r\n\x01" {
			return nil, "", "", 0, badFrame
		}
		proof = string(buf[:56])
	}
	host, port, err := domainAddress(conn, proto == "trojan")
	return conn, proto + ":" + label + ":" + proof, host, port, err
}
func domainAddress(src io.Reader, crlf bool) (string, int, error) {
	var head [2]byte
	if _, err := io.ReadFull(src, head[:]); err != nil || head[0] != 3 || head[1] == 0 || head[1] > 253 {
		return "", 0, badFrame
	}
	n := int(head[1])
	b := make([]byte, n+2)
	if _, err := io.ReadFull(src, b); err != nil {
		return "", 0, err
	}
	if crlf {
		if _, err := io.ReadFull(src, head[:]); err != nil || string(head[:]) != "\r\n" {
			return "", 0, badFrame
		}
	}
	return strings.ToLower(string(b[:n])), int(binary.BigEndian.Uint16(b[n:])), nil
}
