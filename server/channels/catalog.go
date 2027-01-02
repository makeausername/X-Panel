package channels

import "slices"

var payments = []string{"Epay", "AlipayF2F", "Stripe", "PayPal", "Cryptomus", "Smogate"}
var mailers = []string{"SMTP", "Resend", "SES", "Mailgun", "SendGrid", "Postmark", "Postal", "AlibabaCloud", "Mailchimp"}

func Supports(gateway, mailer string) bool {
	return (gateway == "" || slices.Contains(payments, gateway)) && (mailer == "" || slices.Contains(mailers, mailer))
}

// Relay credentials are supplied by the operator and never serialized in settings.
type RelayConfig struct {
	PaymentOrigin, PaymentKey, Merchant, CheckoutOrigin, CallbackKey, MailOrigin, MailKey string
}

func (c RelayConfig) Bind(gateway, mailer string) (Drivers, error) {
	if !Supports(gateway, mailer) {
		return Drivers{}, ErrRejected
	}
	d := Drivers{Payments: map[string]PaymentProvider{}, Mail: map[string]Mailer{}}
	if gateway != "" {
		p, err := NewPaymentRelay(c.PaymentOrigin, c.PaymentKey, c.Merchant, c.CheckoutOrigin, c.CallbackKey)
		if err != nil {
			return Drivers{}, err
		}
		d.Payments[gateway] = p
	}
	if mailer != "" {
		m, err := NewMailRelay(c.MailOrigin, c.MailKey)
		if err != nil {
			return Drivers{}, err
		}
		d.Mail[mailer] = m
	}
	return d, nil
}
