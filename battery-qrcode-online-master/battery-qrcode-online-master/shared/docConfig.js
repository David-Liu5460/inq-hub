/**
 * 在线 DoC 符合性声明的统一条款配置。
 * 与「安全与合规」共用 company_compliance_profiles 一行数据、translations 译文列与后台翻译队列：
 * 条款由企业统一维护一次，全企业产品生成 DoC 时引用；各语言译文走同一套翻译队列，也可以手动修改。
 * 这些字段不是产品可继承板块，不加入 COMPLIANCE_FIELDS。
 */
export const DOC_FIELDS = ['docResponsibility', 'docRegulations', 'docStandards', 'docNotifiedBody'];

export const DOC_FIELD_LABELS = {
  docResponsibility: '声明责任',
  docRegulations: '适用法规',
  docStandards: '引用标准',
  docNotifiedBody: '公告机构（Notified Body）',
};

export const DOC_COLUMN_OF = {
  docResponsibility: 'doc_responsibility',
  docRegulations: 'doc_regulations',
  docStandards: 'doc_standards',
  docNotifiedBody: 'doc_notified_body',
};

/** 声明文件盖章图片（透明底电子章，PNG data URL）的最大长度。 */
export const DOC_STAMP_MAX_LENGTH = 400000;
const DOC_STAMP_PATTERN = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;

/** 只接受 PNG data URL 形式的电子章，其它内容一律丢弃（不进入声明文件）。透明底由上传时在浏览器里校验。 */
export function cleanDocStamp(value) {
  const text = String(value ?? '');
  return text.length <= DOC_STAMP_MAX_LENGTH && DOC_STAMP_PATTERN.test(text) ? text : '';
}

/** 预置中文条款：按 EU 2023/1542 附件 IX 的常用写法，企业可在「DoC 统一配置」页修改。 */
export const DOC_FIELD_DEFAULTS = {
  docResponsibility: '本符合性声明由制造商承担全部责任。',
  docRegulations: 'Regulation (EU) 2023/1542（欧盟电池与废电池法规，OJ L 191, 28.7.2023, p. 1），特别是第 6—10、12、13、14 条及附件 IX；RoHS 指令。',
  docStandards: 'IEC 62133-2；UN 38.3（联合国《试验和标准手册》第 38.3 节）。',
  docNotifiedBody: '不适用（附件 VIII 模块 A：内部生产控制）。',
};

/** DoC 条款的输入提示：让用户知道这些文案会出现在所有产品的声明文件里。 */
export const DOC_FIELD_HINTS = {
  docResponsibility: '例如：本符合性声明由制造商承担全部责任。',
  docRegulations: '列出适用的法规与条款号；认证编号保持原样，不要翻译改写',
  docStandards: '列出协调标准或技术规范；标准编号保持原样',
  docNotifiedBody: '例如：不适用（附件 VIII 模块 A：内部生产控制）',
};
