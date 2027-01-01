package main

import (
	"bytes"
	"crypto/rand"
	"testing"
)

func TestVault(t *testing.T) {
	key := make([]byte, 32)
	rand.Read(key)
	src := []byte("PGDMP-test")
	sealed, err := transform("seal", key, src)
	if err != nil {
		t.Fatal(err)
	}
	got, err := transform("open", key, sealed)
	if err != nil || !bytes.Equal(got, src) {
		t.Fatal("restore")
	}
	sealed[0] ^= 1
	if _, err := transform("open", key, sealed); err == nil {
		t.Fatal("tampered backup")
	}
}
