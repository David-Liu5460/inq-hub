package main

import (
	"encoding/json"

	"golang.org/x/crypto/bcrypt"
	"regexp"
	"strconv"
	"strings"
)

func save[T interface{ key() string }](list *[]T, v T) {
	for i, old := range *list {
		if old.key() == v.key() {
			(*list)[i] = v
			return
		}
	}
	*list = append(*list, v)
}
func (s *State) contact(a *Member, v Contact, t int64) error {
	if blank(v.Name) || find(s.Channels, v.Channel) == nil || !in(v.Status, "正常", "退订", "黑名单") {
		return bad
	}
	if v.Owner != "" && find(s.Members, v.Owner) == nil {
		return bad
	}
	if v.ID != "" {
		old := find(s.Contacts, v.ID)
		if !s.canContact(a, old) {
			return denied
		}
		v.Base = old.Base
		v.Owner = old.Owner
		v.Channel = old.Channel
	} else {
		v.Base = base(t)
		if a.Role == "客服" {
			v.Owner = a.ID
		}
	}
	if v.External == "" {
		v.External = "ext-" + v.ID[:8]
	}
	if v.One == "" {
		v.One = "ONE-" + strings.ToUpper(id()[:10])
	}
	for _, p := range s.Contacts {
		if p.ID == v.ID {
			continue
		}
		if p.Channel == v.Channel && p.External == v.External {
			return validationError("同一渠道的外部 ID 已存在")
		}
		if s.Settings.LinkByEmail && v.Email != "" && strings.EqualFold(v.Email, p.Email) && s.canContact(a, p) && find(s.Contacts, v.ID) == nil {
			v.One = p.One
		}
		if p.One == v.One && !s.canContact(a, p) {
			return denied
		}
	}
	save(&s.Contacts, &v)
	return nil
}

func (s *State) apply(a *Member, q Command, t int64) error {
	admin := a.Role == "管理员"
	if in(q.Op, "settings", "channel", "member") && !admin {
		return denied
	}
	if q.Op == "flow" && !s.allowed(a, "工作流") || in(q.Op, "plan", "schedule", "receipt", "planStatus") && !s.allowed(a, "营销") {
		return denied
	}
	b := base(t)
	decode := func(dst any) bool { return json.Unmarshal(q.Data, dst) == nil }
	switch q.Op {
	case "settings":
		var v Settings
		if !decode(&v) || blank(v.Project) || !in(v.Mode, "最少会话", "轮询", "权重") || v.Timeout < 0 || v.Timeout > 525600 || len(words(v.ReplySources)) == 0 {
			return bad
		}
		for _, x := range words(v.ReplySources) {
			if !in(x, "成员", "AI", "工作流") {
				return bad
			}
		}
		if !in(v.AgentScope, "", "本人", "同组", "全部") {
			return bad
		}
		for _, f := range words(v.DisabledOps) {
			if !in(f, "营销", "工作流", "报告") {
				return bad
			}
		}
		v.Cursor = s.Settings.Cursor
		s.Settings = v
	case "channel":
		var v Channel
		if !decode(&v) || blank(v.Name) || blank(v.Platform) {
			return bad
		}
		if v.ID != "" {
			old := find(s.Channels, v.ID)
			if old == nil || v.Platform != old.Platform {
				return bad
			}
			b = old.Base
		}
		v.Base = b
		save(&s.Channels, &v)
	case "online", "member":
		var v Member
		if q.Op == "online" {
			q.Text = ""
			v = *a
			v.Online = !a.Online
		} else if !decode(&v) {
			return bad
		}
		if blank(v.Name) || !in(v.Role, "管理员", "运营", "客服") || v.Capacity < 0 || v.Capacity > 9999 || v.Weight < 1 || v.Weight > 1000 || (!v.AI && !strings.Contains(v.Email, "@")) {
			return bad
		}
		if v.ID == a.ID && (!v.Enabled || v.Role != a.Role || v.AI) {
			return denied
		}
		for _, m := range s.Members {
			if v.Email != "" && strings.EqualFold(m.Email, v.Email) && v.ID != m.ID {
				return validationError("邮箱已被使用")
			}
		}
		if !v.Enabled {
			v.Online = false
		}
		prev := false
		v.Duration = 0
		v.Since = 0
		if v.ID != "" {
			old := find(s.Members, v.ID)
			if old == nil || old.AI != v.AI {
				return bad
			}
			b = old.Base
			prev = old.Online
			v.Duration = old.Duration
			v.Since = old.Since
		}
		if v.Online != prev {
			if v.Online {
				v.Since = t
			} else {
				v.Duration += t - v.Since
				v.Since = 0
			}
			s.log(t, b.ID, "在线", map[bool]string{true: "上线", false: "离线"}[v.Online])
		}
		v.Base = b
		if !v.AI && (q.Text != "" || s.Passwords[v.ID] == "") {
			if len(q.Text) < 8 || len(q.Text) > 72 {
				return validationError("本地密码须为 8 至 72 字节")
			}
			hash, err := bcrypt.GenerateFromPassword([]byte(q.Text), bcrypt.DefaultCost)
			if err != nil {
				return err
			}
			s.Passwords[v.ID] = string(hash)
		}
		save(&s.Members, &v)
	case "contact", "import":
		if q.Op == "contact" {
			var v Contact
			if !decode(&v) {
				return bad
			}
			return s.contact(a, v, t)
		}
		var rows []Contact
		if !decode(&rows) || len(rows) == 0 || len(rows) > 500 {
			return bad
		}
		for i, v := range rows {
			v.ID = ""
			if err := s.contact(a, v, t); err != nil {
				return validationError("第 " + strconv.Itoa(i+1) + " 条：" + err.Error())
			}
		}
	case "tag":
		if blank(q.Text) || len(q.IDs) == 0 {
			return bad
		}
		for _, key := range q.IDs {
			p := find(s.Contacts, key)
			if !s.canContact(a, p) {
				return denied
			}
			p.Tags = addTag(p.Tags, q.Text)
		}
	case "inbound", "open":
		p := find(s.Contacts, q.ID)
		if !s.canContact(a, p) {
			return denied
		}
		if q.Op == "inbound" {
			return s.inbound(p, q.Text, t)
		}
		if !find(s.Channels, p.Channel).Enabled || p.Status == "黑名单" {
			return bad
		}
		c, _ := s.open(p, a.ID, t)
		if !s.canChat(a, c) {
			return denied
		}
	case "read", "send", "note", "close", "transfer", "chatMeta":
		c := find(s.Chats, q.ID)
		if !s.canChat(a, c) {
			return denied
		}
		if q.Op == "read" {
			c.Unread = 0
			return nil
		}
		if c.Closed > 0 {
			return validationError("会话已结束，请从客户页回聊")
		}
		if q.Op == "transfer" {
			if a.Role == "客服" && c.Owner != a.ID && (c.Owner != "" || q.Value != a.ID) {
				return denied
			}
			return s.transfer(c, q.Value, t)
		}
		if c.Owner == "" && a.Role == "客服" {
			return validationError("请先接入会话")
		}
		switch q.Op {
		case "send":
			return s.message(c, "成员", a.ID, q.Text, t)
		case "note":
			return s.message(c, "备注", a.ID, q.Text, t)
		case "close":
			s.closeChat(c, t)
		case "chatMeta":
			var v Chat
			if !decode(&v) || v.Helper != "" && (find(s.Members, v.Helper) == nil || v.Helper == c.Owner) {
				return bad
			}
			c.Helper = v.Helper
			c.Tags = v.Tags
			c.Note = v.Note
		}
	case "flow":
		var v Flow
		if !decode(&v) || blank(v.Name) || !in(v.Trigger, "创建会话", "收到消息") || !in(v.Action, "打标签", "转接", "回复") || blank(v.Value) || v.Channel != "" && find(s.Channels, v.Channel) == nil || v.Action == "转接" && find(s.Members, v.Value) == nil {
			return bad
		}
		if v.ID != "" {
			old := find(s.Flows, v.ID)
			if old == nil {
				return bad
			}
			b = old.Base
		}
		v.Base = b
		if v.ElseAction != "" && (!in(v.ElseAction, "打标签", "转接", "回复") || blank(v.ElseValue) || v.ElseAction == "转接" && find(s.Members, v.ElseValue) == nil || (blank(v.RequiredTag) && blank(v.Keyword))) {
			return bad
		}
		save(&s.Flows, &v)
	case "plan":
		var v Campaign
		if !decode(&v) || blank(v.Name) || blank(v.Text) || find(s.Channels, v.Channel) == nil || v.Every < 0 || v.Every > 365 || s.blocked(v.Text) {
			return bad
		}
		if v.ID != "" {
			old := find(s.Campaigns, v.ID)
			if old == nil || old.Status != "草稿" {
				return denied
			}
			b = old.Base
		}
		v.Status = "草稿"
		v.Base = b
		save(&s.Campaigns, &v)
	case "schedule", "planStatus":
		v := find(s.Campaigns, q.ID)
		if v == nil {
			return bad
		}
		switch {
		case q.Op == "schedule" && in(v.Status, "草稿", "已暂停"):
			v.Status = "运行中"
			if v.Next <= t {
				s.sendPlan(v, t)
			}
		case q.Value == "已暂停" && v.Status == "运行中":
			v.Status = q.Value
		case q.Value == "回收站" && v.Status != "运行中":
			v.Status = q.Value
		case q.Value == "草稿" && v.Status == "回收站":
			v.Status = q.Value
		default:
			return bad
		}
	case "receipt":
		d := find(s.Deliveries, q.ID)
		if d == nil || d.Error != "" {
			return bad
		}
		if d.Read == 0 {
			d.Read = t
		}
	case "item", "remove":
		return s.item(a, q, t)
	default:
		return bad
	}
	return nil
}

var money = regexp.MustCompile(`^[0-9]{1,10}(\.[0-9]{1,2})?$`)

func cents(n string) int64 {
	p, d, _ := strings.Cut(n, ".")
	v, _ := strconv.ParseInt(p+(d + "00")[:2], 10, 64)
	return v
}
func (s *State) item(a *Member, q Command, t int64) error {
	var v Item
	if q.Op == "remove" {
		old := find(s.Items, q.ID)
		if old == nil {
			return bad
		}
		v = *old
	} else if json.Unmarshal(q.Data, &v) != nil || blank(v.Name) || v.Fields == nil {
		return bad
	}
	if !in(v.Kind, "order", "product", "review", "reply", "material", "tag", "chatTag", "group", "view", "chatView", "template", "link", "app", "ad", "channelTag") {
		return bad
	}
	if a.Role == "客服" && !in(v.Kind, "order", "review", "reply", "view", "chatView") {
		return denied
	}
	if in(v.Kind, "template", "link") && !s.allowed(a, "营销") || v.Kind == "ad" && !s.allowed(a, "报告") {
		return denied
	}
	if in(v.Kind, "app", "channelTag") && a.Role != "管理员" {
		return denied
	}
	f := v.Fields
	if v.ID != "" {
		old := find(s.Items, v.ID)
		if old == nil || v.Kind != old.Kind || find(s.view(a).Items, v.ID) == nil {
			return denied
		}
		if a.Role == "客服" && old.Owner != a.ID && !in(v.Kind, "order", "review") {
			return denied
		}
		v.Base = old.Base
		v.Owner = old.Owner
		f["Clicks"] = old.Fields["Clicks"]
	} else {
		v.Base = base(t)
		v.Owner = a.ID
		f["Clicks"] = "0"
	}
	if a.Role == "客服" && in(v.Kind, "reply", "view", "chatView") {
		f["Scope"] = "私人"
	}
	if q.Op == "remove" {
		s.Items = filter(s.Items, func(i *Item) bool { return i.ID != v.ID })
		return nil
	}
	switch v.Kind {
	case "order":
		if !s.canContact(a, find(s.Contacts, f["Contact"])) || !money.MatchString(f["Amount"]) || !money.MatchString(f["Paid"]) || cents(f["Paid"]) > cents(f["Amount"]) {
			return validationError("请核对客户、订单金额及实付金额")
		}
		for _, o := range s.Items {
			if o.Kind == "order" && o.Name == v.Name && o.ID != v.ID {
				return validationError("订单号重复")
			}
		}
	case "product":
		stock, e := strconv.Atoi(f["Stock"])
		if e != nil || stock < 0 || !money.MatchString(f["Price"]) {
			return bad
		}
	case "review":
		if !s.canChat(a, find(s.Chats, f["Chat"])) || !in(f["Rating"], "", "1", "2", "3", "4", "5") {
			return bad
		}
	case "link":
		if len(words(f["Targets"])) == 0 {
			return bad
		}
		for _, k := range words(f["Targets"]) {
			if find(s.Channels, k) == nil {
				return bad
			}
		}
	case "ad":
		for _, k := range []string{"Spend", "Leads", "ClicksAd"} {
			if !money.MatchString(f[k]) {
				return bad
			}
		}
	case "reply", "template", "material":
		if blank(f["Text"]) {
			return bad
		}
	}
	save(&s.Items, &v)
	return nil
}
