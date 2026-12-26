import { config } from '../config.js';

const positiveInt = (value, fallback, max = 10000) => Math.min(max, Math.max(1, Number(value) || fallback));

/**
 * 全局有界 FIFO 翻译任务队列。
 * - globalConcurrency 限制同时执行的产品级作业数；
 * - perCompanyConcurrency 保证单个企业不能占满所有槽位；
 * - maxWaiting 限制排队长度，防止内存被无限等待任务占满。
 */
export function createTranslationQueue({
  globalConcurrency = 2,
  perCompanyConcurrency = 1,
  maxWaiting = 500,
} = {}) {
  const globalLimit = positiveInt(globalConcurrency, 2, 50);
  const companyLimit = Math.min(globalLimit, positiveInt(perCompanyConcurrency, 1, 50));
  const queueLimit = positiveInt(maxWaiting, 500, 10000);
  const waiting = [];
  const activeByCompany = new Map();
  let active = 0;

  const notifyPositions = () => waiting.forEach((item, index) => item.onQueued?.(index + 1));

  const start = (item) => {
    active += 1;
    activeByCompany.set(item.companyId, (activeByCompany.get(item.companyId) || 0) + 1);
    item.onStart?.();
    Promise.resolve()
      .then(item.task)
      .then(item.resolve, item.reject)
      .finally(() => {
        active -= 1;
        const count = (activeByCompany.get(item.companyId) || 1) - 1;
        if (count > 0) activeByCompany.set(item.companyId, count);
        else activeByCompany.delete(item.companyId);
        notifyPositions();
        pump();
      });
  };

  const pump = () => {
    while (active < globalLimit && waiting.length) {
      // 跳过已达本企业并发上限的任务，让其他企业先执行，避免单企业独占队列。
      const index = waiting.findIndex((item) => (activeByCompany.get(item.companyId) || 0) < companyLimit);
      if (index < 0) return;
      const [item] = waiting.splice(index, 1);
      start(item);
    }
  };

  return {
    run({ companyId, task, onQueued, onStart } = {}) {
      if (typeof task !== 'function') return Promise.reject(new Error('缺少翻译任务'));
      if (waiting.length >= queueLimit) {
        return Promise.reject(new Error('翻译任务队列已满，请稍后重试'));
      }
      return new Promise((resolve, reject) => {
        waiting.push({ companyId: String(companyId || 'global'), task, onQueued, onStart, resolve, reject });
        notifyPositions();
        pump();
      });
    },
    stats() {
      return {
        active,
        waiting: waiting.length,
        maxActive: globalLimit,
        maxCompanyActive: companyLimit,
        maxWaiting: queueLimit,
        activeByCompany: Object.fromEntries(activeByCompany),
      };
    },
  };
}

/** 底层翻译请求限流：无论同时运行多少个产品作业，外部 API 并发都有固定上限。 */
export function createConcurrencyGate(limit = 8) {
  const max = positiveInt(limit, 8, 100);
  const waiters = [];
  let active = 0;
  const acquire = () => new Promise((resolve) => {
    if (active < max && !waiters.length) {
      active += 1;
      resolve();
      return;
    }
    waiters.push(resolve);
  });
  const release = () => {
    const next = waiters.shift();
    // 有名额交接时 active 不变：旧任务的槽位直接交给等待者。
    if (next) next();
    else active -= 1;
  };
  return {
    async run(task) {
      await acquire();
      try { return await task(); } finally { release(); }
    },
    stats: () => ({ active, waiting: waiters.length, maxActive: max }),
  };
}

export const translationQueue = createTranslationQueue({
  globalConcurrency: config.translate.jobConcurrency,
  perCompanyConcurrency: config.translate.companyConcurrency,
  maxWaiting: config.translate.queueSize,
});

export const translationRequestGate = createConcurrencyGate(config.translate.requestConcurrency);

export function withTranslationRequestLimit(task) {
  return translationRequestGate.run(task);
}
