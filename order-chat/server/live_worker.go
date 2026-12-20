package main

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"strings"
	"time"
)

type job struct {
	id             uint64
	kind, ref, key string
	attempt        int
}

// Reserve in a short transaction. Never keep a database lock across a network call.
func (h *live) claim(ctx context.Context) (j job, err error) {
	tx, e := h.db.BeginTx(ctx, nil)
	if e != nil {
		return j, e
	}
	defer tx.Rollback()
	e = tx.QueryRowContext(ctx, "SELECT id,kind,ref,dedup,attempts FROM jobs WHERE state='pending' AND available<=? ORDER BY available,id LIMIT 1 FOR UPDATE SKIP LOCKED", now()).Scan(&j.id, &j.kind, &j.ref, &j.key, &j.attempt)
	if e != nil {
		return j, e
	}
	j.attempt++
	_, e = tx.ExecContext(ctx, "UPDATE jobs SET attempts=attempts+1,state='working',available=? WHERE id=?", now()+120000, j.id)
	if e != nil {
		return j, e
	}
	return j, tx.Commit()
}

func (h *live) worker(ctx context.Context) {
	var next int64
	for ctx.Err() == nil {
		if t := now(); t >= next {
			next = t + 5000
			if e := h.maintain(ctx, t); e != nil {
				slog.Error("scheduler failed")
			}
		}
		j, e := h.claim(ctx)
		if e != nil {
			if !errors.Is(e, sql.ErrNoRows) && ctx.Err() == nil {
				slog.Error("job reservation failed")
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(500 * time.Millisecond):
			}
			continue
		}
		if e = h.process(ctx, j); e != nil {
			slog.Error("job settlement failed", "job", j.id)
		}
	}
}
func (h *live) process(parent context.Context, j job) error {
	ctx, cancel := context.WithTimeout(parent, 75*time.Second)
	defer cancel()
	outcome, remote := "retry", ""
	switch j.kind {
	case "mail":
		outcome = h.sendEmail(ctx, j.ref)
	case "out":
		outcome, remote = h.deliver(ctx, j.ref)
	case "fanout":
		if h.fanout(ctx, j) == nil {
			h.publish()
			return nil
		}
	case "sync":
		p := h.routes[j.ref]
		if p.Kind == "微信客服" && h.syncWecom(ctx, j.ref, p) {
			outcome = "done"
		}
	}
	return h.settle(ctx, j, outcome, remote)
}
func (h *live) maintain(ctx context.Context, t int64) error {
	// A lost external response is ambiguous. Never replay it on lease expiry.
	var expired []uint64
	if e := h.db.SelectContext(ctx, &expired, "SELECT id FROM jobs WHERE state='working' AND available<? LIMIT 50", t); e != nil {
		return e
	}
	for _, n := range expired {
		var j job
		j.id = n
		if e := h.db.QueryRowContext(ctx, "SELECT kind,ref,attempts FROM jobs WHERE id=? AND state='working' AND available<?", n, t).Scan(&j.kind, &j.ref, &j.attempt); e != nil {
			continue
		}
		res := "retry"
		if j.kind == "out" || j.kind == "mail" {
			res = "unknown"
		}
		if e := h.settle(ctx, j, res, ""); e != nil {
			return e
		}
	}
	u, e := begin(ctx, h.db, true)
	if e != nil {
		return e
	}
	defer u.Rollback()
	u.rows(&u.Campaigns, "SELECT * FROM campaigns WHERE f_status='运行中' AND f_next<=? ORDER BY f_next LIMIT 10", t)
	if u.Settings.Timeout > 0 {
		u.rows(&u.Chats, "SELECT c.* FROM chats c LEFT JOIN members m ON c.f_owner=m.f_id WHERE c.f_closed=0 AND (m.f_id IS NULL OR m.f_ai) AND c.f_last<=? LIMIT 50", t-int64(u.Settings.Timeout)*60000)
	}
	if u.err != nil {
		return u.err
	}
	var expiredSales []record
	u.rows(&expiredSales, "SELECT * FROM records WHERE f_kind IN ('customer','lead') AND f_due<>'' AND f_due<? AND NOT f_archived AND NOT f_pool AND f_status<>'已转化' LIMIT 50", time.Now().In(zone).Format(time.DateOnly))
	if u.err != nil {
		return u.err
	}
	for _, v := range expiredSales {
		v.Pool = true
		u.saveRecord(&Member{Base: Base{ID: v.Owner}}, &v, "系统到期退公海", false)
	}
	if len(u.Chats)+len(u.Campaigns)+len(expiredSales) == 0 {
		return nil
	}
	u.track()
	for _, c := range u.Chats {
		u.closeChat(c, t)
		u.log(t, "", "自动结束", c.ID)
	}
	for _, p := range u.Campaigns {
		ch := find(u.Channels, p.Channel)
		if ch == nil || !ch.Enabled || !in(ch.Platform, "聊天插件", "Telegram Bot") {
			p.Status = "已暂停"
			continue
		}
		u.exec("INSERT INTO jobs(kind,ref,dedup,available) SELECT 'fanout',p.f_id,CONCAT(?,p.f_id),?"+eligible, p.ID+":"+id()+":", t, p.Channel, p.Tag, p.Tag)
		p.Status = "已完成"
		if p.Every > 0 {
			p.Next = t + int64(p.Every)*day
			p.Status = "运行中"
		}
		u.log(t, "", "群发", "已排队 "+p.Name)
	}
	if e = u.flush(); e != nil {
		return e
	}
	if e = u.Commit(); e == nil {
		h.publish()
	}
	return e
}
func (h *live) fanout(ctx context.Context, j job) error {
	u, e := begin(ctx, h.db, true)
	if e != nil {
		return e
	}
	defer u.Rollback()
	var ok int
	if !u.one(&ok, "SELECT 1 FROM jobs WHERE id=? AND attempts=? AND state='working' FOR UPDATE", j.id, j.attempt) {
		return u.err
	}
	plan, _, _ := strings.Cut(j.key, ":")
	var p Campaign
	if u.one(&p, "SELECT * FROM campaigns WHERE f_id=? AND f_status IN ('已完成','运行中')", plan) {
		u.rows(&u.Contacts, "SELECT p.*"+eligible+"AND p.f_id=?", p.Channel, p.Tag, p.Tag, j.ref)
	}
	if len(u.Contacts) > 0 {
		c := u.Contacts[0]
		u.rows(&u.Chats, "SELECT * FROM chats WHERE active_contact=?", j.ref)
		u.track()
		d := &Delivery{Base: base(now()), Campaign: p.ID, Contact: c.ID}
		ch := find(u.Channels, c.Channel)
		var valid int
		if ch.Platform == "聊天插件" {
			u.one(&valid, "SELECT COUNT(*) FROM guest_sessions WHERE contact_id=? AND expires>?", c.ID, now())
		} else if ch.Platform == "Telegram Bot" {
			u.one(&valid, "SELECT COUNT(*) FROM identities WHERE contact_id=?", c.ID)
		}
		text := render(p.Text, c)
		if !ch.Enabled || valid == 0 {
			d.Error = "渠道或接收身份不可用"
		} else if u.blocked(text) || len([]rune(text)) > 4000 {
			d.Error = "内容受限"
		} else {
			chat, _ := u.open(c, c.Owner, d.At)
			d.Chat = chat.ID
			if err := u.message(chat, "营销", "", text, d.At); err != nil {
				d.Error = err.Error()
			} else if ch.Platform != "聊天插件" {
				d.Error = "等待平台确认"
			}
		}
		u.Deliveries = append(u.Deliveries, d)
		if e = u.flush(); e != nil {
			return e
		}
		if e = u.queueMessages(d.ID); e != nil {
			return e
		}
	}
	u.exec("UPDATE jobs SET state='done' WHERE id=?", j.id)
	if u.err != nil {
		return u.err
	}
	return u.Commit()
}

func (h *live) deliver(ctx context.Context, id string) (string, string) {
	var ch, to, text, contact, source string
	var stamp int64
	e := h.db.QueryRowContext(ctx, `SELECT i.channel_id,i.remote_id,m.f_text,i.contact_id,m.f_source,i.last_in FROM messages m JOIN chats c ON c.f_id=m.f_chat JOIN contacts p ON p.f_id=c.f_contact JOIN identities i ON i.contact_id=p.f_id AND i.channel_id=p.f_channel JOIN channels a ON a.f_id=p.f_channel JOIN dispatch d ON d.msg=m.f_id WHERE m.f_id=? AND d.status='queued' AND a.f_enabled AND p.f_status<>'黑名单' AND (m.f_source<>'营销' OR (p.f_status='正常' AND EXISTS(SELECT 1 FROM subscriptions s WHERE s.contact_id=p.f_id AND s.revoked_at=0)))`, id).Scan(&ch, &to, &text, &contact, &source, &stamp)
	if e != nil && e != sql.ErrNoRows {
		return "retry", ""
	}
	p := h.routes[ch]
	if e != nil || p.Kind == "" || !withinWindow(p.Kind, stamp) {
		return "failed", ""
	}
	if p.Kind == "微信客服" {
		res, e := h.db.ExecContext(ctx, "UPDATE identities SET replies=replies+1 WHERE contact_id=? AND replies<5 AND last_in=?", contact, stamp)
		if e != nil {
			return "retry", ""
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return "failed", ""
		}
	}
	status, rid := h.sendRemote(ctx, p, to, text, id)
	if p.Kind == "微信客服" && in(status, "retry", "failed") {
		h.db.ExecContext(ctx, "UPDATE identities SET replies=GREATEST(0,replies-1) WHERE contact_id=? AND last_in=?", contact, stamp)
	}
	return status, rid
}
func (h *live) settle(ctx context.Context, j job, result, rid string) error {
	u, e := begin(ctx, h.db, true)
	if e != nil {
		return e
	}
	defer u.Rollback()
	var ok int
	if !u.one(&ok, "SELECT 1 FROM jobs WHERE id=? AND attempts=? AND state='working' FOR UPDATE", j.id, j.attempt) {
		return u.err
	}
	state, detail, t := "done", "", now()
	if result == "retry" && j.attempt >= 5 {
		result = "failed"
	}
	switch result {
	case "retry":
		state = "pending"
		t += 5000 << j.attempt
	case "unknown":
		state = result
		detail = "平台结果不明，请核对后再发"
	case "failed":
		state = result
		detail = "任务失败，请检查身份、授权和渠道状态"
	}
	u.exec("UPDATE jobs SET state=?,detail=?,available=? WHERE id=?", state, detail, t, j.id)
	if j.kind == "mail" {
		if v := u.record(j.ref); v != nil && v.Status == "发件箱" {
			v.Status = map[string]string{"accepted": "已发送", "failed": "发送失败", "unknown": "结果待核对"}[result]
			if v.Status == "已发送" {
				v.At = t
			}
			u.saveRecord(&Member{Base: Base{ID: v.Owner}}, v, v.Status, false)
		}
	}
	if j.kind == "out" && result != "retry" {
		u.exec("UPDATE dispatch SET status=?,provider_id=?,updated=? WHERE msg=? AND status='queued'", result, rid, t, j.ref)
		u.exec("UPDATE deliveries a JOIN dispatch d ON a.f_id=d.delivery SET a.f_error=?,a.f_rev=? WHERE d.msg=?", detail, u.rev, j.ref)
		if result == "accepted" {
			u.exec(`UPDATE chats c JOIN messages m ON c.f_id=m.f_chat SET c.f_pending=0,c.f_rev=? WHERE m.f_id=? AND FIND_IN_SET(m.f_source,?) AND NOT EXISTS (SELECT 1 FROM messages n WHERE n.f_chat=c.f_id AND n.seq>m.seq AND n.f_source='客户')`, u.rev, j.ref, u.Settings.ReplySources)
		}
	}
	u.exec("UPDATE site SET rev=? WHERE id=1", u.rev)
	if u.err != nil {
		return u.err
	}
	if e = u.Commit(); e == nil {
		h.publish()
	}
	return e
}
func (h *live) status(ctx context.Context, channel, rid, status string) error {
	if rid == "" || !in(status, "sent", "delivered", "read", "failed") {
		return nil
	}
	u, e := begin(ctx, h.db, true)
	if e != nil {
		return e
	}
	defer u.Rollback()
	var msg, old string
	e = u.QueryRowContext(ctx, `SELECT d.msg,d.status FROM dispatch d JOIN messages m ON d.msg=m.f_id JOIN chats c ON m.f_chat=c.f_id JOIN contacts p ON p.f_id=c.f_contact WHERE d.provider_id=? AND p.f_channel=? LIMIT 1`, rid, channel).Scan(&msg, &old)
	if e == sql.ErrNoRows {
		return nil
	}
	if e != nil {
		return e
	}
	rank := map[string]int{"accepted": 1, "sent": 2, "failed": 3, "delivered": 4, "read": 5}
	if rank[old] >= rank[status] {
		return nil
	}
	u.exec("UPDATE dispatch SET status=?,updated=? WHERE msg=?", status, now(), msg)
	u.exec("UPDATE site SET rev=? WHERE id=1", u.rev)
	if u.err != nil {
		return u.err
	}
	if e = u.Commit(); e == nil {
		h.publish()
	}
	return e
}
