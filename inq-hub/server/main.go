//go:build !live

package main

import (
	"encoding/json"
	"golang.org/x/crypto/bcrypt"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

type session struct {
	user  string
	until int64
}
type app struct {
	mu       sync.Mutex
	s        *State
	repo     *store
	sessions map[string]session
	guests   map[string]session
}

func (h *app) commit(s *State) bool {
	s.Version = h.s.Version + 1
	if e := h.repo.persist(h.s, s); e != nil {
		log.Printf("storage error %T", e)
		return false
	}
	h.s = s
	return true
}
func reply(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}
func fail(w http.ResponseWriter, code int, msg string) {
	reply(w, code, map[string]string{"error": msg})
}
func (h *app) api(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	r.Body = http.MaxBytesReader(w, r.Body, 2<<20)
	if r.Method == "POST" && !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") {
		fail(w, 415, "仅接受 JSON")
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	t := now()
	key := ""
	if c, e := r.Cookie("luma_session"); e == nil {
		key = c.Value
	}
	switch r.URL.Path {
	case "/api/widget":
		h.widget(w, r, t)
		return
	case "/api/login":
		var v struct{ Email, Password string }
		if json.NewDecoder(r.Body).Decode(&v) != nil {
			fail(w, 400, "参数错误")
			return
		}
		for _, a := range h.s.Members {
			if !a.Enabled || a.AI || !strings.EqualFold(v.Email, a.Email) || bcrypt.CompareHashAndPassword([]byte(h.s.Passwords[a.ID]), []byte(v.Password)) != nil {
				continue
			}
			s := clone(h.s)
			s.log(t, a.ID, "登录", "本地登录成功")
			if !h.commit(s) {
				fail(w, 500, "写入失败")
				return
			}
			delete(h.sessions, key)
			key = id() + id()
			h.sessions[key] = session{a.ID, t + day}
			http.SetCookie(w, &http.Cookie{Name: "luma_session", Value: key, HttpOnly: true, SameSite: http.SameSiteStrictMode, Path: "/", MaxAge: 86400})
			reply(w, 200, map[string]any{"Me": a.ID, "State": h.s.view(a)})
			return
		}
		fail(w, 401, "邮箱或密码错误，或账号已停用")
		return
	case "/api/logout":
		delete(h.sessions, key)
		http.SetCookie(w, &http.Cookie{Name: "luma_session", Path: "/", MaxAge: -1, HttpOnly: true})
		reply(w, 200, true)
		return
	case "/api/split":
		s := clone(h.s)
		target, err := s.split(find(s.Items, r.URL.Query().Get("id")), r.URL.Query().Get("region"))
		if err != nil {
			fail(w, 400, err.Error())
			return
		}
		if !h.commit(s) {
			fail(w, 500, "写入失败")
			return
		}
		reply(w, 200, map[string]string{"Target": target})
		return
	}
	sess := h.sessions[key]
	a := find(h.s.Members, sess.user)
	if sess.until < t || a == nil || !a.Enabled || a.AI {
		fail(w, 401, "请登录")
		return
	}
	if r.URL.Path == "/api/command" {
		var q Command
		if json.NewDecoder(r.Body).Decode(&q) != nil {
			fail(w, 400, "参数错误")
			return
		}
		if q.Version != h.s.Version {
			fail(w, 409, "数据有更新，已刷新，请核对后重试")
			return
		}
		s := clone(h.s)
		if err := s.apply(find(s.Members, a.ID), q, t); err != nil {
			fail(w, 400, err.Error())
			return
		}
		if q.Op != "read" {
			s.log(t, a.ID, "操作", q.Op+" "+q.ID)
		}
		if !h.commit(s) {
			fail(w, 500, "写入失败")
			return
		}
		if q.Op == "member" {
			var member Member
			json.Unmarshal(q.Data, &member)
			for token, se := range h.sessions {
				if se.user == member.ID && token != key && (q.Text != "" || !member.Enabled) {
					delete(h.sessions, token)
				}
			}
		}
	}
	a = find(h.s.Members, a.ID)
	reply(w, 200, map[string]any{"Me": a.ID, "State": h.s.view(a)})
}
func (h *app) handler(web string) http.Handler {
	mux := http.NewServeMux()
	for _, path := range []string{"GET /api/state", "POST /api/login", "POST /api/command", "POST /api/logout", "POST /api/split", "GET /api/widget", "POST /api/widget"} {
		mux.HandleFunc(path, h.api)
	}
	mux.Handle("/api/", http.NotFoundHandler())
	mux.Handle("/", http.FileServer(http.Dir(web)))
	return http.NewCrossOriginProtection().Handler(mux)
}
func main() {
	path := os.Getenv("CRM_FILE")
	if path == "" {
		path = "../.local/state.json"
	}
	repo, e := connect(os.Getenv("MYSQL_DSN"), path)
	if e != nil {
		log.Fatal(e)
	}
	s, e := repo.load()
	if e != nil {
		log.Fatal(e)
	}
	if s == nil {
		s = seed(now(), "LumaDemo8")
		if e = repo.persist(nil, s); e != nil {
			log.Fatal(e)
		}
	}
	h := &app{s: s, repo: repo, sessions: map[string]session{}}
	go func() {
		for range time.Tick(5 * time.Second) {
			h.mu.Lock()
			t := now()
			for k, v := range h.guests {
				if v.until < t {
					delete(h.guests, k)
				}
			}
			for k, v := range h.sessions {
				if v.until < t {
					delete(h.sessions, k)
				}
			}
			next := clone(h.s)
			if next.tick(t) {
				h.commit(next)
			}
			h.mu.Unlock()
		}
	}()
	port := 18180
	if value := os.Getenv("CRM_PORT"); value != "" {
		n, err := strconv.Atoi(value)
		if err != nil || n < 1 || n > 65535 {
			log.Fatal("invalid CRM_PORT")
		}
		port = n
	}
	addr := "127.0.0.1:" + strconv.Itoa(port)
	log.Printf("http://%s · MySQL=%v · v%d", addr, repo.db != nil, s.Version)
	srv := http.Server{Addr: addr, Handler: h.handler("../web/dist"), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 20 * time.Second, WriteTimeout: 30 * time.Second}
	log.Fatal(srv.ListenAndServe())
}
