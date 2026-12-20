//go:build !live

package main

import (
	"fmt"
	"golang.org/x/crypto/bcrypt"
	"strings"
)

func seed(t int64, pass string) *State {
	hash, err := bcrypt.GenerateFromPassword([]byte(pass), bcrypt.DefaultCost)
	if err != nil {
		panic(err)
	}
	s := &State{Version: 1, Settings: Settings{Project: "澄信出海", Mode: "最少会话", Auto: true, Prefer: true, Notify: true, Fields: "公司,客户等级", ReplySources: "成员,AI,工作流"}, Passwords: map[string]string{}, Runs: []*Run{}, Events: []*Event{}, Deliveries: []*Delivery{}, Campaigns: []*Campaign{}}
	for i, name := range []string{"林晓", "周然", "许宁", "陆言", "小澄 AI"} {
		a := &Member{Base: base(t - 30*day), Name: name, Email: []string{"admin", "ops", "agent", "lu", "bot"}[i] + "@demo.local", Role: []string{"管理员", "运营", "客服", "客服", "客服"}[i], Online: i < 3, Enabled: true, Group: []string{"管理组", "运营组", "售前组", "售后组", "智能接待"}[i], Shift: "09:00–18:00", Capacity: 20, Weight: 1, AI: i == 4, Reply: "{{姓名}}，您好！已收到消息，请问还有其他需要补充的吗？"}
		if a.Online {
			a.Since = t - 3600000
		}
		if !a.AI {
			s.Passwords[a.ID] = string(hash)
		}
		s.Members = append(s.Members, a)
	}
	for i, v := range []string{"WhatsApp API", "Messenger", "Instagram", "聊天插件", "Telegram Bot", "Email"} {
		s.Channels = append(s.Channels, &Channel{base(t - 30*day), v, []string{"北美旗舰店", "品牌主页", "Studio 官方", "官网咨询", "东南亚站", "客户服务"}[i], true})
	}
	names := []string{"Sofia Miller", "Daniel Lee", "Emma Wilson", "James Chen", "Olivia Davis", "Lucas Martin", "Isabella Cruz", "Noah Smith", "Mia Taylor", "Alex Kim", "Grace Lin", "Ethan Brown", "Ava Walker", "Liam Jones", "Chloe Wu", "Sofia M."}
	texts := []string{"太好了！那寄到洛杉矶大概需要几天？", "可以发我一份最新的产品目录吗？", "请问支持批量采购吗？", "已经收到，谢谢你！", "我想修改一下收货地址", "请问有没有其他颜色？", "好的，我再考虑一下。", "能帮我查询一下订单进度吗？", "请问如何申请退货？", "周五之前可以发货吗？", "感谢你的帮助！", "这款还有现货吗？", "有英文说明书吗？", "可以开一张发票吗？", "下个月准备再订一批。", "你好，我在官网看到这款商品。"}
	for i, name := range names {
		at := t - int64(i%8)*day - int64(i+1)*3600000
		owner := s.Members[[]int{0, 0, 2, 0, 1, 2, 0, 0}[i%8]].ID
		if i == 1 || i == 5 {
			owner = ""
		}
		p := &Contact{Base: base(at), Name: name, One: fmt.Sprintf("ONE-%06d", 10301+i%15), External: fmt.Sprintf("ID-%06d", 5000+i), Channel: s.Channels[i%6].ID, Email: strings.ToLower(strings.Split(name, " ")[0]) + "@example.test", Country: []string{"美国", "新加坡", "英国", "加拿大", "澳大利亚", "法国"}[i%6], City: []string{"洛杉矶", "新加坡", "伦敦", "温哥华", "悉尼", "巴黎"}[i%6], Language: "英语", Owner: owner, Status: "正常", Tags: []string{"高意向,VIP", "新客户", "批发客户", "VIP", "售后跟进"}[i%5], Extra: map[string]string{"公司": "North Studio"}}
		s.Contacts = append(s.Contacts, p)
		last := t - int64(1+i*i*3)*60000
		if i >= 10 {
			last = at + 1800000
		}
		c, _ := s.open(p, owner, last-1800000)
		if i == 0 {
			s.message(c, "客户", "", "你好，我想了解一下你们的旅行系列。现在下单有优惠吗？", last-1680000)
			s.message(c, "成员", owner, "您好 Sofia！本周旅行系列有九折优惠，满 100 美元还可以免运费。", last-1440000)
			s.message(c, "客户", "", "听起来不错，我比较喜欢沙色的那款。", last-900000)
			s.message(c, "成员", owner, "沙色目前有现货，今天下单，明天就可以发出。", last-480000)
		}
		s.message(c, "客户", "", texts[i], last)
		if i%3 == 0 || i == 4 {
			c.Unread = 0
		}
		if i == 3 || i == 6 || i >= 10 {
			s.message(c, "成员", owner, "不客气，有需要随时联系我。", last+45000)
			c.Unread = 0
		}
		if i >= 10 {
			s.closeChat(c, last+120000)
		}
	}
	s.Contacts[12].Status = "退订"
	add := func(kind, name string, f map[string]string) {
		s.Items = append(s.Items, &Item{base(t - day), kind, name, s.Members[0].ID, true, f})
	}
	for _, name := range []string{"高意向", "新客户", "VIP", "批发客户", "售后跟进"} {
		add("tag", name, map[string]string{"Category": "客户分层"})
	}
	add("chatTag", "物流咨询", map[string]string{"Category": "售前"})
	add("reply", "物流时效", map[string]string{"Category": "物流", "Text": "您好，寄往美国通常需要 5–7 个工作日，发出后会提供物流追踪号。", "Scope": "公共"})
	add("reply", "欢迎语", map[string]string{"Category": "通用", "Text": "您好，{{姓名}}！请问有什么可以帮您？", "Scope": "公共"})
	add("material", "旅行系列介绍", map[string]string{"Category": "产品", "Text": "旅行系列 · 沙色、黑色、灰色可选，支持 14 天退换。", "Format": "文本"})
	add("template", "会员回访", map[string]string{"Text": "您好，{{姓名}}，近期使用体验如何？欢迎告诉我们您的建议。"})
	add("product", "旅行背包 · 沙色", map[string]string{"Store": "北美旗舰店", "Price": "129.00", "Stock": "86", "Original": "149.00"})
	add("order", "SO-202601", map[string]string{"Contact": s.Contacts[0].ID, "Store": "北美旗舰店", "Status": "待付款", "Amount": "129.00", "Paid": "0", "Product": "旅行背包 · 沙色"})
	add("review", "售后评价", map[string]string{"Chat": s.Chats[10].ID, "Rating": "5", "Text": "回复很及时。"})
	add("group", "海外买家交流", map[string]string{"Channel": s.Channels[4].ID, "Count": "38", "Type": "客户群", "Admin": "许宁"})
	add("ad", "冬季上新", map[string]string{"Type": "Facebook 广告", "Spend": "356", "Leads": "56", "ClicksAd": "1302"})
	s.Flows = []*Flow{{"", "", "", base(t - 2*day), "批发意向识别", "售前", "", "收到消息", "批发", "打标签", "批发客户", true}, {"", "", "", base(t - day), "新客欢迎", "接待", "", "创建会话", "", "回复", "您好，{{姓名}}，欢迎咨询。", false}}
	s.Campaigns = append(s.Campaigns, &Campaign{base(t - day), "会员体验回访", s.Channels[0].ID, "VIP", "您好，{{姓名}}，欢迎反馈使用体验。", "草稿", 0, 0})
	s.log(t-3600000, s.Members[0].ID, "在线", "上线")
	return s
}
