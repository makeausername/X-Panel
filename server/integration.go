package main

import (
	"slices"
	"strings"
)

// Explicitly enable only operations backed by the isolated installation.
func integrationAction(area, action string) bool {
	switch action {
	case "login", "logout", "changePassword", "readNotice", "markRead", "preferences", "forget", "sessions", "mfa", "reply", "close", "reopen":
		return area == "admin" || area == "user"
	}
	if area == "user" {
		switch action {
		case "register", "reset", "closure", "ticket", "appeal", "profile", "feed", "prepareImport", "prepareSubscription", "resetSubscription", "rotateInvite", "claimDays", "revokeDevice", "redeem", "checkin", "quote", "deposit", "requestRefund", "order", "cancel", "balance", "device", "remove", "credential":
			return true
		}
	}
	if area == "admin" {
		if rehearsalAction(area, action) {
			return true
		}
		switch action {
		case "auditTraffic", "channelSetup", "testCode", "businessPolicy", "reconcileStream", "nodeAccess", "shareGroups", "metadata", "cloneNode", "renewNode", "catalog", "batch", "issue", "voidCard", "declineRefund", "settings", "registration", "payments", "plan", "publish", "suspend", "pauseSubscription", "tag", "staff", "disableStaff", "refund", "credit", "article", "articleState", "coupon", "toggleCoupon", "campaign", "node", "maintenance", "revoke", "reconfigure", "incident", "decide", "asset", "snippet", "assetState", "assign", "branding", "rollbackBrand", "policySettings", "schedule", "job", "retryMail", "testDelivery":
			return true
		}
	}
	return false
}

func (r *request) testCode() M {
	allowed(r.edge != "" && r.can(""))
	r.reauth()
	addr := email(r.in.Email)
	purpose := r.in.Purpose
	valid(strings.HasSuffix(addr, "@example.invalid") && (purpose == "register" || purpose == "reset"))
	if purpose == "reset" {
		allowed(r.count("select count(*) from accounts where email=$1 and role='user'", addr) == 1)
	}
	code := random(6)
	r.exec("select pg_advisory_xact_lock(10522)")
	r.exec("delete from mailbox where email=$1 and purpose=$2", addr, purpose)
	r.exec("insert into mailbox(email,purpose,digest,expires) values($1,$2,$3,now()+interval '10 minutes')", addr, purpose, hash(code))
	return M{"secret": code}
}

func (r *request) allowsEdge(name string) bool {
	return name != "" && slices.Contains(strings.Split(r.edge, ","), name)
}

func (r *request) reportHost() string {
	name := r.in.Name
	// v1 agents can only report the original endpoint.
	if name == "" {
		name, _, _ = strings.Cut(r.edge, ",")
	}
	allowed(r.allowsEdge(name))
	return name
}

// Row locks serialise registration with revocation. The configured endpoint
// is never taken from mutable storefront data or an agent request.
func (r *request) enrollEdge(token string) M {
	next := random(32)
	allowed(r.exec("update nodes set enrolled=true,expires=now(),digest=$1,port=443 where name=$2 and digest=$3 and expires>now() and not enrolled and not revoked", hash(next), r.reportHost(), hash(token)) == 1)
	return M{"token": next}
}

func (r *request) edgeProbe() {
	valid(r.in.Port == 443)
	require(r.exec("update nodes set checked=now(),reachable=$1,latency=$2,probe_source='external' where name=$3 and enrolled and not revoked", r.in.Reachable, r.in.Latency, r.reportHost()) == 1, 409, "offline")
}

func (r *request) requireEdge(group string, level int32) {
	if r.edge != "" {
		require(r.count("select count(*) from (select n.id from nodes n where n.name=any(string_to_array($1,',')) and xp_route(n,$2,$3) and "+deliverable+" for share) ready", r.edge, group, level) > 0, 409, "offline")
	}
}

const integrationGrants = `
GRANT UPDATE(native_profiles,native_overflow) ON nodes TO xp_runtime;
GRANT INSERT,UPDATE,DELETE ON stream_slots,speed_slots,traffic_hours TO xp_runtime;
GRANT UPDATE(hardware,client_family,sub_digest,sub_primary,sub_last,sub_window,sub_hits,sub_limited,verified_until,import_session,auto_scope,import_digest,import_feed,import_options,import_until,profile_digest,feed_digest,issued,stream_digest,feed_nonce) ON devices TO xp_runtime;
GRANT INSERT,UPDATE ON referral_days TO xp_runtime;
GRANT INSERT ON mailbox,plans,coupons,orders,ledger,periods,devices,credentials,tickets,replies,nodes,usage_batches,reminders,observations,articles,alerts,wallet_ops,gift_cards,refund_cases,transfers,accesses,incidents,outbox,assets TO xp_runtime;
GRANT UPDATE ON accounts,settings,plans,coupons,orders,periods,credentials,tickets,nodes,articles,alerts,gift_cards,refund_cases,transfers,incidents,tasks,outbox,assets TO xp_runtime;
GRANT DELETE ON mailbox,devices,observations,outbox TO xp_runtime;

GRANT UPDATE(status) ON transactions TO xp_runtime;`
