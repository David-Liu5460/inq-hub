import crypto from 'node:crypto';
import { translationQueue } from './translationScheduler.js';

// 翻译任务保存在进程内存：单实例部署即可满足，任务完成后由前端主动取回结果
const tasks = new Map();
const taskTtl = 15 * 60 * 1000;

/** 启动一个翻译任务，run 内部通过 onProgress 上报已完成语言数。 */
export function startTranslateTask({ companyId, userId, run, queue = translationQueue }) {
  const id = crypto.randomUUID();
  const task = {
    id,
    companyId,
    userId,
    status: 'queued',
    queuePosition: 0,
    progress: { done: 0, total: 0 },
    language: null,
    result: null,
    error: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  tasks.set(id, task);
  void (async () => {
    try {
      const result = await queue.run({
        companyId,
        onQueued: (position) => {
          task.status = 'queued';
          task.queuePosition = position;
          task.updatedAt = Date.now();
        },
        onStart: () => {
          task.status = 'running';
          task.queuePosition = 0;
          task.updatedAt = Date.now();
        },
        task: () => run((progress) => {
          task.progress = { done: progress.done || 0, total: progress.total || 0 };
          task.language = progress.language || null;
          task.updatedAt = Date.now();
        }),
      });
      task.result = result;
      task.status = 'done';
    } catch (error) {
      task.status = 'failed';
      task.error = error.message || '翻译失败';
    } finally {
      task.updatedAt = Date.now();
    }
  })();
  return id;
}

export function getTranslateTask(id) {
  return tasks.get(String(id)) || null;
}

export function serializeTranslateTask(task) {
  const { progress, result } = task;
  return {
    taskId: task.id,
    status: task.status,
    queuePosition: task.queuePosition || 0,
    progress,
    language: task.language,
    translations: result?.translations || null,
    attachmentTranslations: result?.attachmentTranslations || null,
    skipped: result?.skipped || [],
    unchanged: result?.unchanged || [],
    warnings: result?.warnings || [],
    count: result?.count || 0,
    repair: result?.repair || null,
    error: task.error,
  };
}

const sweep = setInterval(() => {
  const deadline = Date.now() - taskTtl;
  // 排队或运行中的任务可能耗时超过 TTL，不能按最后更新时间直接清理。
  for (const [id, task] of tasks) {
    if ((task.status === 'done' || task.status === 'failed') && task.updatedAt < deadline) tasks.delete(id);
  }
}, 5 * 60 * 1000);
sweep.unref?.();
