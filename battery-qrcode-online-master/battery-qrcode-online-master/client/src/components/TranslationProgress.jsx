import React from 'react';
import { Button, Progress, Tag, Tooltip } from 'antd';
import { TranslationOutlined } from '@ant-design/icons';
import { LANGUAGE_OPTIONS } from '../../../shared/languages.js';
import { BACKGROUND_TRANSLATE_TARGETS } from '../../../shared/autoTranslate.js';

const languageLabels = Object.fromEntries(LANGUAGE_OPTIONS.map((item) => [item.code, item.label]));

/**
 * 列表「语言翻译」列：翻译状态标签 + 「主动翻译」按钮。主产品列表与展开面板的子产品列表共用，
 * 两种列表返回的翻译状态字段口径一致（见服务端 translationSummary）。
 * onTranslate(row) 由使用方决定确认弹窗与调用哪个接口。
 */
export default function TranslationProgress({ row, onTranslate, canTranslate, translating }) {
  const status = row.translationStatus || 'idle';
  const done = Number(row.translationDone || 0);
  const total = Number(row.translationTotal || 24);
  const percent = total ? Math.min(100, Math.round(done / total * 100)) : 0;
  const busy = status === 'pending' || status === 'running';
  const codes = Array.isArray(row.translatedLanguages) ? row.translatedLanguages : [];
  const names = codes.map((code) => languageLabels[code] || code.toUpperCase());
  const otherCount = codes.filter((code) => code !== 'en').length;
  // 展示以真实译文为准：仅英文兜底任务显示 1/1，多语言任务才显示其他语言进度。
  // 早先按语言补译的任务只剩 1 种语言待译时 total 也是 1：此时已有 23 种其他语言译文，不是仅英文任务
  const englishOnly = total <= 1 && otherCount !== BACKGROUND_TRANSLATE_TARGETS.length - 1;
  // 仍有未译出字段的语言数：发布后新增的内容只自动补英文，其余语言不会跟着补，
  // 语言齐全但每种语言只有几个字段时同样算未译完。旧接口没有该字段时按「完全没有译文的语言」兜底
  const fillCount = Number(row.incompleteLanguages ?? (BACKGROUND_TRANSLATE_TARGETS.length - otherCount)) || 0;
  // 「部分未译出」：有语言缺字段、个别字段没译出来，或板块译文里仍残留中文；点「主动翻译」全量重翻即可修正
  const incomplete = Boolean(row.translationError || row.untranslatedSections) || fillCount > 0;
  // 「主动翻译」常驻且全量重翻：译文齐全的产品也能重翻（修正早先译错、只译出一部分、附件文件名没翻译的情况）
  const translateTip = '按当前中文内容重新翻译其余 24 种语言并覆盖现有译文，附件的中文文件名一并翻译成英文展示名；已人工填写的英文会保留。'
    + (row.status === 'published' && row.reviewStatus !== 'approved' ? '该产品有未发布修改，翻译完成后需重新发布，公开页才会更新' : '已发布产品翻译完成后自动更新公开页');
  const label = busy
    ? <div style={{ width: 130 }}><Progress percent={percent} size="small" status={status === 'running' ? 'active' : 'normal'} /><span className="muted">{englishOnly ? '补齐英文' : status === 'pending' ? '等待翻译' : '后台翻译'} {done}/{total}</span></div>
    : status === 'failed' ? <Tag color="red">翻译失败</Tag>
      : otherCount > 0 ? <Tag color={incomplete ? 'orange' : 'green'}>{incomplete ? '部分未译出' : `已翻译 ${codes.length} 种语言`}</Tag>
        : codes.includes('en') ? <Tag color={incomplete ? 'orange' : 'green'}>{incomplete ? '英文部分未译出' : '英文已就绪'}</Tag>
          : status === 'done' ? <Tag color="orange">未译出</Tag> : <span className="muted">—</span>;
  const languageTip = <div style={{ maxWidth: 320, whiteSpace: 'normal', lineHeight: 1.7 }}>
    <div><b>已翻译语言（{names.length}）</b></div>
    <div>{names.length ? names.join('、') : '暂无已翻译语言'}</div>
    {!otherCount && <div style={{ marginTop: 4 }}>草稿默认只翻译英文；首次发布或点击「主动翻译」后生成其余 24 种语言。</div>}
    {row.translationError && <div style={{ marginTop: 4 }}>翻译提示：{row.translationError}</div>}
  </div>;
  const wrapped = !busy && status !== 'idle' ? <Tooltip title={languageTip}>{label}</Tooltip>
    : row.translationError ? <Tooltip title={row.translationError}>{label}</Tooltip> : label;
  return <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
    {wrapped}
    {canTranslate && !row.deletedAt && <Tooltip title={translateTip}><Button type="link" size="small" icon={<TranslationOutlined />} loading={translating} disabled={busy || translating} onClick={() => onTranslate(row)}>主动翻译</Button>
    </Tooltip>}
  </div>;
}
