/**
 * 企业统一配置里的「符合性声明」是否仍是系统预置文案（产品表单与「安全与合规」页面共用）。
 * 预置文案只是写法模板：仍是预置时提醒企业核对是否真的取得了声明里的认证 / 标准。
 */
import { buildDemoTemplatePayload } from '../../../shared/demoSeed.js';
import { stableSerialize } from '../../../shared/autoTranslate.js';
import { pickSectionDisplay, sectionHasContent, sectionToTranslatable } from '../../../shared/sectionContent.js';

/** 只比较展示出来的文字：图标、版式的差异不算企业改过声明内容。 */
const textSignature = (section) => {
  const display = pickSectionDisplay(section);
  if (!display) return null;
  return stableSerialize([display.mode, sectionToTranslatable(section)]);
};
const PRESET_SIGNATURE = textSignature(buildDemoTemplatePayload().complianceStatement);

export const isPresetComplianceStatement = (companyCompliance) => {
  const statement = companyCompliance?.fields?.complianceStatement;
  if (!sectionHasContent(statement)) return false;
  // 从未保存过（企业每保存一次 lockVersion 加一），或声明文字仍与系统预置逐字相同
  if (Number(companyCompliance?.lockVersion || 1) <= 1) return true;
  return textSignature(statement) === PRESET_SIGNATURE;
};
