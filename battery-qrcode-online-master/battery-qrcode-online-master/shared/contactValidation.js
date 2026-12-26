// 联系信息校验：面向公开表单与线索收集，故意保持极简，避免把正常的海外邮箱 / 国际号码挡在门外。
// 邮箱只要求包含一个 @ 且两侧有非空白内容（不再校验域名后缀、末尾标点等）。
export const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+$/;
// 电话允许数字、横线，以及国际号码常见的 +、空格、圆括号；选填时用 * 允许空值。
export const PHONE_PATTERN = /^[0-9+\-()\s]*$/;

export const isEmail = (value) => EMAIL_PATTERN.test(String(value ?? '').trim());
export const isPhone = (value) => PHONE_PATTERN.test(String(value ?? '').trim());
