package channels

import (
	"context"
	"errors"
	"net/http"
	"testing"
)

type fixture struct {
	PaymentProvider
	event Event
	err   error
}

func (f fixture) Verify(context.Context, http.Header, []byte) (Event, error) { return f.event, f.err }
func (f fixture) Query(context.Context, string) (Event, error)               { return f.event, f.err }

type disagreement struct{ fixture }

func (f disagreement) Query(context.Context, string) (Event, error) {
	v := f.event
	v.Amount++
	return v, nil
}
func TestConfirmation(t *testing.T) {
	order := Payment{Merchant: "shop", OrderID: "9", RequestID: "req", Currency: "USD", Amount: 1250}
	event := Event{"shop", "9", "ref", "evt", "USD", "captured", 1250}
	check := func(p PaymentProvider, ok bool) {
		t.Helper()
		_, err := Confirm(t.Context(), p, order, "ref", nil, []byte("test"))
		if (err == nil) != ok {
			t.Fatal("unexpected callback result")
		}
	}
	check(nil, false)
	check(disagreement{fixture{event: event}}, false)
	check(fixture{event: event}, true)
	check(fixture{event: event, err: errors.New("invalid signature")}, false)
	for _, modify := range []func(*Event){
		func(e *Event) { e.Amount++ }, func(e *Event) { e.Currency = "CNY" }, func(e *Event) { e.Status = "pending" }, func(e *Event) { e.Reference = "other" }, func(e *Event) { e.Merchant = "other" }, func(e *Event) { e.OrderID = "other" }, func(e *Event) { e.EventID = "" }} {
		changed := event
		modify(&changed)
		check(fixture{event: changed}, false)
	}
}
