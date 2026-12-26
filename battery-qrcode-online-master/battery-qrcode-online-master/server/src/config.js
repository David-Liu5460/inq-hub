import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(dirname, '../.env') });

const bool = (value, fallback = false) => value == null ? fallback : String(value) === 'true';

export const config = {
  env: process.env.NODE_ENV || 'development',
  appName: process.env.APP_NAME || '硬蚂电池追溯查询服务',
  // 主超级管理员（系统初始化时创建、通常是平台创建人）：不能被封禁 / 取消超级管理员，且是唯一能免登其它超级管理员的账号
  superAdminEmail: String(process.env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase(),
  port: Number(process.env.PORT || 7201),
  appUrl: (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, ''),
  // 短链接二维码使用的域名（仅 origin），可以比 APP_URL 更短；未配置时短链接沿用 APP_URL
  shortLinkOrigin: (process.env.SHORT_LINK_ORIGIN || '').replace(/\/+$/, ''),
  contactEmail: process.env.CONTACT_EMAIL || '441929786@qq.com',
  cdnOrigin: (process.env.CDN_ORIGIN || '').replace(/\/+$/, ''),
  // 按 IP 的接口限流额度（次 / 分钟）；0 表示关闭，仅接口测试使用
  rateLimitMax: Math.max(0, Number(process.env.RATE_LIMIT_MAX ?? 300)),
  // 免费试用到期后，公开档案、二维码、附件仍可访问的宽限天数。0（默认）表示试用到期即暂停访问。
  // 只作用于没有开通过会员的企业；开通过会员的企业到期后公开页不暂停。
  publicTraceGraceDays: Math.max(0, Math.floor(Number(process.env.PUBLIC_TRACE_GRACE_DAYS) || 0)),
  jwtSecret: process.env.JWT_SECRET || 'development-only-secret-change-me',
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'battery_qrcode',
  },
  smtp: {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 465),
    secure: bool(process.env.SMTP_SECURE, true),
    user: process.env.SMTP_USER,
    password: process.env.SMTP_PASSWORD,
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
  },
  // 自动翻译引擎链：默认「Qwen-MT（阿里云百炼，按 token 计费）优先 → 阿里云机器翻译兜底」，
  // 没配 Key 的引擎自动跳过。翻译缓存（translation_cache）命中时不调用任何引擎。
  translate: {
    // 引擎顺序，逗号分隔；可用值：qwen（Qwen-MT）、aliyun（阿里云机器翻译）
    providers: (process.env.TRANSLATE_PROVIDERS || 'qwen,aliyun').split(',').map((item) => item.trim()).filter(Boolean),
    // 跨产品翻译缓存：同一段中文翻成同一语言只付费一次；表不存在时自动关闭
    cache: bool(process.env.TRANSLATE_CACHE, true),
    // 阿里云百炼 Qwen-MT：OpenAI 兼容接口，费用约为机器翻译的 1%～2%
    qwen: {
      apiKey: process.env.DASHSCOPE_API_KEY || '',
      baseUrl: (process.env.DASHSCOPE_BASE_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1').replace(/\/+$/, ''),
      model: process.env.QWEN_MT_MODEL || 'qwen-mt-flash',
      // 调用方式：mt = Qwen-MT 专有的 translation_options；prompt = 通用大模型（套餐支持的模型，如 deepseek-v4.1-flash）用系统提示词指定语种。
      // 不设置时按模型名自动判断：qwen-mt 开头走 mt，其余走 prompt
      mode: process.env.QWEN_MT_MODE || (/^qwen-mt/i.test(process.env.QWEN_MT_MODEL || 'qwen-mt-flash') ? 'mt' : 'prompt'),
      // 单次请求文本上限：输出 token 随文本增长，太长会超过 8192 输出上限且容易超时
      maxTextLength: Number(process.env.QWEN_MT_MAX_TEXT_LENGTH || 2000),
      // 并发：北京地域限流 60 RPM / 35000 TPM，并发高会连续触发 429
      concurrency: Math.min(20, Math.max(1, Number(process.env.QWEN_MT_CONCURRENCY || 4))),
    },
    // 阿里云机器翻译（alimt 2018-10-12）：通用版 TranslateGeneral 优先，失败回退专业版 Translate。
    endpoint: (process.env.ALIYUN_MT_ENDPOINT || 'https://mt.aliyuncs.com').replace(/\/+$/, ''),
    accessKeyId: process.env.ALIYUN_MT_ACCESS_KEY_ID || '',
    accessKeySecret: process.env.ALIYUN_MT_ACCESS_KEY_SECRET || '',
    action: process.env.ALIYUN_MT_ACTION || 'TranslateGeneral',
    fallbackAction: process.env.ALIYUN_MT_FALLBACK_ACTION || 'Translate',
    scene: process.env.ALIYUN_MT_SCENE || 'description',
    timeoutMs: Number(process.env.TRANSLATE_TIMEOUT_MS || 20000),
    concurrency: Math.min(20, Math.max(1, Number(process.env.TRANSLATE_CONCURRENCY || 4))),
    // 全局产品作业并发 / 单企业并发 / 外部翻译请求并发 / 最大排队长度
    jobConcurrency: Math.min(20, Math.max(1, Number(process.env.TRANSLATE_JOB_CONCURRENCY || 2))),
    companyConcurrency: Math.min(20, Math.max(1, Number(process.env.TRANSLATE_COMPANY_CONCURRENCY || 1))),
    requestConcurrency: Math.min(50, Math.max(1, Number(process.env.TRANSLATE_REQUEST_CONCURRENCY || 8))),
    queueSize: Math.min(10000, Math.max(1, Number(process.env.TRANSLATE_QUEUE_SIZE || 500))),
  },
  // 远程日志：按天写入 JSON Lines 文件，仅超级管理员可在后台查看；不写入数据库。
  logs: {
    dir: path.resolve(process.env.LOG_DIR || path.resolve(dirname, '../../logs')),
    // 行为日志默认保留 30 天：「隔了几天才发现」的问题需要回看历史；可用 LOG_RETENTION_DAYS 调整
    retentionDays: Math.max(1, Number(process.env.LOG_RETENTION_DAYS) || 30),
    maxFileSize: 20 * 1024 * 1024,
    slowMs: 1000,
  },
  storage: {
    driver: process.env.STORAGE_DRIVER || 'local',
    accessKey: process.env.QINIU_ACCESS_KEY,
    secretKey: process.env.QINIU_SECRET_KEY,
    bucket: process.env.QINIU_BUCKET,
    domain: (process.env.QINIU_DOMAIN || '').replace(/\/$/, ''),
  },
  // 异地自动备份：在本机 dump 数据库并打包 uploads，经 SFTP 上传到另一台服务器留存。
  // 异地目标必须显式配置（BACKUP_REMOTE_HOST / USER / PASSWORD / DIR），否则只记录告警不启动。
  backup: {
    enabled: bool(process.env.BACKUP_ENABLED, true),
    cron: process.env.BACKUP_CRON || '0 */5 * * *',
    timezone: process.env.BACKUP_TIMEZONE || 'Asia/Shanghai',
    // 全量按「每日零点后首跑」判定，不再使用间隔天数；全量固定保留 2 份，增量只留最新全量之后的部分
    maxFullBackups: Math.max(1, Number(process.env.BACKUP_MAX_FULL || 2)),
    timeoutMs: Math.max(10000, Number(process.env.BACKUP_TIMEOUT_MS || 10 * 60 * 1000)),
    stateFile: process.env.BACKUP_STATE_FILE || '',
    // 备份专用七牛配置：凭证默认复用站点七牛 Key，bucket / 前缀独立指定
    qiniu: {
      accessKey: process.env.BACKUP_QINIU_ACCESS_KEY || process.env.QINIU_ACCESS_KEY || '',
      secretKey: process.env.BACKUP_QINIU_SECRET_KEY || process.env.QINIU_SECRET_KEY || '',
      bucket: process.env.BACKUP_QINIU_BUCKET || 'inmark',
      prefix: process.env.BACKUP_QINIU_PREFIX || 'battery-qrcode',
      zone: process.env.BACKUP_QINIU_ZONE || 'Zone_z2',
      // 私有空间无 CDN 域名时走七牛默认源站域名；如已绑定域名可显式指定
      downloadBaseUrl: process.env.BACKUP_QINIU_DOWNLOAD_BASE || '',
    },
  },
};

// 生产环境拒绝使用缺失 / 过短 / 示例值的 JWT 密钥启动：密钥泄露等于任意账号（含超级管理员）可被伪造。
const INSECURE_SECRETS = ['', 'development-only-secret-change-me', 'please-change-to-a-long-random-secret'];
if (process.env.NODE_ENV === 'production' && (INSECURE_SECRETS.includes(config.jwtSecret) || config.jwtSecret.length < 32)) {
  throw new Error(`JWT_SECRET 未配置或强度不足（生产环境至少 32 位随机串），拒绝启动。当前值长度 ${config.jwtSecret.length}`);
}
