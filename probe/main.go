package main

import (
	"log"
	"os"
	"strconv"
	"strings"
	"time"
	"xpanel.local/shared/agent"
)

func main() {
	port, err := strconv.Atoi(os.Getenv("XP_PORT"))
	if err != nil || port < 1024 || port > 65535 {
		log.Fatal("invalid probe port")
	}
	target := "http://127.0.0.1:" + strconv.Itoa(port)
	key := os.Getenv("XP_PROBE")
	if os.Getenv("XP_LINK") == "https" {
		target = os.Getenv("XP_TARGET")
		b, err := os.ReadFile("/run/probe-key")
		key = strings.TrimSpace(string(b))
		if err != nil || len(key) != 64 || !agent.Remote(target) || !agent.Remote(os.Getenv("XP_ORIGIN")) {
			log.Fatal("Invalid probe configuration / 探针配置错误")
		}
		port = 443
	}
	for {
		start := time.Now()
		resp, err := agent.HTTP.Get(target + "/health")
		reachable := err == nil && resp.StatusCode == 200
		if resp != nil {
			resp.Body.Close()
		}
		_, err = agent.Post("probe", key, agent.Report{Reachable: reachable, Latency: time.Since(start).Milliseconds(), Port: int64(port)})
		if err != nil {
			log.Print("probe: ", err)
		}
		time.Sleep(5 * time.Second)
	}
}
