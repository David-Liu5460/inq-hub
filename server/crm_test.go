//go:build !live

package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

var fixture = seed(1800000000000, "LumaDemo8")

func sample() *State             { return clone(fixture) }
func data(v any) json.RawMessage { b, _ := json.Marshal(v); return b }
func ok(t *testing.T, e error) {
	t.Helper()
	if e != nil {
		t.Fatal(e)
	}
}
func check(t *testing.T, yes bool) {
	t.Helper()
	if !yes {
		t.Fatal("condition failed")
	}
}

func TestIdentityAndContactValidation(t *testing.T) {
	s := sample()
	a := s.Members[0]
	p := *s.Contacts[0]
	p.ID = ""
	check(t, s.contact(a, p, now()) != nil)
	p.External = "alternate"
	p.One = ""
	s.Settings.LinkByEmail = true
	ok(t, s.contact(a, p, now()))
	v := s.Contacts[len(s.Contacts)-1]
	check(t, v.One == s.Contacts[0].One)
	v2 := *v
	v2.One = ""
	ok(t, s.contact(a, v2, now()))
	check(t, find(s.Contacts, v.ID).One != s.Contacts[0].One)
	ok(t, s.apply(a, Command{Op: "tag", Text: "重要", IDs: []string{v.ID, s.Contacts[0].ID}}, now()))
	check(t, has(find(s.Contacts, v.ID).Tags, "重要"))
}
func TestLifecycle(t *testing.T) {
	s := sample()
	c := s.Chats[2]
	p := find(s.Contacts, c.Contact)
	a := s.Members[2]
	ts := now()
	apply := func(op, text string) error { return s.apply(a, Command{Op: op, ID: c.ID, Text: text}, ts) }
	ok(t, apply("read", ""))
	check(t, c.Unread == 0 && c.Pending)
	ok(t, apply("note", "不对外"))
	check(t, c.Pending)
	s.Settings.Sensitive = "禁止, block"
	check(t, apply("send", "BLOCK") != nil && c.Pending)
	ok(t, apply("send", "收到"))
	check(t, !c.Pending)
	s.Settings.Invite = true
	ok(t, apply("close", ""))
	check(t, c.Closed > 0 && s.Items[len(s.Items)-1].Kind == "review")
	check(t, apply("send", "失败") != nil)
	ok(t, s.inbound(p, "再问", ts+1))
	ok(t, s.inbound(p, "下一条", ts+2))
	active := filter(s.Chats, func(v *Chat) bool { return v.Contact == p.ID && v.Closed == 0 })
	check(t, len(active) == 1 && active[0].Unread == 2 && active[0].ID != c.ID)
	s.Settings.Timeout = 1
	check(t, !s.tick(ts+9999999) || active[0].Closed == 0)
	s.Channels[2].Enabled = false
	check(t, s.inbound(p, "不能接入", ts+3) != nil)
}
func TestAssignmentAndTimeout(t *testing.T) {
	s := sample()
	p := s.Contacts[0]
	bot := s.Members[4]
	bot.Online = true
	check(t, s.assign(p) == bot.ID)
	bot.Capacity = 0
	check(t, s.assign(p) == p.Owner)
	s.Settings.Prefer = false
	s.Settings.Mode = "轮询"
	check(t, s.assign(p) != s.assign(p))
	s.Settings.Mode = "最少会话"
	check(t, s.assign(p) == s.Members[1].ID)
	s.Settings.Mode = "权重"
	check(t, s.available(find(s.Members, s.assign(p))))
	for _, m := range s.Members {
		m.Capacity = 0
	}
	check(t, s.assign(p) == "")
	c := s.Chats[1]
	s.Settings.Timeout = 10
	s.tick(c.Last + 599999)
	check(t, c.Closed == 0)
	s.tick(c.Last + 600000)
	check(t, c.Closed != 0 && s.Chats[0].Closed == 0)
}
func TestWorkflowAndReplySources(t *testing.T) {
	s := sample()
	p := s.Contacts[0]
	ts := now()
	s.Settings.ReplySources = "成员"
	s.Flows = append(s.Flows, &Flow{Base: base(ts), Enabled: true, Trigger: "收到消息", Action: "回复", Value: "您好{{姓名}}"})
	ok(t, s.inbound(p, "批发", ts))
	check(t, len(s.Runs) == 2 && has(p.Tags, "批发客户") && s.Chats[0].Pending)
	check(t, strings.Contains(s.Messages[len(s.Messages)-1].Text, p.Name))
	s.Settings.ReplySources = "成员,工作流"
	ok(t, s.inbound(p, "新问题", ts+1))
	check(t, !s.Chats[0].Pending && len(s.Runs) == 3)
	f := s.Flows[0]
	f.Action = "转接"
	f.Value = s.Members[2].ID
	ok(t, s.inbound(p, "批发", ts+2))
	check(t, s.Chats[0].Owner == f.Value)
	s.Settings.ReplySources = ""
	check(t, s.apply(s.Members[0], Command{Op: "settings", Data: data(s.Settings)}, ts) != nil)
}
func TestMarketingScheduleAndAttribution(t *testing.T) {
	s := sample()
	a := s.Members[0]
	p := s.Contacts[0]
	plan := s.Campaigns[0]
	ts := now()
	plan.Next = ts + 10
	plan.Every = 1
	plan.Tag = ""
	start := Command{Op: "schedule", ID: plan.ID}
	ok(t, s.apply(a, start, ts))
	check(t, s.apply(a, start, ts) != nil)
	check(t, !s.tick(ts+9) && s.tick(ts+10) && !s.tick(ts+10))
	check(t, len(s.Deliveries) == 2)
	for _, d := range s.Deliveries {
		check(t, d.Contact != s.Contacts[12].ID)
	}
	check(t, s.tick(ts+day+10))
	d := s.Deliveries[2]
	check(t, d.Contact == p.ID)
	ok(t, s.apply(a, Command{Op: "receipt", ID: d.ID}, ts+day+20))
	check(t, d.Read != 0)
	ok(t, s.inbound(p, "咨询", ts+day+30))
	check(t, d.Replied > 0 && s.Deliveries[0].Replied == 0)
	ok(t, s.inbound(s.Contacts[6], "超时", ts+9*day))
	check(t, s.Deliveries[3].Replied == 0)
	ok(t, s.apply(a, Command{Op: "planStatus", ID: plan.ID, Value: "已暂停"}, ts))
	check(t, !s.tick(ts+10*day))
	s.Channels[0].Enabled = false
	ok(t, s.apply(a, start, ts+10*day))
	check(t, s.Deliveries[4].Error != "")
}
func TestResourcesAndRouting(t *testing.T) {
	s := sample()
	a := s.Members[0]
	v := Item{Kind: "order", Name: "O-2", Fields: map[string]string{"Contact": s.Contacts[0].ID, "Paid": "1.01", "Amount": "1.00"}}
	save := func() error { return s.apply(a, Command{Op: "item", Data: data(v)}, now()) }
	check(t, save() != nil)
	v.Fields["Amount"] = "1.1"
	ok(t, save())
	check(t, save() != nil)
	v = Item{Kind: "link", Enabled: true, Name: "L", Fields: map[string]string{"Areas": "美国, 法国", "Targets": s.Channels[0].ID + "," + s.Channels[1].ID}}
	ok(t, save())
	x := s.Items[len(s.Items)-1]
	_, e := s.split(x, "英国")
	check(t, e != nil)
	for i := 0; i < 3; i++ {
		name, e := s.split(x, "法国")
		ok(t, e)
		check(t, name == s.Channels[i%2].Name)
	}
}
func TestRoleIsolation(t *testing.T) {
	s := sample()
	a := s.Members[2]
	v := s.view(a)
	check(t, len(v.Campaigns) == 0 && len(v.Events) == 0 && v.Passwords == nil && find(v.Chats, s.Chats[0].ID) == nil)
	for _, m := range v.Messages {
		check(t, find(v.Chats, m.Chat) != nil)
	}
	for _, op := range []string{"member", "channel", "settings", "send", "flow", "schedule", "contact"} {
		check(t, s.apply(a, Command{Op: op, ID: s.Chats[0].ID, Data: data(s.Contacts[0])}, now()) != nil)
	}
	check(t, s.apply(a, Command{Op: "transfer", ID: s.Chats[1].ID, Value: s.Members[0].ID}, now()) != nil)
	ok(t, s.apply(a, Command{Op: "transfer", ID: s.Chats[1].ID, Value: a.ID}, now()))
}
func newTestApp(t *testing.T) *app {
	repo, e := connect("", filepath.Join(t.TempDir(), "state.json"))
	ok(t, e)
	return &app{s: sample(), repo: repo, sessions: map[string]session{}}
}
func call(t *testing.T, h *app, url string, input any, cookie *http.Cookie, status int) *httptest.ResponseRecorder {
	t.Helper()
	method := "POST"
	if input == nil {
		method = "GET"
	}
	req := httptest.NewRequest(method, url, bytes.NewReader(data(input)))
	req.Header.Set("Content-Type", "application/json")
	if cookie != nil {
		req.AddCookie(cookie)
	}
	w := httptest.NewRecorder()
	h.handler(".").ServeHTTP(w, req)
	if w.Code != status {
		t.Fatalf("%s: %d want %d", url, w.Code, status)
	}
	return w
}
func TestHTTPVersionCommitAndReload(t *testing.T) {
	h := newTestApp(t)
	call(t, h, "/api/state", nil, nil, 401)
	res := call(t, h, "/api/login", map[string]string{"Email": "admin@demo.local", "Password": "LumaDemo8"}, nil, 200)
	check(t, !strings.Contains(res.Body.String(), "Passwords"))
	cookie := res.Result().Cookies()[0]
	n := len(h.s.Contacts)
	p := Contact{Channel: h.s.Channels[0].ID, Name: "test", External: "abc", Status: "正常"}
	q := Command{Version: h.s.Version, Op: "import", Data: data([]Contact{p, p})}
	call(t, h, "/api/command", q, cookie, 400)
	check(t, len(h.s.Contacts) == n)
	q.Data = data([]Contact{p})
	call(t, h, "/api/command", q, cookie, 200)
	call(t, h, "/api/command", q, cookie, 409)
	loaded, e := h.repo.load()
	ok(t, e)
	check(t, loaded.Version == h.s.Version && len(loaded.Contacts) == n+1)
	q.Version = h.s.Version
	q.Op = "tag"
	q.IDs = []string{p.ID}
	q.IDs[0] = h.s.Contacts[0].ID
	q.Text = "不会生效"
	h.repo.file = filepath.Join(t.TempDir(), "missing", "data")
	call(t, h, "/api/command", q, cookie, 500)
	check(t, !has(h.s.Contacts[0].Tags, q.Text))
	call(t, h, "/api/logout", struct{}{}, cookie, 200)
	call(t, h, "/api/state", nil, cookie, 401)
}
func TestWidgetPrivacyAndReview(t *testing.T) {
	h := newTestApp(t)
	url := "/api/widget?id=" + h.s.Channels[3].ID
	r := call(t, h, url, map[string]string{"Name": "访客", "Text": "想批发"}, nil, 200)
	cookie := r.Result().Cookies()[0]
	s := h.s
	c := s.Chats[len(s.Chats)-1]
	check(t, has(find(s.Contacts, c.Contact).Tags, "批发客户"))
	ok(t, s.message(c, "备注", "", "仅内部", now()))
	ok(t, s.message(c, "成员", "", "公开答复", now()))
	s.Settings.Invite = true
	s.closeChat(c, now())
	r = call(t, h, url, nil, cookie, 200)
	var v visitorView
	ok(t, json.Unmarshal(r.Body.Bytes(), &v))
	check(t, len(v.Messages) == 2 && v.Messages[1].Text == "公开答复" && v.Review != "")
	check(t, !strings.Contains(call(t, h, url, nil, nil, 200).Body.String(), "公开答复"))
	post := map[string]string{"Rating": "5", "Review": v.Review, "Text": "满意"}
	call(t, h, url, post, nil, 400)
	call(t, h, url, post, cookie, 200)
	call(t, h, url, post, cookie, 400)
	check(t, find(h.s.Items, v.Review).Fields["Rating"] == "5")
}
func TestMySQLReadback(t *testing.T) {
	dsn := os.Getenv("MYSQL_TEST_DSN")
	if dsn == "" {
		t.Skip("set MYSQL_TEST_DSN to an empty test database")
	}
	r, e := connect(dsn, "")
	ok(t, e)
	defer r.db.Close()
	old, e := r.load()
	ok(t, e)
	if old != nil {
		t.Fatal("requires fresh empty database")
	}
	s := sample()
	ok(t, r.persist(nil, s))
	next := clone(s)
	next.Version++
	next.Items = next.Items[1:]
	ok(t, next.inbound(next.Contacts[0], "批发", now()))
	ok(t, r.persist(s, next))
	check(t, r.persist(s, next) != nil)
	got, e := r.load()
	ok(t, e)
	check(t, bytes.Equal(data(got), data(next)))
}

func TestTeamScopesAndFeaturePolicy(t *testing.T) {
	s := sample()
	a := s.Members[2]
	ops := s.Members[1]
	target := s.Chats[0]
	s.Settings.AgentScope = "同组"
	check(t, !s.canChat(a, target))
	a.Group = s.Members[0].Group
	check(t, s.canChat(a, target))
	s.Settings.DisabledOps = "营销,工作流,报告"
	check(t, len(s.view(ops).Campaigns) == 0 && len(s.view(ops).Flows) == 0)
	for _, op := range []string{"flow", "schedule", "receipt", "plan", "planStatus"} {
		check(t, s.apply(ops, Command{Op: op, ID: s.Campaigns[0].ID}, now()) == denied)
	}
	check(t, s.apply(ops, Command{Op: "item", Data: data(Item{Kind: "ad", Name: "demo", Fields: map[string]string{}})}, now()) == denied)
	check(t, len(s.view(s.Members[0]).Flows) > 0)
}
func TestConditionBranchesAndAI(t *testing.T) {
	s := sample()
	a := s.Members[0]
	p := s.Contacts[0]
	ts := now()
	f := *s.Flows[0]
	f.RequiredTag = "经销商"
	f.ElseAction = "回复"
	f.ElseValue = "需要先认证"
	f.Value = "可批发"
	ok(t, s.apply(a, Command{Op: "flow", Data: data(f)}, ts))
	ok(t, s.inbound(p, "批发咨询", ts))
	check(t, s.Messages[len(s.Messages)-1].Text == "需要先认证" && !has(p.Tags, "可批发"))
	p.Tags = addTag(p.Tags, "经销商")
	ok(t, s.inbound(p, "批发咨询", ts+1))
	check(t, has(p.Tags, "可批发"))
	s.closeChat(s.Chats[0], ts+2)
	s.Members[4].Online = true
	ok(t, s.inbound(p, "新问题", ts+3))
	check(t, s.Messages[len(s.Messages)-1].Source == "AI")
}
func TestMemberChannelAndItemForms(t *testing.T) {
	s := sample()
	a := s.Members[0]
	ts := now()
	v := Member{Name: "陈晨", Email: "chen@example.test", Role: "客服", Online: true, Enabled: true, Weight: 1, Capacity: 2}
	q := Command{Op: "member", Data: data(v)}
	check(t, s.apply(a, q, ts) != nil)
	q.Text = "demoPass08"
	ok(t, s.apply(a, q, ts))
	m := s.Members[len(s.Members)-1]
	check(t, s.available(m))
	ok(t, s.apply(m, Command{Op: "online"}, ts+40))
	check(t, s.Members[len(s.Members)-1].Duration == 40)
	ok(t, s.apply(a, Command{Op: "channel", Data: data(Channel{Platform: "Email", Name: "邮件", Enabled: true})}, ts))
	x := Item{Kind: "product", Name: "P1", Fields: map[string]string{"Stock": "2", "Price": "17.90"}}
	ok(t, s.apply(a, Command{Op: "item", Data: data(x)}, ts))
	last := s.Items[len(s.Items)-1]
	ok(t, s.apply(a, Command{Op: "remove", ID: last.ID}, ts))
	check(t, find(s.Items, last.ID) == nil)
}
func TestConcurrentClients(t *testing.T) {
	h := newTestApp(t)
	a := h.s.Members[0]
	h.sessions["staff"] = session{a.ID, now() + day}
	q := Command{Op: "send", ID: h.s.Chats[0].ID, Text: "一次", Version: h.s.Version}
	n := len(h.s.Messages)
	results := make(chan int, 2)
	handler := h.handler(".")
	for i := 0; i < 2; i++ {
		go func() {
			r := httptest.NewRequest(http.MethodPost, "/api/command", bytes.NewReader(data(q)))
			r.Header.Set("Content-Type", "application/json")
			r.AddCookie(&http.Cookie{Name: "luma_session", Value: "staff"})
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, r)
			results <- w.Code
		}()
	}
	first, second := <-results, <-results
	check(t, first+second == 609 && len(h.s.Messages) == n+1)
}
