package main

import (
	"log"
	"os"
	"strconv"
	"time"
	"xpanel.local/shared/agent"
)

func main() {
	port, err := strconv.Atoi(os.Getenv("XP_PORT"))
	if err != nil || port < 1024 || port > 65535 {
		log.Fatal("invalid probe port")
	}
	for {
		start := time.Now()
		resp, err := agent.HTTP.Get("http://127.0.0.1:" + strconv.Itoa(port) + "/health")
		reachable := err == nil && resp.StatusCode == 200
		if resp != nil {
			resp.Body.Close()
		}
		_, err = agent.Post("probe", os.Getenv("XP_PROBE"), agent.Report{Reachable: reachable, Latency: time.Since(start).Milliseconds(), Port: int64(port)})
		if err != nil {
			log.Print("probe: ", err)
		}
		time.Sleep(5 * time.Second)
	}
}
