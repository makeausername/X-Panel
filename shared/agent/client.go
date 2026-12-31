package agent

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"time"
)

type Sample struct {
	Batch    string
	UID, Mib int64
	Happened string
}
type Report struct {
	Known                                  map[int64]string
	CpuMs, DiskFree                        int64
	Port, Latency, Memory, Backlog, Device int64
	Build, Token                           string
	Sample
	Revision           int64
	Running, Reachable bool
}
type User struct {
	UID, Remaining, Devices, Speed int64
	Ends                           time.Time
	Credential                     *string
}
type Config struct {
	Delta       bool
	Removed     []int64
	Batch       string
	Speed       int64
	Revision    int64
	Maintenance bool
	Ack         string
	Users       []User
	Samples     []Sample
	Token       string
}

var HTTP = &http.Client{Timeout: 4 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func Post(kind, key string, data Report) (Config, error) {
	var c Config
	base := os.Getenv("XP_ORIGIN")
	u, err := url.Parse(base)
	if err != nil || u.Hostname() != "127.0.0.1" || u.Scheme != "http" || len(key) < 32 {
		return c, errors.New("invalid sandbox target")
	}
	b, err := json.Marshal(data)
	if err != nil {
		return c, err
	}
	req, err := http.NewRequest("POST", base+"/sync/v1/"+kind, bytes.NewReader(b))
	if err != nil {
		return c, err
	}
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Content-Type", "application/json")
	resp, err := HTTP.Do(req)
	if err != nil {
		return c, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return c, errors.New(resp.Status)
	}
	err = json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(&c)
	return c, err
}
