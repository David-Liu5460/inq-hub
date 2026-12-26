// antd 主题：客户端与 SSR 共用同一份，保证直出页面与客户端渲染一致
export const antdTheme = {
  token: { colorPrimary: '#17634a', colorInfo: '#17634a', borderRadius: 8, fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif' },
  components: {
    // 全局 colorInfo 是深绿色，antd 由它推出的信息提示底色是偏深的中灰绿，上面的深色文字发闷难读；
    // 这里单独给信息类提示框换成清新的浅青绿底 + 青绿图标
    Alert: { colorInfoBg: '#edf7f4', colorInfoBorder: '#c6e6db', colorInfo: '#1f8f7a' },
  },
};
