//go:build !windows && !linux && !darwin

package main

func resources(string) (int64, int64) { return 0, 0 }
