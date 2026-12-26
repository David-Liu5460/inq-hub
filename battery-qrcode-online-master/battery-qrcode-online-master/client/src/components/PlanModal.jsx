import React from 'react';
import { Alert, Button, Modal, Space, Tag } from 'antd';
import { ArrowRightOutlined, CheckOutlined } from '@ant-design/icons';
import { PLAN_DISPLAY } from '../../../shared/billing.js';

export default function PlanModal({ open, onClose }) {
  return (
    <Modal
      title="价格方案"
      open={open}
      onCancel={onClose}
      width={1000}
      footer={(
        <Space wrap>
          <Button onClick={onClose}>我知道了</Button>
          <Button type="primary" href="/#contact" target="_blank" rel="noreferrer" onClick={onClose}>
            联系开通 / 续期 <ArrowRightOutlined />
          </Button>
        </Space>
      )}
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        message="新企业默认获得 7 天免费试用"
        description="试用期内功能完整。试用到期后已发布的公开档案与二维码暂停访问，开通会员后自动恢复；您仍可登录查看产品，但产品信息转为只读。开通会员后，公开页不再因到期暂停。"
      />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
        {PLAN_DISPLAY.map((plan) => (
          <div
            key={plan.id}
            style={{
              border: plan.id === 'five_year' ? '1px solid #17634a' : '1px solid #e5ebe8',
              borderRadius: 10, padding: '14px 12px',
              background: plan.id === 'five_year' ? '#f2f9f5' : '#fff',
              display: 'flex', flexDirection: 'column',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <b style={{ fontSize: 15 }}>{plan.name}</b>
              {plan.badge && <Tag color="green" style={{ marginInlineEnd: 0, fontSize: 11 }}>{plan.badge}</Tag>}
            </div>
            <div style={{ margin: '8px 0 2px', color: '#17634a' }}>
              {plan.price !== '免费' && <span style={{ fontSize: 13 }}>¥</span>}
              <strong style={{ fontSize: 24 }}>{plan.price}</strong>
              <span style={{ fontSize: 12, marginLeft: 4 }}>{plan.unit}</span>
            </div>
            <div style={{ fontSize: 12, color: '#667', minHeight: 34 }}>{plan.note}</div>
            <ul style={{ listStyle: 'none', padding: 0, margin: '10px 0 0', fontSize: 12, lineHeight: 1.9, flex: 1 }}>
              {plan.features.map((feature) => <li key={feature}><CheckOutlined style={{ color: '#17634a', marginRight: 4 }} />{feature}</li>)}
            </ul>
          </div>
        ))}
      </div>
      <p style={{ marginTop: 14, marginBottom: 0, fontSize: 12, color: '#667' }}>
        试用用于功能体验，不构成产品合规认证。价格方案以官网公示为准。
      </p>
    </Modal>
  );
}
