//go:build live

package main

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"database/sql/driver"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/go-sql-driver/mysql"
	"github.com/jmoiron/sqlx"
	"golang.org/x/crypto/bcrypt"
	"os"
	"reflect"
	"strings"
	"time"
)

//go:embed migrations/*.sql
var ddl embed.FS
var conflict = errors.New("数据已变更，请刷新重试")

func digest(s string) []byte { b := sha256.Sum256([]byte(s)); return b[:] }
func encoded(v any) string {
	b, e := json.Marshal(v)
	if e != nil {
		panic(e)
	}
	return string(b)
}
func (p *Props) Scan(src any) error {
	b, ok := src.([]byte)
	if !ok {
		return bad
	}
	return json.Unmarshal(b, p)
}
func (p Props) Value() (driver.Value, error) {
	if p == nil {
		return "{}", nil
	}
	return encoded(p), nil
}
func secret(name string) string {
	path := os.Getenv(name + "_FILE")
	if path == "" {
		return os.Getenv(name)
	}
	b, e := os.ReadFile(path)
	if e != nil {
		panic("cannot read " + name)
	}
	return strings.TrimSpace(string(b))
}
func connectLive() (*sqlx.DB, error) {
	cfg := mysql.NewConfig()
	cfg.Net = "tcp"
	cfg.Addr = required("MYSQL_ADDR")
	if strings.HasPrefix(cfg.Addr, "/") {
		cfg.Net = "unix"
	}
	cfg.User = required("MYSQL_USER")
	cfg.Passwd = secret("MYSQL_PASSWORD")
	cfg.DBName = required("MYSQL_DATABASE")
	if cfg.Passwd == "" || cfg.User == "root" {
		return nil, bad
	}
	cfg.Timeout = 4 * time.Second
	cfg.ReadTimeout = 15 * time.Second
	cfg.WriteTimeout = 15 * time.Second
	cfg.TLSConfig = os.Getenv("MYSQL_TLS")
	db, e := sqlx.Connect("mysql", cfg.FormatDSN())
	if e != nil {
		return nil, e
	}
	db.SetConnMaxLifetime(4 * time.Minute)
	db.SetMaxOpenConns(32)
	db.SetMaxIdleConns(8)
	db.MapperFunc(func(x string) string { return "f_" + strings.ToLower(x) })
	return db.Unsafe(), nil
}
func migrate(db *sqlx.DB) error {
	files, e := ddl.ReadDir("migrations")
	if e != nil {
		return e
	}
	if _, e = db.Exec("CREATE TABLE IF NOT EXISTS schema_history (name VARCHAR(120) PRIMARY KEY, checksum BINARY(32) NOT NULL)"); e != nil {
		return e
	}
	for _, f := range files {
		b, e := ddl.ReadFile("migrations/" + f.Name())
		if e != nil {
			return e
		}
		var sum []byte
		e = db.Get(&sum, "SELECT checksum FROM schema_history WHERE name=?", f.Name())
		if e == nil {
			if string(sum) != string(digest(string(b))) {
				return fmt.Errorf("applied migration changed: %s", f.Name())
			}
			continue
		}
		if !errors.Is(e, sql.ErrNoRows) {
			return e
		}
		for _, q := range strings.Split(string(b), ";") {
			if strings.TrimSpace(q) != "" {
				if _, e = db.Exec(q); e != nil {
					return e
				}
			}
		}
		if _, e = db.Exec("INSERT INTO schema_history VALUES(?,?)", f.Name(), digest(string(b))); e != nil {
			return e
		}
	}
	return nil
}

// A unit of work contains the records needed for one action, never the full message history.
type unit struct {
	*sqlx.Tx
	ctx context.Context
	err error
	*State
	before    *State
	rev       uint64
	configRev uint64
}

func (u *unit) exec(q string, args ...any) sql.Result {
	if u.err != nil {
		return nil
	}
	var res sql.Result
	res, u.err = u.ExecContext(u.ctx, q, args...)
	return res
}
func (u *unit) rows(v any, q string, args ...any) {
	if u.err == nil {
		u.err = u.SelectContext(u.ctx, v, q, args...)
	}
}
func (u *unit) one(v any, q string, args ...any) bool {
	if u.err != nil {
		return false
	}
	e := u.GetContext(u.ctx, v, q, args...)
	if e == sql.ErrNoRows {
		return false
	}
	u.err = e
	return e == nil
}
func begin(ctx context.Context, db *sqlx.DB, write bool) (*unit, error) {
	tx, e := db.BeginTxx(ctx, &sql.TxOptions{ReadOnly: !write})
	if e != nil {
		return nil, e
	}
	u := &unit{Tx: tx, ctx: ctx, State: &State{Passwords: map[string]string{}}}
	suffix := ""
	if write {
		suffix = " FOR UPDATE"
	}
	var raw []byte
	if e = tx.QueryRowContext(ctx, "SELECT rev,config_rev,settings FROM site WHERE id=1"+suffix).Scan(&u.Version, &u.configRev, &raw); e == nil {
		e = json.Unmarshal(raw, &u.Settings)
	}
	if e != nil {
		tx.Rollback()
		return nil, e
	}
	u.rev = u.Version + 1
	u.rows(&u.Members, "SELECT * FROM members ORDER BY seq")
	u.rows(&u.Channels, "SELECT * FROM channels ORDER BY seq")
	if u.err != nil {
		tx.Rollback()
		return nil, u.err
	}
	return u, nil
}

func putRows[T interface{ key() string }](u *unit, table string, old, next []T) {
	prior := map[string]T{}
	for _, v := range old {
		prior[v.key()] = v
	}
	for _, v := range next {
		if u.err != nil {
			return
		}
		prev, exists := prior[v.key()]
		delete(prior, v.key())
		if exists && reflect.DeepEqual(v, prev) {
			continue
		}
		row := reflect.ValueOf(v).Elem()
		row.FieldByName("Rev").SetUint(u.rev)
		var cols, set []string
		var args []any
		for _, field := range reflect.VisibleFields(row.Type()) {
			if field.Anonymous {
				continue
			}
			col := "f_" + strings.ToLower(field.Name)
			cols = append(cols, col)
			set = append(set, col+"=?")
			args = append(args, row.FieldByIndex(field.Index).Interface())
		}
		if !exists {
			u.exec("INSERT INTO "+table+" ("+strings.Join(cols, ",")+") VALUES ("+strings.Repeat("?,", len(cols)-1)+"?)", args...)
		} else {
			u.exec("UPDATE "+table+" SET "+strings.Join(set, ",")+" WHERE f_id=?", append(args, v.key())...)
		}
		if p, ok := any(v).(*Contact); ok {
			u.exec("DELETE FROM contact_tags WHERE contact_id=?", p.ID)
			for _, tag := range words(p.Tags) {
				if len([]rune(tag)) > 128 {
					u.err = bad
					return
				}
				u.exec("INSERT INTO contact_tags VALUES(?,?) ON DUPLICATE KEY UPDATE label=label", p.ID, tag)
			}
		}
	}
	for key := range prior {
		u.exec("DELETE FROM "+table+" WHERE f_id=?", key)
	}
}
func (u *unit) track() { u.before = clone(u.State) }
func (u *unit) flush() error {
	if u.err != nil {
		return u.err
	}
	a := u.before
	putRows(u, "members", a.Members, u.Members)
	putRows(u, "channels", a.Channels, u.Channels)
	putRows(u, "contacts", a.Contacts, u.Contacts)
	putRows(u, "chats", a.Chats, u.Chats)
	putRows(u, "messages", a.Messages, u.Messages)
	putRows(u, "campaigns", a.Campaigns, u.Campaigns)
	putRows(u, "deliveries", a.Deliveries, u.Deliveries)
	putRows(u, "flows", a.Flows, u.Flows)
	putRows(u, "runs", a.Runs, u.Runs)
	putRows(u, "items", a.Items, u.Items)
	putRows(u, "events", a.Events, u.Events)
	for k, h := range u.Passwords {
		if a.Passwords[k] != h {
			u.exec("INSERT INTO credentials(member_id,digest) VALUES(?,?) ON DUPLICATE KEY UPDATE digest=?,generation=generation+1", k, h, h)
		}
	}
	before := a.Settings
	before.Cursor = u.Settings.Cursor
	if before != u.Settings {
		u.configRev = u.rev
	}
	u.exec("UPDATE site SET rev=?,config_rev=?,settings=? WHERE id=1", u.rev, u.configRev, encoded(u.Settings))
	return u.err
}
func provision(db *sqlx.DB, legacy *State) error {
	email := strings.ToLower(strings.TrimSpace(required("ADMIN_EMAIL")))
	pass := secret("ADMIN_PASSWORD")
	if len(pass) < 14 || !strings.Contains(email, "@") || strings.HasSuffix(email, "@demo.local") {
		return errors.New("set a valid admin email and strong password of 14-72 bytes")
	}
	hash, e := bcrypt.GenerateFromPassword([]byte(pass), 12)
	if e != nil {
		return e
	}
	tx, e := db.Beginx()
	if e != nil {
		return e
	}
	defer tx.Rollback()
	s := &State{Settings: Settings{Project: "客户工作台", Auto: true, Prefer: true, Notify: true, Mode: "最少会话", ReplySources: "成员,AI,工作流"}}
	if legacy != nil {
		s = legacy
		for _, m := range s.Members {
			m.Enabled = false
			m.Online = false
			m.Since = 0
		}
		for _, c := range s.Channels {
			c.Enabled = false
		}
		for _, f := range s.Flows {
			f.Enabled = false
		}
		for _, p := range s.Campaigns {
			if p.Status == "运行中" {
				p.Status = "已暂停"
			}
		}
		for _, v := range s.Items {
			if in(v.Kind, "link", "app") {
				v.Enabled = false
			}
		}
		s.Settings.Webhook = ""
	}
	t := now()
	admin := &Member{Base: base(t), Name: "管理员", Email: email, Role: "管理员", Online: true, Enabled: true, Since: t, Capacity: 20, Weight: 1}
	s.Passwords = map[string]string{admin.ID: string(hash)}
	s.Members = append(s.Members, admin)
	s.Channels = append(s.Channels, &Channel{base(t), "聊天插件", "网站咨询", true})
	s.log(t, admin.ID, "操作", "初始化工作区")
	u := &unit{Tx: tx, ctx: context.Background(), State: s, before: &State{}, rev: 1, configRev: 1}
	u.exec("INSERT INTO site VALUES(1,1,?, ?,1)", encoded(s.Settings), id())
	if e = u.flush(); e != nil {
		return e
	}
	return tx.Commit()
}
