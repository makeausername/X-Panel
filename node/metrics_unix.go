//go:build linux || darwin

package main

import "golang.org/x/sys/unix"

func resources(dir string) (int64, int64) {
	var fs unix.Statfs_t
	var r unix.Rusage
	_ = unix.Statfs(dir, &fs)
	_ = unix.Getrusage(unix.RUSAGE_SELF, &r)
	return (r.Utime.Nano() + r.Stime.Nano()) / 1000000, int64(fs.Bavail) * int64(fs.Bsize)
}
