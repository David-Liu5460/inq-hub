package main

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/jmoiron/sqlx"
	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waCommon"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/proto/waHistorySync"
	"go.mau.fi/whatsmeow/proto/waWeb"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	"google.golang.org/protobuf/proto"
)

func testWA(t *testing.T) *waDevice {
	t.Helper()
	d, err := openWA(context.Background(), filepath.Join(t.TempDir(), id()+".db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(d.stop)
	return d
}
func TestWAInbox(t *testing.T) {
	d := testWA(t)
	j := types.NewJID("15550100", types.DefaultUserServer)
	d.event(&events.PairSuccess{ID: j})
	d.event(&events.Connected{})
	text := &waE2E.Message{Conversation: proto.String("history")}
	row := &waWeb.WebMessageInfo{Key: &waCommon.MessageKey{ID: proto.String("old")}, MessageTimestamp: proto.Uint64(500), Message: text}
	hist := &events.HistorySync{Data: &waHistorySync.HistorySync{Conversations: []*waHistorySync.Conversation{{ID: proto.String(j.String()), Name: proto.String("Ada"), Messages: []*waHistorySync.HistorySyncMsg{{Message: row}}}}}}
	d.event(hist)
	m := &events.Message{Info: types.MessageInfo{MessageSource: types.MessageSource{Chat: j}, ID: "new", Timestamp: time.Unix(700, 0)}, Message: &waE2E.Message{ExtendedTextMessage: &waE2E.ExtendedTextMessage{Text: proto.String("hello")}}}
	d.event(m)
	d.event(m)
	d.event(hist)
	m.Info.ID = "protected"
	m.IsViewOnce = true
	d.event(m)
	m.IsViewOnce = false
	m.IsEphemeral = true
	d.event(m)
	v := waRequest{Chat: j.String(), Unread: true, Search: "HISTORY"}
	out := object{}
	if err := d.view(d.ctx, v, out); err != nil {
		t.Fatal(err)
	}
	chats := out["Chats"].([]waChat)
	msgs := out["Messages"].([]waMsg)
	if len(chats) != 1 || chats[0].Unread != 1 || chats[0].Preview != "hello" || len(msgs) != 2 || msgs[1].Body != "history" {
		t.Fatal(out)
	}
	v.Seq = msgs[0].Seq
	if err := d.read(d.ctx, v); err != nil {
		t.Fatal(err)
	}
	if err := d.view(d.ctx, v, out); err != nil || len(out["Chats"].([]waChat)) != 0 {
		t.Fatal("unread not cleared")
	}
	if err := d.send(d.ctx, waRequest{Chat: "13333@s.whatsapp.net", Text: "must not send"}, id()); err != denied {
		t.Fatal(err)
	}
	d.event(&events.LoggedOut{})
	d.event(&events.Disconnected{})
	if s, _, _ := d.snapshot(""); s.Phase != "revoked" {
		t.Fatal(s)
	}
}
func TestWAIsolation(t *testing.T) {
	d := testWA(t)
	d.session = "first"
	d.status = waStatus{ID: id(), Phase: "scan"}
	d.qr = "test-only"
	d.until = time.Now().Add(time.Minute)
	o := &waOwner{devices: map[string]*waDevice{d.status.ID: d}}
	req := waRequest{Account: d.status.ID}
	for _, session := range []string{"first", "second", ""} {
		out, err := o.run(d.ctx, "state", req, session, "")
		if err != nil || (out["QR"] != "") != (session == "first") {
			t.Fatal("wrong QR scope")
		}
	}
	d.until = time.Now().Add(-time.Second)
	if _, code, _ := d.snapshot("first"); code != "" {
		t.Fatal("expired QR")
	}
	other := &waOwner{}
	for _, op := range []string{"state", "send", "remove", "read", "retry"} {
		if _, err := other.run(d.ctx, op, req, "first", ""); err != denied {
			t.Fatal(op)
		}
	}
	if _, err := o.run(d.ctx, "pair", waRequest{}, "first", ""); err != bad {
		t.Fatal("missing consent")
	}
	req.Consent = true
	if _, err := o.run(d.ctx, "remove", req, "first", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(d.path); !os.IsNotExist(err) {
		t.Fatal("file not removed")
	}
}
func TestWAHandshake(t *testing.T) {
	if os.Getenv("WA_TEST_HANDSHAKE") != "1" {
		t.Skip("opt in to WhatsApp network check")
	}
	if err := probeWA(); err != nil {
		t.Fatal(err)
	}
}

type testSender struct {
	calls    int
	to, body string
}

func (s *testSender) IsLoggedIn() bool { return true }
func (s *testSender) SendMessage(ctx context.Context, to types.JID, msg *waE2E.Message, extra ...whatsmeow.SendRequestExtra) (whatsmeow.SendResponse, error) {
	s.calls++
	s.to = to.String()
	s.body = msg.GetConversation()
	return whatsmeow.SendResponse{ID: "out1", Timestamp: time.Unix(501, 0)}, nil
}
func TestWAReplyAndReopen(t *testing.T) {
	d := testWA(t)
	d.phase("online")
	req := waRequest{Chat: "15550100@s.whatsapp.net", Text: "reply"}
	if err := d.save([]waMsg{{Chat: req.Chat, At: 500000, ID: "in1", Body: "hello"}}, "Ada", false); err != nil {
		t.Fatal(err)
	}
	s := &testSender{}
	nonce := id()
	for i := 0; i < 2; i++ {
		if err := d.reply(d.ctx, req, nonce, s); err != nil {
			t.Fatal(err)
		}
	}
	if s.calls != 1 || s.body != req.Text || s.to != req.Chat {
		t.Fatal("unexpected recipient, content or duplicate delivery")
	}
	d.stop()
	reopened, err := openWA(context.Background(), d.path)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.stop()
	out := object{}
	if err = reopened.view(reopened.ctx, req, out); err != nil {
		t.Fatal(err)
	}
	rows := out["Messages"].([]waMsg)
	if len(rows) != 2 || !rows[0].Mine || rows[0].Body != req.Text {
		t.Fatal(rows)
	}
}

func TestWAEdgeAllowlist(t *testing.T) {
	for _, host := range []string{"web.whatsapp.com", "mmg.whatsapp.net", "mmg-fallback.whatsapp.net", "media-hkg1-1.cdn.whatsapp.net"} {
		if got, err := waTarget(host + ":443"); err != nil || got != host {
			t.Fatal(host)
		}
	}
	for _, addr := range []string{"web.whatsapp.com:22", "web.whatsapp.com.evil:443", "127.0.0.1:443", "mmg.whatsapp.net\n:443", "web.whatsapp.com", "some.whatsapp.net:443", "[::1]:443"} {
		if _, err := waTarget(addr); err == nil {
			t.Fatal(addr)
		}
	}
	t.Setenv("WA_EDGE_DIR", t.TempDir())
	t.Setenv("WA_IPV4_ONLY", "1")
	if _, err := waHTTPClient(); err == nil {
		t.Fatal("missing pin must not fall back to a direct connection")
	}
}

func TestWAInterruptedPairAndArchiveOnRestart(t *testing.T) {
	db, err := sqlx.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.MustExec("CREATE TABLE members(f_id TEXT, f_enabled INTEGER, f_ai INTEGER); INSERT INTO members VALUES ('staff',1,0)")
	o := &waOwner{ctx: context.Background(), dir: t.TempDir(), devices: map[string]*waDevice{}}
	h := &live{db: db, wa: map[string]*waOwner{"staff": o}}
	defer h.stopWA()
	empty, archive := id(), id()
	for _, key := range []string{empty, archive} {
		d, err := openWA(o.ctx, filepath.Join(o.dir, key+".db"))
		if err != nil {
			t.Fatal(err)
		}
		if key == archive {
			d.db.MustExec("INSERT INTO wa_chat VALUES('alice','Alice',1,'message',0)")
		}
		d.stop()
	}
	if err = h.refreshWA("staff", o); err != nil {
		t.Fatal(err)
	}
	if o.devices[empty].status.Phase != "expired" || o.devices[archive].status.Phase != "revoked" {
		t.Fatal("only empty pairings may restart")
	}
	if _, err = o.run(o.ctx, "retry", waRequest{Account: archive, Consent: true}, "session", ""); err != conflict {
		t.Fatal("archive must not be rebound")
	}
}
