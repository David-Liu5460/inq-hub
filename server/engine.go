package main

import (
	"math/rand/v2"
	"strconv"
	"strings"
)

func (s *State) load(key string) int {
	n := s.occupied[key]
	for _, c := range s.Chats {
		if c.Closed == 0 && c.Owner == key {
			n++
		}
	}
	return n
}
func (s *State) available(a *Member) bool {
	return a != nil && a.Enabled && a.Online && s.load(a.ID) < a.Capacity
}
func (s *State) assign(p *Contact) string {
	if !s.Settings.Auto {
		return ""
	}
	pool := filter(s.Members, s.available)
	if len(pool) == 0 {
		return ""
	}
	ai := filter(pool, func(a *Member) bool { return a.AI })
	if len(ai) > 0 {
		return ai[rand.IntN(len(ai))].ID
	}
	if s.Settings.Prefer && s.available(find(pool, p.Owner)) {
		return p.Owner
	}
	switch s.Settings.Mode {
	case "轮询":
		i := s.Settings.Cursor % len(pool)
		s.Settings.Cursor++
		return pool[i].ID
	case "权重":
		n := 0
		for _, a := range pool {
			n += a.Weight
		}
		i := rand.IntN(n)
		for _, a := range pool {
			i -= a.Weight
			if i < 0 {
				return a.ID
			}
		}
	}
	best := pool[0]
	for _, a := range pool[1:] {
		if s.load(a.ID) < s.load(best.ID) {
			best = a
		}
	}
	return best.ID
}
func (s *State) open(p *Contact, owner string, t int64) (*Chat, bool) {
	for _, c := range s.Chats {
		if c.Contact == p.ID && c.Closed == 0 {
			return c, false
		}
	}
	c := &Chat{Base: base(t), Contact: p.ID, Owner: owner, Last: t}
	s.Chats = append(s.Chats, c)
	if owner != "" {
		p.Owner = owner
	}
	return c, true
}
func (s *State) blocked(text string) bool {
	for _, w := range words(s.Settings.Sensitive) {
		if w = strings.TrimSpace(w); w != "" && includes(text, w) {
			return true
		}
	}
	return false
}
func (s *State) message(c *Chat, src, actor, text string, t int64) error {
	if c == nil || c.Closed != 0 || blank(text) || len([]rune(text)) > 4000 {
		return bad
	}
	p := find(s.Contacts, c.Contact)
	if !in(src, "备注", "系统") {
		if !find(s.Channels, p.Channel).Enabled {
			return validationError("渠道已停用")
		}
		if p.Status == "黑名单" {
			return validationError("该联系人已列入黑名单")
		}
		if src != "客户" && s.blocked(text) {
			return validationError("消息包含敏感词，请修改后重试")
		}
		c.Last = t
	}
	if src == "客户" {
		c.Unread++
		c.Pending = true
		for i := len(s.Deliveries) - 1; i >= 0; i-- {
			d := s.Deliveries[i]
			if d.Contact == p.ID && d.Error == "" && t >= d.At && t-d.At <= 7*day {
				if d.Replied == 0 {
					d.Replied = t
				}
				break
			}
		}
	} else if has(s.Settings.ReplySources, src) {
		c.Pending = false
	}
	s.Messages = append(s.Messages, &Message{base(t), c.ID, src, actor, text})
	if s.Settings.Webhook != "" && src != "备注" {
		s.log(t, actor, "Webhook", "message.created · "+c.ID+" · 本地模拟")
	}
	return nil
}
func (s *State) transfer(c *Chat, to string, t int64) error {
	if c.Closed > 0 {
		return bad
	}
	if to == c.Owner {
		return nil
	}
	a := find(s.Members, to)
	name := "待分配"
	if to != "" {
		if !s.available(a) {
			return validationError("目标成员离线、已停用或接待已满")
		}
		name = a.Name
		find(s.Contacts, c.Contact).Owner = to
	}
	c.Owner = to
	if c.Helper == to {
		c.Helper = ""
	}
	return s.message(c, "系统", "", "已转至 "+name, t)
}
func (s *State) inbound(p *Contact, text string, t int64) error {
	c, fresh := s.open(p, "", t)
	if fresh {
		c.Owner = s.assign(p)
		if c.Owner != "" {
			p.Owner = c.Owner
		}
	}
	if err := s.message(c, "客户", "", text, t); err != nil {
		return err
	}
	for _, f := range s.Flows {
		if !f.Enabled || f.Channel != "" && f.Channel != p.Channel || f.Trigger == "创建会话" && !fresh {
			continue
		}
		var err error
		action, value := f.Action, f.Value
		if !includes(text, f.Keyword) || (f.RequiredTag != "" && !has(p.Tags, f.RequiredTag)) {
			if f.ElseAction == "" {
				continue
			}
			action, value = f.ElseAction, f.ElseValue
		}
		switch action {
		case "打标签":
			p.Tags = addTag(p.Tags, value)
		case "转接":
			err = s.transfer(c, value, t)
		case "回复":
			err = s.message(c, "工作流", "", render(value, p), t)
		}
		result := "成功"
		if err != nil {
			result = err.Error()
		}
		s.Runs = append(s.Runs, &Run{base(t), f.ID, c.ID, p.ID, result})
	}
	if a := find(s.Members, c.Owner); a != nil && a.AI && a.Enabled && a.Reply != "" {
		if err := s.message(c, "AI", a.ID, render(a.Reply, p), t); err != nil {
			s.log(t, a.ID, "自动回复", err.Error())
		}
	}
	return nil
}
func render(text string, p *Contact) string { return strings.ReplaceAll(text, "{{姓名}}", p.Name) }
func (s *State) closeChat(c *Chat, t int64) {
	c.Closed = t
	c.Unread = 0
	c.Pending = false
	if s.Settings.Invite {
		s.Items = append(s.Items, &Item{base(t), "review", "服务邀评", c.Owner, true, map[string]string{"Chat": c.ID}})
	}
}
func (s *State) sendPlan(plan *Campaign, t int64) {
	for _, p := range s.Contacts {
		if p.Channel != plan.Channel || p.Status != "正常" || plan.Tag != "" && !has(p.Tags, plan.Tag) {
			continue
		}
		d := &Delivery{Base: base(t), Campaign: plan.ID, Contact: p.ID}
		text := render(plan.Text, p)
		if !find(s.Channels, p.Channel).Enabled {
			d.Error = "渠道已停用"
		} else if s.blocked(text) || len([]rune(text)) > 4000 {
			d.Error = "内容受限"
		} else {
			c, _ := s.open(p, p.Owner, t)
			d.Chat = c.ID
			if err := s.message(c, "营销", "", text, t); err != nil {
				d.Error = err.Error()
			}
		}
		s.Deliveries = append(s.Deliveries, d)
	}
	plan.Status = "已完成"
	if plan.Every > 0 {
		plan.Next = t + day*int64(plan.Every)
		plan.Status = "运行中"
	}
	s.log(t, "", "群发", "已执行本地计划 "+plan.Name)
}
func (s *State) tick(t int64) bool {
	changed := false
	for _, p := range s.Campaigns {
		if p.Status == "运行中" && p.Next <= t {
			s.sendPlan(p, t)
			changed = true
		}
	}
	if s.Settings.Timeout > 0 {
		for _, c := range s.Chats {
			a := find(s.Members, c.Owner)
			if c.Closed == 0 && (a == nil || a.AI) && t-c.Last >= int64(s.Settings.Timeout)*60000 {
				s.closeChat(c, t)
				s.log(t, "", "自动结束", c.ID)
				changed = true
			}
		}
	}
	return changed
}
func (s *State) split(link *Item, region string) (string, error) {
	if link == nil || link.Kind != "link" || !link.Enabled {
		return "", denied
	}
	if areas := link.Fields["Areas"]; areas != "" && !has(areas, region) {
		return "", validationError("该地区不可访问")
	}
	options := []string{}
	for _, key := range words(link.Fields["Targets"]) {
		if c := find(s.Channels, key); c != nil && c.Enabled {
			options = append(options, c.Name)
		}
	}
	if len(options) == 0 {
		return "", validationError("没有可用渠道")
	}
	count, _ := strconv.Atoi(link.Fields["Clicks"])
	link.Fields["Clicks"] = strconv.Itoa(count + 1)
	return options[count%len(options)], nil
}
