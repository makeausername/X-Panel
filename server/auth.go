package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base32"
	"encoding/hex"
	"fmt"
	"github.com/pquerna/otp"
	"github.com/pquerna/otp/totp"
	"golang.org/x/crypto/argon2"
	"net/mail"
	"os"
	"path/filepath"
	"strings"
	"time"
)

func validOTP(code, secret string) bool {
	ok, err := totp.ValidateCustom(code, secret, time.Now(), totp.ValidateOpts{Period: 30, Skew: 0, Digits: otp.DigitsSix, Algorithm: otp.AlgorithmSHA1})
	return err == nil && ok
}
func password(raw, salt string) string {
	return salt + ":" + hex.EncodeToString(argon2.IDKey([]byte(raw), []byte(salt), 2, 64*1024, 2, 32))
}
func matches(raw, stored string) bool {
	salt, _, ok := strings.Cut(stored, ":")
	return ok && len(raw) <= 256 && subtle.ConstantTimeCompare([]byte(password(raw, salt)), []byte(stored)) == 1
}
func language(s string) string {
	if s == "en-US" {
		return s
	}
	return "zh-CN"
}
func email(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	e, err := mail.ParseAddress(s)
	valid(err == nil && e.Address == s && len(s) <= 200)
	return s
}
func (r *request) login(uid int64) {
	r.me.ID = uid
	r.session = random(32)
	r.exec("insert into sessions(digest,uid,area,expires) values($1,$2,$3,now()+interval '24 hours')", hash(r.session), uid, r.area)
	r.event(uid, "login", "")
}
func (r *request) reauth() {
	var stored string
	check(r.row("select pass_hash from accounts where id=$1", r.me.ID).Scan(&stored))
	require(matches(r.in.Password, stored), 403, "password")
}
func (r *request) command() M {
	f := r.in
	switch r.action {
	case "logout":
		raw, _ := r.c.Cookie("xp_" + r.area)
		r.exec("delete from sessions where digest=$1", hash(raw))
		r.session = "-"
		return nil
	case "setup", "prepare":
		allowed(r.area == "admin" && hash(f.Key) == hash(r.setup))
		r.exec("select pg_advisory_xact_lock(10521)")
		require(r.count("select count(*) from accounts where role='owner'") == 0, 409, "conflict")
		addr := email(f.Email)
		h := hmac.New(sha256.New, []byte(r.setup))
		h.Write([]byte("totp:" + addr))
		secret := base32.StdEncoding.EncodeToString(h.Sum(nil)[:20])
		if r.action == "prepare" {
			return M{"secret": secret}
		}
		valid(len(f.Password) >= 10 && len(f.Password) <= 256)
		require(validOTP(f.Code, secret), 403, "otp")
		backup := random(12)
		uid := r.count("insert into accounts(email,pass_hash,role,mfa,recovery,lang) values($1,$2,'owner',$3,$4,$5) returning id", addr, password(f.Password, random(16)), secret, hash(backup), language(f.Lang))
		r.login(uid)
		return M{"secret": backup}
	case "code":
		allowed(r.area == "user" && (f.Purpose == "register" || f.Purpose == "reset" || f.Purpose == "changeEmail" && r.me.ID > 0))
		addr := email(f.Email)
		code := random(5)
		r.exec("select pg_advisory_xact_lock(10522)")
		purpose := f.Purpose
		if purpose == "changeEmail" {
			purpose = fmt.Sprintf("changeEmail/%d", r.me.ID)
		}
		r.exec("delete from mailbox where email=$1 and purpose=$2", addr, purpose)
		r.exec("insert into mailbox(email,purpose,digest,expires) values($1,$2,$3,now()+interval '10 minutes')", addr, purpose, hash(code))
		// Local-only mailbox. Never return reset credentials to an unauthenticated browser.
		check(os.MkdirAll(filepath.Dir(os.Getenv("XP_INBOX")), 0700))
		check(os.WriteFile(os.Getenv("XP_INBOX"), []byte(addr+" "+f.Purpose+" "+code+"\n"), 0600))
		return nil
	case "register", "reset":
		allowed(r.area == "user")
		addr := email(f.Email)
		valid(len(f.Password) >= 10 && len(f.Password) <= 256)
		require(r.exec("delete from mailbox where email=$1 and purpose=$2 and digest=$3 and expires>now()", addr, r.action, hash(f.Code)) == 1, 403, "otp")
		pass := password(f.Password, random(16))
		if r.action == "reset" {
			uid := r.count("update accounts set pass_hash=$1 where email=$2 and role='user' returning id", pass, addr)
			r.exec("delete from sessions where uid=$1", uid)
			r.event(uid, "reset", "")
			return nil
		}
		allowed(r.count("select count(*) from settings where registration and exists(select 1 from accounts where role='owner')") == 1)
		require(r.count("select count(*) from settings where not signup_invite or exists(select 1 from accounts where id=$1 and role='user' and not suspended)", f.UID) == 1, 403, "inviteRequired")
		var policy string
		check(r.row("select policy || policy_en from settings").Scan(&policy))
		valid(policy == "" || f.Accepted)
		uid := r.count(`insert into accounts(email,pass_hash,role,lang,invited_by) values($1,$2,'user',$3,(select id from accounts where role='user' and id=$4)) returning id`, addr, pass, language(f.Lang), f.UID)
		r.exec("update accounts set segment=(select signup_group from settings) where id=$1", uid)
		if f.Accepted {
			r.exec("update accounts set policy_accepted=now(),policy_version=$1 where id=$2", hash(policy), uid)
		}
		r.login(uid)
		return nil
	case "login":
		addr := email(f.Email)
		var uid int64
		var pass, secret, backup string
		var step int64
		err := r.row("select id,pass_hash,mfa,recovery,last_step from accounts where email=$1 and (role='user')=$2 and (role='user' or not suspended) for update", addr, r.area == "user").Scan(&uid, &pass, &secret, &backup, &step)
		require(err == nil && matches(f.Password, pass), 403, "login")
		if secret != "" || r.area == "admin" {
			now := time.Now().Unix() / 30
			if backup != "" && hash(f.Code) == backup {
				r.exec("update accounts set recovery='' where id=$1", uid)
			} else {
				require(secret != "" && step < now && validOTP(f.Code, secret), 403, "otp")
				r.exec("update accounts set last_step=$1 where id=$2", now, uid)
			}
		}
		r.login(uid)
		return nil
	}
	require(r.me.ID > 0, 401, "login")
	uid := r.me.ID
	switch r.action {
	case "changeEmail", "changePassword":
		r.reauth()
		if r.action == "changeEmail" {
			allowed(r.area == "user")
			addr := email(f.Email)
			require(r.exec("delete from mailbox where email=$1 and purpose=$3 and digest=$2 and expires>now()", addr, hash(f.Code), fmt.Sprintf("changeEmail/%d", uid)) == 1, 403, "otp")
			r.exec("update accounts set email=$1 where id=$2", addr, uid)
		} else {
			valid(len(f.NewPassword) >= 10 && len(f.NewPassword) <= 256 && f.NewPassword != f.Password)
			r.exec("update accounts set pass_hash=$1 where id=$2", password(f.NewPassword, random(16)), uid)
		}
		r.exec("delete from sessions where uid=$1", uid)
		r.event(uid, r.action, "")
		r.login(uid)
	case "readNotice":
		r.exec("update accounts set notice_read=$1 where id=$2 and $1=(select notice_version from settings)", f.Revision, uid)
	case "markRead":
		r.exec("update accounts set read_until=coalesce((select max(id) from events where uid=$1),0) where id=$1", uid)
	case "preferences":
		_, err := time.LoadLocation(f.Zone)
		valid(err == nil && f.Zone != "")
		r.exec("update accounts set lang=$1,zone=$2,marketing=$3 where id=$4", language(f.Lang), f.Zone, f.Marketing, uid)
	case "closure":
		allowed(r.area == "user")
		r.reauth()
		r.exec("update accounts set closure_requested=$1 where id=$2", f.Enabled, uid)
	case "forget":
		valid(r.exec("delete from sessions where uid=$1 and sid=$2", uid, f.ID) == 1)
	case "sessions":
		r.reauth()
		r.exec("delete from sessions where uid=$1", uid)
		r.session = "-"
	case "mfa":
		r.reauth()
		if f.Secret == "" {
			key, err := totp.Generate(totp.GenerateOpts{Issuer: "X-Panel", AccountName: r.me.Email})
			check(err)
			return M{"secret": key.Secret}
		}
		valid(len(f.Secret) == 32 && validOTP(f.Code, f.Secret))
		backup := random(12)
		r.exec("update accounts set mfa=$1,recovery=$2 where id=$3", f.Secret, hash(backup), uid)
		r.exec("delete from sessions where uid=$1", uid)
		r.login(uid)
		return M{"secret": backup}
	case "ticket", "reply", "close", "reopen":
		return r.ticket()
	default:
		if r.area == "user" {
			return r.userCommand()
		}
		return r.adminCommand()
	}
	return nil
}
func (r *request) ticket() M {
	f := r.in
	allowed(r.area == "user" || r.can("support"))
	if r.area == "user" {
		allowed(!f.Internal)
	}
	id := f.ID
	if r.action == "ticket" {
		allowed(r.area == "user")
		valid(len(f.Name) > 0 && len(f.Name) <= 200)
		id = r.count("insert into tickets(uid,subject) values($1,$2) returning id", r.me.ID, f.Name)
	}
	owner := r.count("select uid from tickets where id=$1 for update", id)
	allowed(owner == r.me.ID || r.area == "admin")
	status := "open"
	if r.action == "close" {
		status = "closed"
	} else if r.action != "reopen" {
		valid(len(strings.TrimSpace(f.Text)) > 0 && len(f.Text) <= 6000)
		valid(len(f.Attachment) <= 8192 && !strings.ContainsRune(f.Attachment, 0))
		r.exec("insert into replies(ticket,uid,body,internal,attachment) values($1,$2,$3,$4,$5)", id, r.me.ID, f.Text, f.Internal, f.Attachment)
		if f.Internal {
			return nil
		}
		if r.area == "admin" {
			status = "answered"
			r.event(owner, "reply", fmt.Sprint(id))
		}
	}
	r.exec("update tickets set status=$1,updated=now() where id=$2", status, id)
	return M{"id": id}
}
