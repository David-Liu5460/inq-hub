import test from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../src/config.js';
import {
  createConcurrencyGate, createTranslationQueue, translationQueue, translationRequestGate,
} from '../src/services/translationScheduler.js';
import { getTranslateTask, serializeTranslateTask, startTranslateTask } from '../src/services/translateTasks.js';

const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

test('翻译作业队列限制全局与单企业并发，并上报排队位次', async () => {
  const queue = createTranslationQueue({ globalConcurrency: 2, perCompanyConcurrency: 1, maxWaiting: 20 });
  let active = 0;
  let maxActive = 0;
  const activeByCompany = new Map();
  const maxByCompany = new Map();
  const positions = [];
  const run = (companyId, order) => queue.run({
    companyId,
    onQueued: (position) => positions.push({ order, position }),
    task: async () => {
      active += 1;
      const companyActive = (activeByCompany.get(companyId) || 0) + 1;
      activeByCompany.set(companyId, companyActive);
      maxActive = Math.max(maxActive, active);
      maxByCompany.set(companyId, Math.max(maxByCompany.get(companyId) || 0, companyActive));
      await delay(12);
      activeByCompany.set(companyId, companyActive - 1);
      active -= 1;
      return order;
    },
  });
  const results = await Promise.all([run('A', 1), run('A', 2), run('B', 3), run('A', 4)]);
  assert.deepEqual(results, [1, 2, 3, 4]);
  assert.equal(maxActive <= 2, true);
  assert.equal(maxByCompany.get('A') <= 1, true);
  assert.equal(positions.some((item) => item.position > 0), true);
  const stats = queue.stats();
  assert.deepEqual({ ...stats, activeByCompany: undefined }, {
    active: 0, waiting: 0, maxActive: 2, maxCompanyActive: 1, maxWaiting: 20, activeByCompany: undefined,
  });
  assert.deepEqual(stats.activeByCompany, {});
});

test('队列达到最大等待长度时拒绝新任务，不无限累积', async () => {
  const queue = createTranslationQueue({ globalConcurrency: 1, perCompanyConcurrency: 1, maxWaiting: 1 });
  let release;
  const blocker = new Promise((resolve) => { release = resolve; });
  const first = queue.run({ companyId: 'A', task: () => blocker });
  const second = queue.run({ companyId: 'B', task: async () => 'ok' });
  await assert.rejects(queue.run({ companyId: 'C', task: async () => 'no' }), /队列已满/);
  release();
  assert.deepEqual(await Promise.all([first, second]), [undefined, 'ok']);
});

test('底层翻译请求并发受全局闸门限制', async () => {
  const gate = createConcurrencyGate(2);
  let active = 0;
  let maxActive = 0;
  await Promise.all(Array.from({ length: 7 }, () => gate.run(async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await delay(5);
    active -= 1;
  })));
  assert.equal(maxActive <= 2, true);
  assert.deepEqual(gate.stats(), { active: 0, waiting: 0, maxActive: 2 });
});

test('默认队列与请求闸门读取配置上限', () => {
  const stats = translationQueue.stats();
  assert.equal(stats.maxActive, config.translate.jobConcurrency);
  assert.equal(stats.maxCompanyActive, Math.min(config.translate.jobConcurrency, config.translate.companyConcurrency));
  assert.equal(translationRequestGate.stats().maxActive, config.translate.requestConcurrency);
});

test('异步翻译任务排队期间保持 queued 状态并展示位次', async () => {
  const fakeQueue = {
    run: async ({ onQueued, onStart, task }) => {
      onQueued(2);
      await delay(10);
      onStart();
      return task(() => {});
    },
  };
  const id = startTranslateTask({
    companyId: 1,
    userId: 2,
    queue: fakeQueue,
    run: async (onProgress) => {
      onProgress({ done: 1, total: 1, language: 'en' });
      return { translations: { en: { productName: 'Battery' } }, count: 1 };
    },
  });
  assert.equal(getTranslateTask(id).status, 'queued');
  assert.equal(getTranslateTask(id).queuePosition, 2);
  await delay(30);
  const task = getTranslateTask(id);
  assert.equal(task.status, 'done');
  assert.equal(serializeTranslateTask(task).queuePosition, 0);
});
