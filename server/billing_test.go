package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestCalendarAnchor(t *testing.T) {
	for _, tt := range []struct {
		day      string
		months   int
		anchor   int
		expected string
	}{
		{"2027-01-31", 1, 31, "2027-02-28"}, {"2027-02-28", 1, 31, "2027-03-31"}, {"2028-01-31", 1, 31, "2028-02-29"}, {"2028-02-29", 12, 29, "2029-02-28"}, {"2027-12-31", 3, 31, "2028-03-31"},
	} {
		start, err := time.Parse(time.DateOnly, tt.day)
		if err != nil {
			t.Fatal(err)
		}
		if got := nextMonth(start, tt.months, tt.anchor).Format(time.DateOnly); got != tt.expected {
			t.Errorf("%s: %s", tt.day, got)
		}
	}
}
func TestDiscountInMinorUnits(t *testing.T) {
	for _, c := range [][3]int64{{1, 95, 1}, {101, 50, 51}, {1500, 20, 1200}, {100000000, 95, 5000000}} {
		if discount(c[0], c[1]) != c[2] {
			t.Fail()
		}
	}
}
func TestScopeBeforeDatabase(t *testing.T) {
	a := app{origin: "http://127.0.0.1:4285"}
	h := a.router()
	for _, tc := range []struct{ host, origin, header string }{
		{"other.invalid", "http://127.0.0.1:4285", "local"}, {"127.0.0.1:4285", "http://other.invalid", "local"}, {"127.0.0.1:4285", "", ""},
	} {
		req := httptest.NewRequest(http.MethodPost, "http://"+tc.host+"/api/admin/action/setup", strings.NewReader("{}"))
		req.Header.Set("Origin", tc.origin)
		req.Header.Set("X-Panel", tc.header)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		if w.Code != 403 {
			t.Fatal(w.Code)
		}
	}
}
func TestPassword(t *testing.T) {
	h := password("sample1", "0123456789abcdef")
	if !matches("sample1", h) || matches("sample2", h) || matches("sample1", "") {
		t.Fatal("verification")
	}
}
