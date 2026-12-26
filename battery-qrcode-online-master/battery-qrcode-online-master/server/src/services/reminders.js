import cron from 'node-cron';
import { config } from '../config.js';
import { query } from '../db.js';
import { sendMail } from './mailer.js';
import { PLAN_DEFINITIONS } from './subscriptions.js';
import { logSystem } from './auditLog.js';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

function dayDiff(dateString) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const target = new Date(`${String(dateString).slice(0, 10)}T00:00:00`);
  return Math.ceil((target - today) / 86400000);
}

function milestone(days) {
  if (days < 0) return { key: 'expired', label: '已过期' };
  if (days <= 1) return { key: '1d', label: '1 天内到期' };
  if (days <= 3) return { key: '3d', label: '3 天内到期' };
  if (days <= 7) return { key: '7d', label: '7 天内到期' };
  if (days <= 30) return { key: '30d', label: '30 天内到期' };
  return null;
}

/** 提醒清单的排序：越紧急越靠前（已过期 → 1 天 → 3 天 → 7 天 → 30 天），同档按有效期升序。 */
const REMIND_ORDER = ['expired', '1d', '3d', '7d', '30d'];
const sortReminderEntries = (entries) => [...entries].sort((a, b) => REMIND_ORDER.indexOf(a.key) - REMIND_ORDER.indexOf(b.key)
  || String(a.item.valid_until).localeCompare(String(b.item.valid_until))
  || a.item.id - b.item.id);

/** 单封邮件最多列出 60 份报告，其余只给数量，避免企业积压大量过期报告时邮件过长。 */
const MAX_LISTED = 60;

/**
 * 按企业汇总的报告有效期提醒邮件：同一企业同一天到达提醒节点的报告放在一封邮件里。
 * entries：[{ key, label, item: { original_name, valid_until, product_id, product_name, model } }]
 */
export function buildReportReminderMail(companyName, entries) {
  const sorted = sortReminderEntries(entries);
  const expired = sorted.filter((entry) => entry.key === 'expired').length;
  const expiring = sorted.length - expired;
  const summary = [
    expiring ? `${expiring} 份即将到期` : '',
    expired ? `${expired} 份已过期` : '',
  ].filter(Boolean).join('，');
  const row = ({ key, label, item }) => `<tr>
      <td style="border-bottom:1px solid #e6ebe8;white-space:nowrap">${key === 'expired' ? '<b style="color:#b42318">' : ''}${label}${key === 'expired' ? '</b>' : ''}</td>
      <td style="border-bottom:1px solid #e6ebe8">${escapeHtml(item.product_name)} / ${escapeHtml(item.model)}</td>
      <td style="border-bottom:1px solid #e6ebe8">${escapeHtml(item.original_name)}</td>
      <td style="border-bottom:1px solid #e6ebe8;white-space:nowrap">${escapeHtml(String(item.valid_until).slice(0, 10))}</td>
      <td style="border-bottom:1px solid #e6ebe8"><a href="${config.appUrl}/products?edit=${Number(item.product_id)}">更新</a></td>
    </tr>`;
  const rest = sorted.length - MAX_LISTED;
  return {
    subject: `[报告有效期提醒] ${companyName} · ${summary}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:760px;color:#17231e">
      <h2 style="font-size:18px;margin:0 0 12px">检测报告有效期提醒</h2>
      <p>企业 <b>${escapeHtml(companyName)}</b> 本日有 <b>${sorted.length}</b> 份检测报告需要关注（${escapeHtml(summary)}）。</p>
      <table cellpadding="8" style="border-collapse:collapse;font-size:13px">
        <thead><tr style="text-align:left;color:#4b5b53"><th style="border-bottom:2px solid #dce5de;padding:8px">状态</th><th style="border-bottom:2px solid #dce5de;padding:8px">产品</th><th style="border-bottom:2px solid #dce5de;padding:8px">报告</th><th style="border-bottom:2px solid #dce5de;padding:8px">有效期至</th><th style="border-bottom:2px solid #dce5de;padding:8px"></th></tr></thead>
        <tbody>${sorted.slice(0, MAX_LISTED).map(row).join('')}</tbody>
      </table>
      ${rest > 0 ? `<p>另有 ${rest} 份报告未在此列出，请登录系统查看。</p>` : ''}
      <p><a href="${config.appUrl}/products">登录系统查看全部报告</a></p>
      <p style="color:#7b857f">到期前 30 / 7 / 3 / 1 天各提醒一次；过期报告每天提醒，直至更新有效期。同一天内多份报告合并为一封邮件。</p>
    </div>`,
  };
}

/**
 * 扫描报告有效期，在 30/7/3/1 天及过期后每日提醒，修改日期会清除旧提醒记录。
 * 同一企业当天到达提醒节点的报告合并成一封邮件，发给企业全部成员。
 */
export async function runReminders() {
  const rows = await query(
    `SELECT a.id,a.original_name,a.report_type,a.valid_until,a.product_id,p.model,p.product_name,c.id AS company_id,c.name AS company_name
     FROM attachments a JOIN products p ON p.id=a.product_id AND p.deleted_at IS NULL JOIN companies c ON c.id=a.company_id
     WHERE a.deleted_at IS NULL AND a.valid_until IS NOT NULL AND a.valid_until<=DATE_ADD(CURDATE(),INTERVAL 30 DAY)`);
  // 逐份判断今天是否到达提醒节点：已提醒过的节点不重复，过期后每天进入清单
  const due = [];
  for (const item of rows) {
    const current = milestone(dayDiff(item.valid_until));
    if (!current) continue;
    const existing = await query(
      `SELECT id FROM reminder_logs WHERE attachment_id=? AND remind_key=?
       AND (?<>'expired' OR send_date=CURDATE()) LIMIT 1`, [item.id, current.key, current.key]);
    if (!existing.length) due.push({ key: current.key, label: current.label, item });
  }
  const byCompany = new Map();
  for (const entry of due) {
    if (!byCompany.has(entry.item.company_id)) byCompany.set(entry.item.company_id, { companyName: entry.item.company_name, entries: [] });
    byCompany.get(entry.item.company_id).entries.push(entry);
  }
  let companies = 0;
  let reports = 0;
  const failed = [];
  for (const [companyId, group] of byCompany) {
    const members = await query(
      'SELECT u.email FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.company_id=?', [companyId]);
    if (!members.length) continue;
    // 先记提醒日志再发信，发信失败删掉本次写入的日志，明天重试
    const logIds = [];
    try {
      for (const entry of group.entries) {
        const result = await query('INSERT INTO reminder_logs(attachment_id,remind_key,send_date) VALUES(?,?,CURDATE())', [entry.item.id, entry.key]);
        logIds.push(result.insertId);
      }
      const mail = buildReportReminderMail(group.companyName, group.entries);
      await sendMail({ to: members.map((member) => member.email), subject: mail.subject, html: mail.html });
      companies += 1;
      reports += group.entries.length;
    } catch (error) {
      if (logIds.length) await query('DELETE FROM reminder_logs WHERE id IN (?)', [logIds]).catch((cleanupError) => {
        console.error(`提醒失败记录清理失败 company=${companyId}`, cleanupError);
      });
      failed.push({ companyId, reports: group.entries.length, error: error?.message || String(error) });
      console.error(`报告提醒发送失败 company=${companyId}`, error);
    }
  }
  if (due.length) logSystem(failed.length ? 'WARN' : 'INFO', '报告有效期提醒已处理', { companies, reports, failedCompanies: failed.length, failed: failed.slice(0, 10) });
  return { companies, reports, failed };
}

/** 在套餐到期前 30/7/3/1 天向全部有效企业管理员发送续期邮件；可按企业单独执行。 */
export async function runSubscriptionReminders(companyId = null) {
  const rows = await query(
    `SELECT c.id AS company_id,c.name AS company_name,c.plan_code,c.plan_expires_at,
      u.id AS user_id,u.email,u.name AS admin_name,DATEDIFF(c.plan_expires_at,CURDATE()) AS days
     FROM companies c JOIN memberships m ON m.company_id=c.id AND m.role IN ('owner','admin')
     JOIN users u ON u.id=m.user_id AND u.status='active'
     WHERE c.status='active' AND c.plan_expires_at IS NOT NULL
       AND DATEDIFF(c.plan_expires_at,CURDATE()) IN (30,7,3,1)
       AND (? IS NULL OR c.id=?)`, [companyId, companyId]);
  let sent = 0;
  for (const item of rows) {
    let logId = null;
    try {
      const result = await query(
        'INSERT IGNORE INTO subscription_reminder_logs(company_id,user_id,remind_days,send_date) VALUES(?,?,?,CURDATE())',
        [item.company_id, item.user_id, item.days]);
      if (!result.affectedRows) continue;
      logId = result.insertId;
      const plan = PLAN_DEFINITIONS[item.plan_code] || { name: '企业服务' };
      await sendMail({
        to: item.email,
        subject: `[服务续期提醒] ${item.company_name} · ${item.days} 天后到期`,
        html: `<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;color:#17231e"><h2>企业服务到期提醒</h2><p>尊敬的 ${escapeHtml(item.admin_name)} 管理员：</p><p>企业 <b>${escapeHtml(item.company_name)}</b> 的 <b>${escapeHtml(plan.name)}</b> 将于 <b>${String(item.plan_expires_at).slice(0, 19)}</b> 到期（剩余 ${item.days} 天）。</p><div style="padding:16px;background:#fff7e8;border-radius:8px"><b>续期扫码付款时，请务必备注公司名称：${escapeHtml(item.company_name)}</b></div><p><a href="${config.appUrl}/#payment">查看套餐并扫码续期</a></p><p>付款后请通过平台“联系我们”提交公司名称和付款说明，管理员确认后更新服务到期时间。</p></div>`,
      });
      sent += 1;
    } catch (error) {
      if (logId) await query('DELETE FROM subscription_reminder_logs WHERE id=?', [logId]).catch((cleanupError) => {
        console.error(`续期提醒失败记录清理失败 id=${logId}`, cleanupError);
      });
      console.error(`续期提醒发送失败 company=${item.company_id} user=${item.user_id}`, error);
    }
  }
  return sent;
}

/** 每天北京时间 9 点执行报告有效期与企业服务续期提醒。 */
export function startReminderJob() {
  cron.schedule('0 9 * * *', () => {
    runReminders().catch((error) => console.error('报告提醒任务失败', error));
    runSubscriptionReminders().catch((error) => console.error('续期提醒任务失败', error));
  }, { timezone: 'Asia/Shanghai' });
}
