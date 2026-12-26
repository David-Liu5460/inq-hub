package main

import (
	"context"
	"net/url"
	"os"
	"strings"

	"github.com/jmoiron/sqlx"
	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/store/sqlstore"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	_ "modernc.org/sqlite"
)

// One file per linked device. Never forward personal history to shared CRM workflows.
const waSchema = `
CREATE TABLE IF NOT EXISTS wa_chat(
 chat TEXT PRIMARY KEY, name TEXT NOT NULL, last INTEGER NOT NULL, preview TEXT NOT NULL, unread INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS wa_message(
 seq INTEGER PRIMARY KEY, chat TEXT NOT NULL, id TEXT NOT NULL, sender TEXT NOT NULL, mine INTEGER NOT NULL,
 body TEXT NOT NULL, at INTEGER NOT NULL, unseen INTEGER NOT NULL, UNIQUE(chat,id)
);
CREATE INDEX IF NOT EXISTS wa_thread ON wa_message(chat,at,seq);
CREATE INDEX IF NOT EXISTS wa_recent ON wa_chat(last);
CREATE TABLE IF NOT EXISTS wa_attempt(nonce TEXT PRIMARY KEY, delivered INTEGER NOT NULL DEFAULT 0);
`

type waMsg struct {
	Seq, At                int64
	Chat, ID, Body, Sender string
	Mine                   bool
}
type waChat struct {
	Chat, Name, Preview string
	Last, Unread        int64
}

func openWA(ctx context.Context, path string) (*waDevice, error) {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err = f.Close(); err != nil {
		return nil, err
	}
	u := url.URL{Scheme: "file", Path: path}
	db, err := sqlx.Open("sqlite", u.String()+"?_pragma=foreign_keys(1)&_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(4)
	defer func() {
		if err != nil {
			db.Close()
		}
	}()
	store := sqlstore.NewWithDB(db.DB, "sqlite", nil)
	if err = store.Upgrade(ctx); err != nil {
		return nil, err
	}
	if _, err = db.ExecContext(ctx, waSchema); err != nil {
		return nil, err
	}
	dev, err := store.GetFirstDevice(ctx)
	if err != nil {
		return nil, err
	}
	c, err := waHTTPClient()
	if err != nil {
		return nil, err
	}
	child, cancel := context.WithCancel(ctx)
	d := &waDevice{ctx: child, cancel: cancel, db: db, client: whatsmeow.NewClient(dev, nil), path: path}
	d.status.Number = dev.GetJID().User
	if c != nil {
		d.client.SetPreLoginHTTPClient(c)
		d.client.SetWebsocketHTTPClient(c)
		d.client.SetMediaHTTPClient(c)
	}
	d.client.AddEventHandler(d.event)
	return d, nil
}

func (d *waDevice) convert(e *events.Message) waMsg {
	if e == nil || e.Message == nil || e.IsViewOnce || e.IsEphemeral || e.Message.GetExtendedTextMessage().GetContextInfo().GetExpiration() != 0 || e.Info.ID == "" || e.Info.Timestamp.Unix() <= 0 {
		return waMsg{}
	}
	j := e.Info.Chat.ToNonAD()
	if !in(j.Server, types.DefaultUserServer, types.HiddenUserServer, types.GroupServer) || j.User == "" {
		return waMsg{}
	}
	if j.Server == types.HiddenUserServer && d.client.Store.LIDs != nil {
		if pn, err := d.client.Store.GetAltJID(d.ctx, j); err == nil && !pn.IsEmpty() {
			j = pn.ToNonAD()
		}
	}
	m := e.Message
	text := m.GetConversation()
	if text == "" {
		text = m.GetExtendedTextMessage().GetText()
	}
	if text == "" {
		switch {
		case m.ImageMessage != nil:
			text = "[图片] " + m.ImageMessage.GetCaption()
		case m.VideoMessage != nil:
			text = "[视频] " + m.VideoMessage.GetCaption()
		case m.DocumentMessage != nil:
			text = "[文件] " + m.DocumentMessage.GetFileName()
		case m.AudioMessage != nil:
			text = "[语音]"
		case m.StickerMessage != nil:
			text = "[贴纸]"
		default:
			return waMsg{}
		}
	}
	sender := ""
	if !e.Info.IsFromMe {
		sender = e.Info.PushName
		if sender == "" && e.Info.IsGroup {
			sender = e.Info.Sender.User
		}
	}
	return waMsg{Chat: j.String(), ID: e.Info.ID, Body: text, At: e.Info.Timestamp.UnixMilli(), Mine: e.Info.IsFromMe, Sender: sender}
}

func (d *waDevice) save(batch []waMsg, name string, history bool) error {
	if len(batch) == 0 {
		return nil
	}
	tx, err := d.db.BeginTx(d.ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, m := range batch {
		if m.Chat == "" {
			continue
		}
		fresh := !history && !m.Mine
		res, e := tx.ExecContext(d.ctx, `INSERT INTO wa_message(chat,id,sender,mine,body,at,unseen) VALUES(?,?,?,?,?,?,?) ON CONFLICT(chat,id) DO NOTHING`, m.Chat, m.ID, m.Sender, m.Mine, m.Body, m.At, fresh)
		if e != nil {
			return e
		}
		if n, _ := res.RowsAffected(); n == 0 {
			continue
		}
		label := name
		if label == "" && !strings.HasSuffix(m.Chat, "@g.us") {
			label = m.Sender
		}
		_, e = tx.ExecContext(d.ctx, `INSERT INTO wa_chat(chat,name,last,preview,unread) VALUES(?,?,?,substr(?,1,100),?)
   ON CONFLICT(chat) DO UPDATE SET
    name=CASE WHEN wa_chat.name='' THEN excluded.name ELSE wa_chat.name END,
    preview=CASE WHEN excluded.last>=wa_chat.last THEN excluded.preview ELSE wa_chat.preview END,
    last=max(wa_chat.last,excluded.last),unread=wa_chat.unread+excluded.unread`, m.Chat, label, m.At, m.Body, fresh)
		if e != nil {
			return e
		}
	}
	return tx.Commit()
}
func (d *waDevice) history(e *events.HistorySync) {
	for _, c := range e.Data.GetConversations() {
		j, err := types.ParseJID(c.GetID())
		if j.Server == types.HiddenUserServer {
			if pn, parseErr := types.ParseJID(c.GetPnJID()); parseErr == nil && pn.Server == types.DefaultUserServer && pn.User != "" {
				j = pn
			}
		}
		if err != nil || d.ctx.Err() != nil {
			continue
		}
		name := c.GetDisplayName()
		if name == "" {
			name = c.GetName()
		}
		batch := make([]waMsg, 0, 100)
		for _, row := range c.GetMessages() {
			if row.GetMessage() == nil {
				continue
			}
			msg, err := d.client.ParseWebMessage(j, row.GetMessage())
			if err != nil {
				continue
			}
			if m := d.convert(msg); m.Chat != "" {
				batch = append(batch, m)
			}
			if len(batch) == 100 {
				d.record(batch, name, true)
				batch = batch[:0]
			}
		}
		d.record(batch, name, true)
	}
}
func (d *waDevice) view(ctx context.Context, v waRequest, out object) error {
	var list []waChat
	var msgs []waMsg
	if len(v.Search) > 500 {
		return bad
	}
	if v.Limit < 50 || v.Limit > 500 {
		v.Limit = 100
	}
	err := d.db.SelectContext(ctx, &list, `SELECT * FROM wa_chat WHERE (?=0 OR unread>0) AND
 (?='' OR instr(lower(name||' '||chat),lower(?))>0 OR EXISTS(SELECT 1 FROM wa_message m WHERE m.chat=wa_chat.chat AND instr(lower(body),lower(?))>0))
 ORDER BY last DESC,chat LIMIT ?`, v.Unread, v.Search, v.Search, v.Search, v.Limit)
	if err != nil {
		return err
	}
	if v.Chat != "" {
		err = d.db.SelectContext(ctx, &msgs, `SELECT seq,chat,id,sender,mine,body,at FROM wa_message WHERE chat=? ORDER BY at DESC,seq DESC LIMIT ?`, v.Chat, v.Limit)
		if err != nil {
			return err
		}
	}
	out["Chats"], out["Messages"] = list, msgs
	return nil
}
func (d *waDevice) read(ctx context.Context, v waRequest) error {
	tx, err := d.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "UPDATE wa_message SET unseen=0 WHERE chat=? AND seq<=? AND unseen=1", v.Chat, v.Seq); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "UPDATE wa_chat SET unread=(SELECT COUNT(*) FROM wa_message WHERE chat=? AND unseen=1) WHERE chat=?", v.Chat, v.Chat); err != nil {
		return err
	}
	return tx.Commit()
}
