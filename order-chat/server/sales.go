package main

import (
	"fmt"
	"net/http"

	"strings"
	"time"
)

type record struct {
	ID, Kind, Name, Owner, Status, Parent, Customer, Touch, Email, Phone, Country, Source, Due, Note string
	Amount, Paid, At, Changed, Followed                                                              int64
	Star, Pool, Archived                                                                             bool
	Rev                                                                                              uint64
	Fields                                                                                           Props
	Company, Related                                                                                 string
	Lines                                                                                            []line
}
type line struct {
	SKU, Name  string
	Qty, Price int64
}
type activity struct {
	ID, Record, Actor, Action, Note string
	At, Amount                      int64
}
type mutation struct {
	Op     string
	Row    record
	Text   string
	Amount int64
	Rows   []record
}

var states = map[string][]string{
	"lead":     {"待处理", "跟进中", "无效", "已转化"},
	"customer": {"未跟进", "跟进中", "成交客户", "暂停合作"},
	"person":   {"在职", "离职"},
	"deal":     {"初步接洽", "需求确认", "方案报价", "商务谈判", "赢单", "输单"},
	"spu":      {"上架", "下架"}, "sku": {"上架", "下架"}, "price": {"启用", "停用"}, "category": {"启用", "停用"}, "spec": {"启用", "停用"}, "unit": {"启用", "停用"},
	"quote": {"草稿", "已报价", "已接受", "已拒绝", "已转订单"},
	"order": {"待确认", "待发货", "已发货", "已完成", "已取消"},
	"task":  {"待完成", "已完成"}, "approval": {"待审批", "已通过", "已驳回"},
	"document": {"可用", "停用"}, "material": {"可用", "停用"}, "knowledge": {"已发布", "草稿"},
	"target": {"执行中", "已结束"}, "prospect": {"待开发", "已联系", "已建档"},
	"ad": {"待上传", "已登记"}, "audience": {"待上传", "已登记"},
	"mail": {"草稿箱", "收件箱", "待回复", "已发送", "已归档", "发件箱", "发送失败", "结果待核对"},
	"site": {"上线", "下线"}, "campaign": {"计划中", "进行中", "已结束"},
}

func shared(k string) bool {
	return in(k, "spu", "sku", "spec", "category", "unit", "price", "document", "material", "knowledge", "site")
}
func (u *unit) access(a *Member, r *record, write bool) bool {
	if r == nil || r.Archived {
		return false
	}
	if r.Kind == "mail" {
		return a.ID == r.Owner
	}
	if shared(r.Kind) {
		return !write || a.Role != "客服"
	}
	if r.Pool {
		return !write || a.Role == "管理员"
	}
	return u.visibleOwner(a, r.Owner) && (!write || a.Role != "客服" || a.ID == r.Owner)
}
func sqlID(v string) string { return fmt.Sprintf("X'%x'", v) }
func (u *unit) saleScope(a *Member) string {
	return "( (p.f_kind='mail' AND p.f_owner=" + sqlID(a.ID) + ") OR (p.f_kind<>'mail' AND (p.f_pool OR p.f_kind IN ('spu','sku','spec','category','unit','price','document','material','knowledge','site') OR (" + u.scope(a, "p", false) + "))))"
}

func (u *unit) record(key string) *record {
	var v record
	if key == "" || !u.one(&v, "SELECT * FROM records WHERE f_id=?", key) {
		return nil
	}
	if in(v.Kind, "quote", "order", "price") {
		u.rows(&v.Lines, "SELECT * FROM sale_lines WHERE f_record=? ORDER BY seq", key)
	}
	return &v
}
func (u *unit) history(a *Member, v *record, op, note string, cents int64) {
	u.exec("INSERT INTO activities VALUES(?,?,?,?,?,?,?)", id(), v.ID, now(), a.ID, op, note, cents)
}
func (u *unit) saveRecord(a *Member, v *record, op string, fresh bool) error {
	v.Changed = now()
	v.Rev = u.rev
	if fresh {
		v.At = v.Changed
		v.ID = id()
	}
	bind := "f_kind=?,f_name=?,f_owner=?,f_status=?,f_parent=?,f_customer=?,f_touch=?,f_email=?,f_phone=?,f_country=?,f_source=?,f_amount=?,f_paid=?,f_due=?,f_star=?,f_pool=?,f_fields=?,f_note=?,f_at=?,f_changed=?,f_followed=?,f_rev=?,f_archived=?"
	args := []any{v.Kind, v.Name, v.Owner, v.Status, v.Parent, v.Customer, v.Touch, v.Email, v.Phone, v.Country, v.Source, v.Amount, v.Paid, v.Due, v.Star, v.Pool, v.Fields, v.Note, v.At, v.Changed, v.Followed, v.Rev, v.Archived, v.ID}
	if fresh {
		u.exec("INSERT INTO records SET "+bind+",f_id=?", args...)
	} else {
		u.exec("UPDATE records SET "+bind+" WHERE f_id=?", args...)
	}
	if in(v.Kind, "quote", "order", "price") && (fresh || op == "编辑") {
		u.exec("DELETE FROM sale_lines WHERE f_record=?", v.ID)
		for _, l := range v.Lines {
			u.exec("INSERT INTO sale_lines(f_record,f_sku,f_name,f_qty,f_price) VALUES(?,?,?,?,?)", v.ID, l.SKU, l.Name, l.Qty, l.Price)
		}
	}
	u.history(a, v, op, v.Name+" · "+v.Status, 0)
	return u.err
}
func (u *unit) validate(a *Member, v *record, old *record) error {
	v.Name = strings.TrimSpace(v.Name)
	if len(states[v.Kind]) == 0 || v.Name == "" || v.Amount < 0 || v.Amount > 9000000000000 || len(v.Note) > 65535 || len(encoded(v.Fields)) > 32000 {
		return bad
	}
	if v.Status == "" {
		v.Status = states[v.Kind][0]
	}
	if !in(v.Status, states[v.Kind]...) {
		return bad
	}
	if v.Owner == "" {
		v.Owner = a.ID
	}
	if m := find(u.Members, v.Owner); m == nil || m.AI || !m.Enabled || !u.access(a, v, true) {
		return denied
	}
	if v.Due != "" {
		if _, e := time.Parse("2006-01-02", v.Due); e != nil {
			return bad
		}
	}
	if v.Email != "" {
		if !validAddress(v.Email) {
			return validationError("邮箱格式错误")
		}
	}
	if v.Kind == "task" && v.Due == "" {
		return validationError("请填写任务日期")
	}
	if v.Kind == "approval" && (v.Status != "待审批" || old != nil && old.Status != "待审批") {
		return denied
	}
	if v.Kind == "mail" && (v.Status != "草稿箱" || old != nil && old.Status != "草稿箱") {
		return denied
	}
	if v.Kind == "lead" && v.Status == "已转化" || v.Kind == "quote" && v.Status == "已转订单" || v.Kind == "prospect" && v.Status == "已建档" {
		return validationError("请使用详情页的转化操作")
	}
	if in(v.Kind, "person", "quote", "deal", "order") && v.Customer == "" {
		return validationError("请选择关联客户")
	}
	if v.Customer != "" && !in(v.Kind, "task", "deal", "quote", "order", "person") {
		return bad
	}
	if v.Customer != "" {
		c := u.record(v.Customer)
		if !u.access(a, c, false) || c.Kind != "customer" || c.Pool || c.ID == v.ID {
			return bad
		}
	}
	if old != nil && old.Touch != v.Touch {
		return bad
	}
	if v.Touch != "" && (shared(v.Kind) || v.Kind == "mail") {
		return bad
	}
	if v.Touch != "" && old == nil {
		u.contactScope(v.Touch, a)
		if !u.canContact(a, find(u.Contacts, v.Touch)) {
			return denied
		}
	}
	if v.Parent != "" {
		p := u.record(v.Parent)
		if !u.access(a, p, false) || p.ID == v.ID || p.Kind == "mail" || p.Pool {
			return bad
		}
		want := map[string]string{"sku": "spu", "quote": "deal", "order": "quote", "spu": "category", "customer": "lead", "lead": "prospect", "person": "lead"}[v.Kind]
		if want == "" || p.Kind != want || p.Customer != "" && v.Customer != "" && v.Customer != p.Customer {
			return bad
		}
		if v.Kind == "order" && (old == nil || old.Parent != v.Parent) {
			return validationError("请从已接受的报价转订单")
		}
	}
	if old != nil && (old.Parent != v.Parent || old.Customer != v.Customer) && (old.Parent != "" || old.Customer != "") {
		return validationError("已绑定的业务关系不能修改")
	}
	if in(v.Kind, "quote", "order", "price") {
		if len(v.Lines) < 1 || len(v.Lines) > 200 {
			return validationError("请添加产品明细")
		}
		v.Amount = 0
		for i, l := range v.Lines {
			sku := u.record(l.SKU)
			if sku == nil || sku.Archived || sku.Kind != "sku" || l.Qty < 1 || l.Qty > 1000000 || l.Price < 0 || l.Price > 9000000000000 {
				return bad
			}
			if sku.Status != "上架" && (old == nil || i >= len(old.Lines) || old.Lines[i].SKU != l.SKU) {
				return validationError("产品已下架")
			}
			v.Lines[i].Name = sku.Name
			if old != nil && i < len(old.Lines) && old.Lines[i].SKU == l.SKU {
				v.Lines[i].Name = old.Lines[i].Name
			}
			v.Amount += l.Qty * l.Price
			if v.Amount > 9000000000000 {
				return bad
			}
		}
		if v.Amount < v.Paid || v.Paid > 0 && v.Status == "已取消" {
			return validationError("请核对订单回款")
		}
	} else {
		v.Lines = nil
	}
	return nil
}
func (u *unit) mutate(a *Member, m mutation) (string, error) {
	v := m.Row
	var old *record
	if v.ID != "" {
		old = u.record(v.ID)
		if !u.access(a, old, m.Op != "claim") {
			return "", denied
		}
		if old.Rev != v.Rev {
			return "", conflict
		}
	}
	if m.Op == "save" {
		v.Paid = 0
		v.Pool = false
		v.Archived = false
		v.Followed = 0
		op := "新建"
		if old != nil {
			if v.Kind != old.Kind || old.Pool {
				return "", denied
			}
			op = "编辑"
			v.At = old.At
			v.Paid = old.Paid
			v.Followed = old.Followed
			if in(old.Status, "已转化", "已转订单", "已建档") {
				return "", denied
			}
		}
		if e := u.validate(a, &v, old); e != nil {
			return "", e
		}
		e := u.saveRecord(a, &v, op, old == nil)
		return v.ID, e
	}
	if old == nil {
		return "", bad
	}
	v = *old
	label := ""
	switch m.Op {
	case "star":
		v.Star = !v.Star
		label = "切换重点"
	case "pool", "claim":
		if !in(v.Kind, "lead", "customer") || v.Status == "已转化" || v.Pool != (m.Op == "claim") {
			return "", bad
		}
		v.Pool = !v.Pool
		label = "退入公海"
		if !v.Pool {
			v.Owner = a.ID
			v.Due = ""
			label = "领取"
		}
	case "finish":
		if v.Kind != "task" {
			return "", bad
		}
		v.Status = "已完成"
		label = "完成任务"
	case "approve", "reject":
		if a.Role != "管理员" || v.Kind != "approval" || v.Status != "待审批" {
			return "", denied
		}
		v.Status = "已通过"
		if m.Op == "reject" {
			v.Status = "已驳回"
		}
		label = v.Status
	case "pay":
		if v.Kind != "order" || v.Status == "已取消" || len(m.Text) > 65535 || m.Amount <= 0 || m.Amount > v.Amount-v.Paid {
			return "", validationError("回款必须大于零且不能超过未收金额")
		}
		v.Paid += m.Amount
		label = "更新已收金额"
		u.history(a, &v, "回款", m.Text, m.Amount)
	case "follow":
		if blank(m.Text) || len(m.Text) > 65535 {
			return "", bad
		}
		v.Followed = now()
		if in(v.Status, "待处理", "未跟进") {
			v.Status = "跟进中"
		}
		u.history(a, &v, "跟进", m.Text, 0)
		label = "更新跟进时间"
	case "readMail":
		if v.Kind != "mail" || v.Status != "收件箱" {
			return "", bad
		}
		v.Status = "待回复"
		label = "已读"
	case "sendMail":
		if v.Kind != "mail" || !in(v.Status, "草稿箱", "发送失败") || !validAddress(v.Email) || blank(v.Note) || strings.ContainsAny(v.Name, "\r\n") || !smtpReady() {
			return "", validationError("请核对邮件内容和 SMTP 配置")
		}
		u.exec("INSERT INTO jobs(kind,ref,dedup,available)VALUES('mail',?,?,?)", v.ID, "mail:"+id(), now())
		v.Status = "发件箱"
		label = "排队发送"
	case "archive":
		var n int
		u.one(&n, "SELECT COUNT(*) FROM records WHERE (f_parent=? OR f_customer=?) AND NOT f_archived", v.ID, v.ID)
		if v.Kind == "sku" && n == 0 {
			u.one(&n, "SELECT COUNT(*) FROM sale_lines l JOIN records r ON l.f_record=r.f_id WHERE f_sku=? AND NOT r.f_archived", v.ID)
		}
		if n > 0 || v.Paid > 0 || v.Kind == "mail" && v.Status == "发件箱" {
			return "", validationError("有关联记录、回款或待发邮件，无法归档")
		}
		if v.Kind == "mail" {
			v.Status = "已归档"
		} else {
			v.Archived = true
		}
		label = "归档"
	case "convert":
		if v.Pool {
			return "", denied
		}
		next := record{Owner: v.Owner, Name: v.Name, Parent: v.ID, Email: v.Email, Phone: v.Phone, Country: v.Country, Source: v.Source, Note: v.Note, Touch: v.Touch, Fields: v.Fields}
		switch v.Kind {
		case "prospect":
			if v.Status == "已建档" {
				return "", conflict
			}
			v.Status = "已建档"
			next.Kind = "lead"
			next.Status = "待处理"
		case "lead":
			if in(v.Status, "已转化", "无效") {
				return "", conflict
			}
			v.Status = "已转化"
			next.Kind = "customer"
			next.Status = "未跟进"
		case "quote":
			if v.Status != "已接受" {
				return "", validationError("仅已接受的报价可转订单")
			}
			v.Status = "已转订单"
			next.Kind = "order"
			next.Status = "待确认"
			next.Amount = v.Amount
			next.Customer = v.Customer
			next.Lines = v.Lines
		default:
			return "", bad
		}
		if e := u.saveRecord(a, &next, "转入", true); e != nil {
			return "", e
		}
		if v.Kind == "lead" && v.Fields["姓名"] != "" {
			p := next
			p.Kind = "person"
			p.Name = v.Fields["姓名"]
			p.Customer = next.ID
			p.Status = "在职"
			if e := u.saveRecord(a, &p, "转入", true); e != nil {
				return "", e
			}
		}
		if e := u.saveRecord(a, &v, v.Status, false); e != nil {
			return "", e
		}
		return next.ID, nil
	default:
		return "", bad
	}
	e := u.saveRecord(a, &v, label, false)
	return v.ID, e
}
func (h *live) sales(w http.ResponseWriter, r *http.Request, ss staffSession, path string) {
	write := r.Method == "POST"
	u, e := begin(r.Context(), h.db, write)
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
	if !write {
		out, err := u.salesRead(a, path, r.URL.Query())
		if u.err != nil {
			err = u.err
		}
		if err != nil {
			apiError(w, err)
			return
		}
		jsonOut(w, 200, out)
		return
	}
	var m mutation
	if path != "records" || body(r, &m) != nil {
		apiError(w, bad)
		return
	}
	key := r.Header.Get("Idempotency-Key")
	fingerprint := "sales:" + encoded(m)
	prev, e := u.duplicate(a.ID, key, fingerprint)
	if e != nil {
		apiError(w, e)
		return
	}
	if prev != nil {
		jsonOut(w, 200, prev)
		return
	}
	var k string
	if m.Op == "import" {
		if len(m.Rows) == 0 || len(m.Rows) > 200 {
			apiError(w, bad)
			return
		}
		for i, v := range m.Rows {
			if v.ID != "" {
				e = bad
				break
			}
			if k, e = u.mutate(a, mutation{Op: "save", Row: v}); e != nil {
				e = validationError(fmt.Sprintf("第 %d 条导入失败，请核对字段", i+1))
				break
			}
		}
	} else {
		k, e = u.mutate(a, m)
	}
	if u.err != nil {
		e = u.err
	}
	if e != nil {
		apiError(w, e)
		return
	}
	result := object{"ID": k, "Version": u.rev}
	u.remember(a.ID, key, fingerprint, result)
	u.exec("UPDATE site SET rev=? WHERE id=1", u.rev)
	u.exec("INSERT INTO events(f_id,f_at,f_rev,f_actor,f_kind,f_text) VALUES(?,?,?,?,'操作',?)", id(), now(), u.rev, a.ID, "CRM "+m.Op+" "+k)
	if e = u.err; e == nil {
		e = u.Commit()
	}
	if e != nil {
		apiError(w, e)
		return
	}
	h.publish()
	jsonOut(w, 200, result)
}
