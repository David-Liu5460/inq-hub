package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha1" // Alibaba Cloud RPC SignatureVersion 1.0
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

func mtEscape(s string) string { return strings.ReplaceAll(url.QueryEscape(s), "+", "%20") }

func (t *translator) aliyunForm(action string, v mtInput) string {
	m := t.settings
	scene := m["ALIYUN_MT_SCENE"]
	if action == "TranslateGeneral" {
		scene = "general"
	}
	params := url.Values{
		"AccessKeyId": {m["ALIYUN_MT_ACCESS_KEY_ID"]}, "Action": {action}, "Format": {"JSON"},
		"FormatType": {"text"}, "SignatureMethod": {"HMAC-SHA1"}, "SignatureNonce": {id()},
		"SignatureVersion": {"1.0"}, "SourceLanguage": {v.Source}, "SourceText": {v.Text},
		"TargetLanguage": {v.Target}, "Timestamp": {time.Now().UTC().Format(time.RFC3339)},
		"Version": {"2018-10-12"}, "Scene": {scene},
	}
	form := strings.ReplaceAll(params.Encode(), "+", "%20")
	mac := hmac.New(sha1.New, []byte(m["ALIYUN_MT_ACCESS_KEY_SECRET"]+"&"))
	mac.Write([]byte("POST&%2F&" + mtEscape(form)))
	return form + "&Signature=" + mtEscape(base64.StdEncoding.EncodeToString(mac.Sum(nil)))
}

func (t *translator) call(ctx context.Context, provider string, v mtInput) (string, bool, error) {
	m := t.settings
	endpoint, contentType := m["ALIYUN_MT_ENDPOINT"], "application/x-www-form-urlencoded"
	var payload string
	// Reserve time for fallback within the CRM server's 25 second write timeout.
	limit := t.timeout
	if provider == "qwen" {
		select {
		case t.qwen <- struct{}{}:
			defer func() { <-t.qwen }()
		case <-ctx.Done():
			return "", false, ctx.Err()
		}
		limit = t.qtimeout
		endpoint = m["DASHSCOPE_BASE_URL"] + "/chat/completions"
		contentType = "application/json"
		payload = encoded(object{"model": m["QWEN_MT_MODEL"], "messages": []object{{"role": "user", "content": v.Text}},
			"translation_options": object{"source_lang": v.Source, "target_lang": v.Target}})
	} else {
		payload = t.aliyunForm(provider, v)
	}
	if len(t.chain) > 1 && provider != t.chain[len(t.chain)-1] {
		if provider == "qwen" {
			limit = min(limit, t.timeout/2)
		} else {
			limit = min(limit, t.timeout/4)
		}
	}
	callCtx, cancel := context.WithTimeout(ctx, limit)
	defer cancel()
	req, err := http.NewRequestWithContext(callCtx, http.MethodPost, endpoint, strings.NewReader(payload))
	if err != nil {
		return "", false, mtFailed
	}
	req.Header.Set("Content-Type", contentType)
	if provider == "qwen" {
		req.Header.Set("Authorization", "Bearer "+m["DASHSCOPE_API_KEY"])
	}
	res, err := t.client.Do(req)
	if err != nil {
		return "", false, mtFailed
	}
	defer res.Body.Close()
	var out struct {
		Choices []struct {
			Finish  string `json:"finish_reason"`
			Message struct{ Content string }
		}
		Code json.RawMessage
		Data struct{ Translated string }
	}
	if res.StatusCode != 200 {
		return "", res.StatusCode == 401 || res.StatusCode == 403 || res.StatusCode == 429, mtFailed
	}
	if json.NewDecoder(io.LimitReader(res.Body, 128<<10)).Decode(&out) != nil {
		return "", false, mtFailed
	}
	if provider == "qwen" {
		if len(out.Choices) != 1 || out.Choices[0].Finish != "stop" {
			return "", false, mtFailed
		}
		return out.Choices[0].Message.Content, false, nil
	}
	code := strings.Trim(string(out.Code), "\"")
	if code != "200" {
		return "", in(code, "10009", "10010", "10013"), mtFailed
	}
	return out.Data.Translated, false, nil
}
