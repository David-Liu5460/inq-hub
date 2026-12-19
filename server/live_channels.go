//go:build live

package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	wx "github.com/silenceper/wechat/v2/util"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

type provider struct{ Key, Kind, Name, Account, Version, Token, Secret, Verify, Corp, AES, Link string }

var numeric = regexp.MustCompile("^[0-9]{1,48}$")

func loadProviders() map[string]provider {
	out := map[string]provider{}
	var list []provider
	raw := secret("CHANNELS")
	if raw == "" {
		return out
	}
	decoder := json.NewDecoder(strings.NewReader(raw))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&list) != nil {
		panic("invalid CHANNELS JSON")
	}
	for _, p := range list {
		if !regexp.MustCompile("^[a-z0-9_-]{2,40}$").MatchString(p.Key) || p.Name == "" || len(p.Verify) < 20 || out[accountID(p.Key)].Kind != "" {
			panic("invalid channel configuration")
		}
		switch p.Kind {
		case "WhatsApp API", "Messenger", "Instagram":
			if !numeric.MatchString(p.Account) || !regexp.MustCompile("^v[0-9]+[.][0-9]+$").MatchString(p.Version) || len(p.Secret) < 16 || len(p.Token) < 16 {
				panic("incomplete Meta channel")
			}
		case "Telegram Bot":
			if !regexp.MustCompile("^[0-9]+:[a-zA-Z0-9_-]+$").MatchString(p.Token) || !noncePattern.MatchString(p.Verify) {
				panic("invalid Telegram configuration")
			}
		case "微信客服":
			if p.Account == "" || p.Corp == "" || len(p.Secret) < 12 || len(p.AES) != 43 {
				panic("invalid WeCom configuration")
			}
		default:
			panic("unsupported platform")
		}
		out[accountID(p.Key)] = p
	}
	return out
}
func (h *live) configure() error {
	u, e := begin(context.Background(), h.db, true)
	if e != nil {
		return e
	}
	defer u.Rollback()
	u.track()
	for k, p := range h.routes {
		var old string
		if u.one(&old, "SELECT remote FROM provider_accounts WHERE channel_id=?", k) {
			if old != p.binding() {
				return errors.New("channel key cannot be reassigned")
			}
		} else {
			u.exec("INSERT INTO provider_accounts VALUES(?,?)", k, p.binding())
		}
		ch := find(u.Channels, k)
		if ch == nil {
			u.Channels = append(u.Channels, &Channel{Base: Base{ID: k, At: now()}, Name: p.Name, Platform: p.Kind, Enabled: true})
		} else if ch.Platform != p.Kind {
			return bad
		}
	}
	for _, ch := range u.Channels {
		if ch.Platform != "聊天插件" && h.routes[ch.ID].Kind == "" {
			ch.Enabled = false
		}
	}
	if e = u.flush(); e != nil {
		return e
	}
	return u.Commit()
}
func (p provider) binding() string {
	account := p.Account
	if p.Kind == "Telegram Bot" {
		account, _, _ = strings.Cut(p.Token, ":")
	}
	return p.Kind + ":" + p.Corp + ":" + account
}

type metaEvent struct {
	Object string
	Entry  []struct {
		ID        string
		Messaging []struct {
			Sender, Recipient struct{ ID string }
			Timestamp         int64
			Message           struct {
				Mid, Text string
				Echo      bool `json:"is_echo"`
			}
		}
		Changes []struct {
			Value struct {
				Metadata struct {
					ID string `json:"phone_number_id"`
				}
				Contacts []struct {
					Wa      string `json:"wa_id"`
					Profile struct{ Name string }
				}
				Messages []struct {
					From, ID, Timestamp, Type string
					Text                      struct{ Body string }
				}
				Statuses []struct{ ID, Status string }
			}
		}
	}
}
type telegramEvent struct {
	Update  int64 `json:"update_id"`
	Message struct {
		Chat struct {
			ID   int64
			Type string
		}
		From struct {
			First string `json:"first_name"`
		}
		Text string
		Date int64
	}
}

func validMeta(secret, sig string, b []byte) bool {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(b)
	return hmac.Equal([]byte(sig), []byte("sha256="+hex.EncodeToString(mac.Sum(nil))))
}
func equal(a, b string) bool { return a != "" && hmac.Equal([]byte(a), []byte(b)) }
func (h *live) hook(w http.ResponseWriter, r *http.Request, k string) {
	id := accountID(k)
	p, ok := h.routes[id]
	if !ok {
		http.NotFound(w, r)
		return
	}
	q := r.URL.Query()
	ctx := r.Context()
	if p.Kind == "微信客服" {
		h.wecom(w, r, id, p)
		return
	}
	if r.Method == "GET" {
		if p.Kind != "Telegram Bot" && q.Get("hub.mode") == "subscribe" && equal(p.Verify, q.Get("hub.verify_token")) {
			w.Header().Set("Content-Type", "text/plain")
			io.WriteString(w, q.Get("hub.challenge"))
			return
		}
		apiError(w, denied)
		return
	}
	b, e := io.ReadAll(r.Body)
	if e != nil {
		apiError(w, bad)
		return
	}
	var events []incoming
	if p.Kind == "Telegram Bot" {
		if !equal(p.Verify, r.Header.Get("X-Telegram-Bot-Api-Secret-Token")) {
			apiError(w, denied)
			return
		}
		var v telegramEvent
		if json.Unmarshal(b, &v) != nil {
			apiError(w, bad)
			return
		}
		m := v.Message
		if m.Chat.Type == "private" && m.Text != "" && m.Chat.ID > 0 {
			events = append(events, incoming{Channel: id, External: strconv.FormatInt(m.Chat.ID, 10), Name: m.From.First, Event: strconv.FormatInt(v.Update, 10), Text: m.Text, At: m.Date * 1000})
		}
	} else {
		if !validMeta(p.Secret, r.Header.Get("X-Hub-Signature-256"), b) {
			apiError(w, denied)
			return
		}
		var v metaEvent
		if json.Unmarshal(b, &v) != nil {
			apiError(w, bad)
			return
		}
		for _, entry := range v.Entry {
			if p.Kind == "WhatsApp API" {
				for _, change := range entry.Changes {
					val := change.Value
					if val.Metadata.ID != p.Account {
						continue
					}
					for _, m := range val.Messages {
						if m.Type != "text" {
							continue
						}
						stamp, _ := strconv.ParseInt(m.Timestamp, 10, 64)
						name := m.From
						for _, c := range val.Contacts {
							if c.Wa == m.From && c.Profile.Name != "" {
								name = c.Profile.Name
							}
						}
						events = append(events, incoming{Channel: id, Name: name, External: m.From, Event: m.ID, Text: m.Text.Body, At: stamp * 1000})
					}
					for _, st := range val.Statuses {
						if in(st.Status, "sent", "delivered", "read", "failed") && st.ID != "" {
							if e = h.status(ctx, id, st.ID, st.Status); e != nil {
								apiError(w, e)
								return
							}
						}
					}
				}
			} else if entry.ID == p.Account {
				for _, m := range entry.Messaging {
					if m.Message.Echo || m.Message.Text == "" || m.Recipient.ID != p.Account || m.Sender.ID == p.Account {
						continue
					}
					events = append(events, incoming{Channel: id, External: m.Sender.ID, Name: p.Kind + " " + m.Sender.ID, Event: m.Message.Mid, Text: m.Message.Text, At: m.Timestamp})
				}
			}
		}
	}
	for _, x := range events {
		if blank(x.Name) {
			x.Name = x.External
		}
		if len([]rune(x.Name)) > 120 {
			x.Name = string([]rune(x.Name))[:120]
		}
		if e = h.ingest(ctx, x); e != nil {
			if errors.Is(e, denied) {
				continue
			}
			apiError(w, e)
			return
		}
	}
	w.WriteHeader(200)
}
func (h *live) wecom(w http.ResponseWriter, r *http.Request, id string, p provider) {
	q := r.URL.Query()
	enc := q.Get("echostr")
	if r.Method == "POST" {
		var envelope struct{ Encrypt string }
		if xml.NewDecoder(r.Body).Decode(&envelope) != nil {
			apiError(w, bad)
			return
		}
		enc = envelope.Encrypt
	}
	stamp, _ := strconv.ParseInt(q.Get("timestamp"), 10, 64)
	diff := time.Now().Unix() - stamp
	if enc == "" || diff > 600 || diff < -600 || !equal(wx.Signature(p.Verify, q.Get("timestamp"), q.Get("nonce"), enc), q.Get("msg_signature")) {
		apiError(w, denied)
		return
	}
	_, raw, e := wx.DecryptMsg(p.Corp, enc, p.AES)
	if e != nil {
		apiError(w, denied)
		return
	}
	w.Header().Set("Content-Type", "text/plain")
	if r.Method == "GET" {
		w.Write(raw)
		return
	}
	var msg struct{ Event, Token, OpenKfId string }
	if xml.Unmarshal(raw, &msg) != nil {
		apiError(w, bad)
		return
	}
	if msg.Event == "kf_msg_or_event" && msg.OpenKfId == p.Account {
		tx, e := h.db.BeginTx(r.Context(), nil)
		if e != nil {
			apiError(w, e)
			return
		}
		defer tx.Rollback()
		_, e = tx.Exec("INSERT INTO cursors VALUES(?,'',?) ON DUPLICATE KEY UPDATE hint=?", id, msg.Token, msg.Token)
		if e == nil {
			_, e = tx.Exec("INSERT INTO jobs(kind,ref,dedup,available) VALUES('sync',?,?,?) ON DUPLICATE KEY UPDATE dedup=dedup", id, fmt.Sprintf("wx:%x", digest(enc)), now())
		}
		if e == nil {
			e = tx.Commit()
		}
		if e != nil {
			apiError(w, e)
			return
		}
	}
	io.WriteString(w, "success")
}

// Do not log request URLs or raw upstream responses. Some APIs carry tokens in their URLs.
type remoteResult struct {
	Errcode  int
	Token    string `json:"access_token"`
	Message  string `json:"message_id"`
	MsgID    string `json:"msgid"`
	Messages []struct{ ID string }
	OK       bool
	Result   struct {
		ID int64 `json:"message_id"`
	}
	Next string `json:"next_cursor"`
	More int    `json:"has_more"`
	List []struct {
		Open     string `json:"open_kfid"`
		ID       string `json:"msgid"`
		External string `json:"external_userid"`
		Stamp    int64  `json:"send_time"`
		Origin   int
		Msgtype  string
		Text     struct{ Content string }
	} `json:"msg_list"`
}

func (h *live) remote(ctx context.Context, endpoint, bearer string, v any) (remoteResult, int) {
	var result remoteResult
	method := "POST"
	var body io.Reader
	if v == nil {
		method = "GET"
	} else {
		body = bytes.NewBufferString(encoded(v))
	}
	req, e := http.NewRequestWithContext(ctx, method, endpoint, body)
	if e != nil {
		return result, 0
	}
	req.Header.Set("Content-Type", "application/json")
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	res, e := h.http.Do(req)
	if e != nil {
		return result, 0
	}
	defer res.Body.Close()
	if res.StatusCode/100 != 2 {
		return result, res.StatusCode
	}
	if json.NewDecoder(io.LimitReader(res.Body, 4<<20)).Decode(&result) != nil {
		return result, 0
	}
	return result, res.StatusCode
}
func (h *live) wxToken(ctx context.Context, p provider) string {
	k := h.ns + ":wechat:" + p.Key
	if s, e := h.cache.Get(ctx, k).Result(); e == nil {
		return s
	}
	r, code := h.remote(ctx, "https://qyapi.weixin.qq.com/cgi-bin/gettoken?corpid="+url.QueryEscape(p.Corp)+"&corpsecret="+url.QueryEscape(p.Secret), "", nil)
	if code != 200 || r.Errcode != 0 || r.Token == "" {
		return ""
	}
	h.cache.Set(ctx, k, r.Token, 90*time.Minute)
	return r.Token
}
func (h *live) syncWecom(ctx context.Context, id string, p provider) bool {
	t := h.wxToken(ctx, p)
	if t == "" {
		return false
	}
	for range 20 {
		var cursor, hint string
		if h.db.QueryRowContext(ctx, "SELECT position_value,hint FROM cursors WHERE account=?", id).Scan(&cursor, &hint) != nil {
			return false
		}
		args := object{"cursor": cursor, "open_kfid": p.Account, "limit": 100}
		if hint != "" {
			args["token"] = hint
		}
		res, code := h.remote(ctx, "https://qyapi.weixin.qq.com/cgi-bin/kf/sync_msg?access_token="+url.QueryEscape(t), "", args)
		if code != 200 || res.Errcode != 0 {
			if res.Errcode != 0 {
				h.db.ExecContext(ctx, "UPDATE cursors SET hint='' WHERE account=? AND hint=?", id, hint)
				h.cache.Del(ctx, h.ns+":wechat:"+p.Key)
			}
			return false
		}
		for _, m := range res.List {
			if m.Open != p.Account || m.Origin != 3 || m.Msgtype != "text" {
				continue
			}
			if e := h.ingest(ctx, incoming{Channel: id, External: m.External, Event: m.ID, Name: "微信访客 " + lastChars(m.External), Text: m.Text.Content, At: m.Stamp * 1000}); e != nil && !errors.Is(e, denied) {
				return false
			}
		}
		if res.Next != "" {
			if _, e := h.db.ExecContext(ctx, "UPDATE cursors SET position_value=? WHERE account=? AND position_value=?", res.Next, id, cursor); e != nil {
				return false
			}
		}
		if res.More == 0 {
			return true
		}
	}
	return false
}
func lastChars(s string) string {
	if len(s) > 6 {
		return s[len(s)-6:]
	}
	return s
}
func (h *live) sendRemote(ctx context.Context, p provider, to, text, mid string) (string, string) {
	var endpoint, bearer string
	var payload object
	switch p.Kind {
	case "Telegram Bot":
		endpoint = "https://api.telegram.org/bot" + p.Token + "/sendMessage"
		payload = object{"chat_id": to, "text": text}
	case "微信客服":
		access := h.wxToken(ctx, p)
		if access == "" {
			return "retry", ""
		}
		endpoint = "https://qyapi.weixin.qq.com/cgi-bin/kf/send_msg?access_token=" + url.QueryEscape(access)
		payload = object{"touser": to, "open_kfid": p.Account, "msgid": mid, "msgtype": "text", "text": object{"content": text}}
	case "WhatsApp API", "Instagram", "Messenger":
		host := "graph.facebook.com"
		if p.Kind == "Instagram" {
			host = "graph.instagram.com"
		}
		endpoint = "https://" + host + "/" + p.Version + "/" + p.Account + "/messages"
		bearer = p.Token
		payload = object{"recipient": object{"id": to}, "message": object{"text": text}}
		if p.Kind == "WhatsApp API" {
			payload = object{"messaging_product": "whatsapp", "to": to, "type": "text", "text": object{"body": text}}
		}
		if p.Kind == "Messenger" {
			payload["messaging_type"] = "RESPONSE"
		}
	default:
		return "failed", ""
	}
	res, code := h.remote(ctx, endpoint, bearer, payload)
	if code == 429 {
		return "retry", ""
	}
	if code == 0 || code >= 500 {
		return "unknown", ""
	}
	if code/100 != 2 || res.Errcode != 0 {
		return "failed", ""
	}
	switch p.Kind {
	case "Telegram Bot":
		if res.OK && res.Result.ID > 0 {
			return "accepted", strconv.FormatInt(res.Result.ID, 10)
		}
	case "微信客服":
		if res.MsgID != "" {
			return "accepted", res.MsgID
		}
	case "WhatsApp API":
		if len(res.Messages) > 0 && res.Messages[0].ID != "" {
			return "accepted", res.Messages[0].ID
		}
	default:
		if res.Message != "" {
			return "accepted", res.Message
		}
	}
	return "unknown", ""
}
