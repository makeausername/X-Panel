package agent

import (
	"testing"
	"time"
)

func TestLargePartitionSwitch(t *testing.T) {
	now := time.Now()
	old := make([]User, 100000)
	for i := range old {
		old[i] = User{UID: int64(i + 1), Remaining: 1, Ends: now}
	}
	current := append([]User(nil), old[1:]...)
	current[1].Remaining = 2
	diff, replaced := Differences(current, Summary(old))
	if len(diff) > 800 || len(replaced) != 2 {
		t.Fatal(len(diff), replaced)
	}
	next, e := Apply(old, Config{Delta: true, Users: diff, Replace: replaced})
	if e != nil || len(next) != len(current) || next[0].UID != 2 || next[1].Remaining != 2 {
		t.Fatal("bad delta")
	}
	if _, e = Apply(next, Config{Delta: true, Replace: []int{256}}); e == nil {
		t.Fatal("invalid partition")
	}
}
func TestReconcile(t *testing.T) {
	u := User{UID: 1, Remaining: 2, Ends: time.Now().Add(time.Hour)}
	v := u
	v.UID = 2
	w := u
	w.UID = 3
	old := []User{u, v}
	changed, removed := Changes([]User{u, w}, Inventory(old))
	if len(changed) != 1 || changed[0].UID != 3 || len(removed) != 1 || removed[0] != 2 {
		t.Fatal("unexpected delta")
	}
	fresh, e := Apply(old, Config{Delta: true, Users: changed, Removed: removed})
	if e != nil || len(fresh) != 2 || fresh[1].UID != 3 || old[1].UID != 2 {
		t.Fatal("apply failed")
	}
	empty, e := Apply(fresh, Config{})
	if e != nil || len(empty) != 0 {
		t.Fatal("full reset failed")
	}
}
