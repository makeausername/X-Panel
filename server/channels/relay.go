package channels

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/mail"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Only the operator can configure a relay. No user-provided destinations,
// implicit default provider, redirects or automatic retries of money movements.
var (
	ErrDisabled = errors.New("channel unavailable")
	ErrRejected = errors.New("channel request rejected")
	ErrUnknown  = errors.New("delivery not confirmed")
	idPattern   = regexp.MustCompile("^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$")
)

type Drivers struct {
	Payments map[string]PaymentProvider
	Mail     map[string]Mailer
}

func (d Drivers) Payment(name string) (PaymentProvider, error) {
	p := d.Payments[name]
	if name == "" || p == nil {
		return nil, ErrDisabled
	}
	return p, nil
}
func (d Drivers) Deliver(ctx context.Context, name string, m Mail) (string, error) {
	p := d.Mail[name]
	if name == "" || p == nil {
		return "", ErrDisabled
	}
	if !validMail(m) {
		return "", ErrRejected
	}
	id, err := p.Send(ctx, m)
	if err != nil {
		return "", err
	}
	if !idPattern.MatchString(id) {
		return "", ErrUnknown
	}
	return id, nil
}

type relay struct {
	origin, key string
	client      http.Client
}

func originOK(s string) bool {
	u, err := url.Parse(s)
	return err == nil && u.Scheme == "https" && u.Hostname() != "" && s == "https://"+u.Host
}
func newRelay(origin, key string) (relay, error) {
	if !originOK(origin) || len(key) < 32 || strings.ContainsAny(key, " \r\n\t") {
		return relay{}, ErrRejected
	}
	return relay{origin, key, http.Client{Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}, nil
}
func (r *relay) post(ctx context.Context, path, id string, input, output any) error {
	data, err := json.Marshal(input)
	if err != nil || len(data) > 65536 {
		return ErrRejected
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, r.origin+path, bytes.NewReader(data))
	if err != nil {
		return ErrRejected
	}
	req.Header.Set("Authorization", "Bearer "+r.key)
	req.Header.Set("Content-Type", "application/json")
	if id != "" {
		req.Header.Set("Idempotency-Key", id)
	}
	resp, err := r.client.Do(req)
	if err != nil {
		return ErrUnknown
	}
	defer resp.Body.Close()
	b, err := io.ReadAll(io.LimitReader(resp.Body, 65537))
	if err != nil || resp.StatusCode < 200 || resp.StatusCode >= 300 || len(b) > 65536 || json.Unmarshal(b, output) != nil {
		return ErrUnknown
	}
	return nil
}

type MailRelay struct{ relay }

func NewMailRelay(origin, key string) (*MailRelay, error) {
	r, err := newRelay(origin, key)
	if err != nil {
		return nil, err
	}
	return &MailRelay{r}, nil
}
func validMail(m Mail) bool {
	a, err := mail.ParseAddress(m.To)
	return err == nil && a.Address == m.To && len(m.To) <= 254 && idPattern.MatchString(m.ID) &&
		(m.Locale == "zh-CN" || m.Locale == "en-US") && len(m.Subject) > 0 && len(m.Subject) <= 512 &&
		!strings.ContainsAny(m.Subject+m.To, "\r\n\x00") && len(m.Text) > 0 && len(m.Text) <= 48000
}
func (m *MailRelay) Send(ctx context.Context, msg Mail) (string, error) {
	if !validMail(msg) {
		return "", ErrRejected
	}
	var out struct{ DeliveryID string }
	if err := m.post(ctx, "/v1/mail", msg.ID, msg, &out); err != nil {
		return "", err
	}
	if !idPattern.MatchString(out.DeliveryID) {
		return "", ErrUnknown
	}
	return out.DeliveryID, nil
}

type PaymentRelay struct {
	relay
	merchant, checkout, callbackKey string
}

func NewPaymentRelay(origin, key, merchant, checkoutOrigin, callbackKey string) (*PaymentRelay, error) {
	r, err := newRelay(origin, key)
	if err != nil || !originOK(checkoutOrigin) || !idPattern.MatchString(merchant) || len(callbackKey) < 32 || callbackKey == key {
		return nil, ErrRejected
	}
	return &PaymentRelay{r, merchant, checkoutOrigin, callbackKey}, nil
}
func (p *PaymentRelay) valid(v Payment) bool {
	return v.Merchant == p.merchant && v.Amount > 0 && (v.Currency == "CNY" || v.Currency == "USD") && idPattern.MatchString(v.OrderID) && idPattern.MatchString(v.RequestID)
}
func (p *PaymentRelay) validEvent(e Event) bool {
	return p.valid(Payment{e.Merchant, e.OrderID, e.EventID, e.Currency, e.Amount}) && idPattern.MatchString(e.Reference) &&
		(e.Status == "captured" || e.Status == "pending" || e.Status == "refunded" || e.Status == "failed")
}
func (p *PaymentRelay) Create(ctx context.Context, v Payment) (Checkout, error) {
	if !p.valid(v) {
		return Checkout{}, ErrRejected
	}
	var out Checkout
	if err := p.post(ctx, "/v1/checkout", v.RequestID, v, &out); err != nil {
		return Checkout{}, err
	}
	u, err := url.Parse(out.RedirectURL)
	if err != nil || u.User != nil || u.Scheme+"://"+u.Host != p.checkout || !idPattern.MatchString(out.Reference) || !out.Expires.After(time.Now()) {
		return Checkout{}, ErrUnknown
	}
	return out, nil
}
func (p *PaymentRelay) Query(ctx context.Context, ref string) (Event, error) {
	if !idPattern.MatchString(ref) {
		return Event{}, ErrRejected
	}
	var e Event
	if err := p.post(ctx, "/v1/query", "", struct{ Merchant, Reference string }{p.merchant, ref}, &e); err != nil {
		return Event{}, err
	}
	if !p.validEvent(e) || e.Reference != ref {
		return Event{}, ErrUnknown
	}
	return e, nil
}
func (p *PaymentRelay) Refund(ctx context.Context, ref string, v Payment) (Event, error) {
	if !idPattern.MatchString(ref) || !p.valid(v) {
		return Event{}, ErrRejected
	}
	var e Event
	if err := p.post(ctx, "/v1/refund", v.RequestID, struct {
		Payment
		Reference string
	}{v, ref}, &e); err != nil {
		return Event{}, err
	}
	if !p.validEvent(e) || e.Reference != ref || e.OrderID != v.OrderID || e.Amount != v.Amount || e.Currency != v.Currency || e.Status != "refunded" {
		return Event{}, ErrUnknown
	}
	return e, nil
}
func (p *PaymentRelay) Verify(ctx context.Context, h http.Header, body []byte) (Event, error) {
	if ctx.Err() != nil || len(body) == 0 || len(body) > 65536 || len(h.Values("X-Timestamp")) != 1 || len(h.Values("X-Signature")) != 1 {
		return Event{}, ErrUnconfirmed
	}
	stamp := h.Get("X-Timestamp")
	t, err := strconv.ParseInt(stamp, 10, 64)
	now := time.Now().Unix()
	if err != nil || t < now-300 || t > now+300 {
		return Event{}, ErrUnconfirmed
	}
	sig, err := hex.DecodeString(h.Get("X-Signature"))
	mac := hmac.New(sha256.New, []byte(p.callbackKey))
	mac.Write([]byte(stamp + "."))
	mac.Write(body)
	var e Event
	if err != nil || !hmac.Equal(mac.Sum(nil), sig) || json.Unmarshal(body, &e) != nil || !p.validEvent(e) {
		return Event{}, ErrUnconfirmed
	}
	return e, nil
}

type Notification struct{ ID, Recipient, Kind, Locale, Text string }
type Notifier interface {
	Notify(context.Context, Notification) (string, error)
}
type NotificationRelay struct{ relay }

func NewNotificationRelay(origin, key string) (*NotificationRelay, error) {
	r, err := newRelay(origin, key)
	if err != nil {
		return nil, err
	}
	return &NotificationRelay{r}, nil
}
func (r *NotificationRelay) Notify(ctx context.Context, n Notification) (string, error) {
	if r == nil {
		return "", ErrDisabled
	}
	if !idPattern.MatchString(n.ID) || !idPattern.MatchString(n.Recipient) || !idPattern.MatchString(n.Kind) ||
		(n.Locale != "zh-CN" && n.Locale != "en-US") || strings.TrimSpace(n.Text) == "" || len(n.Text) > 8192 {
		return "", ErrRejected
	}
	var out struct{ DeliveryID string }
	if err := r.post(ctx, "/v1/notifications", n.ID, n, &out); err != nil {
		return "", err
	}
	if !idPattern.MatchString(out.DeliveryID) {
		return "", ErrUnknown
	}
	return out.DeliveryID, nil
}
