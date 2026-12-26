import nodemailer from 'nodemailer';
import { config } from '../config.js';

const transporter = config.smtp.host ? nodemailer.createTransport({
  host: config.smtp.host,
  port: config.smtp.port,
  secure: config.smtp.secure,
  auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.password } : undefined,
}) : null;

/** 发送邮件；本地未配置 SMTP 时记录内容，生产环境缺少配置则抛错。 */
export async function sendMail({ to, subject, html, replyTo }) {
  const prefix = `[${config.appName}]`;
  const brandedSubject = subject.startsWith(prefix) ? subject : `${prefix} ${subject}`;
  if (!transporter) {
    if (config.env === 'production') throw new Error('SMTP 未配置，无法发送邮件');
    console.log(`[开发邮件] to=${to} subject=${brandedSubject}\n${html.replace(/<[^>]+>/g, ' ')}`);
    return { development: true };
  }
  return transporter.sendMail({ from: config.smtp.from, to, replyTo, subject: brandedSubject, html });
}

export function codeMail(code, purpose) {
  const action = purpose === 'register' ? '注册账号' : '重置密码';
  return {
    subject: `验证码：${code}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:32px;color:#17231e"><p>您正在${action}，验证码为：</p><div style="font-size:32px;letter-spacing:8px;font-weight:700;margin:24px 0">${code}</div><p style="color:#66736c">验证码 10 分钟内有效，请勿转发给他人。</p></div>`,
  };
}
