import { runBackup } from '../server/src/services/backupJob.js';

const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log([
    '用法：npm run backup -- [--full]',
    '  --full  强制做一次全量基线（默认按状态自动选择全量或 binlog 增量）。',
    '备份目标为七牛：bucket / 前缀 / 凭证从 server/.env（线上为发布配置 env 段）读取，',
    '默认 inmark / battery-qrcode，凭证复用 QINIU_ACCESS_KEY / QINIU_SECRET_KEY。',
  ].join('\n'));
  process.exit(0);
}

runBackup({ enabled: true, forceFull: args.includes('--full') })
  .then((result) => {
    console.log('备份完成：', JSON.stringify(result));
    process.exit(0);
  })
  .catch((error) => {
    console.error('备份失败：', error?.stack || error);
    process.exit(1);
  });
