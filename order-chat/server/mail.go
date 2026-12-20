package main

import (
	"context"
	"crypto/tls"
	"encoding/base64"
	"mime"
	"net"
	"net/http"
	"net/mail"
	"net/smtp"
	"os"
	"strings"
	"time"
)

func validAddress(s string) bool {
	a, e := mail.ParseAddress(s)
	return e == nil && a.Address == s && !strings.ContainsAny(s, "\r\n")
}
func smtpReady() bool {
	return os.Getenv("SMTP_ADDR") != "" && validAddress(os.Getenv("SMTP_FROM")) && os.Getenv("SMTP_USER") != "" && secret("SMTP_PASSWORD") != ""
}

// SMTP over implicit TLS. Do not automatically resend after DATA has been submitted.
func (h *live) sendEmail(ctx context.Context, k string) string {
	var v record
	if !smtpReady() || h.db.GetContext(ctx, &v, "SELECT p.* FROM records p JOIN members m ON m.f_id=p.f_owner AND m.f_enabled WHERE p.f_id=? AND p.f_kind='mail' AND p.f_status='发件箱' AND NOT p.f_archived", k) != nil || !validAddress(v.Email) {
		return "failed"
	}
	addr := os.Getenv("SMTP_ADDR")
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return "failed"
	}
	conn, e := tls.DialWithDialer(&net.Dialer{Timeout: 10 * time.Second}, "tcp", addr, &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12})
	if e != nil {
		return "failed"
	}
	return sendSMTP(conn, host, v)
}
func sendSMTP(conn net.Conn, host string, v record) string {
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(30 * time.Second))
	client, e := smtp.NewClient(conn, host)
	if e != nil {
		return "failed"
	}
	defer client.Close()
	from := os.Getenv("SMTP_FROM")
	auth := smtp.PlainAuth("", os.Getenv("SMTP_USER"), secret("SMTP_PASSWORD"), host)
	if client.Auth(auth) != nil || client.Mail(from) != nil || client.Rcpt(v.Email) != nil {
		return "failed"
	}
	w, e := client.Data()
	if e != nil {
		return "failed"
	}
	message := "From: " + from + "\r\nTo: " + v.Email + "\r\nSubject: " + mime.BEncoding.Encode("UTF-8", v.Name) + "\r\nDate: " + time.Now().Format(time.RFC1123Z) + "\r\nMessage-ID: <" + v.ID + "@" + strings.Split(from, "@")[1] + ">\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
	body := base64.StdEncoding.EncodeToString([]byte(v.Note))
	var content strings.Builder
	content.WriteString(message)
	for len(body) > 0 {
		n := min(76, len(body))
		content.WriteString(body[:n] + "\r\n")
		body = body[n:]
	}
	if _, e = w.Write([]byte(content.String())); e != nil {
		return "failed"
	}
	if w.Close() != nil {
		return "unknown"
	}
	client.Quit()
	return "accepted"
}

// Authenticated ingress for a mail relay. Store the external ID with the message atomically.
func (h *live) mailHook(w http.ResponseWriter, r *http.Request) {
	key := secret("INBOUND_MAIL_KEY")
	if r.Method != "POST" || len(key) < 32 || !equal(r.Header.Get("Authorization"), "Bearer "+key) {
		apiError(w, denied)
		return
	}
	var in struct{ ID, From, To, Subject, Text string }
	if body(r, &in) != nil || !validAddress(in.From) || !validAddress(in.To) || blank(in.ID) || blank(in.Subject) || len(in.Text) > 65535 {
		apiError(w, bad)
		return
	}
	u, e := begin(r.Context(), h.db, true)
	if e != nil {
		apiError(w, e)
		return
	}
	defer u.Rollback()
	for _, a := range u.Members {
		if a.Enabled && !a.AI && strings.EqualFold(a.Email, in.To) {
			var found int
			dedup := digest(a.ID + "|" + in.ID)
			if u.one(&found, "SELECT 1 FROM mail_received WHERE fingerprint=?", dedup) {
				jsonOut(w, 200, true)
				return
			}
			v := record{Name: in.Subject, Email: in.From, Owner: a.ID, Kind: "mail", Status: "收件箱", Note: in.Text, Source: "收件网关"}
			u.saveRecord(a, &v, "收件", true)
			u.exec("INSERT INTO mail_received VALUES(?,?)", dedup, v.ID)
			u.exec("UPDATE site SET rev=? WHERE id=1", u.rev)
			if e = u.err; e == nil {
				e = u.Commit()
			}
			if e != nil {
				apiError(w, e)
				return
			}
			h.publish()
			jsonOut(w, 200, true)
			return
		}
	}
	apiError(w, bad)
}
