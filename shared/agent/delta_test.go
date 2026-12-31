package agent

import (
	"testing"
	"time"
)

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
