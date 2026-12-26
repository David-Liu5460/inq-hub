/**
 * 平台对公收款账户。只保存在服务端，不打进前端脚本包：
 * 企业默认看不到，系统管理员在「系统管理 → 企业管理」里为该企业开启「对公账户」后，才通过接口下发给这家企业。
 * 需要展示的地方（付费凭证、服务购买协议）一律使用接口返回的 bankAccount，不要在前端代码里再放一份账户信息。
 */
export const PLATFORM_BANK_ACCOUNT = Object.freeze({
  accountName: '硬蚂数字科技（深圳）有限公司',
  accountNumber: '03006716309',
  bankName: '上海银行股份有限公司深圳光明支行',
});

/**
 * 该企业能否看到对公收款账户。
 * @param row companies 表的行（snake_case），也兼容驼峰字段
 * @returns {{accountName:string,accountNumber:string,bankName:string}|null} 未开启时为 null
 */
export function bankAccountFor(row) {
  return Number(row?.show_bank_account ?? row?.showBankAccount ?? 0) ? PLATFORM_BANK_ACCOUNT : null;
}

/**
 * 按查看者角色下发对公收款账户：付款与续费属创建人职责，管理员与普通成员均不下发账户数据。
 * 即便企业开启了「对公账户公开」，非创建人拿到的也只是 null，从接口源头杜绝泄露。
 */
export function bankAccountForViewer(row, canView) {
  return canView ? bankAccountFor(row) : null;
}
