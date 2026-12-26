package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

type mtInput struct {
	Text, Source, Target string
}
type mtResult struct {
	Text, Provider string
	Cached         bool
}

type translator struct {
	client              *http.Client
	settings            map[string]string
	chain               []string
	active, queue, qwen chan struct{}
	cache               bool
	chunk               int
	timeout, qtimeout   time.Duration
	mu                  sync.Mutex
	blocked             map[string]time.Time
	inflight            map[string]chan struct{}
}

var mtLanguages = strings.Fields("zh en es fr de pt ar ru ja ko id vi th it tr")
var mtBusy = errors.New("translation busy")
var mtFailed = errors.New("translation unavailable")

func translationSettings() (map[string]string, error) {
	m := map[string]string{}
	if path := os.Getenv("TRANSLATION_CONFIG_FILE"); path != "" {
		b, e := os.ReadFile(path)
		if e != nil {
			return nil, e
		}
		if e = json.Unmarshal(b, &m); e != nil || m == nil {
			return nil, bad
		}
		return m, nil
	}
	for _, entry := range os.Environ() {
		k, v, _ := strings.Cut(entry, "=")
		if strings.HasPrefix(k, "DASHSCOPE_") || strings.HasPrefix(k, "TRANSLATE_") || strings.HasPrefix(k, "QWEN_MT_") || strings.HasPrefix(k, "ALIYUN_MT_") {
			m[k] = v
		}
	}
	return m, nil
}

func newTranslator(m map[string]string) (*translator, error) {
	num := func(key string, fallback, low, high int) int {
		v, err := strconv.Atoi(m[key])
		if err != nil {
			return fallback
		}
		return min(high, max(low, v))
	}
	t := &translator{settings: m, client: &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
		cache: m["TRANSLATE_CACHE"] != "false", chunk: num("QWEN_MT_MAX_TEXT_LENGTH", 2000, 250, 4000),
		timeout:  time.Duration(num("TRANSLATE_TIMEOUT_MS", 20000, 1000, 20000)) * time.Millisecond,
		qtimeout: time.Duration(num("QWEN_MT_TIMEOUT_MS", 120000, 1000, 120000)) * time.Millisecond,
		queue:    make(chan struct{}, num("TRANSLATE_QUEUE_SIZE", 64, 1, 500)),
		active:   make(chan struct{}, min(num("TRANSLATE_REQUEST_CONCURRENCY", 8, 1, 32), num("TRANSLATE_CONCURRENCY", 4, 1, 32))),
		qwen:     make(chan struct{}, num("QWEN_MT_CONCURRENCY", 4, 1, 16)),
		blocked:  map[string]time.Time{}, inflight: map[string]chan struct{}{},
	}
	// Do not allow a deployment typo to redirect any cloud credentials.
	for k, v := range map[string]string{"DASHSCOPE_BASE_URL": "https://dashscope.aliyuncs.com/compatible-mode/v1", "ALIYUN_MT_ENDPOINT": "https://mt.aliyuncs.com"} {
		if m[k] != "" && strings.TrimRight(m[k], "/") != v {
			return nil, bad
		}
		m[k] = v
	}
	for k, v := range map[string]string{"QWEN_MT_MODEL": "qwen-mt-flash", "ALIYUN_MT_ACTION": "TranslateGeneral", "ALIYUN_MT_FALLBACK_ACTION": "Translate", "ALIYUN_MT_SCENE": "description"} {
		if m[k] == "" {
			m[k] = v
		}
	}
	for _, p := range strings.Split(m["TRANSLATE_PROVIDERS"], ",") {
		switch strings.TrimSpace(p) {
		case "qwen":
			if m["DASHSCOPE_API_KEY"] != "" && !in("qwen", t.chain...) {
				t.chain = append(t.chain, "qwen")
			}
		case "aliyun":
			if m["ALIYUN_MT_ACCESS_KEY_ID"] != "" && m["ALIYUN_MT_ACCESS_KEY_SECRET"] != "" {
				for _, action := range []string{m["ALIYUN_MT_ACTION"], m["ALIYUN_MT_FALLBACK_ACTION"]} {
					if !in(action, "TranslateGeneral", "Translate") {
						return nil, bad
					}
					if !in(action, t.chain...) {
						t.chain = append(t.chain, action)
					}
				}
			}
		case "":
		default:
			return nil, bad
		}
	}
	return t, nil
}

func (v mtInput) valid() bool {
	return v.Text != "" && utf8.RuneCountInString(v.Text) <= 4000 &&
		((v.Target == "zh" && (v.Source == "auto" || in(v.Source, mtLanguages[1:]...))) ||
			(v.Source == "zh" && in(v.Target, mtLanguages[1:]...)))
}

func (h *live) translate(w http.ResponseWriter, r *http.Request, ss staffSession) {
	if r.Method != http.MethodPost {
		w.WriteHeader(405)
		return
	}
	var v mtInput
	r.Body = http.MaxBytesReader(w, r.Body, 32<<10)
	if body(r, &v) != nil {
		apiError(w, bad)
		return
	}
	v.Text = strings.TrimSpace(v.Text)
	if !v.valid() {
		apiError(w, bad)
		return
	}
	t := h.mt
	if t == nil || len(t.chain) == 0 {
		jsonOut(w, 503, object{"error": "云端翻译未配置，可切换本机翻译"})
		return
	}
	if !h.limit(r.Context(), "translate:"+ss.ID, 30) {
		jsonOut(w, 429, object{"error": "翻译过于频繁，请稍后再试"})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), t.timeout)
	defer cancel()
	result, err := h.translateText(ctx, ss.ID, v)
	if errors.Is(err, mtBusy) {
		jsonOut(w, 429, object{"error": "翻译繁忙，请稍后再试"})
		return
	}
	if err != nil {
		jsonOut(w, 502, object{"error": "云端翻译暂不可用，请重试或切换本机翻译"})
		return
	}
	jsonOut(w, 200, result)
}

func (h *live) translateText(ctx context.Context, member string, v mtInput) (mtResult, error) {
	t := h.mt
	key := fmt.Sprintf("%s:mt:v1:%x", h.ns, digest(encoded([]string{member, t.settings["QWEN_MT_MODEL"], v.Source, v.Target, v.Text})))
	select {
	case t.queue <- struct{}{}:
		defer func() { <-t.queue }()
	default:
		return mtResult{}, mtBusy
	}
	// Waiters recheck the private cache. Cancelling a draft never poisons another caller.
	if t.cache {
		for {
			t.mu.Lock()
			done, wait := t.inflight[key]
			if !wait {
				done = make(chan struct{})
				t.inflight[key] = done
			}
			t.mu.Unlock()
			if !wait {
				defer func() { t.mu.Lock(); delete(t.inflight, key); close(done); t.mu.Unlock() }()
				break
			}
			select {
			case <-done:
			case <-ctx.Done():
				return mtResult{}, ctx.Err()
			}
		}
		if data, e := h.cache.Get(ctx, key).Bytes(); e == nil {
			var cached mtResult
			if json.Unmarshal(data, &cached) == nil && cached.Text != "" {
				cached.Cached = true
				return cached, nil
			}
		}
	}
	select {
	case t.active <- struct{}{}:
		defer func() { <-t.active }()
	case <-ctx.Done():
		return mtResult{}, ctx.Err()
	}
	result, err := t.run(ctx, v)
	if err == nil && t.cache {
		_ = h.cache.Set(ctx, key, encoded(result), 15*time.Minute).Err()
	}
	return result, err
}

// Keep product references and contact details intact, even when cloud engines
// reorder the surrounding words. A lost or duplicated token invalidates a result.
var mtProtect = regexp.MustCompile("https?://[^\\s\"'<>）)，。]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}|\\+?\\d[\\d ()-]{7,}\\d|\\b[A-Z]{1,10}[-_]?\\d[\\w.-]*\\b|\\b(?:MOQ|SKU|FOB|CIF|EXW|CE|MSDS|RoHS|ISO|REACH)\\b|(?:USD|EUR|CNY|[$€¥])?\\d+(?:[.,]\\d+)*(?: ?(?:mAh|kWh|kg|mm|cm|Wh|Ah|pcs|USD|EUR|CNY|%|V|W))?")

func mtMask(text string) (string, func(string) (string, bool)) {
	prefix := "Zq"
	for n := 0; strings.Contains(text, prefix); n++ {
		prefix = "Zqx" + strconv.Itoa(n) + "x"
	}
	var values []string
	masked := mtProtect.ReplaceAllStringFunc(text, func(m string) string {
		values = append(values, m)
		return prefix + strconv.Itoa(len(values)) + "qZ"
	})
	return masked, func(out string) (string, bool) {
		for i, value := range values {
			k := prefix + strconv.Itoa(i+1) + "qZ"
			if strings.Count(out, k) != 1 {
				return "", false
			}
			out = strings.Replace(out, k, value, 1)
		}
		return out, !strings.Contains(out, prefix)
	}
}

func mtSplit(text string, limit int) []string {
	var parts []string
	a := []rune(text)
	for len(a) > limit {
		i := limit
		for i > limit/2 && !strings.ContainsRune("\n。！？；.!?; ", a[i-1]) {
			i--
		}
		if i <= limit/2 {
			i = limit
		}
		// Do not split a generated placeholder.
		for j := i - 1; j >= 0 && j >= i-24; j-- {
			if a[j] == 'Z' && a[j+1] == 'q' && !strings.Contains(string(a[j:i]), "qZ") && j > 0 {
				i = j
				break
			}
		}
		parts = append(parts, string(a[:i]))
		a = a[i:]
	}
	if len(a) > 0 {
		parts = append(parts, string(a))
	}
	return parts
}

func (t *translator) run(ctx context.Context, v mtInput) (mtResult, error) {
	masked, restore := mtMask(v.Text)
	parts := mtSplit(masked, t.chunk)
	if len(parts) > 2+8000/t.chunk {
		return mtResult{}, mtFailed
	}
	for _, provider := range t.chain {
		if ctx.Err() != nil {
			return mtResult{}, ctx.Err()
		}
		t.mu.Lock()
		until := t.blocked[provider]
		t.mu.Unlock()
		if time.Now().Before(until) {
			continue
		}
		var result strings.Builder
		complete := true
		for _, part := range parts {
			if strings.TrimSpace(part) == "" {
				result.WriteString(part)
				continue
			}
			translated, block, err := t.call(ctx, provider, mtInput{Text: part, Source: v.Source, Target: v.Target})
			if block {
				t.mu.Lock()
				t.blocked[provider] = time.Now().Add(time.Minute)
				t.mu.Unlock()
			}
			if err != nil || strings.TrimSpace(translated) == "" {
				complete = false
				break
			}
			if result.Len() > 0 {
				result.WriteByte('\n')
			}
			result.WriteString(strings.TrimSpace(translated))
		}
		if !complete {
			continue
		}
		text, ok := restore(result.String())
		if ok && text != "" && utf8.RuneCountInString(text) <= 12000 {
			return mtResult{Text: text, Provider: provider}, nil
		}
	}
	return mtResult{}, mtFailed
}
