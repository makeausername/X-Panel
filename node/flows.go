package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"net"
	"net/http"
	"time"
	"xpanel.local/shared/agent"
)

type leaseKey struct{}

func streamSource(r *http.Request) string {
	if s := r.Header.Get("X-XP-Source"); s != "" {
		return s
	}
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	return host
}
func beginStream(parent context.Context, key, token, source string) (context.Context, func(), error) {
	var id [16]byte
	rand.Read(id[:])
	report := agent.Report{Token: token, Source: source, Flow: hex.EncodeToString(id[:])}
	if _, err := agent.Post("stream", key, report); err != nil {
		return nil, nil, err
	}
	return context.WithValue(parent, leaseKey{}, report), func() { _, _ = agent.Post("release", key, agent.Report{Flow: report.Flow}) }, nil
}
func streamPost(ctx context.Context, key string, report agent.Report) (agent.Config, error) {
	if lease, ok := ctx.Value(leaseKey{}).(agent.Report); ok {
		report.Source = lease.Source
		report.Flow = lease.Flow
	}
	return agent.Post("stream", key, report)
}
func waitGrant(ctx context.Context, c agent.Config) bool {
	if c.WaitMicros == 0 {
		return pace(ctx, c.Scope, c.Bytes, c.Speed)
	}
	if c.WaitMicros < 0 || c.WaitMicros > 5000000 {
		return false
	}
	select {
	case <-ctx.Done():
		return false
	case <-time.After(time.Duration(c.WaitMicros) * time.Microsecond):
		return true
	}
}
