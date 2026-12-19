//go:build !live

package main

import (
	"encoding/json"
	"net/http"
	"strings"
)

// Visitor sessions and staff sessions have independent credentials and views.
type visitorMessage struct {
	At   int64
	Mine bool
	Text string
}
type visitorView struct {
	Channel, Name, Review string
	Closed                bool
	Messages              []visitorMessage
}

func (s *State) visitorView(ch *Channel, p *Contact) visitorView {
	out := visitorView{Channel: ch.Name, Messages: []visitorMessage{}}
	if p == nil {
		return out
	}
	out.Name = p.Name
	for _, c := range s.Chats {
		if c.Contact == p.ID {
			out.Closed = c.Closed > 0
		}
	}
	for _, m := range s.Messages {
		if in(m.Source, "系统", "备注") {
			continue
		}
		c := find(s.Chats, m.Chat)
		if c != nil && c.Contact == p.ID {
			out.Messages = append(out.Messages, visitorMessage{m.At, m.Source == "客户", m.Text})
		}
	}
	for _, x := range s.Items {
		if x.Kind != "review" || x.Fields["Rating"] != "" {
			continue
		}
		if c := find(s.Chats, x.Fields["Chat"]); c != nil && c.Contact == p.ID {
			out.Review = x.ID
		}
	}
	return out
}

func (h *app) widget(w http.ResponseWriter, r *http.Request, t int64) {
	ch := find(h.s.Channels, r.URL.Query().Get("id"))
	if ch == nil || !ch.Enabled || ch.Platform != "聊天插件" {
		fail(w, 404, "当前渠道不可用")
		return
	}
	cookieName := "luma_guest_" + ch.ID
	var p *Contact
	if c, e := r.Cookie(cookieName); e == nil {
		sess := h.guests[c.Value]
		if sess.until > t {
			p = find(h.s.Contacts, sess.user)
			if p != nil && p.Channel != ch.ID {
				p = nil
			}
		}
	}
	if r.Method == "GET" {
		reply(w, 200, h.s.visitorView(ch, p))
		return
	}
	var v struct{ Name, Text, Rating, Review string }
	if json.NewDecoder(r.Body).Decode(&v) != nil || len([]rune(v.Text)) > 4000 {
		fail(w, 400, "请检查消息内容")
		return
	}
	s := clone(h.s)
	fresh := p == nil
	if fresh {
		if blank(v.Name) || len([]rune(v.Name)) > 80 || v.Review != "" {
			fail(w, 400, "请填写访客昵称")
			return
		}
		p = &Contact{Base: base(t), Name: strings.TrimSpace(v.Name), One: "ONE-" + strings.ToUpper(id()[:10]), Channel: ch.ID, External: "web-" + id(), Status: "正常"}
		s.Contacts = append(s.Contacts, p)
	} else {
		p = find(s.Contacts, p.ID)
	}
	if v.Review != "" {
		if v.Review != s.visitorView(ch, p).Review || !in(v.Rating, "1", "2", "3", "4", "5") {
			fail(w, 400, "当前评价不可提交")
			return
		}
		review := find(s.Items, v.Review)
		review.Fields["Rating"] = v.Rating
		review.Fields["Text"] = v.Text
	} else if e := s.inbound(p, v.Text, t); e != nil {
		fail(w, 400, e.Error())
		return
	}
	if !h.commit(s) {
		fail(w, 500, "服务暂不可用")
		return
	}
	if fresh {
		key := id() + id()
		if h.guests == nil {
			h.guests = map[string]session{}
		}
		h.guests[key] = session{p.ID, t + day}
		http.SetCookie(w, &http.Cookie{Name: cookieName, Value: key, Path: "/api/widget", MaxAge: 86400, SameSite: http.SameSiteStrictMode, HttpOnly: true})
	}
	reply(w, 200, s.visitorView(ch, p))
}
