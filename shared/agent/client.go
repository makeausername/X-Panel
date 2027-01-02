package agent

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"
)

type Sample struct {
	Batch    string
	UID, Mib int64
	Happened string
}
type Receipt struct {
	Batch string
	Bytes int64
}
type Report struct {
	Stamp                                  string    `json:",omitempty"`
	Receipts                               []Receipt `json:",omitempty"`
	Summary                                []string  `json:",omitempty"`
	Flow, Source                           string    `json:",omitempty"`
	Transport                              string    `json:",omitempty"`
	Unresolved                             []string  `json:",omitempty"`
	XraySet, BoxSet                        string    `json:",omitempty"`
	Connections                            int       `json:",omitempty"`
	Bytes                                  int64     `json:",omitempty"`
	Name                                   string    `json:"name,omitempty"`
	Known                                  map[int64]string
	CpuMs, DiskFree                        int64
	Port, Latency, Memory, Backlog, Device int64
	Direction                              string `json:",omitempty"`
	Build, Token                           string
	NativeKey                              string `json:",omitempty"`
	NativeSID                              string `json:",omitempty"`
	AppliedSet                             string `json:",omitempty"`
	Sample
	Revision           int64
	Running, Reachable bool
}
type User struct {
	UID, Remaining, Devices, Speed int64
	Ends                           time.Time
	Credential                     *string
	DeviceKeys                     map[int64]string `json:"deviceKeys,omitempty"`
}
type Native struct{ Raw, Vision, Proof string }

type Config struct {
	Stamp        string   `json:",omitempty"`
	Unchanged    bool     `json:",omitempty"`
	BatchAck     []string `json:",omitempty"`
	BatchSupport bool     `json:",omitempty"`
	Replace      []int    `json:",omitempty"`
	WaitMicros   int64    `json:",omitempty"`
	Resolved     []string `json:",omitempty"`
	Native       []Native `json:",omitempty"`
	NativeSet    string   `json:",omitempty"`
	Scope        int64    `json:",omitempty"`
	Bytes        int64    `json:",omitempty"`
	Delta        bool
	Removed      []int64
	Batch        string
	Speed        int64
	Revision     int64
	Maintenance  bool
	Ack          string
	Users        []User
	Samples      []Sample
	Token        string
}

var HTTP = &http.Client{Timeout: 4 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

var hostName = regexp.MustCompile(`^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$`)

func Remote(origin string) bool {
	h, ok := strings.CutPrefix(origin, "https://")
	return ok && len(h) <= 253 && hostName.MatchString(h)
}

func target(base string) bool {
	if os.Getenv("XP_LINK") == "https" {
		return Remote(base)
	}
	u, err := url.Parse(base)
	return os.Getenv("XP_LINK") == "" && err == nil && u.Hostname() == "127.0.0.1" && u.Scheme == "http" && u.User == nil && u.Path == "" && u.RawQuery == "" && u.Fragment == ""
}

func Post(kind, key string, data Report) (Config, error) {
	var c Config
	base := os.Getenv("XP_ORIGIN")
	if !target(base) || len(key) < 32 {
		return c, errors.New("invalid sync target / 同步地址错误")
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
	err = json.NewDecoder(io.LimitReader(resp.Body, 64<<20)).Decode(&c)
	return c, err
}
