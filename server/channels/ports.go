// Package channels defines the provider boundary. No external gateway is
// selected by default. Implementations must use sandbox accounts in staging.
package channels

import (
	"context"
	"errors"
	"net/http"
	"time"
)

type Mail struct {
	ID, To, Locale, Subject, Text string
}
type Mailer interface {
	Send(context.Context, Mail) (deliveryID string, err error)
}

// Amount is expressed in minor units of Currency. RequestID must be stable
// across timeouts, including retries of refunds and checkout creation.
type Payment struct {
	Merchant, OrderID, RequestID, Currency string
	Amount                                 int64
}
type Checkout struct {
	Reference, RedirectURL string
	Expires                time.Time
}
type Event struct {
	Merchant, OrderID, Reference, EventID, Currency, Status string
	Amount                                                  int64
}
type PaymentProvider interface {
	Create(context.Context, Payment) (Checkout, error)
	Verify(context.Context, http.Header, []byte) (Event, error)
	Query(context.Context, string) (Event, error)
	Refund(ctx context.Context, originalReference string, refund Payment) (Event, error)
}

var ErrUnconfirmed = errors.New("payment not confirmed")

// Verify before opening a database transaction. The caller must lock and
// recheck the order and deduplicate both EventID and Reference on commit.
func Confirm(ctx context.Context, p PaymentProvider, order Payment, reference string, headers http.Header, body []byte) (Event, error) {
	if p == nil || len(body) == 0 || len(body) > 65536 || reference == "" || order.Merchant == "" || order.OrderID == "" || order.Amount <= 0 || order.Currency == "" {
		return Event{}, ErrUnconfirmed
	}
	e, err := p.Verify(ctx, headers, body)
	if err != nil || e.EventID == "" || e.Status != "captured" || e.Reference != reference || e.OrderID != order.OrderID || e.Merchant != order.Merchant || e.Amount != order.Amount || e.Currency != order.Currency {
		return Event{}, ErrUnconfirmed
	}
	current, err := p.Query(ctx, reference)
	if err != nil || current.Status != "captured" || current.Merchant != order.Merchant || current.OrderID != order.OrderID || current.Currency != order.Currency || current.Amount != order.Amount || current.Reference != reference {
		return Event{}, ErrUnconfirmed
	}
	return e, nil
}

type Licensing interface {
	// Only the public identity and product version cross this boundary.
	Fetch(ctx context.Context, instance, version string) (signedGrant string, err error)
}
