//go:build !linux && !windows

package main

import "os/exec"

func startWorker(cmd *exec.Cmd) error { return cmd.Start() }
