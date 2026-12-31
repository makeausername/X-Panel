package main

import "golang.org/x/sys/windows"

func resources(dir string) (int64, int64) {
	var free uint64
	p, err := windows.UTF16PtrFromString(dir)
	if err == nil {
		_ = windows.GetDiskFreeSpaceEx(p, &free, nil, nil)
	}
	var created, exited, kernel, user windows.Filetime
	if windows.GetProcessTimes(windows.CurrentProcess(), &created, &exited, &kernel, &user) != nil {
		return 0, int64(free)
	}
	return int64((uint64(kernel.HighDateTime)<<32 + uint64(kernel.LowDateTime) + uint64(user.HighDateTime)<<32 + uint64(user.LowDateTime)) / 10000), int64(free)
}
