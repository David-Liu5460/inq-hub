import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Input, Modal, Progress, Space, Table, Tag, message } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import api from '../api';
import { useApp } from '../store';

const formatSize = (bytes) => {
  const size = Number(bytes) || 0;
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  if (size < 1024 * 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`;
  return `${(size / 1024 / 1024 / 1024).toFixed(2)} GB`;
};
const formatTime = (value) => value ? String(value).replace('T', ' ').slice(0, 19) : '—';

function BackupTable({ title, rows, loading, rowKey, rowSelection, kind }) {
  const columns = [
    { title: '备份文件', dataIndex: 'name', ellipsis: true },
    { title: '大小', dataIndex: 'size', width: 110, render: formatSize },
    { title: '生成时间', dataIndex: 'createdAt', width: 190, render: formatTime },
    { title: '类型', dataIndex: 'kind', width: 100, render: () => <Tag color={kind === 'full' ? 'gold' : 'blue'}>{kind === 'full' ? '全量' : '增量'}</Tag> },
  ];
  return <div className="panel table-panel backup-table-panel">
    <div className="filter-bar"><b>{title}</b><span className="muted">共 {rows.length} 份</span></div>
    <Table rowKey={rowKey} size="small" loading={loading} columns={columns} dataSource={rows} rowSelection={rowSelection} pagination={false} scroll={{ y: 260 }} locale={{ emptyText: '暂无备份' }} />
  </div>;
}

export default function BackupRestorePanel() {
  const { user } = useApp();
  const [data, setData] = useState({ full: [], incr: [], snapshots: [], bucket: '', prefix: '' });
  const [loading, setLoading] = useState(false);
  const [selectedFull, setSelectedFull] = useState([]);
  const [selectedIncr, setSelectedIncr] = useState([]);
  const [task, setTask] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await api.get('/admin/backup/list')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    api.get('/admin/backup/status', { silent: true }).then((result) => {
      if (result.task) setTask(result.task);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!task || task.status !== 'running') return undefined;
    const timer = setInterval(() => {
      api.get('/admin/backup/status', { params: { taskId: task.id }, silent: true })
        .then((result) => { if (result.task) setTask(result.task); })
        .catch(() => {});
    }, 2000);
    return () => clearInterval(timer);
  }, [task?.id, task?.status]);

  const running = task?.status === 'running';
  const fullKey = selectedFull[0];
  const canRestore = Boolean(user?.isRootSuperuser);

  const submit = async () => {
    if (confirmText !== '恢复') { message.warning('请输入「恢复」两个字确认'); return; }
    try {
      const result = await api.post('/admin/backup/restore', { fullKey, incrKeys: selectedIncr });
      setTask(result);
      setConfirmOpen(false);
      setConfirmText('');
      message.success('恢复任务已启动');
    } catch { /* api 拦截器已提示 */ }
  };

  return <div className="backup-restore-panel">
    <Alert
      type="warning"
      showIcon
      message="在线恢复会覆盖当前全部数据"
      description="恢复前系统会自动把当前数据库快照上传到七牛（pre-restore/），恢复期间站点进入维护状态，完成后自动退出。请确认所选增量备份在全量之后按时间连续，否则可能漏数据或重复写入。"
    />
    {!canRestore && <Alert type="error" showIcon style={{ marginTop: 12 }} message="仅主超级管理员可以执行恢复" description="你可以查看备份列表，但不能发起恢复。" />}
    {data?.state?.incrementalError && (
      <Alert
        type="warning"
        showIcon
        style={{ marginTop: 12 }}
        message="增量备份暂不可用：这段时间系统每次都改做全量备份"
        description={(
          <>
            <div>数据仍然可以恢复到最近一次全量备份的时间。增量导出失败的原因：</div>
            <pre className="backup-error-detail">{data.state.incrementalError}</pre>
            <div>
              常见原因是服务器上的 mysqlbinlog 与 MySQL 不是同一家、同一版本（例如 MySQL 8.0 配了 MariaDB 的客户端工具，报
              「Master reported unrecognized MariaDB version」）。换成与 MySQL 同版本的 mysqlbinlog 后，下一个备份周期会自动恢复增量；
              也可以在 .env 里用 BACKUP_MYSQLBINLOG 指定 mysqlbinlog 的路径。
            </div>
          </>
        )}
      />
    )}
    <div className="filter-bar" style={{ marginTop: 12 }}>
      <span className="muted">七牛空间：{data.bucket}/{data.prefix}/</span>
      <Button size="small" icon={<ReloadOutlined />} loading={loading} onClick={load}>刷新列表</Button>
    </div>

    {task && <div className="panel" style={{ padding: 16, marginBottom: 12 }}>
      <div className="filter-bar"><b>恢复任务 {task.id.slice(0, 8)}</b><Tag color={task.status === 'done' ? 'green' : task.status === 'failed' ? 'red' : 'blue'}>{{ running: '进行中', done: '已完成', failed: '失败' }[task.status] || task.status}</Tag><span className="muted">{task.step}</span></div>
      <Progress percent={task.total ? Math.round(task.done / task.total * 100) : 0} status={task.status === 'failed' ? 'exception' : task.status === 'done' ? 'success' : 'active'} />
      {task.error && <Alert type="error" showIcon message="恢复失败" description={task.error} />}
      {task.snapshot && <p className="muted">恢复前快照：{task.snapshot}</p>}
    </div>}

    {/* 两份列表上下排列、各占整行：左右并排时每张表太窄，列被挤在一起，表格还会超出面板边界 */}
    <div className="backup-restore-lists">
      <BackupTable title="全量基线（单选）" rows={data.full} loading={loading} kind="full" rowKey="key"
        rowSelection={{ type: 'radio', selectedRowKeys: selectedFull, onChange: (keys) => setSelectedFull(keys) }} />
      <BackupTable title="增量备份（按需勾选，按时间顺序执行）" rows={data.incr} loading={loading} kind="incr" rowKey="key"
        rowSelection={{ type: 'checkbox', selectedRowKeys: selectedIncr, onChange: (keys) => setSelectedIncr(keys) }} />
    </div>

    {data.snapshots?.length > 0 && <div className="panel" style={{ padding: 16, marginTop: 12 }}>
      <b>恢复前快照</b>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
        {data.snapshots.map((item) => <Tag key={item.key}>{item.name} · {formatSize(item.size)}</Tag>)}
      </div>
    </div>}

    <Space style={{ marginTop: 16 }}>
      <Button danger disabled={!canRestore || !fullKey || running} onClick={() => setConfirmOpen(true)}>恢复所选备份</Button>
      <span className="muted">{!fullKey ? '请先选择一份全量基线' : `已选全量 1 份，增量 ${selectedIncr.length} 份`}</span>
    </Space>

    <Modal
      title="确认恢复数据" open={confirmOpen} onCancel={() => { setConfirmOpen(false); setConfirmText(''); }}
      okText="确认恢复" okButtonProps={{ danger: true, disabled: confirmText !== '恢复' }}
      onOk={submit}
    >
      <Alert type="error" showIcon message="此操作会覆盖当前数据库所有数据" description={`全量：${fullKey || ''}；增量 ${selectedIncr.length} 份。恢复前会自动生成快照，恢复期间站点不可访问。`} />
      <div className="form-field" style={{ marginTop: 16 }}><label>请输入「恢复」确认操作</label><Input value={confirmText} onChange={(event) => setConfirmText(event.target.value)} placeholder="恢复" /></div>
    </Modal>
  </div>;
}
