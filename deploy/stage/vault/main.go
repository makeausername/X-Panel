// Encrypt a bounded PostgreSQL custom-format dump for a staging restore drill.
package main

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"errors"
	"io"
	"os"
)

const limit = 128 << 20

var label = []byte("X-Panel/pg-dump/v1")

func transform(mode string, key, data []byte) ([]byte, error) {
	if len(key) != 32 {
		return nil, errors.New("invalid backup key")
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	a, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, err
	}
	switch mode {
	case "seal":
		if len(data) <= limit && bytes.HasPrefix(data, []byte("PGDMP")) {
			return a.Seal(nil, nil, data, label), nil
		}
	case "open":
		if len(data) <= limit+a.Overhead() {
			return a.Open(nil, nil, data, label)
		}
	}
	return nil, errors.New("invalid backup")
}
func run() error {
	if len(os.Args) != 2 {
		return errors.New("mode required")
	}
	key, err := os.ReadFile("/run/vault-key")
	if err != nil {
		return err
	}
	input, err := io.ReadAll(io.LimitReader(os.Stdin, limit+64))
	if err != nil {
		return err
	}
	result, err := transform(os.Args[1], key, input)
	if err != nil {
		return err
	}
	_, err = os.Stdout.Write(result)
	return err
}
func main() {
	if run() != nil {
		_, _ = os.Stderr.WriteString("备份或解密失败 / Backup or verification failed\n")
		os.Exit(1)
	}
}
