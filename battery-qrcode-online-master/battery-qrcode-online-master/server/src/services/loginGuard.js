/**
 * 登录失败按账号计数与锁定（防爆破）。纯内存实现，单进程有效，重启清零。
 * 全局限流（按 IP）之外的第二道闸：同一账号连续失败达到上限后锁定一段时间，成功登录清零。
 */
export function createLoginGuard({ maxFailures = 10, lockMs = 15 * 60 * 1000, maxEntries = 10000 } = {}) {
  /** key -> { count, lockedUntil } */
  const states = new Map();

  const assertNotLocked = (key) => {
    const state = states.get(key);
    if (state?.lockedUntil > Date.now()) return false;
    if (state?.lockedUntil) states.delete(key);
    return true;
  };

  const recordFailure = (key) => {
    if (!key) return;
    const state = states.get(key) || { count: 0, lockedUntil: 0 };
    state.count += 1;
    if (state.count >= maxFailures) {
      state.lockedUntil = Date.now() + lockMs;
      state.count = 0;
    }
    states.set(key, state);
    // 被人为用大量不同账号名刷失败时，淘汰未锁定的条目，避免无界增长
    if (states.size > maxEntries) {
      for (const [name, item] of states) if (!item.lockedUntil || item.lockedUntil <= Date.now()) states.delete(name);
    }
  };

  const reset = (key) => { if (key) states.delete(key); };

  return { assertNotLocked, recordFailure, reset, size: () => states.size };
}
