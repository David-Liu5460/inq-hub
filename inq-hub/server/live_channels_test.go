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
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"
)

type fakeAPI func(*http.Request) (*http.Response, error)

func (f fakeAPI) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func response(code int, body string) *http.Response {
	return &http.Response{StatusCode: code, Body: io.NopCloser(strings.NewReader(body))}
}

func TestCallbacks(t *testing.T) {
	p := provider{Key: "sample", Kind: "Messenger", Secret: "test-app-secret", Verify: "verify-test", Corp: "corp", AES: strings.Repeat("A", 43)}
	h := live{routes: map[string]provider{accountID(p.Key): p}}
	verify := func(method, path, body, sig string, want int, answer string) {
		t.Helper()
		r := httptest.NewRequest(method, "/hooks/sample"+path, strings.NewReader(body))
		r.Header.Set("X-Hub-Signature-256", sig)
		w := httptest.NewRecorder()
		h.hook(w, r, "sample")
		if w.Code != want || answer != "" && w.Body.String() != answer {
			t.Fatalf("callback %d got %s", w.Code, w.Body.String())
		}
	}
	verify("GET", "?hub.mode=subscribe&hub.verify_token=verify-test&hub.challenge=123", "", "", 200, "123")
	verify("GET", "?hub.mode=subscribe&hub.verify_token=bad", "", "", 403, "")
	verify("POST", "", "{}", "", 403, "")
	mac := hmac.New(sha256.New, []byte(p.Secret))
	mac.Write([]byte("{}"))
	sig := "sha256=" + hex.EncodeToString(mac.Sum(nil))
	verify("POST", "", "{}", sig, 200, "")
	verify("POST", "", "{ }", sig, 403, "")
	p.Kind = "Telegram Bot"
	h.routes[accountID(p.Key)] = p
	verify("POST", "", "{}", "", 403, "")
	p.Kind = "微信客服"
	h.routes[accountID(p.Key)] = p
	data, e := wx.EncryptMsg([]byte("0123456789abcdef"), []byte("hello"), p.Corp, p.AES)
	if e != nil {
		t.Fatal(e)
	}
	stamp := fmt.Sprint(time.Now().Unix())
	q := url.Values{"timestamp": {stamp}, "nonce": {"abc"}, "echostr": {string(data)}, "msg_signature": {wx.Signature(p.Verify, stamp, "abc", string(data))}}
	verify("GET", "?"+q.Encode(), "", "", 200, "hello")
	q.Set("nonce", "wrong")
	verify("GET", "?"+q.Encode(), "", "", 403, "")
}
func TestOutbound(t *testing.T) {
	for _, v := range []struct{ kind, host, field, result, id string }{
		{"WhatsApp API", "graph.facebook.com", "messaging_product", `{"messages":[{"id":"wa"}]}`, "wa"},
		{"Messenger", "graph.facebook.com", "messaging_type", `{"message_id":"fb"}`, "fb"},
		{"Instagram", "graph.instagram.com", "recipient", `{"message_id":"ig"}`, "ig"},
		{"Telegram Bot", "api.telegram.org", "chat_id", `{"ok":true,"result":{"message_id":12}}`, "12"},
		{"微信客服", "qyapi.weixin.qq.com", "open_kfid", `{"msgid":"wx","errcode":0}`, "wx"},
	} {
		t.Run(v.kind, func(t *testing.T) {
			ctx := context.Background()
			p := provider{Key: "test", Kind: v.kind, Account: "123", Version: "v22.0", Token: "test-token"}
			h := live{ns: id()}
			if p.Kind == "微信客服" {
				if os.Getenv("MYSQL_DATABASE") != "crm_check" || !strings.HasPrefix(os.Getenv("REDIS_ADDR"), "127.0.0.1:") {
					t.Skip("needs disposable Redis")
				}
				h.cache = redis.NewClient(&redis.Options{Addr: os.Getenv("REDIS_ADDR"), Password: secret("REDIS_PASSWORD")})
				defer h.cache.Close()
				defer h.cache.Del(ctx, h.ns+":wechat:"+p.Key)
			}
			for _, tc := range []struct {
				code   int
				expect string
			}{{200, "accepted"}, {429, "retry"}, {500, "unknown"}, {403, "failed"}} {
				h.http = &http.Client{Transport: fakeAPI(func(r *http.Request) (*http.Response, error) {
					if r.URL.Host != v.host || r.URL.Scheme != "https" {
						t.Fatal("unexpected provider")
					}
					if r.URL.Path == "/cgi-bin/gettoken" {
						return response(200, `{"access_token":"mock"}`), nil
					}
					body, _ := io.ReadAll(r.Body)
					if !strings.Contains(string(body), v.field) || !strings.Contains(string(body), "test-text") || !strings.Contains(string(body), "123456") {
						t.Error("wrong payload")
					}
					if strings.HasPrefix(v.host, "graph.") && r.Header.Get("Authorization") != "Bearer test-token" {
						t.Error("missing token")
					}
					return response(tc.code, v.result), nil
				})}
				status, rid := h.sendRemote(ctx, p, "123456", "test-text", id())
				if status != tc.expect || tc.code == 200 && rid != v.id {
					t.Errorf("status %s id %s", status, rid)
				}
			}
		})
	}
}
