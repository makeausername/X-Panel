package main

import (
	"bytes"
	"errors"
	"net"
	"testing"
)

type failedRecord struct {
	net.Conn
	calls int
}

func (c *failedRecord) Write(p []byte) (int, error) {
	c.calls++
	if c.calls == 2 {
		return len(p), errors.New("connection interrupted")
	}
	return len(p), nil
}
func TestRecordSettlement(t *testing.T) {
	n, err := (recordConn{&failedRecord{}}).Write(make([]byte, 32000))
	if err == nil || n != 16383 {
		t.Fatalf("settled %d", n)
	}
}
func TestDomainAddress(t *testing.T) {
	h := []byte("\x03\x07xp.test\x01\xbb\r\n")
	for i := range h {
		if _, _, e := domainAddress(bytes.NewReader(h[:i]), true); e == nil {
			t.Fatal(i)
		}
	}
	host, port, e := domainAddress(bytes.NewReader(h), true)
	if host != "xp.test" || port != 443 || e != nil {
		t.Fatal("address")
	}
	for _, kind := range []byte{0, 1, 4, 255} {
		h[0] = kind
		if _, _, e := domainAddress(bytes.NewReader(h), false); e == nil {
			t.Fatal(kind)
		}
	}
	for _, path := range []string{"/ss/", "/trojan/1", "/trojan/0-123456789012345678901234", "/ss/1-123456789012345678901234/"} {
		if streamRoute(path) {
			t.Fatal("unexpected route")
		}
	}
}
