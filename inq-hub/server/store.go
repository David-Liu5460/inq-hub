package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	_ "github.com/go-sql-driver/mysql"
	"os"
	"strings"
	"time"
)

type store struct {
	db   *sql.DB
	file string
}

var collections = []string{"Members", "Channels", "Contacts", "Chats", "Messages", "Campaigns", "Deliveries", "Flows", "Runs", "Items", "Events"}

func connect(dsn, path string) (*store, error) {
	r := &store{file: path}
	if dsn == "" {
		return r, nil
	}
	db, e := sql.Open("mysql", dsn)
	if e != nil {
		return nil, e
	}
	r.db = db
	db.SetMaxOpenConns(4)
	_, e = db.Exec("CREATE TABLE IF NOT EXISTS workspace (id SMALLINT PRIMARY KEY, version BIGINT NOT NULL, meta JSON NOT NULL) ENGINE=InnoDB")
	if e != nil {
		return nil, e
	}
	for _, k := range collections {
		_, e = db.Exec("CREATE TABLE IF NOT EXISTS crm_" + strings.ToLower(k) + " (id VARCHAR(48) PRIMARY KEY, seq BIGINT NOT NULL, doc JSON NOT NULL, INDEX idx_seq(seq)) ENGINE=InnoDB")
		if e != nil {
			return nil, e
		}
	}
	return r, nil
}
func (r *store) load() (*State, error) {
	var s State
	if r.db == nil {
		b, e := os.ReadFile(r.file)
		if os.IsNotExist(e) {
			return nil, nil
		}
		if e != nil {
			return nil, e
		}
		return &s, json.Unmarshal(b, &s)
	}
	var meta []byte
	tx, e := r.db.Begin()
	if e != nil {
		return nil, e
	}
	defer tx.Rollback()
	e = tx.QueryRow("SELECT meta FROM workspace WHERE id=1").Scan(&meta)
	if e == sql.ErrNoRows {
		return nil, nil
	}
	if e != nil {
		return nil, e
	}
	var obj map[string]json.RawMessage
	if e = json.Unmarshal(meta, &obj); e != nil {
		return nil, e
	}
	for _, k := range collections {
		rows, e := tx.Query("SELECT doc FROM crm_" + strings.ToLower(k) + " ORDER BY seq")
		if e != nil {
			return nil, e
		}
		docs := []json.RawMessage{}
		for rows.Next() {
			var b []byte
			if e = rows.Scan(&b); e != nil {
				rows.Close()
				return nil, e
			}
			docs = append(docs, b)
		}
		if e = rows.Err(); e != nil {
			return nil, e
		}
		rows.Close()
		obj[k], _ = json.Marshal(docs)
	}
	b, _ := json.Marshal(obj)
	return &s, json.Unmarshal(b, &s)
}
func fields(s *State) map[string]json.RawMessage {
	var obj map[string]json.RawMessage
	b, _ := json.Marshal(s)
	json.Unmarshal(b, &obj)
	return obj
}

type entry struct {
	seq int
	doc json.RawMessage
}

func index(raw json.RawMessage) map[string]entry {
	var a []json.RawMessage
	json.Unmarshal(raw, &a)
	out := map[string]entry{}
	for i, b := range a {
		var h Base
		json.Unmarshal(b, &h)
		out[h.ID] = entry{i, b}
	}
	return out
}
func (r *store) persist(prev, s *State) error {
	if r.db == nil {
		b, e := json.Marshal(s)
		if e != nil {
			return e
		}
		if e = os.WriteFile(r.file+".tmp", b, 0600); e != nil {
			return e
		}
		return os.Rename(r.file+".tmp", r.file)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	tx, e := r.db.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	before, after := fields(prev), fields(s)
	meta := fields(s)
	for _, k := range collections {
		delete(meta, k)
	}
	b, _ := json.Marshal(meta)
	if prev == nil {
		_, e = tx.Exec("INSERT INTO workspace VALUES(1,?,?)", s.Version, string(b))
	} else {
		var result sql.Result
		result, e = tx.Exec("UPDATE workspace SET version=?,meta=? WHERE id=1 AND version=?", s.Version, string(b), prev.Version)
		if e == nil {
			if n, _ := result.RowsAffected(); n != 1 {
				return errors.New("数据库版本冲突，请重启服务")
			}
		}
	}
	if e != nil {
		return e
	}
	for _, k := range collections {
		if bytes.Equal(before[k], after[k]) {
			continue
		}
		table := "crm_" + strings.ToLower(k)
		old, list := index(before[k]), index(after[k])
		for key, x := range list {
			y := old[key]
			if y.seq == x.seq && bytes.Equal(y.doc, x.doc) {
				continue
			}
			if _, e = tx.Exec("INSERT INTO "+table+" (id,seq,doc) VALUES(?,?,?) ON DUPLICATE KEY UPDATE seq=?,doc=?", key, x.seq, string(x.doc), x.seq, string(x.doc)); e != nil {
				return e
			}
		}
		for key := range old {
			if _, ok := list[key]; !ok {
				if _, e = tx.Exec("DELETE FROM "+table+" WHERE id=?", key); e != nil {
					return e
				}
			}
		}
	}
	return tx.Commit()
}
