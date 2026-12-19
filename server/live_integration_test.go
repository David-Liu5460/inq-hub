//go:build live

package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"github.com/redis/go-redis/v9"
	wx "github.com/silenceper/wechat/v2/util"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"
)

// Requires a disposable, already provisioned MySQL and Redis pair, with no other worker.
func TestChannelRoundTrip(t *testing.T) {
	if os.Getenv("CRM_INTEGRATION") != "1" {
		t.Skip("only run in isolated fixture")
	}
	if os.Getenv("MYSQL_DATABASE") != "crm_check" || !strings.HasPrefix(os.Getenv("MYSQL_ADDR"), "127.0.0.1:") || !strings.HasPrefix(os.Getenv("REDIS_ADDR"), "127.0.0.1:") {
		t.Fatal("requires isolated local services")
	}
	ctx := context.Background()
	db, e := connectLive()
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	h := live{db: db, ns: id(), routes: map[string]provider{}, cache: redis.NewClient(&redis.Options{Addr: os.Getenv("REDIS_ADDR"), Password: secret("REDIS_PASSWORD")})}
	defer h.cache.Close()
	var a staffSession
	if e = db.QueryRow("SELECT member_id,generation FROM credentials JOIN members ON member_id=f_id WHERE f_email=?", required("ADMIN_EMAIL")).Scan(&a.ID, &a.Gen); e != nil {
		t.Fatal(e)
	}
	serial := time.Now().UnixMicro()
	ref := id()
	stamp := time.Now().Unix()
	for i, k := range []string{"Messenger", "Instagram", "WhatsApp API", "Telegram Bot", "微信客服"} {
		p := provider{Key: fmt.Sprintf("test%d%d", serial, i), Kind: k, Name: "test " + k, Account: fmt.Sprint(serial), Version: "v22.0", Verify: id(), Secret: id(), Token: fmt.Sprint(serial) + ":fake", Corp: "corp", AES: strings.Repeat("A", 43)}
		h.routes[accountID(p.Key)] = p
	}
	if e = h.configure(); e != nil {
		t.Fatal(e)
	}
	for channel, p := range h.routes {
		t.Run(p.Kind, func(t *testing.T) {
			suffix, body := "", ""
			switch p.Kind {
			case "Messenger", "Instagram":
				body = fmt.Sprintf(`{"entry":[{"id":"%s","messaging":[{"sender":{"id":"101"},"recipient":{"id":"%s"},"timestamp":%d,"message":{"text":"hello","mid":"%s"}}]}]}`, p.Account, p.Account, stamp*1000, ref)
			case "WhatsApp API":
				body = fmt.Sprintf(`{"entry":[{"changes":[{"value":{"metadata":{"phone_number_id":"%s"},"messages":[{"id":"%s","from":"101","type":"text","timestamp":"%d","text":{"body":"hello"}}]}}]}]}`, p.Account, ref, stamp)
			case "Telegram Bot":
				body = fmt.Sprintf(`{"update_id":%d,"message":{"from":{"first_name":"Test"},"chat":{"id":101,"type":"private"},"date":%d,"text":"hello"}}`, serial, stamp)
			case "微信客服":
				payload := []byte("<xml><Event>kf_msg_or_event</Event><Token>example</Token><OpenKfId>" + p.Account + "</OpenKfId></xml>")
				encrypted, err := wx.EncryptMsg([]byte("0123456789abcdef"), payload, p.Corp, p.AES)
				if err != nil {
					t.Fatal(err)
				}
				signature := wx.Signature(p.Verify, fmt.Sprint(stamp), "abc", string(encrypted))
				suffix = "?" + url.Values{"timestamp": {fmt.Sprint(stamp)}, "nonce": {"abc"}, "msg_signature": {signature}}.Encode()
				body = "<xml><Encrypt>" + string(encrypted) + "</Encrypt></xml>"
			}
			sends := 0
			h.http = &http.Client{Transport: fakeAPI(func(r *http.Request) (*http.Response, error) {
				switch r.URL.Path {
				case "/cgi-bin/gettoken":
					return response(200, `{"access_token":"fake"}`), nil
				case "/cgi-bin/kf/sync_msg":
					return response(200, fmt.Sprintf(`{"errcode":0,"next_cursor":"next","msg_list":[{"open_kfid":"%s","msgid":"%s","external_userid":"101","send_time":%d,"origin":3,"msgtype":"text","text":{"content":"hello"}}]}`, p.Account, ref, stamp)), nil
				}
				sends++
				return response(200, `{"ok":true,"result":{"message_id":1},"message_id":"out","messages":[{"id":"out"}],"msgid":"out"}`), nil
			})}
			process := func(kind string) {
				j, err := h.claim(ctx)
				if err != nil || j.kind != kind {
					t.Fatalf("expected %s, got %s, %v", kind, j.kind, err)
				}
				if err = h.process(ctx, j); err != nil {
					t.Fatal(err)
				}
			}
			for range 2 {
				req := httptest.NewRequest("POST", "/hooks/"+p.Key+suffix, strings.NewReader(body))
				mac := hmac.New(sha256.New, []byte(p.Secret))
				mac.Write([]byte(body))
				req.Header.Set("X-Hub-Signature-256", "sha256="+hex.EncodeToString(mac.Sum(nil)))
				req.Header.Set("X-Telegram-Bot-Api-Secret-Token", p.Verify)
				w := httptest.NewRecorder()
				h.serve(w, req)
				if w.Code != 200 {
					t.Fatalf("hook %d %s", w.Code, w.Body.String())
				}
			}
			if p.Kind == "微信客服" {
				process("sync")
			}
			var chat string
			var rev uint64
			var count int
			err := db.QueryRow("SELECT c.f_id,c.f_rev,COUNT(*) FROM chats c JOIN contacts p ON p.f_id=c.f_contact JOIN messages m ON m.f_chat=c.f_id WHERE p.f_channel=? GROUP BY c.f_id,c.f_rev", channel).Scan(&chat, &rev, &count)
			if err != nil || count != 1 {
				t.Fatalf("inbound %v count %d", err, count)
			}
			q := Command{Op: "send", ID: chat, Version: rev, Text: "reply"}
			if _, err = h.mutate(httptest.NewRequest("POST", "/", nil), a, q, id()); err != nil {
				t.Fatal(err)
			}
			process("out")
			var state string
			var pending bool
			check := func(want string) {
				err := db.QueryRow("SELECT d.status,c.f_pending FROM dispatch d JOIN messages m ON d.msg=m.f_id JOIN chats c ON c.f_id=m.f_chat WHERE c.f_id=?", chat).Scan(&state, &pending)
				if err != nil || state != want || pending || sends != 1 {
					t.Fatalf("status %s pending %t calls %d err %v", state, pending, sends, err)
				}
			}
			check("accepted")
			if p.Kind == "WhatsApp API" {
				for _, s := range []string{"delivered", "read", "sent"} {
					if err = h.status(ctx, channel, "out", s); err != nil {
						t.Fatal(err)
					}
				}
				check("read")
			}
		})
	}
}
