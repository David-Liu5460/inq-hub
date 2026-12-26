package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/coder/websocket"
	"github.com/go-sql-driver/mysql"
	"github.com/jmoiron/sqlx"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"time"
)

// Public prefix in a subpath build. The reverse proxy removes it before routing.
var publicPath = "/"

type object = map[string]any
type staffSession struct {
	ID      string
	Gen     int
	Expires int64
}
type live struct {
	mt         *translator
	wa         map[string]*waOwner
	db         *sqlx.DB
	cache      *redis.Client
	origin, ns string
	secure     bool
	routes     map[string]provider
	http       *http.Client
	mu         sync.Mutex
	listeners  map[chan struct{}]bool
}

var noSession = errors.New("登录已过期")

func required(n string) string {
	v := os.Getenv(n)
	if v == "" {
		panic(n + " is required")
	}
	return v
}
func token() string { var b [32]byte; rand.Read(b[:]); return hex.EncodeToString(b[:]) }
func jsonOut(w http.ResponseWriter, n int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(n)
	_ = json.NewEncoder(w).Encode(v)
}
func apiError(w http.ResponseWriter, e error) {
	code := 400
	msg := e.Error()
	var sqlerr *mysql.MySQLError
	switch {
	case errors.Is(e, denied):
		code = 403
	case errors.Is(e, noSession):
		code = 401
	case errors.Is(e, conflict):
		code = 409
	case errors.As(e, &sqlerr) && sqlerr.Number == 1062:
		code = 409
		msg = "记录已存在"
	case errors.As(e, &sqlerr) && sqlerr.Number == 1406:
		msg = "字段长度超出上限"
	case !errors.Is(e, bad) && !errors.As(e, new(validationError)):
		code = 503
		msg = "服务暂不可用"
		slog.Error("request failed", "type", fmt.Sprintf("%T", e), "request", w.Header().Get("X-Request-ID"))
	}
	jsonOut(w, code, object{"error": msg})
}
func body(r *http.Request, dst any) error {
	dec := json.NewDecoder(r.Body)
	if dec.Decode(dst) != nil || dec.Decode(new(any)) != io.EOF {
		return bad
	}
	return nil
}
func (h *live) limit(ctx context.Context, bucket string, n int64) bool {
	k := fmt.Sprintf("%s:limit:%x:%d", h.ns, digest(bucket), time.Now().Unix()/60)
	p := h.cache.TxPipeline()
	count := p.Incr(ctx, k)
	p.Expire(ctx, k, 2*time.Minute)
	_, e := p.Exec(ctx)
	return e == nil && count.Val() <= n
}
func (h *live) sessionKey(r *http.Request) string {
	c, e := r.Cookie("order_staff")
	if e != nil {
		return ""
	}
	return fmt.Sprintf("%s:staff:%x", h.ns, digest(c.Value))
}
func (h *live) authenticate(r *http.Request) (staffSession, error) {
	var ss staffSession
	key := h.sessionKey(r)
	if key == "" {
		return ss, noSession
	}
	v, e := h.cache.GetEx(r.Context(), key, 45*time.Minute).Bytes()
	if e != nil && e != redis.Nil {
		return ss, e
	}
	if json.Unmarshal(v, &ss) != nil || ss.Expires <= now() {
		return ss, noSession
	}
	var gen int
	e = h.db.QueryRowContext(r.Context(), "SELECT generation FROM credentials JOIN members ON f_id=member_id WHERE member_id=? AND f_enabled=1 AND f_ai=0", ss.ID).Scan(&gen)
	if e != nil || gen != ss.Gen {
		return ss, noSession
	}
	return ss, nil
}
func (h *live) setCookie(w http.ResponseWriter, name, val string, age int) {
	http.SetCookie(w, &http.Cookie{Name: name, Value: val, Secure: h.secure, SameSite: http.SameSiteLaxMode, HttpOnly: true, Path: publicPath, MaxAge: age})
}
func (h *live) login(w http.ResponseWriter, r *http.Request) {
	var v struct{ Email, Password string }
	if body(r, &v) != nil || len(v.Email) > 254 || len(v.Password) > 72 {
		apiError(w, bad)
		return
	}
	ctx := r.Context()
	v.Email = strings.ToLower(strings.TrimSpace(v.Email))
	if !h.limit(ctx, "login:"+v.Email, 8) {
		jsonOut(w, 429, object{"error": "尝试过于频繁，请稍后登录"})
		return
	}
	var hash []byte
	var ss staffSession
	e := h.db.QueryRowContext(ctx, "SELECT f_id,digest,generation FROM members JOIN credentials ON f_id=member_id WHERE login_name=? AND f_enabled=1 AND f_ai=0", v.Email).Scan(&ss.ID, &hash, &ss.Gen)
	if e != nil {
		hash = []byte("$2a$12$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy")
	}
	if bcrypt.CompareHashAndPassword(hash, []byte(v.Password)) != nil || e != nil {
		jsonOut(w, 401, object{"error": "账号或密码不正确"})
		return
	}
	raw := token()
	ss.Expires = now() + 12*3600000
	if old := h.sessionKey(r); old != "" {
		h.cache.Del(ctx, old)
	}
	if e = h.cache.Set(ctx, fmt.Sprintf("%s:staff:%x", h.ns, digest(raw)), encoded(ss), 45*time.Minute).Err(); e != nil {
		apiError(w, e)
		return
	}
	_, e = h.db.ExecContext(ctx, "INSERT INTO events(f_id,f_at,f_rev,f_actor,f_kind,f_text) VALUES(?,?,1,?,'登录','登录成功')", id(), now(), ss.ID)
	if e != nil {
		apiError(w, e)
		return
	}
	h.setCookie(w, "order_staff", raw, 43200)
	h.read(w, r, ss, "bootstrap")
}

func (h *live) publish() {
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	if e := h.cache.Publish(ctx, h.ns+":changes", "1").Err(); e != nil {
		slog.Warn("event delayed")
	}
}
func (h *live) listen(ctx context.Context) {
	sub := h.cache.Subscribe(ctx, h.ns+":changes")
	defer sub.Close()
	for {
		select {
		case <-ctx.Done():
			return
		case _, ok := <-sub.Channel():
			if !ok {
				return
			}
			h.mu.Lock()
			for ch := range h.listeners {
				select {
				case ch <- struct{}{}:
				default:
				}
			}
			h.mu.Unlock()
		}
	}
}
func (h *live) stream(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("Origin") != h.origin {
		apiError(w, denied)
		return
	}
	conn, e := websocket.Accept(w, r, nil)
	if e != nil {
		return
	}
	defer conn.CloseNow()
	ch := make(chan struct{}, 1)
	h.mu.Lock()
	h.listeners[ch] = true
	h.mu.Unlock()
	defer func() { h.mu.Lock(); delete(h.listeners, ch); h.mu.Unlock() }()
	ctx := conn.CloseRead(r.Context())
	tick := time.NewTicker(25 * time.Second)
	defer tick.Stop()
	deadline := time.NewTimer(45 * time.Minute)
	defer deadline.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-deadline.C:
			return
		case <-tick.C:
			ping, cancel := context.WithTimeout(ctx, 4*time.Second)
			e = conn.Ping(ping)
			cancel()
			if e != nil {
				return
			}
		case <-ch:
			send, cancel := context.WithTimeout(ctx, 4*time.Second)
			e = conn.Write(send, websocket.MessageText, []byte("refresh"))
			cancel()
			if e != nil {
				return
			}
		}
	}
}
func (h *live) serve(w http.ResponseWriter, r *http.Request) {
	start := time.Now()
	rid := id()
	w.Header().Set("X-Request-ID", rid)
	w.Header().Set("Cache-Control", "no-store")
	path := r.URL.Path
	defer func() {
		if recover() != nil {
			slog.Error("request panic", "id", rid)
			jsonOut(w, 500, object{"error": "内部错误"})
		}
		if time.Since(start) > time.Second && path != "/api/v1/stream" {
			slog.Warn("slow request", "id", rid, "ms", time.Since(start).Milliseconds())
		}
	}()
	ctx := r.Context()
	if path == "/health/live" {
		jsonOut(w, 200, true)
		return
	}
	if path == "/health/ready" {
		c, cancel := context.WithTimeout(ctx, 2*time.Second)
		defer cancel()
		if h.db.PingContext(c) != nil || h.cache.Ping(c).Err() != nil {
			jsonOut(w, 503, false)
			return
		}
		jsonOut(w, 200, true)
		return
	}
	if r.Method != "GET" && r.Method != "POST" {
		w.WriteHeader(405)
		return
	}
	ip := ""
	if h.secure && os.Getenv("TRUST_PROXY") == "1" {
		ip = r.Header.Get("X-Real-IP")
	}
	if net.ParseIP(ip) == nil {
		ip, _, _ = net.SplitHostPort(r.RemoteAddr)
	}
	r.Body = http.MaxBytesReader(w, r.Body, 2<<20)
	if path == "/hooks/inbound/mail" {
		h.mailHook(w, r)
		return
	}
	if strings.HasPrefix(path, "/hooks/") {
		h.hook(w, r, strings.TrimPrefix(path, "/hooks/"))
		return
	}
	if r.Method == "POST" && (r.Header.Get("Origin") != h.origin || strings.Split(r.Header.Get("Content-Type"), ";")[0] != "application/json") {
		apiError(w, denied)
		return
	}
	name := strings.TrimPrefix(path, "/api/v1/")
	if !strings.HasPrefix(path, "/api/v1/") {
		http.NotFound(w, r)
		return
	}
	rate := int64(1500)
	group := "staff"
	if name == "login" {
		rate = 24
		group = name
	} else if name == "widget" || name == "split" {
		rate = 240
		group = name
		if r.Method == "POST" {
			rate = 60
			group += "-write"
		}
	}
	if !h.limit(ctx, group+":"+ip, rate) {
		jsonOut(w, 429, object{"error": "请求过于频繁，请稍后重试"})
		return
	}
	switch name {
	case "widget":
		h.widget(w, r)
		return
	case "split":
		h.split(w, r)
		return
	case "login":
		if r.Method != "POST" {
			w.WriteHeader(405)
			return
		}
		h.login(w, r)
		return
	case "logout":
		if r.Method != "POST" {
			w.WriteHeader(405)
			return
		}
		if k := h.sessionKey(r); k != "" {
			if e := h.cache.Del(ctx, k).Err(); e != nil {
				apiError(w, e)
				return
			}
		}
		h.setCookie(w, "order_staff", "", -1)
		jsonOut(w, 200, true)
		return
	}
	ss, e := h.authenticate(r)
	if e != nil {
		apiError(w, e)
		return
	}
	if name == "translate" {
		h.translate(w, r, ss)
		return
	}
	if strings.HasPrefix(name, "wa/") {
		h.whatsapp(w, r, ss, strings.TrimPrefix(name, "wa/"))
		return
	}
	if strings.HasPrefix(name, "sales/") {
		h.sales(w, r, ss, strings.TrimPrefix(name, "sales/"))
		return
	}
	if name == "stream" {
		h.stream(w, r)
		return
	}
	if r.Method == "GET" {
		h.read(w, r, ss, name)
		return
	}
	h.write(w, r, ss, name)
}
func addr() string {
	a := os.Getenv("LIVE_ADDR")
	if a == "" {
		return "127.0.0.1:18182"
	}
	host, _, e := net.SplitHostPort(a)
	if e != nil || (host != "127.0.0.1" && !(host == "0.0.0.0" && os.Getenv("CONTAINER") == "1")) {
		panic("loopback required")
	}
	return a
}
func (h *live) handler(host string) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/", h.serve)
	mux.HandleFunc("/hooks/", h.serve)
	mux.HandleFunc("/health/", h.serve)
	if path := os.Getenv("WEB_DIR"); path != "" {
		fs := http.FileServer(http.Dir(path))
		mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
			if r.Method != "GET" && r.Method != "HEAD" {
				w.WriteHeader(405)
				return
			}
			if r.URL.Path != "/" && (!strings.HasPrefix(r.URL.Path, "/assets/") || strings.HasSuffix(r.URL.Path, "/")) {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Cache-Control", "no-cache")
			fs.ServeHTTP(w, r)
		})
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		ws := "ws://"
		if h.secure {
			ws = "wss://"
		}
		w.Header().Set("Content-Security-Policy", "default-src 'self'; connect-src 'self' "+ws+host+"; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
		if !strings.HasPrefix(r.URL.Path, "/health/") && r.Host != host {
			http.Error(w, "host mismatch", 403)
			return
		}
		mux.ServeHTTP(w, r)
	})
}

// The TLS virtual host and the SSH tunnel share one listener on loopback.
// Give each origin its own cookies, Origin check, CSP and WebSocket listeners.
// Only the main instance runs the queue worker.
func (h *live) withTLSProxy(ctx context.Context, localHost, origin string) http.Handler {
	local := h.handler(localHost)
	if origin == "" {
		return local
	}
	u, err := url.Parse(origin)
	if err != nil || u.User != nil || u.Hostname() == "" || origin != "https://"+u.Host || u.Host == localHost || h.secure {
		panic("invalid HTTPS_ORIGIN")
	}
	public := &live{mt: h.mt, wa: h.wa, db: h.db, cache: h.cache, ns: h.ns, origin: origin, secure: true, routes: h.routes, http: h.http, listeners: map[chan struct{}]bool{}}
	go public.listen(ctx)
	tls := public.handler(u.Host)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host == u.Host {
			if r.Header.Get("X-Forwarded-Proto") != "https" {
				http.Error(w, "TLS required", http.StatusForbidden)
				return
			}
			tls.ServeHTTP(w, r)
			return
		}
		local.ServeHTTP(w, r)
	})
}
func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, nil)))
	if len(os.Args) == 2 && os.Args[1] == "probe-wa" {
		if e := probeWA(); e != nil {
			slog.Error("WhatsApp probe failed", "type", fmt.Sprintf("%T", e))
			os.Exit(1)
		}
		fmt.Println("WA_QR_RECEIVED")
		return
	}
	if len(os.Args) > 1 && os.Args[1] == "probe" {
		resp, e := http.Get("http://" + strings.Replace(addr(), "0.0.0.0", "127.0.0.1", 1) + "/health/ready")
		if e != nil || resp.StatusCode != 200 {
			os.Exit(1)
		}
		resp.Body.Close()
		return
	}
	db, e := connectLive()
	if e != nil {
		slog.Error("database unavailable")
		os.Exit(1)
	}
	defer db.Close()
	if len(os.Args) > 1 {
		switch os.Args[1] {
		case "migrate":
			e = migrate(db)
		case "init":
			e = provision(db)
		case "setup":
			if e = migrate(db); e == nil {
				var count int
				if e = db.Get(&count, "SELECT COUNT(*) FROM site"); e == nil && count == 0 {
					e = provision(db)
				}
			}
		default:
			e = bad
		}
		if e != nil {
			slog.Error("maintenance failed", "action", os.Args[1], "type", fmt.Sprintf("%T", e))
			os.Exit(1)
		}
		return
	}
	origin := required("PUBLIC_ORIGIN")
	uri, e := url.Parse(origin)
	secure := e == nil && uri.Scheme == "https"
	if e != nil || uri.Host == "" || uri.User != nil || uri.Scheme+"://"+uri.Host != origin || (!secure && (uri.Scheme != "http" || uri.Hostname() != "127.0.0.1")) {
		panic("invalid PUBLIC_ORIGIN")
	}
	network := "tcp"
	if strings.HasPrefix(required("REDIS_ADDR"), "/") {
		network = "unix"
	}
	cache := redis.NewClient(&redis.Options{Network: network, Addr: required("REDIS_ADDR"), Password: secret("REDIS_PASSWORD"), ReadTimeout: 2 * time.Second, WriteTimeout: 2 * time.Second})
	defer cache.Close()
	h := &live{db: db, cache: cache, origin: origin, secure: secure, listeners: map[chan struct{}]bool{}, http: &http.Client{Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
	if db.Get(&h.ns, "SELECT site_key FROM site WHERE id=1") != nil || cache.Ping(context.Background()).Err() != nil {
		panic("run init and verify Redis")
	}
	mtConfig, mtErr := translationSettings()
	if mtErr == nil {
		h.mt, mtErr = newTranslator(mtConfig)
	}
	if mtErr != nil {
		slog.Error("translation configuration invalid, cloud translation disabled")
	}
	h.routes = loadProviders()
	if e = h.configure(); e != nil {
		slog.Error("channel setup failed", "type", fmt.Sprintf("%T", e))
		os.Exit(1)
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	if e = h.startWA(ctx); e != nil {
		panic("verify WA_DATA_DIR, WA_MEMBER_IDS and device storage")
	}
	defer h.stopWA()
	go h.listen(ctx)
	done := make(chan struct{})
	workerDone := make(chan struct{})
	go func() { defer close(workerDone); h.worker(ctx) }()
	srv := &http.Server{Addr: addr(), Handler: h.withTLSProxy(ctx, uri.Host, os.Getenv("HTTPS_ORIGIN")), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 25 * time.Second, IdleTimeout: 75 * time.Second, MaxHeaderBytes: 32768}
	go func() {
		<-ctx.Done()
		c, stop := context.WithTimeout(context.Background(), 20*time.Second)
		defer stop()
		srv.Shutdown(c)
		close(done)
	}()
	slog.Info("ready", "providers", len(h.routes))
	if e = srv.ListenAndServe(); !errors.Is(e, http.ErrServerClosed) {
		slog.Error("listen failed")
		os.Exit(1)
	}
	<-done
	<-workerDone
}
