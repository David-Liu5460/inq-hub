package main

import (
	"context"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"
)

type mtTransport func(*http.Request) (*http.Response, error)

func (f mtTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestMTProviderChain(t *testing.T) {
	svc, e := newTranslator(map[string]string{"TRANSLATE_PROVIDERS": "qwen,aliyun", "DASHSCOPE_API_KEY": "test", "ALIYUN_MT_ACCESS_KEY_ID": "id", "ALIYUN_MT_ACCESS_KEY_SECRET": "secret"})
	if e != nil {
		t.Fatal(e)
	}
	calls := 0
	svc.client.Transport = mtTransport(func(req *http.Request) (*http.Response, error) {
		calls++
		if req.Method != "POST" || req.URL.RawQuery != "" {
			t.Fatal("unexpected transport")
		}
		data := ""
		switch calls {
		case 1:
			if req.Header.Get("Authorization") != "Bearer test" || req.URL.Host != "dashscope.aliyuncs.com" {
				t.Fatal("wrong Qwen request")
			}
			data = `{"choices":[{"finish_reason":"length","message":{"content":"truncated"}}]}`
		case 2:
			if req.FormValue("Scene") != "general" || req.FormValue("Signature") == "" || req.FormValue("Action") != "TranslateGeneral" {
				t.Fatal("wrong general request")
			}
			data = `{"Code":200,"Data":{"Translated":"missing token"}}`
		case 3:
			if req.FormValue("Action") != "Translate" || req.FormValue("Scene") != "description" || req.Header.Get("Authorization") != "" {
				t.Fatal("wrong fallback request")
			}
			data = `{"Code":"200","Data":{"Translated":"Order Zq1qZ units"}}`
		default:
			t.Fatal("unexpected retry")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(data))}, nil
	})
	result, e := svc.run(context.Background(), mtInput{"订购100件", "zh", "en"})
	if e != nil || result.Text != "Order 100 units" || result.Provider != "Translate" || calls != 3 {
		t.Fatal(e, result, calls)
	}
}
func TestMTInput(t *testing.T) {
	for _, v := range []mtInput{{"", "zh", "en"}, {"abc", "auto", "en"}, {"x", "fr", "en"}, {"x", "zh", "zh"}, {strings.Repeat("中", 4001), "zh", "en"}} {
		if v.valid() {
			t.Fatal("bad input accepted")
		}
	}
	if !(mtInput{"Hi", "auto", "zh"}).valid() {
		t.Fatal("auto detection")
	}
	if _, e := newTranslator(map[string]string{"DASHSCOPE_BASE_URL": "http://localhost"}); e == nil {
		t.Fatal("unknown endpoint accepted")
	}
	text := "Zq1qZ 请联系 a@example.com，报价 USD100，链接 https://example.org。"
	protected, restore := mtMask(text)
	if strings.Contains(protected, "example") {
		t.Fatal("unprotected")
	}
	if got, ok := restore(protected); !ok || got != text {
		t.Fatal(got)
	}
	if _, ok := restore(protected + protected); ok {
		t.Fatal("duplicate accepted")
	}
	long := strings.Repeat("汉", 249) + "Zq1qZ" + strings.Repeat("语", 256)
	pieces := mtSplit(long, 250)
	if strings.Join(pieces, "") != long || !strings.HasPrefix(pieces[1], "Zq1qZ") {
		t.Fatal("split failed")
	}
}
func TestMTLive(t *testing.T) {
	if os.Getenv("TRANSLATE_SMOKE") != "1" {
		t.Skip("requires explicit provider check")
	}
	m, e := translationSettings()
	if e != nil {
		t.Fatal("invalid settings")
	}
	svc, e := newTranslator(m)
	if e != nil {
		t.Fatal("invalid providers")
	}
	for _, name := range svc.chain {
		t.Run(name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(context.Background(), 18*time.Second)
			defer cancel()
			svc.chain = []string{name}
			result, e := svc.run(ctx, mtInput{"请问型号ABC-123的交期是多少天？", "zh", "en"})
			if e != nil || !strings.Contains(result.Text, "ABC-123") {
				t.Fatal("provider check failed")
			}
			t.Log(result.Text)
		})
	}
}
