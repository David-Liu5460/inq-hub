import { useCallback, useState } from 'react';
import { useLocation } from 'react-router-dom';

const readStored = (storageKey) => {
  try { return window.sessionStorage.getItem(storageKey); } catch { return null; }
};

/**
 * 页面内的页签：把当前选中的页签记到会话存储（按路径区分）。
 * 保存后页面重绘、手动刷新，都停留在上次的页签，而不是回到第一个。
 * @param {string} fallbackKey 没有记录时默认选中的页签
 * @param {Array<{key: string}>} items 当前页签列表；记录的页签已不存在（例如权限变化）时回退到 fallbackKey
 * @returns {[string, (key: string) => void]} 受控的 activeKey 与 onChange
 */
export default function useStickyTab(fallbackKey, items) {
  const { pathname } = useLocation();
  const storageKey = `bp_tab:${pathname}`;
  const [tab, setTab] = useState(() => readStored(storageKey) || fallbackKey);
  const onChange = useCallback((key) => {
    setTab(key);
    try { window.sessionStorage.setItem(storageKey, key); } catch { /* 隐私模式下不可写，只保留在内存里 */ }
  }, [storageKey]);
  const activeKey = items.some((item) => item.key === tab) ? tab : fallbackKey;
  return [activeKey, onChange];
}
