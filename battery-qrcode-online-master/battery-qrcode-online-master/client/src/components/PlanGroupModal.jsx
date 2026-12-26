import React, { useCallback, useEffect, useState } from 'react';
import { Button, Modal, Select, Space, Table, Tag, Tooltip, message } from 'antd';
import { PlusOutlined, SwapOutlined } from '@ant-design/icons';
import api from '../api';

const formatTime = (value) => (value ? String(value).replace('T', ' ').slice(0, 16) : '—');
const planText = (item) => (item.planCode ? (item.planCode === 'lifetime_free' ? '永久免费' : `到期 ${formatTime(item.planExpiresAt)}`) : '未设套餐');

/**
 * 系统管理 → 企业列表 → 「共享套餐」：把多家公司配成一组共用一份套餐（公司数不设上限），其中一家为主公司。
 * 仅系统管理员可配置；企业创建人在「套餐与服务协议」里只能看到提示。
 */
export default function PlanGroupModal({ company, onClose, onChanged }) {
  const [group, setGroup] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState(null);
  // 候选公司：未加入任何组且状态正常的其它公司
  const [candidates, setCandidates] = useState([]);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState(undefined);

  const load = useCallback(async () => {
    if (!company) return;
    setLoading(true);
    try {
      const data = await api.get(`/admin/companies/${company.id}/plan-group`, { silent: true });
      setGroup(data.group);
    } finally { setLoading(false); }
  }, [company]);

  const search = useCallback(async (text) => {
    if (!company) return;
    setSearching(true);
    try {
      const data = await api.get(`/admin/companies/${company.id}/plan-group/candidates?keyword=${encodeURIComponent(text || '')}`, { silent: true });
      setCandidates(data.items || []);
    } finally { setSearching(false); }
  }, [company]);

  useEffect(() => { void load(); void search(''); }, [load, search]);

  const run = async (id, task) => {
    setBusyId(id);
    try {
      const result = await task();
      message.success(result?.message || '已更新');
      setPicked(undefined);
      await load();
      await search('');
      onChanged?.();
    } catch (error) { message.error(error?.friendlyMessage || error?.message || '操作失败'); }
    finally { setBusyId(null); }
  };

  // 本公司尚未在组里：选择一家主公司加入（主公司没有组时自动新建）
  const join = () => {
    if (!picked) { message.warning('请选择要共享其套餐的主公司'); return; }
    return run(company?.id, () => api.post(`/admin/companies/${company.id}/plan-group`, { primaryCompanyId: picked }));
  };
  // 本公司已在组里：把候选公司加进本组（主公司不变）
  const addMember = (candidateId) => run(candidateId, () => api.post(`/admin/companies/${candidateId}/plan-group`, { primaryCompanyId: group.primaryCompanyId }));
  const removeMember = (member) => run(member.id, () => api.delete(`/admin/companies/${member.id}/plan-group`));
  const makePrimary = (member) => run(member.id, () => api.put(`/admin/plan-groups/${group.id}/primary`, { companyId: member.id }));

  const inGroup = Boolean(group);
  const picker = (
    <Select
      showSearch value={picked} style={{ flex: 1, minWidth: 240 }} placeholder="搜索公司名称"
      filterOption={false} loading={searching} onSearch={search} onChange={setPicked}
      notFoundContent={searching ? '搜索中…' : '没有可加入的公司（已封禁或已在共享组里的公司不可选）'}
      options={candidates.map((item) => ({ value: item.id, label: `${item.name}（${planText(item)}）` }))}
    />
  );

  return (
    <Modal
      title={`共享套餐 · ${company?.name || ''}`}
      open={Boolean(company)}
      onCancel={onClose}
      footer={null}
      width={760}
      destroyOnHidden
    >
      <p className="modal-intro">一个共享组内的公司共用一份套餐（套餐类型、到期时间、高级功能保持一致），公司数量不限，由系统管理员配置。组内任何一家公司改套餐 / 续期 / 付费凭证审核通过，都会自动同步到其它公司；退出共享组后该公司保留当前套餐直到到期。</p>
      {loading && <p className="muted">正在加载…</p>}
      {!loading && inGroup && (
        <>
          <Table
            rowKey="id" size="small" pagination={false}
            dataSource={group.members}
            columns={[
              { title: '公司', key: 'name', render: (_, row) => <span><b>{row.name}</b>{row.id === company?.id && <Tag color="blue" style={{ marginLeft: 8 }}>本公司</Tag>}{row.isPrimary && <Tag color="gold" style={{ marginLeft: 8 }}>主公司</Tag>}</span> },
              { title: '当前套餐', key: 'plan', width: 200, render: (_, row) => planText(row) },
              { title: '操作', key: 'action', width: 220, render: (_, row) => <Space size={4}>
                {!row.isPrimary && <Tooltip title="改套餐时以主公司为准同步"><Button size="small" icon={<SwapOutlined />} loading={busyId === row.id} onClick={() => makePrimary(row)}>设为主公司</Button></Tooltip>}
                <Tooltip title={row.isPrimary ? '主公司退出后由最早加入的公司接任' : '退出后保留当前套餐直到到期'}>
                  <Button size="small" danger loading={busyId === row.id} onClick={() => removeMember(row)}>退出共享组</Button>
                </Tooltip>
              </Space> },
            ]}
          />
          <div className="plan-group-add">
            <span>再添加一家公司共享本组套餐：</span>
            {picker}
            <Button type="primary" icon={<PlusOutlined />} disabled={!picked} loading={busyId === picked} onClick={() => addMember(picked)}>加入共享组</Button>
          </div>
          <p className="form-hint">新加入的公司会立即按主公司当前的套餐同步。</p>
        </>
      )}
      {!loading && !inGroup && (
        <div className="plan-group-add">
          <span>选择主公司，加入后本公司的套餐与主公司保持一致：</span>
          {picker}
          <Button type="primary" icon={<PlusOutlined />} disabled={!picked} loading={busyId === company?.id} onClick={join}>加入共享组</Button>
        </div>
      )}
    </Modal>
  );
}
