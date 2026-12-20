package main

import (
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"time"
)

var zone = time.FixedZone("CST", 8*3600)

func dates() (time.Time, time.Time, time.Time) {
	t := time.Now().In(zone)
	d := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, zone)
	return d, d.AddDate(0, 0, -(int(t.Weekday())+6)%7), d.AddDate(0, 0, 1-t.Day())
}
func (u *unit) salesRead(a *Member, path string, q url.Values) (object, error) {
	out := object{"States": states, "Version": u.Version, "SMTP": smtpReady(), "At": now()}
	scope := u.saleScope(a)
	customerJoin := " LEFT JOIN records co ON co.f_id=p.f_customer AND " + strings.ReplaceAll(scope, "p.", "co.") + " "
	selectRecords := "SELECT p.*,IFNULL(co.f_name,'') f_company,IFNULL(pa.f_name,'') f_related FROM records p " + customerJoin + " LEFT JOIN records pa ON pa.f_id=p.f_parent AND " + strings.ReplaceAll(scope, "p.", "pa.") + " "
	if path == "dashboard" {
		u.dashboard(a, q, out)
		return out, u.err
	}
	if path != "records" && path != "activities" && path != "filing" {
		return nil, bad
	}
	var f where
	f.add(scope)
	if path == "filing" {
		if a.Role != "管理员" {
			return nil, denied
		}
		f.add("p.f_kind='prospect' AND p.f_status='已建档'")
	}
	if q.Get("open") == "1" {
		f.add("p.f_status<>'已转化'")
	}
	if q.Get("valid") == "1" {
		f.add("p.f_status NOT IN ('输单','已取消')")
	}
	if q.Get("pending") == "1" {
		f.add("p.f_status IN ('收件箱','待回复')")
	}
	if month := q.Get("month"); month != "" {
		f.add("LEFT(p.f_due,7)=?", month)
	}
	f.add("NOT p.f_archived")
	if key := q.Get("id"); key != "" {
		var r record
		if !u.one(&r, selectRecords+f.sql()+" AND p.f_id=?", key) {
			return nil, denied
		}
		u.rows(&r.Lines, "SELECT * FROM sale_lines WHERE f_record=? ORDER BY seq", key)
		var history []activity
		u.rows(&history, "SELECT * FROM activities WHERE f_record=? ORDER BY f_at DESC LIMIT 300", key)
		var related []record
		u.rows(&related, selectRecords+f.sql()+" AND (p.f_customer=? OR p.f_parent=? OR p.f_id=? OR p.f_id=?) ORDER BY p.f_at DESC LIMIT 100", key, key, r.Customer, r.Parent)
		out["Row"] = r
		out["History"] = history
		out["Related"] = related
		return out, u.err
	}
	f.eq("p.f_kind", q.Get("kind"))
	f.eq("p.f_status", q.Get("status"))
	f.eq("p.f_owner", q.Get("owner"))
	f.eq("p.f_customer", q.Get("customer"))
	f.eq("p.f_source", q.Get("source"))
	f.eq("p.f_country", q.Get("country"))
	f.eq("p.f_touch", q.Get("touch"))
	if q.Get("pool") != "all" {
		f.add("p.f_pool=?", q.Get("pool") == "1")
	}
	if q.Get("star") == "1" {
		f.add("p.f_star")
	}
	if s := strings.TrimSpace(q.Get("q")); s != "" {
		f.add("LOCATE(?,CONCAT_WS(' ',p.f_id,p.f_name,p.f_email,p.f_phone,p.f_country,p.f_source,p.f_note,p.f_fields,co.f_name))>0", s)
	}
	if s := q.Get("duplicate"); s != "" {
		f.add("p.f_id<>? AND (p.f_name=? OR p.f_phone=? OR p.f_email=? OR p.f_fields->>'$.WhatsApp'=?)", q.Get("exclude"), s, s, s, s)
	}
	if s := q.Get("from"); s != "" {
		f.add("p.f_due>=?", s)
	}
	if s := q.Get("to"); s != "" {
		f.add("p.f_due<=?", s)
	}
	if s := q.Get("since"); s != "" {
		v, _ := strconv.ParseInt(s, 10, 64)
		if path == "activities" {
			f.add("h.f_at>=?", v)
		} else {
			f.add("p.f_at>=?", v)
		}
	}
	if q.Get("stale") == "1" {
		f.add("GREATEST(p.f_followed,p.f_at)<?", now()-15*day)
	}
	limit := number(q.Get("limit"), 20, 500)
	page := number(q.Get("page"), 1, 1000000)
	tail := fmt.Sprintf(" LIMIT %d OFFSET %d", limit, limit*(page-1))
	var total int
	if path == "activities" {
		f.add("h.f_action='跟进'")
		from := " FROM activities h JOIN records p ON p.f_id=h.f_record " + customerJoin + f.sql()
		var logs []struct {
			Record, Actor, Name, Kind, Note, ID string
			At                                  int64
		}
		u.one(&total, "SELECT COUNT(*)"+from, f.args...)
		u.rows(&logs, "SELECT h.*,p.f_name,p.f_kind"+from+" ORDER BY h.f_at DESC"+tail, f.args...)
		out["Rows"] = logs
	} else {
		var rows []record
		sort := map[string]string{"name": "p.f_name", "amount": "p.f_amount", "changed": "p.f_changed", "due": "p.f_due"}[q.Get("sort")]
		if sort == "" {
			sort = "p.f_at"
		}
		if q.Get("asc") != "1" {
			sort += " DESC"
		}
		u.one(&total, "SELECT COUNT(*) FROM records p "+customerJoin+f.sql(), f.args...)
		u.rows(&rows, selectRecords+f.sql()+" ORDER BY "+sort+",p.f_id"+tail, f.args...)
		out["Rows"] = rows
	}
	out["Total"] = total
	return out, u.err
}

type group struct {
	Kind, Owner, Status                                                      string
	N, Week, Month, Stars, Stale, Soon, WeekDue, Amount, Paid, Forecast, Won int64
}

func (u *unit) dashboard(a *Member, q url.Values, out object) {
	today, week, month := dates()
	from := " FROM records p WHERE NOT p.f_archived AND NOT p.f_pool AND " + u.saleScope(a)
	if owner := find(u.Members, q.Get("owner")); owner != nil {
		from += " AND p.f_owner=" + sqlID(owner.ID)
	}
	var g []group
	u.rows(&g, `SELECT f_kind,f_owner,f_status,COUNT(*) f_n,SUM(f_at>=?) f_week,SUM(f_at>=?) f_month,
 SUM(f_star) f_stars,SUM(f_star AND GREATEST(f_at,f_followed)<?) f_stale,
 SUM(f_due BETWEEN ? AND ?) f_soon,SUM(f_due BETWEEN ? AND ?) f_weekdue,
 SUM(f_amount) f_amount,SUM(f_paid) f_paid,SUM(IF(f_due BETWEEN ? AND ?,f_amount,0)) f_forecast,
 SUM(IF(f_at>=?,f_amount,0)) f_won`+from+" GROUP BY f_kind,f_owner,f_status", week.UnixMilli(), month.UnixMilli(), now()-15*day, today.Format(time.DateOnly), today.AddDate(0, 0, 3).Format(time.DateOnly), today.Format(time.DateOnly), week.AddDate(0, 0, 6).Format(time.DateOnly), month.Format(time.DateOnly), month.AddDate(0, 1, -1).Format(time.DateOnly), month.UnixMilli())
	out["Groups"] = g
	out["Today"] = today.Format(time.DateOnly)
	out["Week"] = week.UnixMilli()
	out["Month"] = month.UnixMilli()
	var follows int
	u.one(&follows, "SELECT COALESCE(SUM((SELECT COUNT(*) FROM activities h WHERE h.f_record=p.f_id AND h.f_action='跟进' AND h.f_at>=?)),0)"+from, week.UnixMilli())
	out["Follows"] = follows
	chatScope := u.scope(a, "c", true)
	if owner := find(u.Members, q.Get("owner")); owner != nil {
		chatScope += " AND c.f_owner=" + sqlID(owner.ID)
	}
	var ch []struct {
		Owner, Platform          string
		N, Pending, Month, Filed int
	}
	u.rows(&ch, `SELECT c.f_owner,x.f_platform,COUNT(*) f_n,SUM(c.f_pending AND c.f_closed=0) f_pending,SUM(c.f_at>=?) f_month,
 SUM(EXISTS(SELECT 1 FROM records p WHERE p.f_touch=c.f_contact AND NOT p.f_archived AND `+u.saleScope(a)+`)) f_filed
 FROM chats c JOIN contacts t ON c.f_contact=t.f_id JOIN channels x ON x.f_id=t.f_channel WHERE `+chatScope+" GROUP BY c.f_owner,x.f_platform", month.UnixMilli())
	out["Chats"] = ch
	var touches []struct {
		Owner, Platform string
		N               int
	}
	u.rows(&touches, "SELECT c.f_owner,x.f_platform,COUNT(*) f_n FROM contacts c JOIN channels x ON x.f_id=c.f_channel WHERE c.f_at>=? AND "+strings.ReplaceAll(chatScope, "c.f_helper", "c.f_owner")+" GROUP BY c.f_owner,x.f_platform", month.UnixMilli())
	out["Touches"] = touches
}
