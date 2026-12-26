// 列表序号/圆点跟随首行文字大小：
// 编辑器（Quill 2）的标记是 li > .ql-ui::before，公开页是原生 ::marker，
// 两者都按 li 的 font-size 缩放，因此把首行内容的字号同步到 li 上即可。
// 基准字号取自列表容器而非 li 本身，保证重复执行幂等。
export function syncListMarkerSize(root) {
  if (!root?.querySelectorAll) return;
  root.querySelectorAll('li').forEach((li) => {
    const first = [...li.children].find((el) => !el.classList.contains('ql-ui'));
    const base = getComputedStyle(li.closest('ul,ol') || li.parentElement || root).fontSize;
    const size = first ? getComputedStyle(first).fontSize : base;
    if (size && size !== base) li.style.fontSize = size;
    else li.style.removeProperty('font-size');
  });
}
