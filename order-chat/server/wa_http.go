package main

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types"
)

type waOwner struct {
	mu      sync.Mutex
	ctx     context.Context
	dir     string
	devices map[string]*waDevice
}
type waRequest struct {
	Account, Chat, Text, Search string
	Limit                       int
	Seq                         int64
	Unread, Consent             bool
}

var waID = regexp.MustCompile("^[0-9a-f]{32}$")

// Only explicitly enabled individual CRM members get a device store.
func (h *live) startWA(ctx context.Context) error {
	root := os.Getenv("WA_DATA_DIR")
	allow := os.Getenv("WA_MEMBER_IDS")
	if root == "" || allow == "" {
		return nil
	}
	if !filepath.IsAbs(root) {
		return bad
	}
	h.wa = map[string]*waOwner{}
	for _, key := range strings.Split(allow, ",") {
		member := strings.TrimSpace(key)
		if !waID.MatchString(member) || h.wa[member] != nil {
			return bad
		}
		dir := filepath.Join(root, fmt.Sprintf("%x", digest(h.ns+":"+member)))
		if err := os.MkdirAll(dir, 0700); err != nil {
			return err
		}
		if err := os.Chmod(dir, 0700); err != nil {
			return err
		}
		o := &waOwner{dir: dir, ctx: ctx, devices: map[string]*waDevice{}}
		h.wa[member] = o
		if err := h.refreshWA(member, o); err != nil {
			return err
		}
	}
	go func() {
		tick := time.NewTicker(time.Minute)
		defer tick.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-tick.C:
				for member, o := range h.wa {
					_ = h.refreshWA(member, o)
				}
			}
		}
	}()
	return nil
}
func (h *live) refreshWA(member string, o *waOwner) error {
	var enabled int
	err := h.db.GetContext(o.ctx, &enabled, "SELECT COUNT(*) FROM members WHERE f_id=? AND f_enabled=1 AND f_ai=0", member)
	o.mu.Lock()
	defer o.mu.Unlock()
	if err != nil || enabled == 0 {
		for key, d := range o.devices {
			d.stop()
			delete(o.devices, key)
		}
		return err
	}
	if len(o.devices) > 0 {
		return nil
	}
	files, err := os.ReadDir(o.dir)
	if err != nil {
		return err
	}
	for _, f := range files {
		key := strings.TrimSuffix(f.Name(), ".db")
		if !f.Type().IsRegular() || !waID.MatchString(key) || key == f.Name() {
			continue
		}
		d, err := openWA(o.ctx, filepath.Join(o.dir, f.Name()))
		if err != nil {
			return err
		}
		d.status.ID = key
		o.devices[key] = d
		if d.status.Number == "" {
			// An interrupted first pairing has no archive. Keep it retryable across restarts.
			var empty bool
			if err := d.db.GetContext(o.ctx, &empty, "SELECT NOT EXISTS(SELECT 1 FROM wa_chat) AND NOT EXISTS(SELECT 1 FROM wa_message) AND NOT EXISTS(SELECT 1 FROM wa_attempt)"); err == nil && empty {
				d.phase("expired")
			} else {
				d.phase("revoked")
			}
		} else {
			d.phase("connecting")
			go d.connect(false)
		}
	}
	return nil
}
func (h *live) stopWA() {
	for _, o := range h.wa {
		o.mu.Lock()
		for _, d := range o.devices {
			d.stop()
		}
		o.mu.Unlock()
	}
}
func (h *live) whatsapp(w http.ResponseWriter, r *http.Request, ss staffSession, action string) {
	var req waRequest
	if r.Method != "POST" || body(r, &req) != nil {
		apiError(w, bad)
		return
	}
	o := h.wa[ss.ID]
	if o == nil {
		if action == "state" {
			jsonOut(w, 200, object{"Enabled": false})
			return
		}
		apiError(w, denied)
		return
	}
	if (action == "pair" || action == "retry") && !h.limit(r.Context(), "wa-pair:"+ss.ID, 6) || action == "send" && !h.limit(r.Context(), "wa-send:"+ss.ID, 30) {
		jsonOut(w, 429, object{"error": "操作频繁，请稍后再试"})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 18*time.Second)
	defer cancel()
	out, err := o.run(ctx, action, req, h.sessionKey(r), r.Header.Get("Idempotency-Key"))
	if err != nil {
		apiError(w, err)
		return
	}
	jsonOut(w, 200, out)
}
func (o *waOwner) run(ctx context.Context, action string, v waRequest, session, nonce string) (object, error) {
	o.mu.Lock()
	defer o.mu.Unlock()
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	d := o.devices[v.Account]
	if v.Account != "" && d == nil {
		return nil, denied
	}
	if d == nil && action != "state" && action != "pair" {
		return nil, bad
	}
	out := object{"Enabled": true}
	switch action {
	case "state":
		var list []waStatus
		for _, a := range o.devices {
			s, _, _ := a.snapshot("")
			list = append(list, s)
		}
		sort.Slice(list, func(i, j int) bool { return list[i].ID < list[j].ID })
		out["Accounts"] = list
		if d != nil {
			s, qr, ttl := d.snapshot(session)
			out["Current"], out["QR"], out["TTL"] = s, qr, ttl
			if s.Number != "" {
				return out, d.view(ctx, v, out)
			}
		}
	case "pair":
		if d != nil || !v.Consent || session == "" {
			return nil, bad
		}
		if len(o.devices) >= 4 {
			return nil, validationError("最多绑定 4 个账号，请先移除一个账号")
		}
		for _, a := range o.devices {
			s, _, _ := a.snapshot("")
			if s.Number == "" && in(s.Phase, "connecting", "scan") {
				return nil, validationError("已有二维码正在等待扫码")
			}
		}
		key := id()
		a, err := openWA(o.ctx, filepath.Join(o.dir, key+".db"))
		if err != nil {
			return nil, err
		}
		a.status = waStatus{ID: key, Phase: "connecting"}
		a.session = session
		o.devices[key] = a
		out["Account"] = key
		go a.connect(true)
	case "retry":
		s, _, _ := d.snapshot("")
		if !in(s.Phase, "offline", "failed", "expired") {
			return nil, conflict
		}
		if s.Number == "" && !v.Consent {
			return nil, bad
		}
		d.stop()
		a, err := openWA(o.ctx, d.path)
		if err != nil {
			return nil, err
		}
		if a.status.Number == "" && s.Number != "" {
			a.stop()
			d.phase("revoked")
			return nil, conflict
		}
		a.status.ID = v.Account
		a.status.Phase = "connecting"
		a.session = session
		o.devices[v.Account] = a
		go a.connect(a.status.Number == "")
	case "remove":
		if !v.Consent {
			return nil, bad
		}
		s, _, _ := d.snapshot("")
		if s.Number != "" && s.Phase != "revoked" {
			if s.Phase != "online" || d.client.Logout(ctx) != nil {
				return nil, validationError("请先在手机的「已关联的设备」中退出此设备，或恢复连接后重试")
			}
		}
		if err := d.remove(); err != nil {
			return nil, err
		}
		delete(o.devices, v.Account)
	case "read":
		return out, d.read(ctx, v)
	case "send":
		return out, d.send(ctx, v, nonce)
	default:
		return nil, bad
	}
	return out, nil
}

type waSender interface {
	IsLoggedIn() bool
	SendMessage(context.Context, types.JID, *waE2E.Message, ...whatsmeow.SendRequestExtra) (whatsmeow.SendResponse, error)
}

func (d *waDevice) send(ctx context.Context, v waRequest, nonce string) error {
	return d.reply(ctx, v, nonce, d.client)
}
func (d *waDevice) reply(ctx context.Context, v waRequest, nonce string, sender waSender) error {
	text := strings.TrimSpace(v.Text)
	j, err := types.ParseJID(v.Chat)
	if err != nil || j.IsEmpty() || !in(j.Server, types.DefaultUserServer, types.HiddenUserServer, types.GroupServer) || text == "" || utf8.RuneCountInString(text) > 4000 || len(nonce) < 16 || len(nonce) > 80 {
		return bad
	}
	var ok int
	if err = d.db.GetContext(ctx, &ok, "SELECT COUNT(*) FROM wa_chat WHERE chat=?", v.Chat); err != nil {
		return err
	}
	if ok == 0 {
		return denied
	}
	if s, _, _ := d.snapshot(""); s.Phase != "online" || !sender.IsLoggedIn() {
		return validationError("WhatsApp 未连接")
	}
	res, err := d.db.ExecContext(ctx, "INSERT OR IGNORE INTO wa_attempt(nonce) VALUES(?)", nonce)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		if d.db.GetContext(ctx, &ok, "SELECT delivered FROM wa_attempt WHERE nonce=?", nonce) == nil && ok == 1 {
			return nil
		}
		return conflict
	}
	resp, err := sender.SendMessage(ctx, j, &waE2E.Message{Conversation: &text}, whatsmeow.SendRequestExtra{Timeout: 14 * time.Second})
	if err == nil {
		err = d.save([]waMsg{{Chat: v.Chat, ID: resp.ID, At: resp.Timestamp.UnixMilli(), Mine: true, Body: text}}, "", false)
	}
	if err != nil {
		return validationError("发送结果未确认，请先在手机核实，避免重复发送")
	}
	_, err = d.db.ExecContext(d.ctx, "UPDATE wa_attempt SET delivered=1 WHERE nonce=?", nonce)
	return err
}
