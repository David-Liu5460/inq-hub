// 103：服务购买协议增加后台审核。签署后先进入待审核，管理员通过后才下发带电子章的正文。
// 存量协议视为已审核通过（加列时默认 approved），新增协议由代码显式写入 pending，最后把列默认值收敛为 pending。
// 幂等：列 / 索引 / 外键已存在时跳过，可重复执行。
module.exports = {
  id: '103',
  name: 'agreement-review',
  async up({ conn, log }) {
    const columns = [
      ["review_status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'approved' COMMENT '后台审核状态：待审核/已通过/已驳回；仅已通过才展示盖章版'", 'review_status'],
      ["review_remark VARCHAR(500) NULL COMMENT '审核意见，驳回时必填'", 'review_remark'],
      ["reviewed_by BIGINT UNSIGNED NULL COMMENT '审核管理员'", 'reviewed_by'],
      ["reviewed_at DATETIME NULL COMMENT '审核时间'", 'reviewed_at'],
    ];
    for (const [definition, name] of columns) {
      const [rows] = await conn.query(
        'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',
        ['company_agreements', name]);
      if (rows.length) {
        log(`company_agreements.${name} 已存在，跳过`);
        continue;
      }
      await conn.query(`ALTER TABLE company_agreements ADD COLUMN ${definition} AFTER sign_ip`);
      log(`已添加 company_agreements.${name}`);
    }
    // 存量为已盖章的有效协议；新签署的协议由服务端写 pending，不使用列默认值
    const [indexes] = await conn.query(
      "SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='company_agreements' AND INDEX_NAME='idx_agreement_review_status'");
    if (!indexes.length) {
      await conn.query('ALTER TABLE company_agreements ADD KEY idx_agreement_review_status (company_id, review_status)');
      log('已添加 idx_agreement_review_status');
    }
    const [foreignKeys] = await conn.query(
      "SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='company_agreements' AND CONSTRAINT_TYPE='FOREIGN KEY' AND CONSTRAINT_NAME='fk_agreement_reviewer'");
    if (!foreignKeys.length) {
      await conn.query('ALTER TABLE company_agreements ADD CONSTRAINT fk_agreement_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL');
      log('已添加 fk_agreement_reviewer');
    }
    await conn.query("ALTER TABLE company_agreements MODIFY COLUMN review_status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending' COMMENT '后台审核状态：待审核/已通过/已驳回；仅已通过才展示盖章版'");
    log('review_status 默认值已收敛为 pending');
  },
};
