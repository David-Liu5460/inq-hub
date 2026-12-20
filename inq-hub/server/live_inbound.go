//go:build live

package main

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"strconv"
	"strings"
)

type incoming struct {
	Channel, External, Name, Text, Event string
	At                                   int64
	Guest                                []byte
	Opt                                  *bool
	Review, Rating                       string
}

func (u *unit) subscription(contact, source string, enabled bool, t int64) {
	if enabled {
		u.exec("INSERT INTO subscriptions VALUES(?,?,?,0) ON DUPLICATE KEY UPDATE agreed_at=?,source=?,revoked_at=0", contact, t, source, t, source)
	} else {
		u.exec("UPDATE subscriptions SET revoked_at=? WHERE contact_id=?", t, contact)
	}
}
func (h *live) ingest(ctx context.Context, x incoming) error {
	if x.Event == "" || x.External == "" || len(x.External) > 254 || len([]rune(x.Text)) > 4000 {
		return bad
	}
	u, e := begin(ctx, h.db, true)
	if e != nil {
		return e
	}
	defer u.Rollback()
	ch := find(u.Channels, x.Channel)
	if ch == nil || !ch.Enabled {
		return denied
	}
	guest := x.Guest != nil
	if guest != (ch.Platform == "聊天插件") {
		return denied
	}
	t := now()
	key := fmt.Sprintf("%x", digest(x.Event))
	actor := ch.ID
	if guest {
		actor = fmt.Sprintf("web:%x", x.Guest)
	}
	content := encoded([]any{x.External, x.Text, x.Review, x.Rating, x.Opt})
	if done, err := u.duplicate(actor, key, content); err != nil || done != nil {
		return err
	}
	var existing string
	if guest {
		u.one(&existing, "SELECT contact_id FROM guest_sessions WHERE token=? AND expires>?", x.Guest, t)
	} else {
		u.one(&existing, "SELECT contact_id FROM identities WHERE channel_id=? AND remote_id=?", ch.ID, x.External)
	}
	if u.err != nil {
		return u.err
	}
	if existing == "" && (blank(x.Name) || len([]rune(x.Name)) > 120 || x.Review != "" || blank(x.Text)) {
		return bad
	}
	if existing != "" {
		u.contactByID(existing)
		if len(u.Contacts) == 0 || u.Contacts[0].Channel != ch.ID {
			return denied
		}
	}
	if x.Review != "" {
		if !guest || !in(x.Rating, "1", "2", "3", "4", "5") {
			return denied
		}
		u.rows(&u.Items, "SELECT i.* FROM items i JOIN chats c ON c.f_id=i.related_chat WHERE i.f_id=? AND i.f_kind='review' AND c.f_contact=?", x.Review, existing)
		if len(u.Items) != 1 || u.Items[0].Fields["Rating"] != "" {
			return denied
		}
		u.track()
		u.Items[0].Fields["Rating"] = x.Rating
		u.Items[0].Fields["Text"] = x.Text
		if e = u.flush(); e != nil {
			return e
		}
	} else {
		u.rows(&u.Chats, "SELECT * FROM chats WHERE active_contact=?", existing)
		u.rows(&u.Flows, "SELECT * FROM flows WHERE f_enabled=1 AND f_channel IN ('',?) ORDER BY seq", ch.ID)
		u.rows(&u.Deliveries, "SELECT * FROM deliveries WHERE f_contact=? AND f_error='' AND f_at>=? ORDER BY seq DESC LIMIT 1", existing, t-7*day)
		u.track()
		var p *Contact
		if existing == "" {
			p = &Contact{Base: base(t), Name: x.Name, One: "ONE-" + id()[:16], External: x.External, Channel: ch.ID, Status: "正常"}
			u.Contacts = append(u.Contacts, p)
		} else {
			p = u.Contacts[0]
		}
		if p.Status == "黑名单" {
			return denied
		}
		if x.Opt != nil && guest && !*x.Opt {
			p.Status = "退订"
		} else if x.Opt != nil && guest && p.Status == "退订" {
			p.Status = "正常"
		}
		if !guest && ch.Platform == "Telegram Bot" {
			switch strings.ToLower(strings.TrimSpace(x.Text)) {
			case "/subscribe":
				v := true
				x.Opt = &v
				if p.Status == "退订" {
					p.Status = "正常"
				}
			case "/stop", "/unsubscribe":
				v := false
				x.Opt = &v
				p.Status = "退订"
			}
		}
		if !blank(x.Text) {
			u.capacity()
			if e = u.inbound(p, x.Text, t); e != nil {
				return e
			}
		} else if x.Opt == nil || !guest {
			return bad
		}
		if e = u.flush(); e != nil {
			return e
		}
		if guest {
			u.exec("INSERT INTO guest_sessions(token,contact_id,expires) VALUES(?,?,?) ON DUPLICATE KEY UPDATE contact_id=?,expires=?", x.Guest, p.ID, t+30*day, p.ID, t+30*day)
		} else {
			stamp := x.At
			if stamp <= 0 || stamp > t {
				stamp = t
			}
			u.exec("INSERT INTO identities(contact_id,channel_id,remote_id,last_in) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE replies=IF(last_in<?,0,replies),last_in=GREATEST(last_in,?)", p.ID, ch.ID, x.External, stamp, stamp, stamp)
		}
		if x.Opt != nil {
			u.subscription(p.ID, ch.Platform, *x.Opt, t)
		}
		if e = u.queueMessages(nil); e != nil {
			return e
		}
	}
	u.remember(actor, key, content, object{"ok": true})
	if u.err != nil {
		return u.err
	}
	if e = u.Commit(); e == nil {
		h.publish()
	}
	return e
}
func (u *unit) capacity() {
	type count struct {
		Owner string
		N     int
	}
	var rows []count
	u.rows(&rows, "SELECT f_owner,COUNT(*) f_n FROM chats WHERE f_closed=0 GROUP BY f_owner")
	u.occupied = map[string]int{}
	for _, r := range rows {
		u.occupied[r.Owner] = r.N
	}
	for _, c := range u.Chats {
		if c.Closed == 0 {
			u.occupied[c.Owner]--
		}
	}
}
func (h *live) widget(w http.ResponseWriter, r *http.Request) {
	ch := r.URL.Query().Get("id")
	if !noncePattern.MatchString(ch) {
		apiError(w, bad)
		return
	}
	var name string
	if e := h.db.GetContext(r.Context(), &name, "SELECT f_name FROM channels WHERE f_id=? AND f_enabled=1 AND f_platform='聊天插件'", ch); e != nil {
		apiError(w, denied)
		return
	}
	cookie := "crm_guest_" + ch
	k, e := r.Cookie(cookie)
	if e != nil || len(k.Value) != 64 {
		if r.Method == "POST" {
			apiError(w, noSession)
			return
		}
		k = &http.Cookie{Value: token()}
		h.setCookie(w, cookie, k.Value, 30*86400)
	}
	hash := digest(k.Value)
	if r.Method == "POST" {
		var v struct {
			Name, Text, Rating, Review, Ack string
			Opt                             *bool
		}
		nonce := r.Header.Get("Idempotency-Key")
		if !noncePattern.MatchString(nonce) || body(r, &v) != nil {
			apiError(w, bad)
			return
		}
		x := incoming{Channel: ch, External: fmt.Sprintf("web-%x", hash[:16]), Guest: hash, Name: strings.TrimSpace(v.Name), Text: v.Text, Opt: v.Opt, Review: v.Review, Rating: v.Rating, Event: nonce}
		if v.Ack != "" {
			res, e := h.db.ExecContext(r.Context(), `UPDATE dispatch d JOIN messages m ON m.f_id=d.msg JOIN chats c ON c.f_id=m.f_chat JOIN contacts p ON c.f_contact=p.f_id JOIN guest_sessions g ON g.contact_id=p.f_id LEFT JOIN deliveries a ON d.delivery=a.f_id SET d.status='read',d.updated=?,a.f_read=? WHERE d.msg=? AND p.f_channel=? AND g.token=? AND g.expires>? AND d.status='stored'`, now(), now(), v.Ack, ch, hash, now())
			if e != nil {
				apiError(w, e)
				return
			}
			if n, _ := res.RowsAffected(); n > 0 {
				h.db.ExecContext(r.Context(), "UPDATE site SET rev=rev+1 WHERE id=1")
				h.publish()
			}
		} else if e = h.ingest(r.Context(), x); e != nil {
			apiError(w, e)
			return
		}
	}
	ctx := r.Context()
	var p Contact
	messages := []object{}
	result := object{"Channel": name, "Name": "", "Messages": messages, "Closed": false, "Review": "", "Opt": false}
	e = h.db.GetContext(ctx, &p, "SELECT p.* FROM contacts p JOIN guest_sessions g ON g.contact_id=p.f_id WHERE g.expires>? AND g.token=? AND p.f_channel=?", now(), hash, ch)
	if e != nil && e != sql.ErrNoRows {
		apiError(w, e)
		return
	}
	if e == nil {
		result["Name"] = p.Name
		var list []Message
		e = h.db.SelectContext(ctx, &list, "SELECT m.* FROM messages m JOIN chats c ON c.f_id=m.f_chat WHERE c.f_contact=? AND m.f_source NOT IN ('备注','系统') ORDER BY m.seq DESC LIMIT 100", p.ID)
		if e != nil {
			apiError(w, e)
			return
		}
		for i := len(list) - 1; i >= 0; i-- {
			m := list[i]
			messages = append(messages, object{"Mine": m.Source == "客户", "At": m.At, "Text": m.Text, "ID": m.ID})
		}
		result["Messages"] = messages
		var rev string
		var closed, opt bool
		h.db.GetContext(ctx, &rev, "SELECT i.f_id FROM items i JOIN chats c ON c.f_id=i.related_chat WHERE c.f_contact=? AND i.f_kind='review' AND COALESCE(i.f_fields->>'$.Rating','')='' ORDER BY i.seq DESC LIMIT 1", p.ID)
		h.db.GetContext(ctx, &closed, "SELECT f_closed>0 FROM chats WHERE f_contact=? ORDER BY seq DESC LIMIT 1", p.ID)
		h.db.GetContext(ctx, &opt, "SELECT EXISTS(SELECT 1 FROM subscriptions WHERE contact_id=? AND revoked_at=0)", p.ID)
		result["Review"] = rev
		result["Closed"] = closed
		result["Opt"] = opt
	}
	jsonOut(w, 200, result)
}

func number(s string, def, cap int) int {
	n, e := strconv.Atoi(s)
	if e != nil || n < 1 {
		return def
	}
	return min(n, cap)
}
