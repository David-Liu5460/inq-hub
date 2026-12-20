import { useState } from "react";
import { crm, useQuery, type Row } from "./crm";
import { useDesk, Empty, type Values } from "./ui";
import { Sparkles, BookOpen, Users, Workflow } from "lucide-react";
export function Tools({ name }: { name: string }) {
  const { detail, edit, jump, write } = crm(),
    { s, me, toast } = useDesk();
  const [q, set] = useState(""),
    [page, next] = useState(1);
  const faq = name === "AI应用中心",
    bill = name === "账单余额",
    log = name === "AI建档日志";
  const { data, error } = useQuery(
    log ? "sales/filing" : "sales/records",
    {
      kind: faq ? "knowledge" : "prospect",
      status: faq ? "已发布" : "",
      page,
      q,
    },
    200,
  );
  const chat = useQuery(
    name === "AI获客中心" ? "contacts" : "",
    { q, page },
    200,
  );
  if (bill)
    return (
      <div className="dashboard">
        <div className="tile">
          <h2>账单余额</h2>
          <p>当前使用本地业务规则和知识库检索，无外部 AI 账单。</p>
          <hr />
          本地数字成员　{s.Members.filter((x) => x.AI && x.Enabled).length} 人
        </div>
      </div>
    );
  if (log)
    return (
      <div className="ledger">
        <div className="toolbar">
          <h2>{name}</h2>
        </div>
        <div className="sheet">
          <table>
            <thead>
              <tr>
                <th>来源</th>
                <th>名称</th>
                <th>进度</th>
              </tr>
            </thead>
            <tbody>
              {data?.Rows?.map((r: Row) => (
                <tr key={r.ID}>
                  <td>{r.Source || "手动"}</td>
                  <td>
                    <button className="blue" onClick={() => detail(r.ID)}>
                      {r.Name}
                    </button>
                  </td>
                  <td>{r.Status}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data?.Total && <Empty text={error || "暂无已建档记录"} />}
        </div>
      </div>
    );
  const contacts = name === "AI获客中心",
    list = contacts ? chat.data?.State.Contacts : data?.Rows,
    total = contacts ? chat.data?.Total : data?.Total;
  return (
    <div className="dashboard">
      <div className="flex">
        <h1>{name}</h1>
        <span className="grow" />
        {!faq && (
          <button
            className="primary"
            onClick={() => edit({ Kind: "prospect" })}
          >
            新建潜客
          </button>
        )}
      </div>
      <div className="toolcards">
        <button onClick={() => jump("知识库")}>
          <BookOpen />
          知识库
        </button>
        <button onClick={() => jump("潜客列表")}>
          <Users />
          潜客列表
        </button>
        {me.Role !== "客服" && (
          <button onClick={() => jump("业务规则配置")}>
            <Workflow />
            业务规则配置
          </button>
        )}
        {me.Role === "管理员" && (
          <button onClick={() => jump("数字成员")}>
            <Sparkles />
            数字成员
          </button>
        )}
      </div>
      <div className="tile">
        <div className="flex">
          <h2>
            {faq ? "知识库检索" : contacts ? "从触点获取潜客" : "潜客开发"}
          </h2>
          <span className="grow" />
          <input
            type="search"
            placeholder={faq ? "输入关键词" : "搜索名称、邮箱"}
            value={q}
            onChange={(e) => {
              set(e.target.value);
              next(1);
            }}
          />
        </div>
        <p>
          {faq
            ? "检索已发布的知识条目，复制内容前请核对。"
            : contacts
              ? "从已接入的渠道选取联系人建档。"
              : "按邮箱、电话、国家地区三项的完整度在当前页排序。开发信为本地模板，仅创建草稿。"}
        </p>
        {(list || [])
          .slice()
          .sort((a: Values, b: Values) => score(b) - score(a))
          .map((r: Values) => (
            <div className="suggestion" key={r.ID}>
              {contacts ? (
                <b>{r.Name}</b>
              ) : (
                <button className="blue" onClick={() => detail(r.ID)}>
                  {r.Name}
                </button>
              )}
              <p>
                {faq
                  ? r.Note
                  : [r.Email, r.Phone, r.Country].filter(Boolean).join(" · ") ||
                    "无联系方式"}
              </p>
              <span className="grow" />
              {faq ? (
                <button
                  className="btn"
                  onClick={() =>
                    navigator.clipboard
                      .writeText(r.Note)
                      .then(() => toast("已复制"))
                      .catch(() => toast("请手动复制"))
                  }
                >
                  复制答案
                </button>
              ) : contacts ? (
                <button
                  className="btn"
                  onClick={() =>
                    edit({
                      Kind: "prospect",
                      Touch: r.ID,
                      Name: r.Name,
                      Email: r.Email,
                      Phone: r.Phone,
                      Country: r.Country,
                      Source: "沟通触点",
                    })
                  }
                >
                  创建潜客
                </button>
              ) : (
                <>
                  <small>完整度 {score(r)}/3</small>
                  {r.Email && (
                    <button
                      className="btn"
                      onClick={() =>
                        edit({
                          Kind: "mail",
                          Email: r.Email,
                          Name: "合作咨询 · " + r.Name,
                          Note:
                            (r.Fields?.姓名 || r.Name) +
                            "，您好！\n\n我是" +
                            s.Settings.Project +
                            "的" +
                            me.Name +
                            "。希望了解贵司的采购需求，方便安排一次简短沟通吗？",
                        })
                      }
                    >
                      起草开发信
                    </button>
                  )}
                  {r.Status !== "已建档" && (
                    <button
                      className="primary"
                      onClick={() =>
                        write("convert", r)
                          .then(detail)
                          .catch((e) => toast(e.message))
                      }
                    >
                      转为线索
                    </button>
                  )}
                </>
              )}
            </div>
          ))}
        {!total && <Empty text={error || chat.error || "暂无记录"} />}
        <footer className="pages">
          <button disabled={page === 1} onClick={() => next(page - 1)}>
            上一页
          </button>
          {page}
          <button
            disabled={!total || page * (contacts ? 30 : 20) >= total}
            onClick={() => next(page + 1)}
          >
            下一页
          </button>
        </footer>
      </div>
    </div>
  );
}
function score(x: Values) {
  return [x.Email, x.Phone, x.Country].filter(Boolean).length;
}
