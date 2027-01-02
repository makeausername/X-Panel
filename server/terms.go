package main

import (
	"strconv"
	"strings"
	"time"
	"xpanel.local/server/store"
)

func term(m int64) bool {
	switch m {
	case 1, 3, 6, 12, 24, 36:
		return true
	}
	return false
}
func prices(base, price int64, grid string) (map[int64]int64, bool) {
	out := map[int64]int64{base: price}
	if !term(base) || price < 1 || price > 100000000 || len(grid) > 120 {
		return nil, false
	}
	if grid == "" || grid == "-" {
		return out, true
	}
	for _, entry := range strings.Split(grid, ",") {
		a, b, _ := strings.Cut(strings.TrimSpace(entry), "=")
		m, e := strconv.ParseInt(a, 10, 32)
		n, f := strconv.ParseInt(b, 10, 64)
		if e != nil || f != nil || !term(m) || out[m] != 0 || n < 1 || n > 100000000 {
			return nil, false
		}
		out[m] = n
	}
	return out, true
}
func (r *request) selectTerm(p store.Plan) store.Plan {
	m := r.in.Months
	if m == 0 || m == int64(p.Months) {
		return p
	}
	grid, ok := prices(int64(p.Months), p.Price, p.Grid)
	valid(ok && grid[m] > 0 && !p.Addon && !p.Trial && p.Product == "standard")
	p.Months = int32(m)
	p.Price = grid[m]
	return p
}
func (r *request) saveTerms(id int64) {
	f := r.in
	if f.Grid == "" && f.Product == "" && f.ID != 0 {
		require(r.count("select count(*) from plans where id=$1 and product='standard' and grid='-'", id) == 1, 409, "changed")
		return
	}
	if f.Grid == "" {
		f.Grid = "-"
	}
	if f.Product == "" {
		f.Product = "standard"
	}
	valid(f.Product == "standard" || f.Product == "lifetime" || f.Product == "reset")
	valid(f.IPCap >= 0 && f.IPCap <= 10000 && f.ConnectionCap >= 0 && f.ConnectionCap <= 100000)
	grid, ok := prices(f.Months, f.Price, f.Grid)
	valid(ok)
	require(r.exec(`update plans set grid=$2,product=$3,ip_cap=$4,connection_cap=$5,bind_hwid=$6,shared_speed=$7,
 reset_day=case when $3='lifetime' then -1 else reset_day end where id=$1
 and ($8 or product=$3) and (not addon or $3<>'lifetime') and (addon or $3<>'reset')
 and ($9 or ($3='standard' and not addon and not trial))`, id, f.Grid, f.Product, f.IPCap, f.ConnectionCap, f.BindHWID, f.SharedSpeed, f.ID == 0, len(grid) == 1) == 1, 409, "changed")
}
func orderWindow(kind string) time.Duration {
	if kind == "upgrade" {
		return 15 * time.Minute
	}
	return 30 * time.Minute
}
func prorate(source, target, left, total int64) (int64, int64) {
	total = max(total, 1)
	left = min(total, max(left, 1))
	credit := source * left / total
	return max(1, (target*left+total-1)/total-credit), credit
}
