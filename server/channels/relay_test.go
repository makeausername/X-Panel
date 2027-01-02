package channels

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestRelay(t *testing.T) {
	ctx := t.Context()
	key, secret := strings.Repeat("a", 32), strings.Repeat("b", 32)
	v := Payment{"merchant", "order", "request", "USD", 1350}
	event := Event{v.Merchant, v.OrderID, "reference", "event", "USD", "captured", 1350}
	ts := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+key || r.Method != "POST" {
			t.Error("unexpected authorization")
		}
		id := r.Header.Get("Idempotency-Key")
		if r.URL.Path != "/v1/query" && id != v.RequestID {
			t.Error("missing idempotency")
		}
		out := json.NewEncoder(w)
		switch r.URL.Path {
		case "/v1/checkout":
			var input Payment
			if json.NewDecoder(r.Body).Decode(&input) != nil || input != v {
				t.Error("bad request")
			}
			out.Encode(Checkout{event.Reference, "https://pay.example.invalid/go", time.Now().Add(time.Hour)})
		case "/v1/query":
			out.Encode(event)
		case "/v1/refund":
			e := event
			e.Status = "refunded"
			out.Encode(e)
		case "/v1/mail", "/v1/notifications":
			out.Encode(map[string]string{"DeliveryID": "accepted"})
		default:
			http.Error(w, "unsupported", 404)
		}
	}))
	defer ts.Close()
	p, err := NewPaymentRelay(ts.URL, key, v.Merchant, "https://pay.example.invalid", secret)
	if err != nil {
		t.Fatal(err)
	}
	m, err := NewMailRelay(ts.URL, key)
	if err != nil {
		t.Fatal(err)
	}
	p.client.Transport = ts.Client().Transport
	m.client.Transport = ts.Client().Transport
	n, err := NewNotificationRelay(ts.URL, key)
	if err != nil {
		t.Fatal(err)
	}
	n.client.Transport = ts.Client().Transport
	notice := Notification{v.RequestID, "recipient-01", "renewal", "en-US", "Renewal reminder"}
	if id, err := n.Notify(ctx, notice); err != nil || id != "accepted" {
		t.Fatal("notification")
	}
	notice.Recipient = "https://other.example.invalid"
	if _, err := n.Notify(ctx, notice); err != ErrRejected {
		t.Fatal("recipient must be a routing ID")
	}
	d := Drivers{map[string]PaymentProvider{"sandbox": p}, map[string]Mailer{"relay": m}}
	if _, err = d.Payment("disabled"); err != ErrDisabled {
		t.Fatal("disabled driver")
	}
	provider, err := d.Payment("sandbox")
	if err != nil {
		t.Fatal(err)
	}
	c, err := provider.Create(ctx, v)
	if err != nil || c.Reference != event.Reference {
		t.Fatal("checkout")
	}
	e, err := provider.Query(ctx, c.Reference)
	if err != nil || e != event {
		t.Fatal("query")
	}
	if _, err = provider.Query(ctx, "wrong"); err == nil {
		t.Fatal("reference mismatch")
	}
	if _, err = provider.Refund(ctx, c.Reference, v); err != nil {
		t.Fatal("refund")
	}
	v.Amount++
	if _, err = provider.Refund(ctx, c.Reference, v); err == nil {
		t.Fatal("refund mismatch")
	}
	v.Amount--
	p.checkout = "https://another.example.invalid"
	if _, err = p.Create(ctx, v); err == nil {
		t.Fatal("untrusted checkout URL")
	}
	msg := Mail{v.RequestID, "inbox@example.invalid", "zh-CN", "验证", "测试"}
	if _, err = d.Deliver(ctx, "disabled", msg); err != ErrDisabled {
		t.Fatal("mail not disabled")
	}
	if _, err = d.Deliver(ctx, "relay", msg); err != nil {
		t.Fatal("mail")
	}
	msg.Subject += "\nCc: unexpected"
	if _, err = d.Deliver(ctx, "relay", msg); err != ErrRejected {
		t.Fatal("mail header injection")
	}
	body, _ := json.Marshal(event)
	sign := func(at int64) http.Header {
		stamp := strconv.FormatInt(at, 10)
		mac := hmac.New(sha256.New, []byte(secret))
		mac.Write([]byte(stamp + "."))
		mac.Write(body)
		h := http.Header{}
		h.Set("X-Timestamp", stamp)
		h.Set("X-Signature", hex.EncodeToString(mac.Sum(nil)))
		return h
	}
	now := time.Now().Unix()
	if _, err = Confirm(ctx, p, v, c.Reference, sign(now), body); err != nil {
		t.Fatal("confirmation")
	}
	if _, err = p.Verify(ctx, sign(now-360), body); err == nil {
		t.Fatal("expired")
	}
	if _, err = p.Verify(ctx, sign(now), append(body, ' ')); err == nil {
		t.Fatal("tampering")
	}
	for _, bad := range []string{"http://example.invalid", "https://user@example.invalid", "https://example.invalid/x"} {
		if _, err := NewMailRelay(bad, key); err == nil {
			t.Fatal("invalid service origin")
		}
	}
}
