//go:build live

package main

import (
	"bytes"
	"database/sql"
	"encoding/json"

	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

var noncePattern = regexp.MustCompile("^[A-Za-z0-9_-]{12,120}$")
var endpoints = map[string]string{"online": "members/presence", "member": "members", "channel": "channels", "contact": "contacts", "tag": "contacts/tags", "import": "contacts/import", "open": "chats", "send": "messages", "note": "messages/notes", "read": "chats/read", "transfer": "chats/assign", "chatMeta": "chats/details", "close": "chats/close", "settings": "settings", "flow": "flows", "plan": "campaigns", "schedule": "campaigns/start", "planStatus": "campaigns/status", "item": "items", "remove": "items/delete"}

func (u *unit) checkSession(ss staffSession) *Member {
	a := find(u.Members, ss.ID)
	var gen int
	if a == nil || a.AI || !a.Enabled || !u.one(&gen, "SELECT generation FROM credentials WHERE member_id=?", ss.ID) || gen != ss.Gen {
		return nil
	}
	return a
}
func (u *unit) duplicate(actor, key, content string) (object, error) {
	if !noncePattern.MatchString(key) {
		return nil, bad
	}
	var hash, raw []byte
	e := u.QueryRowContext(u.ctx, "SELECT fingerprint,result FROM receipts WHERE actor=? AND nonce=?", actor, key).Scan(&hash, &raw)
	if e == sql.ErrNoRows {
		return nil, nil
	}
	if e != nil {
		return nil, e
	}
	if !bytes.Equal(hash, digest(content)) {
		return nil, conflict
	}
	var result object
	e = json.Unmarshal(raw, &result)
	return result, e
}
func (u *unit) remember(actor, key, content string, result object) {
	u.exec("INSERT INTO receipts VALUES(?,?,?,?,?)", actor, key, digest(content), encoded(result), now())
}
func (u *unit) contactByID(key string) {
	if key == "" || find(u.Contacts, key) != nil {
		return
	}
	var p Contact
	if u.one(&p, "SELECT * FROM contacts WHERE f_id=?", key) {
		u.Contacts = append(u.Contacts, &p)
	}
}
func (u *unit) chatByID(key string) {
	if key == "" || find(u.Chats, key) != nil {
		return
	}
	var c Chat
	if u.one(&c, "SELECT * FROM chats WHERE f_id=?", key) {
		u.Chats = append(u.Chats, &c)
		u.contactByID(c.Contact)
	}
}
func (u *unit) contactScope(p string, a *Member) {
	u.contactByID(p)
	if a.Role == "客服" && !u.canContact(a, find(u.Contacts, p)) {
		var key string
		if u.one(&key, "SELECT f_id FROM chats WHERE f_contact=? AND "+u.scope(a, "chats", true)+" LIMIT 1", p) {
			u.chatByID(key)
		}
	}
}
func (u *unit) related(i Item, a *Member) {
	if i.Kind == "order" {
		u.contactScope(i.Fields["Contact"], a)
	}
	if i.Kind == "review" {
		u.chatByID(i.Fields["Chat"])
	}
}
func (u *unit) prepare(q Command, a *Member) error {
	if q.Version == 0 || q.Version > u.Version {
		return conflict
	}
	var b Base
	if len(q.Data) > 0 && q.Op != "import" {
		if json.Unmarshal(q.Data, &b) != nil {
			return bad
		}
	}
	key := b.ID
	var changed uint64
	switch q.Op {
	case "settings":
		var cfg Settings
		if json.Unmarshal(q.Data, &cfg) != nil || cfg.Webhook != "" {
			return bad
		}
		changed = u.configRev
	case "channel":
		var ch Channel
		if json.Unmarshal(q.Data, &ch) != nil || ch.ID == "" && ch.Platform != "聊天插件" {
			return bad
		}
		if c := find(u.Channels, key); c != nil {
			changed = c.Rev
		}
	case "member", "online":
		if q.Op == "online" {
			key = a.ID
		}
		if m := find(u.Members, key); m != nil {
			changed = m.Rev
			var hash []byte
			if u.one(&hash, "SELECT digest FROM credentials WHERE member_id=?", key) {
				u.Passwords[key] = string(hash)
			}
		}
		if q.Op == "member" && q.Text != "" && len(q.Text) < 14 {
			return validationError("密码至少 14 字节")
		}
	case "contact", "import":
		var batch []Contact
		if q.Op == "contact" {
			var v Contact
			if json.Unmarshal(q.Data, &v) != nil {
				return bad
			}
			batch = []Contact{v}
		} else if json.Unmarshal(q.Data, &batch) != nil || len(batch) > 500 {
			return bad
		}
		for _, v := range batch {
			u.contactScope(v.ID, a)
			if old := find(u.Contacts, v.ID); old != nil {
				changed = old.Rev
				if old.External != v.External {
					return validationError("不可更改渠道身份")
				}
			}
			if v.One != "" {
				var id string
				if !u.one(&id, "SELECT f_id FROM contacts WHERE f_one=? LIMIT 1", v.One) {
					return bad
				}
				u.contactScope(id, a)
			}
			if u.Settings.LinkByEmail && v.Email != "" {
				var id string
				if u.one(&id, "SELECT f_id FROM contacts WHERE f_email=? LIMIT 1", v.Email) {
					u.contactScope(id, a)
				}
			}
		}
	case "tag":
		if len(q.IDs) > 500 {
			return bad
		}
		for _, p := range q.IDs {
			u.contactScope(p, a)
		}
	case "open":
		u.contactScope(q.ID, a)
		var active string
		if u.one(&active, "SELECT f_id FROM chats WHERE active_contact=?", q.ID) {
			u.chatByID(active)
		}
	case "send", "note", "transfer", "read", "close", "chatMeta":
		u.chatByID(q.ID)
		if c := find(u.Chats, q.ID); c != nil {
			if !in(q.Op, "send", "note") {
				changed = c.Rev
			}
		}
		if q.Op == "transfer" {
			u.capacity()
		}
	case "flow":
		if key != "" {
			u.rows(&u.Flows, "SELECT * FROM flows WHERE f_id=?", key)
			if len(u.Flows) > 0 {
				changed = u.Flows[0].Rev
			}
		}
	case "plan", "schedule", "planStatus":
		if q.Op != "plan" {
			key = q.ID
		}
		if key != "" {
			u.rows(&u.Campaigns, "SELECT * FROM campaigns WHERE f_id=?", key)
			if len(u.Campaigns) > 0 {
				changed = u.Campaigns[0].Rev
			}
		}
	case "item", "remove":
		if q.Op == "remove" {
			key = q.ID
		}
		if key != "" {
			u.rows(&u.Items, "SELECT * FROM items WHERE f_id=?", key)
			if len(u.Items) > 0 {
				changed = u.Items[0].Rev
				u.related(*u.Items[0], a)
			}
		}
		if q.Op == "item" {
			var v Item
			if json.Unmarshal(q.Data, &v) != nil || v.Kind == "app" {
				return bad
			}
			u.related(v, a)
		}
	default:
		return bad
	}
	if changed > q.Version {
		return conflict
	}
	return u.err
}
func (u *unit) enqueue(kind, ref, key string, t int64) {
	u.exec("INSERT INTO jobs(kind,ref,dedup,available) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE dedup=dedup", kind, ref, key, t)
}
func (u *unit) queueMessages(delivery any) error {
	for _, m := range u.Messages {
		if !in(m.Source, "成员", "AI", "工作流", "营销") || find(u.before.Messages, m.ID) != nil {
			continue
		}
		c := find(u.Chats, m.Chat)
		p := find(u.Contacts, c.Contact)
		ch := find(u.Channels, p.Channel)
		state := "queued"
		if ch.Platform == "聊天插件" {
			var count int
			u.one(&count, "SELECT COUNT(*) FROM guest_sessions WHERE contact_id=? AND expires>?", p.ID, now())
			if count == 0 {
				return validationError("当前访客身份已失效，无法投递")
			}
			state = "stored"
		} else {
			var last int64
			if !u.one(&last, "SELECT last_in FROM identities WHERE contact_id=?", p.ID) {
				return validationError("当前联系人没有已验证的渠道身份")
			}
			if !withinWindow(ch.Platform, last) && m.Source == "成员" {
				return validationError("已超过该渠道的会话回复时间")
			}
			old := find(u.before.Chats, c.ID)
			if (old != nil && old.Pending) || slices.ContainsFunc(u.Messages, func(x *Message) bool { return x.Chat == c.ID && x.Source == "客户" }) {
				u.exec("UPDATE chats SET f_pending=1 WHERE f_id=?", c.ID)
			}
			u.enqueue("out", m.ID, "send:"+m.ID, now())
		}
		u.exec("INSERT INTO dispatch(msg,delivery,status,updated) VALUES(?,?,?,?)", m.ID, delivery, state, now())
	}
	return u.err
}
func withinWindow(platform string, last int64) bool {
	if platform == "Telegram Bot" {
		return true
	}
	span := day
	if platform == "微信客服" {
		span = 2 * day
	}
	return last > 0 && now()-last < span
}
func (h *live) write(w http.ResponseWriter, r *http.Request, ss staffSession, endpoint string) {
	var q Command
	if body(r, &q) != nil || endpoints[q.Op] != endpoint || len(q.ID) > 64 || endpoint == "" {
		apiError(w, bad)
		return
	}
	key := r.Header.Get("Idempotency-Key")
	out, e := h.mutate(r, ss, q, key)
	if e != nil {
		apiError(w, e)
		return
	}
	jsonOut(w, 200, out)
}
func (h *live) mutate(r *http.Request, ss staffSession, q Command, key string) (object, error) {
	u, e := begin(r.Context(), h.db, true)
	if e != nil {
		return nil, e
	}
	defer u.Rollback()
	a := u.checkSession(ss)
	if a == nil {
		return nil, noSession
	}
	content := encoded(q)
	if res, err := u.duplicate(a.ID, key, content); err != nil || res != nil {
		return res, err
	}
	if e = u.prepare(q, a); e != nil {
		return nil, e
	}
	u.track()
	t := now()
	if q.Op == "schedule" {
		p := find(u.Campaigns, q.ID)
		if !u.allowed(a, "营销") || p == nil || !in(p.Status, "草稿", "已暂停") {
			return nil, denied
		}
		ch := find(u.Channels, p.Channel)
		if ch == nil || !ch.Enabled || !in(ch.Platform, "聊天插件", "Telegram Bot") {
			return nil, validationError("当前渠道未开启合规群发")
		}
		p.Status = "运行中"
		if p.Next < t {
			p.Next = t
		}
	} else {
		if e = u.apply(a, q, t); e != nil {
			return nil, e
		}
	}
	if q.Op == "member" {
		for _, m := range u.Members {
			if prev := find(u.before.Members, m.ID); prev != nil && (prev.Role != m.Role || prev.Enabled != m.Enabled || prev.Email != m.Email) {
				u.exec("UPDATE credentials SET generation=generation+1 WHERE member_id=?", m.ID)
			}
		}
	}
	if q.Op == "contact" {
		for _, p := range u.Contacts {
			if prev := find(u.before.Contacts, p.ID); prev != nil && prev.Status != p.Status && p.Status != "正常" {
				u.subscription(p.ID, "staff", false, t)
			}
		}
	}
	if q.Op == "channel" {
		for _, ch := range u.Channels {
			if ch.Enabled && ch.Platform != "聊天插件" && h.routes[ch.ID].Kind == "" {
				return nil, bad
			}
		}
	}
	if q.Op != "read" {
		u.log(t, a.ID, "操作", q.Op+" "+q.ID)
	}
	if e = u.flush(); e != nil {
		return nil, e
	}
	if e = u.queueMessages(nil); e != nil {
		return nil, e
	}
	result := object{"Version": u.rev}
	if q.Op == "open" {
		for _, c := range u.Chats {
			if c.Contact == q.ID && c.Closed == 0 {
				result["Chat"] = c
			}
		}
	}
	u.remember(a.ID, key, content, result)
	if u.err != nil {
		return nil, u.err
	}
	if e = u.Commit(); e != nil {
		return nil, e
	}
	h.publish()
	return result, nil
}
func (h *live) split(w http.ResponseWriter, r *http.Request) {
	if r.Method != "POST" {
		w.WriteHeader(405)
		return
	}
	u, e := begin(r.Context(), h.db, true)
	if e != nil {
		apiError(w, e)
		return
	}
	defer u.Rollback()
	key := r.URL.Query().Get("id")
	u.rows(&u.Items, "SELECT * FROM items WHERE f_id=? AND f_kind='link'", key)
	if len(u.Items) == 0 {
		apiError(w, denied)
		return
	}
	u.track()
	x := u.Items[0]
	name, e := u.split(x, r.URL.Query().Get("region"))
	if e != nil {
		apiError(w, e)
		return
	}
	targets := []string{}
	for _, k := range words(x.Fields["Targets"]) {
		if c := find(u.Channels, k); c != nil && c.Enabled {
			targets = append(targets, k)
		}
	}
	n, _ := strconv.Atoi(x.Fields["Clicks"])
	k := targets[(n-1)%len(targets)]
	target := h.routes[k].Link
	if find(u.Channels, k).Platform == "聊天插件" {
		target = h.origin + "/?widget=" + k
	}
	if !strings.HasPrefix(target, "https://") && !strings.HasPrefix(target, h.origin+"/") {
		apiError(w, bad)
		return
	}
	if e = u.flush(); e == nil {
		e = u.Commit()
	}
	if e != nil {
		apiError(w, e)
		return
	}
	jsonOut(w, 200, object{"Target": name, "URL": target})
}
func connectLegacyReadOnly(dsn string) (*store, error) {
	if dsn == "" {
		return nil, bad
	}
	db, e := sql.Open("mysql", dsn)
	if e != nil {
		return nil, e
	}
	return &store{db: db}, nil
}
func accountID(k string) string { return fmt.Sprintf("svc-%x", digest(k)[:14]) }
