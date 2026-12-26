import { createContext, useContext } from 'react';

// 手机预览使用 iframe 渲染公开页，弹层类组件（Modal 等）需要挂载到 iframe 文档内，
// 否则会出现在主文档而不是手机框里。桌面预览/正常页面保持 null（默认 document.body）。
export const PreviewPortalContext = createContext(null);

export function usePreviewPortalContainer() {
  return useContext(PreviewPortalContext);
}
