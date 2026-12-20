package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"
)

type Props map[string]string
type Base struct {
	Rev uint64
	ID  string
	At  int64
}

func (b Base) key() string { return b.ID }
func id() string           { var x [16]byte; rand.Read(x[:]); return hex.EncodeToString(x[:]) }
func base(t int64) Base    { return Base{ID: id(), At: t} }
func now() int64           { return time.Now().UnixMilli() }

const day int64 = 86400000

type Member struct {
	Base
	Name, Email, Role, Group, Shift, Reply string
	Online, Enabled, AI                    bool
	Capacity, Weight                       int
	Since, Duration                        int64
}
type Channel struct {
	Base
	Platform, Name string
	Enabled        bool
}
type Contact struct {
	Base
	Name, One, External, Channel, Email, Phone, Country, City, Language, Note, Owner, Status, Tags, Avatar string
	Extra                                                                                                  Props
}
type Chat struct {
	Base
	Contact, Owner, Helper, Tags, Note string
	Unread                             int
	Pending                            bool
	Last, Closed                       int64
}
type Message struct {
	Base
	Chat, Source, Author, Text string
}
type Campaign struct {
	Base
	Name, Channel, Tag, Text, Status string
	Next                             int64
	Every                            int
}
type Delivery struct {
	Base
	Campaign, Contact, Chat, Error string
	Read, Replied                  int64
}
type Flow struct {
	RequiredTag, ElseAction, ElseValue string
	Base
	Name, Category, Channel, Trigger, Keyword, Action, Value string
	Enabled                                                  bool
}
type Run struct {
	Base
	Flow, Chat, Contact, Result string
}
type Item struct {
	Base
	Kind, Name, Owner string
	Enabled           bool
	Fields            Props
}
type Event struct {
	Base
	Actor, Kind, Text string
}
type Settings struct {
	AgentScope                                              string
	DisabledOps                                             string
	Project, Mode, Sensitive, Fields, ReplySources, Webhook string
	Prefer, Auto, Notify, Quick, Invite, LinkByEmail        bool
	Timeout, Cursor                                         int
}
type State struct {
	occupied   map[string]int
	Version    uint64
	Settings   Settings
	Passwords  map[string]string `json:",omitempty"`
	Members    []*Member
	Channels   []*Channel
	Contacts   []*Contact
	Chats      []*Chat
	Messages   []*Message
	Campaigns  []*Campaign
	Deliveries []*Delivery
	Flows      []*Flow
	Runs       []*Run
	Items      []*Item
	Events     []*Event
}
type Command struct {
	Version                   uint64
	Op, ID, Text, Value, Kind string
	IDs                       []string
	Data                      json.RawMessage
}

func find[T interface{ key() string }](rows []T, key string) T {
	for _, v := range rows {
		if v.key() == key {
			return v
		}
	}
	var zero T
	return zero
}
func filter[T any](rows []T, keep func(T) bool) []T {
	out := []T{}
	for _, v := range rows {
		if keep(v) {
			out = append(out, v)
		}
	}
	return out
}
func clone[T any](v T) T {
	raw, _ := json.Marshal(v)
	var w T
	if err := json.Unmarshal(raw, &w); err != nil {
		panic(err)
	}
	return w
}
func has(s, x string) bool { return slices.Contains(words(s), x) }
func words(s string) []string {
	xs := strings.FieldsFunc(s, func(c rune) bool { return strings.ContainsRune(",，\n、", c) })
	for i := range xs {
		xs[i] = strings.TrimSpace(xs[i])
	}
	return filter(xs, func(v string) bool { return v != "" })
}
func addTag(tags, t string) string {
	if has(tags, t) || t == "" {
		return tags
	}
	return strings.Trim(tags+","+t, ",")
}
func includes(s, q string) bool           { return strings.Contains(strings.ToLower(s), strings.ToLower(q)) }
func in(x string, options ...string) bool { return slices.Contains(options, x) }
func blank(s string) bool                 { return strings.TrimSpace(s) == "" }

type validationError string

func (e validationError) Error() string { return string(e) }

var bad = errors.New("请检查必填项、数值或关联记录")
var denied = errors.New("无操作权限或记录不存在")

func (s *State) log(t int64, actor, k, text string) {
	s.Events = append(s.Events, &Event{base(t), actor, k, text})
}
func (s *State) allowed(a *Member, feature string) bool {
	return a.Role == "管理员" || a.Role == "运营" && !has(s.Settings.DisabledOps, feature)
}
func (s *State) visibleOwner(a *Member, key string) bool {
	if a.Role != "客服" || key == "" || a.ID == key || s.Settings.AgentScope == "全部" {
		return true
	}
	owner := find(s.Members, key)
	return s.Settings.AgentScope == "同组" && a.Group != "" && owner != nil && owner.Group == a.Group
}
func (s *State) canChat(a *Member, c *Chat) bool {
	return c != nil && (s.visibleOwner(a, c.Owner) || c.Helper == a.ID)
}
func (s *State) canContact(a *Member, c *Contact) bool {
	if c == nil {
		return false
	}
	if s.visibleOwner(a, c.Owner) {
		return true
	}
	for _, chat := range s.Chats {
		if chat.Contact == c.ID && s.canChat(a, chat) {
			return true
		}
	}
	return false
}
func (s *State) view(a *Member) *State {
	v := *s
	v.Passwords = nil
	v.Items = filter(s.Items, func(r *Item) bool {
		if r.Fields["Scope"] == "私人" && r.Owner != a.ID {
			return false
		}
		if in(r.Kind, "template", "link") {
			return s.allowed(a, "营销")
		}
		if r.Kind == "ad" {
			return s.allowed(a, "报告")
		}
		if a.Role != "客服" {
			return true
		}
		switch r.Kind {
		case "order":
			return s.canContact(a, find(s.Contacts, r.Fields["Contact"]))
		case "review":
			return s.canChat(a, find(s.Chats, r.Fields["Chat"]))
		default:
			return in(r.Kind, "reply", "material", "product", "tag", "chatTag", "group", "view", "chatView")
		}
	})
	if a.Role != "管理员" {
		v.Events = []*Event{}
		v.Settings.Webhook = ""
	}
	if a.Role == "客服" {
		v.Chats = filter(s.Chats, func(c *Chat) bool { return s.canChat(a, c) })
		v.Contacts = filter(s.Contacts, func(c *Contact) bool { return s.canContact(a, c) })
		v.Messages = filter(s.Messages, func(m *Message) bool { return find(v.Chats, m.Chat) != nil })
	}
	if !s.allowed(a, "营销") {
		v.Campaigns = []*Campaign{}
		v.Deliveries = []*Delivery{}
	}
	if !s.allowed(a, "工作流") {
		v.Flows = []*Flow{}
		v.Runs = []*Run{}
	}
	return &v
}
