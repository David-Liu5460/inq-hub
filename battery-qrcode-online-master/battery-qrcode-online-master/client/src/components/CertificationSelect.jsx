import React from 'react';
import { Select } from 'antd';
import { CheckOutlined, DownOutlined } from '@ant-design/icons';
import { CERTIFICATION_GROUPS } from './certificationCatalog';

// 下拉选项按分组给出，每项带一句说明；search 供输入筛选用
const OPTIONS = CERTIFICATION_GROUPS.map((group) => ({
  type: 'group',
  label: `${group.title} · ${group.note}`,
  options: group.items.map((item) => ({ value: item.name, label: item.name, description: item.description, search: `${item.name} ${item.description}`.toLowerCase() })),
}));

/**
 * 合规认证输入：下拉里按分组勾选常见认证（每项带说明），也可以直接输入其它编号后回车添加。
 * 系统默认带入的认证未必是客户实际取得的，所以引导用户逐项确认：
 * 只勾选实际取得或符合的，没取得的不要选，公开页和声明文件会按这里的勾选展示。
 */
export default function CertificationSelect({ value, onChange, placeholder }) {
  return (
    <Select
      mode="tags" tokenSeparators={[',', '，', '\n']} placeholder={placeholder} style={{ width: '100%' }}
      value={value} onChange={onChange} options={OPTIONS} optionLabelProp="value" suffixIcon={<DownOutlined />}
      popupMatchSelectWidth={false} listHeight={380} menuItemSelectedIcon={<CheckOutlined />}
      filterOption={(input, option) => String(option?.search || option?.value || '').toLowerCase().includes(String(input).trim().toLowerCase())}
      // optionRender 对分组标题也会调用：分组标题按默认样式原样显示，只给认证项加说明
      optionRender={(option) => (option.data.description ? (
        <div className="cert-option"><b className="cert-option-name">{option.data.label}</b><span className="cert-option-desc">{option.data.description}</span></div>
      ) : option.data.label)}
      dropdownRender={(menu) => (
        <div className="cert-dropdown">
          <div className="cert-dropdown-head">勾选已取得的认证 · 没有取得的不要选 · 其它编号可直接输入后回车</div>
          {menu}
        </div>
      )}
    />
  );
}
