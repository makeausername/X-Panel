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
		names := strings.Split(strings.TrimPrefix(target, "https://"), ",")
		if err != nil || len(key) != 64 || !strings.HasPrefix(target, "https://") || len(names) > 16 || !agent.Remote(os.Getenv("XP_ORIGIN")) {
			log.Fatal("Invalid probe configuration / 探针配置错误")
		}
		for _, name := range names {
			if !agent.Remote("https://" + name) {
				log.Fatal("Invalid host / 域名错误")
			}
			go observe("https://"+name, key, name, 443)
		}
		select {}
	}
	observe(target, key, "", port)
}
func observe(target, key, name string, port int) {
	for {
		start := time.Now()
		resp, err := agent.HTTP.Get(target + "/health")
		reachable := err == nil && resp.StatusCode == 200
		if resp != nil {
			resp.Body.Close()
		}
		_, err = agent.Post("probe", key, agent.Report{Name: name, Reachable: reachable, Latency: time.Since(start).Milliseconds(), Port: int64(port)})
		if err != nil {
			log.Print("probe: ", err)
		}
		time.Sleep(5 * time.Second)
	}
}
