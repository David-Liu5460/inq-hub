package main

import (
	"encoding/hex"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
)

// Only fixed table aliases and hex-encoded server-side member IDs are interpolated.
func (u *unit) scope(a *Member, alias string, chat bool) string {
	if a.Role != "客服" || u.Settings.AgentScope == "全部" {
		return "TRUE"
	}
	ids := []string{"''"}
	for _, m := range u.Members {
		if u.visibleOwner(a, m.ID) {
			ids = append(ids, "X'"+hex.EncodeToString([]byte(m.ID))+"'")
		}
	}
	clause := alias + ".f_owner IN (" + strings.Join(ids, ",") + ")"
	if chat {
		clause += " OR " + alias + ".f_helper=X'" + hex.EncodeToString([]byte(a.ID)) + "'"
	} else {
		clause += " OR EXISTS(SELECT 1 FROM chats sc WHERE sc.f_contact=" + alias + ".f_id AND " + u.scope(a, "sc", true) + ")"
	}
	return "(" + clause + ")"
}

type where struct {
	terms []string
	args  []any
}

func (f *where) add(term string, x ...any) {
	f.terms = append(f.terms, term)
	f.args = append(f.args, x...)
}
func (f *where) eq(col, v string) {
	if v != "" {
		f.add(col+"=?", v)
	}
}
func (f *where) sql() string {
	if len(f.terms) == 0 {
		return " WHERE TRUE "
	}
	return " WHERE " + strings.Join(f.terms, " AND ") + " "
}
func (u *unit) list(a *Member, name string, q url.Values, out object) {
	limit := number(q.Get("limit"), 30, 100)
	skip := number(q.Get("page"), 1, 1000000) - 1
	tail := fmt.Sprintf(" LIMIT %d OFFSET %d", limit, skip*limit)
	var f where
	platform := map[string]string{"whatsapp": "WhatsApp API", "site": "聊天插件", "facebook": "Messenger", "instagram": "Instagram"}[q.Get("channel")]
	if platform != "" {
		f.add("p.f_channel IN (SELECT f_id FROM channels WHERE f_platform=?)", platform)
	} else {
		f.eq("p.f_channel", q.Get("channel"))
	}
	query := strings.TrimSpace(q.Get("q"))
	total := 0
	if name == "contacts" {
		f.add(u.scope(a, "p", false))
		f.eq("p.f_owner", q.Get("owner"))
		f.eq("p.f_status", q.Get("status"))
		f.eq("p.f_one", q.Get("one"))
		if tag := q.Get("tag"); tag != "" {
			f.add("EXISTS(SELECT 1 FROM contact_tags t WHERE t.contact_id=p.f_id AND t.label=?)", tag)
		}
		if query != "" {
			f.add("LOCATE(?,CONCAT_WS(' ',p.f_name,p.f_note,p.f_email,p.f_phone,p.f_country,p.f_city,p.f_external,p.f_one,p.f_tags,p.f_extra))>0", query)
		}
		from := " FROM contacts p " + f.sql()
		if q.Get("group") == "1" {
			u.one(&total, "SELECT COUNT(DISTINCT p.f_one)"+from, f.args...)
			u.rows(&u.Contacts, "SELECT * FROM contacts WHERE seq IN (SELECT MAX(p.seq)"+from+" GROUP BY p.f_one) ORDER BY seq DESC"+tail, f.args...)
		} else {
			u.one(&total, "SELECT COUNT(*)"+from, f.args...)
			u.rows(&u.Contacts, "SELECT p.*"+from+" ORDER BY p.seq DESC"+tail, f.args...)
		}
		var tags []string
		u.rows(&tags, "SELECT DISTINCT t.label FROM contact_tags t JOIN contacts p ON t.contact_id=p.f_id WHERE "+u.scope(a, "p", false)+" ORDER BY 1 LIMIT 500")
		out["Tags"] = tags
	} else {
		f.add(u.scope(a, "c", true))
		f.eq("c.f_owner", q.Get("owner"))
		f.eq("c.f_id", q.Get("id"))
		from := " FROM chats c JOIN contacts p ON c.f_contact=p.f_id "
		if name == "messages" {
			if query != "" {
				f.add("LOCATE(?,m.f_text)>0", query)
			}
			from += "JOIN messages m ON m.f_chat=c.f_id " + f.sql()
			u.one(&total, "SELECT COUNT(*)"+from, f.args...)
			u.rows(&u.Messages, "SELECT m.*"+from+" ORDER BY m.seq DESC"+tail, f.args...)
			for _, m := range u.Messages {
				u.chatByID(m.Chat)
			}
		} else {
			if query != "" {
				f.add("LOCATE(?,CONCAT_WS(' ',p.f_name,p.f_phone,p.f_email,p.f_note,p.f_tags,c.f_note,c.f_tags,c.f_id))>0", query)
			}
			if name == "inbox" {
				scope := q.Get("scope")
				if scope == "已结束" {
					f.add("c.f_closed>0")
				} else {
					f.add("c.f_closed=0")
				}
				switch scope {
				case "我的":
					f.add("c.f_owner=?", a.ID)
				case "待分配":
					f.add("c.f_owner=''")
				case "团队":
					f.add("c.f_owner<>'' AND c.f_owner<>?", a.ID)
				case "AI 成员":
					f.add("c.f_owner IN (SELECT f_id FROM members WHERE f_ai=1)")
				case "我协作的":
					f.add("c.f_helper=?", a.ID)
				}
				switch q.Get("filter") {
				case "未回":
					f.add("c.f_pending=1")
				case "未读":
					f.add("c.f_unread>0")
				case "已读":
					f.add("c.f_unread=0")
				}
				var counts [7]int
				countWhere := u.scope(a, "c", true)
				countArgs := []any{a.ID, a.ID, a.ID}
				if platform != "" {
					countWhere += " AND EXISTS(SELECT 1 FROM contacts cp JOIN channels ch ON cp.f_channel=ch.f_id WHERE cp.f_id=c.f_contact AND ch.f_platform=?)"
					countArgs = append(countArgs, platform)
				}
				e := u.QueryRowContext(u.ctx, "SELECT COUNT(IF(c.f_closed=0,1,NULL)),COUNT(IF(c.f_closed=0 AND c.f_owner=?,1,NULL)),COUNT(IF(c.f_closed=0 AND a.f_ai,1,NULL)),COUNT(IF(c.f_closed=0 AND c.f_owner='',1,NULL)),COUNT(IF(c.f_closed=0 AND c.f_owner<>'' AND c.f_owner<>?,1,NULL)),COUNT(IF(c.f_closed=0 AND c.f_helper=?,1,NULL)),COUNT(IF(c.f_closed>0,1,NULL)) FROM chats c LEFT JOIN members a ON c.f_owner=a.f_id WHERE "+countWhere, countArgs...).Scan(&counts[0], &counts[1], &counts[2], &counts[3], &counts[4], &counts[5], &counts[6])
				if e != nil {
					u.err = e
					return
				}
				out["Counts"] = counts
			}
			from += f.sql()
			u.one(&total, "SELECT COUNT(*)"+from, f.args...)
			u.rows(&u.Chats, "SELECT c.*"+from+" ORDER BY c.f_last DESC,c.seq DESC"+tail, f.args...)
			if name == "inbox" && q.Get("focus") != "" && find(u.Chats, q.Get("focus")) == nil && query == "" && scopeAll(q) {
				var c Chat
				if u.one(&c, "SELECT * FROM chats WHERE f_id=?", q.Get("focus")); u.canChat(a, &c) && c.ID != "" && (c.Closed != 0) == (q.Get("scope") == "已结束") {
					u.Chats = append(u.Chats, &c)
				}
			}
			var keys []string
			for _, c := range u.Chats {
				keys = append(keys, c.ID)
				u.contactByID(c.Contact)
			}
			if name == "inbox" && len(keys) > 0 {
				ids := make([]any, len(keys))
				for i, k := range keys {
					ids[i] = k
				}
				u.rows(&u.Messages, "SELECT m.* FROM chats c JOIN messages m ON m.seq=(SELECT MAX(x.seq) FROM messages x WHERE x.f_chat=c.f_id AND x.f_source<>'系统') WHERE c.f_id IN ("+strings.Repeat("?,", len(ids)-1)+"?)", ids...)
			}
		}
	}
	out["Total"] = total
}
func scopeAll(q url.Values) bool {
	return q.Get("channel") == "" && q.Get("filter") == "全部" && in(q.Get("scope"), "全部", "已结束")
}
func (u *unit) thread(a *Member, q url.Values, out object) {
	u.chatByID(q.Get("id"))
	if len(u.Chats) == 0 || !u.canChat(a, u.Chats[0]) {
		u.err = denied
		return
	}
	c := u.Chats[0]
	p := u.Contacts[0]
	args := []any{c.ID}
	from := "SELECT * FROM messages WHERE f_chat=? "
	if before := q.Get("before"); before != "" {
		from += "AND seq<(SELECT seq FROM messages WHERE f_id=? AND f_chat=?) "
		args = append(args, before, c.ID)
	}
	u.rows(&u.Messages, from+"ORDER BY seq DESC LIMIT 81", args...)
	if len(u.Messages) > 80 {
		out["More"] = true
		u.Messages = u.Messages[:80]
	}
	slices.Reverse(u.Messages)
	var statuses []struct{ ID, Status string }
	u.rows(&statuses, "SELECT d.msg f_id,d.status f_status FROM dispatch d JOIN messages m ON m.f_id=d.msg WHERE m.f_chat=? ORDER BY m.seq DESC LIMIT 200", c.ID)
	out["Statuses"] = statuses
	u.rows(&u.Items, "SELECT * FROM items WHERE f_kind='order' AND related_contact=? ORDER BY seq DESC LIMIT 50", p.ID)
	u.rows(&u.Chats, "SELECT c.* FROM chats c WHERE c.f_contact=? AND "+u.scope(a, "c", true)+" ORDER BY seq DESC LIMIT 60", p.ID)
	u.rows(&u.Contacts, "SELECT p.* FROM contacts p WHERE p.f_one=? AND "+u.scope(a, "p", false)+" LIMIT 100", p.One)
}
func (h *live) read(w http.ResponseWriter, r *http.Request, ss staffSession, name string) {
	u, e := begin(r.Context(), h.db, false)
	if e != nil {
		apiError(w, e)
		return
	}
	defer u.Rollback()
	a := u.checkSession(ss)
	if a == nil {
		apiError(w, noSession)
		return
	}
	q := r.URL.Query()
	out := object{"Me": a.ID}
	switch name {
	case "bootstrap":
		var unread int
		u.one(&unread, "SELECT COALESCE(SUM(c.f_unread),0) FROM chats c WHERE c.f_closed=0 AND "+u.scope(a, "c", true))
		out["Unread"] = unread
		u.rows(&u.Items, "SELECT * FROM items WHERE f_kind IN ('view','chatView','reply','material','tag','chatTag','template') ORDER BY seq DESC LIMIT 1000")
		u.rows(&u.Chats, "SELECT c.* FROM chats c WHERE c.f_closed=0 AND c.f_unread>0 AND "+u.scope(a, "c", true)+" ORDER BY f_last DESC LIMIT 30")
		for _, c := range u.Chats {
			u.contactByID(c.Contact)
		}
	case "contacts", "inbox", "chats", "messages":
		u.list(a, name, q, out)
	case "thread":
		u.thread(a, q, out)
	case "reports":
		if !u.allowed(a, "报告") {
			u.err = denied
			break
		}
		u.report(q, out)
	case "operations":
		if a.Role != "管理员" {
			u.err = denied
			break
		}
		var jobs []struct {
			Kind, Status, Text string
			At                 int64
		}
		u.rows(&jobs, "SELECT kind f_kind,state f_status,detail f_text,available f_at FROM jobs WHERE state IN ('failed','unknown') ORDER BY id DESC LIMIT 50")
		out["Issues"] = jobs
		u.rows(&u.Events, "SELECT * FROM events ORDER BY seq DESC LIMIT 500")
		slices.Reverse(u.Events)
		var loads []struct {
			ID string
			N  int
		}
		u.rows(&loads, "SELECT f_owner f_id,COUNT(*) f_n FROM chats WHERE f_closed=0 GROUP BY f_owner")
		out["Load"] = loads
		var sizes []struct {
			ID string
			N  int
		}
		u.rows(&sizes, "SELECT f_channel f_id,COUNT(*) f_n FROM contacts GROUP BY f_channel")
		out["Sizes"] = sizes
	case "items":
		kind := q.Get("kind")
		var f where
		f.add("i.f_kind=?", kind)
		f.add("(COALESCE(i.f_fields->>'$.Scope','')<>'私人' OR i.f_owner=?)", a.ID)
		if kind == "order" {
			f.add("EXISTS(SELECT 1 FROM contacts p WHERE p.f_id=i.related_contact AND " + u.scope(a, "p", false) + ")")
			f.eq("i.related_contact", q.Get("contact"))
		}
		if kind == "review" {
			f.add("EXISTS(SELECT 1 FROM chats c WHERE c.f_id=i.related_chat AND " + u.scope(a, "c", true) + ")")
		}
		if q.Get("q") != "" {
			f.add("LOCATE(?,CONCAT_WS(' ',i.f_name,i.f_fields))>0", q.Get("q"))
		}
		var count int
		u.one(&count, "SELECT COUNT(*) FROM items i"+f.sql(), f.args...)
		out["Total"] = count
		u.rows(&u.Items, "SELECT i.* FROM items i"+f.sql()+fmt.Sprintf("ORDER BY i.seq DESC LIMIT 30 OFFSET %d", (number(q.Get("page"), 1, 999999)-1)*30), f.args...)
		if in(kind, "order", "review") {
			u.rows(&u.Contacts, "SELECT p.* FROM contacts p WHERE "+u.scope(a, "p", false)+" ORDER BY seq DESC LIMIT 100")
			u.rows(&u.Chats, "SELECT c.* FROM chats c WHERE "+u.scope(a, "c", true)+" ORDER BY seq DESC LIMIT 100")
			for _, c := range u.Chats {
				u.contactByID(c.Contact)
			}
			for _, it := range u.Items {
				u.related(*it, a)
			}
		}
	case "flows":
		if !u.allowed(a, "工作流") {
			u.err = denied
			break
		}
		u.rows(&u.Flows, "SELECT * FROM flows ORDER BY seq")
		u.rows(&u.Runs, "SELECT * FROM runs ORDER BY seq DESC LIMIT 300")
		slices.Reverse(u.Runs)
		for _, v := range u.Runs {
			u.contactByID(v.Contact)
		}
		var stats []struct {
			ID                 string
			N, People, Success int
		}
		u.rows(&stats, "SELECT f_flow f_id,COUNT(*) f_n,COUNT(DISTINCT f_contact) f_people,SUM(f_result='成功') f_success FROM runs WHERE f_at>=? GROUP BY f_flow", now()-7*day)
		out["Stats"] = stats
	case "campaigns", "audience", "deliveries":
		if !u.allowed(a, "营销") {
			u.err = denied
			break
		}
		u.marketing(name, q, out)
	default:
		http.NotFound(w, r)
		return
	}
	if u.err != nil {
		apiError(w, u.err)
		return
	}
	v := u.view(a)
	if name == "contacts" || name == "thread" {
		v.Contacts = u.Contacts
	}
	if a.Role != "管理员" {
		v.Members = nil
		for _, m := range u.Members {
			n := *m
			n.Email = ""
			n.Reply = ""
			n.Shift = ""
			v.Members = append(v.Members, &n)
		}
		v.Settings.Sensitive = ""
	}
	out["State"] = v
	jsonOut(w, 200, out)
}

const eligible = " FROM contacts p JOIN subscriptions s ON s.contact_id=p.f_id AND s.revoked_at=0 WHERE p.f_status='正常' AND p.f_channel=? AND (?='' OR EXISTS(SELECT 1 FROM contact_tags t WHERE t.contact_id=p.f_id AND t.label=?)) "

func (u *unit) marketing(name string, q url.Values, out object) {
	if name == "audience" {
		var n int
		u.one(&n, "SELECT COUNT(*)"+eligible, q.Get("channel"), q.Get("tag"), q.Get("tag"))
		out["Count"] = n
		return
	}
	if name == "deliveries" {
		u.rows(&u.Deliveries, "SELECT * FROM deliveries WHERE f_campaign=? ORDER BY seq DESC LIMIT 100", q.Get("id"))
		for _, d := range u.Deliveries {
			u.contactByID(d.Contact)
		}
		return
	}
	u.rows(&u.Campaigns, "SELECT * FROM campaigns ORDER BY seq DESC LIMIT 500")
	slices.Reverse(u.Campaigns)
	var metrics []struct {
		ID                        string
		N, Success, Read, Replied int
		At                        int64
	}
	u.rows(&metrics, "SELECT f_campaign f_id,COUNT(*) f_n,SUM(f_error='') f_success,SUM(f_read>0) f_read,SUM(f_replied>0) f_replied,MAX(f_at) f_at FROM deliveries GROUP BY f_campaign")
	out["Stats"] = metrics
	var tags []string
	u.rows(&tags, "SELECT DISTINCT label FROM contact_tags LIMIT 500")
	out["Tags"] = tags
}
func (u *unit) report(q url.Values, out object) {
	days := number(q.Get("days"), 7, 90)
	zone, _ := strconv.Atoi(q.Get("offset"))
	shift := int64(min(840, max(-720, zone))) * 60000
	start := (now()+shift)/day*day - shift - int64(days-1)*day
	end := start + day*int64(days)
	var pf, cf where
	pf.eq("p.f_channel", q.Get("channel"))
	pf.eq("p.f_owner", q.Get("owner"))
	cf.eq("p.f_channel", q.Get("channel"))
	cf.eq("c.f_owner", q.Get("owner"))
	pf.add("p.f_at>=? AND p.f_at<?", start, end)
	cf.add("c.f_at>=? AND c.f_at<?", start, end)
	type stat struct {
		Key                                                      string
		N, People, Closed, Pending, Incoming, Replies, Flows, AI int
	}
	for _, dim := range []string{"Owner", "Day", "All"} {
		pk, ck := "p.f_owner", "c.f_owner"
		if dim == "Day" {
			pk = fmt.Sprintf("FLOOR((p.f_at-%d)/86400000)", start)
			ck = strings.ReplaceAll(pk, "p.", "c.")
		} else if dim == "All" {
			pk = "'all'"
			ck = pk
		}
		var ps, cs []stat
		u.rows(&ps, "SELECT "+pk+" f_key,COUNT(*) f_n,COUNT(DISTINCT p.f_one) f_people FROM contacts p "+pf.sql()+" GROUP BY f_key", pf.args...)
		u.rows(&cs, "SELECT "+ck+" f_key,COUNT(*) f_n,SUM(c.f_closed>0) f_closed,SUM(c.f_pending) f_pending FROM chats c JOIN contacts p ON p.f_id=c.f_contact "+cf.sql()+" GROUP BY f_key", cf.args...)
		out["Contacts"+dim] = ps
		out["Chats"+dim] = cs
		if dim != "All" {
			var ms []stat
			u.rows(&ms, "SELECT "+strings.ReplaceAll(ck, "c.f_at", "m.f_at")+" f_key,SUM(m.f_source='客户') f_incoming,SUM(m.f_source='成员') f_replies,SUM(m.f_source='工作流') f_flows,SUM(m.f_source='AI') f_ai FROM messages m JOIN chats c ON c.f_id=m.f_chat JOIN contacts p ON p.f_id=c.f_contact "+strings.ReplaceAll(cf.sql(), "c.f_at", "m.f_at")+" GROUP BY f_key", cf.args...)
			out["Messages"+dim] = ms
		}
	}
	var sec int
	u.one(&sec, "SELECT COALESCE(ROUND(AVG((SELECT MIN(r.f_at) FROM messages r WHERE r.f_chat=x.chat AND r.seq>x.first_seq AND r.f_source IN ('成员','AI','工作流'))-x.stamp)/1000),-1) FROM (SELECT c.f_id chat,MIN(m.seq) first_seq,MIN(m.f_at) stamp FROM chats c JOIN contacts p ON p.f_id=c.f_contact JOIN messages m ON c.f_id=m.f_chat AND m.f_source='客户' "+cf.sql()+" GROUP BY c.f_id)x", cf.args...)
	out["FirstSeconds"] = sec
	u.rows(&u.Items, "SELECT * FROM items WHERE f_kind='ad' AND f_at>=? AND f_at<?", start, end)
}
