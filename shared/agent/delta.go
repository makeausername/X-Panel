package agent

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"sort"
)

func finger(u User) string {
	b, _ := json.Marshal(u)
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:12])
}
func Inventory(users []User) map[int64]string {
	if len(users) == 0 || len(users) > 10000 {
		return nil
	}
	out := make(map[int64]string, len(users))
	for _, u := range users {
		out[u.UID] = finger(u)
	}
	return out
}
func Changes(users []User, known map[int64]string) ([]User, []int64) {
	if len(known) == 0 {
		return users, nil
	}
	changed := []User{}
	for _, u := range users {
		if known[u.UID] != finger(u) {
			changed = append(changed, u)
		}
		delete(known, u.UID)
	}
	removed := make([]int64, 0, len(known))
	for uid := range known {
		removed = append(removed, uid)
	}
	return changed, removed
}

// Large inventories exchange fixed-size digests. Each changed partition
// is replaced in full so deletions don't require per-user tombstones.
const Partitions = 256

func Summary(users []User) []string {
	var data [Partitions][]byte
	for _, u := range users {
		p := u.UID % Partitions
		if p < 0 {
			return nil
		}
		data[p] = append(data[p], finger(u)...)
	}
	sums := make([]string, Partitions)
	for i, b := range data {
		h := sha256.Sum256(b)
		sums[i] = hex.EncodeToString(h[:16])
	}
	return sums
}
func Differences(users []User, prev []string) ([]User, []int) {
	if len(prev) != Partitions {
		return users, nil
	}
	var updated [Partitions]bool
	var replace []int
	for i, s := range Summary(users) {
		if prev[i] != s {
			updated[i] = true
			replace = append(replace, i)
		}
	}
	var changed []User
	for _, u := range users {
		if updated[u.UID%Partitions] {
			changed = append(changed, u)
		}
	}
	return changed, replace
}
func Apply(users []User, cfg Config) ([]User, error) {
	m := map[int64]User{}
	if cfg.Delta {
		var replaced [Partitions]bool
		for _, p := range cfg.Replace {
			if p < 0 || p >= Partitions || replaced[p] {
				return nil, errors.New("invalid partition")
			}
			replaced[p] = true
		}
		for _, u := range users {
			if u.UID <= 0 {
				return nil, errors.New("invalid local user")
			}
			if replaced[u.UID%Partitions] {
				continue
			}
			m[u.UID] = u
		}
		for _, id := range cfg.Removed {
			delete(m, id)
		}
	}
	for _, u := range cfg.Users {
		if u.UID <= 0 || u.Remaining <= 0 || u.Ends.IsZero() {
			return nil, errors.New("invalid user")
		}
		m[u.UID] = u
	}
	out := make([]User, 0, len(m))
	for _, u := range m {
		out = append(out, u)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].UID < out[j].UID })
	return out, nil
}
