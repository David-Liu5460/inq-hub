// 高级功能加购包：前后端共用的定价与权益口径，避免出现两套文案。
export const PREMIUM_PRICE = 148; // 元 / 年
export const PREMIUM_UNIT = '1 年';

export const PREMIUM_FEATURES = Object.freeze([
  '线索联系方式完整展示（未加购时打码）',
  'AI 客户端接入（MCP）：用 WorkBuddy、Claude 等 AI 助手查询、批量修改、新建、发布产品',
]);

// 高级功能「永久有效」哨兵：复用 premium_expires_at 字段，存一个远未来时间表示永久，
// 既满足 premiumActive 的「未过期」判定，又便于在界面上识别为「永久有效」。
export const PREMIUM_PERMANENT_AT = '2099-12-31 23:59:59';
export const PREMIUM_PERMANENT_INPUT = '2099-12-31T23:59:59'; // datetime-local 控件格式
export const isPremiumPermanent = (value) => Boolean(value) && String(value).replace('T', ' ').slice(0, 4) === '2099';
