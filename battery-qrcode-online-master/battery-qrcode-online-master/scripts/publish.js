import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import yaml from 'js-yaml';
import { Client } from 'ssh2';
import { QiniuUploader, uploadDistToQiniu } from './lib/qiniu.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const companyArg = process.argv.find((arg) => arg.startsWith('--company='))?.split('=')[1];
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (question) => new Promise((resolve) => rl.question(question, resolve));

function loadConfig(company) {
  const file = path.join(root, 'config/publish-config', `${company}.yaml`);
  if (!fs.existsSync(file)) throw new Error(`部署配置不存在：${file}`);
  const config = yaml.load(fs.readFileSync(file, 'utf8'));
  config.ssh.password = process.env.SSH_PASSWORD || config.ssh.password;
  if (!config.ssh.password) throw new Error('请先设置 SSH_PASSWORD 环境变量');
  if (config.qiniu) {
    config.qiniu.accessKey = process.env.CDN_QINIU_ACCESS_KEY || config.qiniu.accessKey;
    config.qiniu.secretKey = process.env.CDN_QINIU_SECRET_KEY || config.qiniu.secretKey;
  }
  if (!config.env || typeof config.env !== 'object') throw new Error('发布配置缺少 env 正式环境变量');
  return config;
}

function loadBuildEnv(company) {
  const file = path.join(root, 'config/build-env-config', `${company}.env`);
  if (!fs.existsSync(file)) throw new Error(`前端构建环境不存在：${file}`);
  return dotenv.parse(fs.readFileSync(file));
}

function renderEnv(env) {
  return `${Object.entries(env).map(([key, value]) => {
    if (!/^[A-Z][A-Z0-9_]*$/.test(key)) throw new Error(`非法环境变量名：${key}`);
    return `${key}=${JSON.stringify(String(value))}`;
  }).join('\n')}\n`;
}

function sshConnect(ssh) {
  const conn = new Client();
  return new Promise((resolve, reject) => {
    conn.on('ready', () => resolve(conn)).on('error', reject).connect({
      host: ssh.host, username: ssh.user, password: ssh.password, readyTimeout: 20000,
    });
  });
}

async function execRemote(conn, command) {
  console.log(`\n> ${command}`);
  return new Promise((resolve, reject) => {
    conn.exec(command, (error, stream) => {
      if (error) return reject(error);
      let output = '';
      stream.on('data', (data) => { output += data; process.stdout.write(data); });
      stream.stderr.on('data', (data) => { output += data; process.stderr.write(data); });
      stream.on('close', (code) => code === 0 ? resolve(output) : reject(new Error(`远程命令失败（${code}）`)));
    });
  });
}

async function upload(conn, local, remote) {
  return new Promise((resolve, reject) => {
    conn.sftp((error, sftp) => {
      if (error) return reject(error);
      sftp.fastPut(local, remote, (err) => err ? reject(err) : resolve());
    });
  });
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'"'"'`)}'`;
}

function renderMysqlClientConfig(env) {
  const options = {
    host: env.DB_HOST || '127.0.0.1',
    port: env.DB_PORT || 3306,
    user: env.DB_USER || 'root',
    password: env.DB_PASSWORD || '',
  };
  return `[client]\n${Object.entries(options).map(([key, value]) => `${key}=${JSON.stringify(String(value))}`).join('\n')}\n`;
}

async function uploadDbCredentials(conn, config, credentialsFile) {
  const credentialsPath = `${config.serverDir}/.db-backup.cnf`;
  await upload(conn, credentialsFile, credentialsPath);
  await execRemote(conn, `umask 077 && chmod 600 ${shellQuote(credentialsPath)}`);
  return credentialsPath;
}

function assertDatabaseName(config) {
  const database = String(config.env.DB_NAME || '');
  if (!/^[a-zA-Z0-9_]+$/.test(database)) throw new Error('DB_NAME 只能包含字母、数字和下划线');
  return database;
}

async function databaseExists(conn, config, credentialsPath) {
  const database = assertDatabaseName(config);
  const output = await execRemote(conn, [
    `mysql --defaults-extra-file=${shellQuote(credentialsPath)} -N -B -e`,
    shellQuote(`SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME='${database}'`),
  ].join(' '));
  return output.trim() === database;
}

async function backupDatabase(conn, config, credentialsPath) {
  const database = assertDatabaseName(config);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = `${config.serverDir}/backups`;
  const backupBase = `${backupDir}/pre-migrate-${timestamp}`;
  console.log('迁移前备份数据库');
  await execRemote(conn, [
    `mkdir -p ${shellQuote(backupDir)}`,
    `umask 077`,
    `rm -f ${shellQuote(`${backupBase}.sql`)}`,
    // 备份失败时清掉 mysqldump 留下的空 .sql，避免备份目录里出现误导性的残留文件
    `( mysqldump --defaults-extra-file=${shellQuote(credentialsPath)} --single-transaction --quick --routines --triggers --result-file=${shellQuote(`${backupBase}.sql`)} ${shellQuote(database)} && gzip -f ${shellQuote(`${backupBase}.sql`)} ) || { rm -f ${shellQuote(`${backupBase}.sql`)}; exit 1; }`,
    // 只保留最新的一份：回滚只需要上一份可用状态，否则每次部署都会在磁盘上留一个全量备份
    `ls -1t ${shellQuote(backupDir)}/pre-migrate-*.sql.gz 2>/dev/null | tail -n +2 | xargs -r rm -f`,
    `echo ${shellQuote(`迁移前备份完成：${backupBase}.sql.gz（仅保留最新 1 份）`)}`,
  ].join(' && '));
}

async function chooseOption(title, choices, defaultChoice = 1) {
  console.log(`\n${title}`);
  choices.forEach((choice, index) => console.log(`  [${index + 1}] ${choice}`));
  while (true) {
    const answer = (await ask(`请选择 [默认 ${defaultChoice}]: `)).trim();
    if (!answer) return defaultChoice;
    const choice = Number(answer);
    if (Number.isInteger(choice) && choice >= 1 && choice <= choices.length) return choice;
    console.log(`请输入 1-${choices.length}`);
  }
}

async function resolveDeployOptions() {
  if (args.has('--frontend-only') && args.has('--backend-only')) {
    throw new Error('--frontend-only 与 --backend-only 不能同时使用');
  }
  if (args.has('--migrate') && args.has('--no-migrate')) {
    throw new Error('--migrate 与 --no-migrate 不能同时使用');
  }
  let deployFrontend = !args.has('--backend-only');
  let deployBackend = !args.has('--frontend-only');
  const interactive = !args.has('--yes');
  if (interactive && !args.has('--frontend-only') && !args.has('--backend-only')) {
    const scope = await chooseOption('选择部署范围', ['前端 + 后端', '仅前端（不重启后端）', '仅后端（不构建前端）']);
    deployFrontend = scope !== 3;
    deployBackend = scope !== 2;
  }

  let install = args.has('--install');
  let migrate = !args.has('--no-migrate');
  let initDb = args.has('--init-db');
  let dbBackup = migrate && !args.has('--no-db-backup');
  if (interactive && deployBackend) {
    if (!install && !args.has('--no-install')) {
      install = await chooseOption('后端依赖', ['跳过安装（沿用现有依赖）', '安装生产依赖']) === 2;
    }
    if (!args.has('--migrate') && !args.has('--no-migrate') && !initDb) {
      const database = await chooseOption('数据库操作', ['执行增量 migrate（推荐）', '跳过数据库操作', '初始化全新数据库并执行增量 migrate']);
      migrate = database !== 2;
      initDb = database === 3;
    }
    if (migrate && !args.has('--no-db-backup')) {
      dbBackup = await chooseOption('迁移前备份', ['备份数据库（推荐）', '跳过备份']) === 1;
    } else {
      dbBackup = false;
    }
  }
  return { deployFrontend, deployBackend, install, migrate, initDb, dbBackup };
}

function printDeployPlan(company, config, isCdn, cdnHost, cdnPrefix, options) {
  const scope = options.deployFrontend && options.deployBackend ? '前端 + 后端' : options.deployFrontend ? '仅前端' : '仅后端';
  const database = !options.deployBackend ? '不适用' : options.initDb ? (options.migrate ? '初始化 + 增量 migrate' : '仅初始化') : options.migrate ? '增量 migrate' : '跳过';
  const backup = options.migrate && options.deployBackend ? (options.dbBackup ? '是' : '否') : '不适用';
  console.log(`\n发布硬蚂电池追溯查询服务到 ${company}\n服务器：${config.ssh.host}\n目录：${config.serverDir}\n域名：https://${config.domain}\n前端模式：${isCdn ? `${cdnHost}/${cdnPrefix}/` : '同源静态资源'}\n部署范围：${scope}\n安装依赖：${options.deployBackend && options.install ? '是' : '否'}\n数据库：${database}\n迁移前备份：${backup}`);
}

async function main() {
  if (args.has('--help')) {
    console.log([
      '用法：npm run deploy -- --company=cloudrex [选项]',
      '默认进入交互菜单；--yes 使用命令行选项并跳过全部确认。',
      '  --frontend-only  仅发布前端，不重启后端',
      '  --backend-only   仅发布后端，不构建或覆盖前端',
      '  --install        安装后端生产依赖（--no-install 明确跳过）',
      '  --migrate        执行增量迁移（默认；--no-migrate 跳过）',
      '  --init-db        初始化全新数据库',
      '  --no-db-backup   迁移前不备份数据库',
      '  --dry-run        仅显示部署计划，不构建、不连接服务器',
      '  --yes            跳过交互与最终确认',
    ].join('\n'));
    return;
  }
  const company = companyArg || 'cloudrex';
  const config = loadConfig(company);
  const buildEnv = loadBuildEnv(company);
  const isCdn = buildEnv.BUILD_TYPE === 'CDN';
  const cdnHost = (buildEnv.VITE_CDN_HOST || '').replace(/\/+$/, '');
  const cdnPrefix = (buildEnv.VITE_CDN_PREFIX || '').replace(/^\/+|\/+$/g, '');
  if (isCdn && (!cdnHost || !cdnPrefix)) throw new Error('CDN 构建缺少 VITE_CDN_HOST 或 VITE_CDN_PREFIX');
  const options = await resolveDeployOptions();
  printDeployPlan(company, config, isCdn, cdnHost, cdnPrefix, options);
  if (args.has('--dry-run')) {
    console.log('\n干跑完成：未构建、未上传、未连接服务器');
    return;
  }
  if (!args.has('--yes')) {
    const answer = await ask('确认构建并部署？输入 yes 继续: ');
    if (answer !== 'yes') { console.log('已取消'); return; }
  }

  const distDir = path.join(root, 'client/dist');
  if (options.deployFrontend) {
    // 客户端与 SSR 两次构建锁定同一个 JS/CSS 日期目录（未显式配置时取当前日期），避免跨零点落到两个目录；
    // 固定图片（二维码等）不进日期目录，地址固定为 assets/<文件名>-<内容哈希>.<扩展名>
    process.env.CDN_ASSETS_DATE ||= buildEnv.CDN_ASSETS_DATE || new Date().toISOString().slice(0, 10).replace(/-/g, '');
    console.log(`\n[前端] JS/CSS 资源目录：${cdnPrefix}/assets/${process.env.CDN_ASSETS_DATE}/（固定图片在 ${cdnPrefix}/assets/）`);
    console.log('\n[前端] 构建');
    execFileSync('npx', ['vite', 'build', '--mode', company], { cwd: path.join(root, 'client'), stdio: 'inherit' });
    execFileSync('npx', ['vite', 'build', '--ssr', 'src/entry-server.jsx', '--mode', company, '--outDir', '../server/ssr', '--emptyOutDir'], { cwd: path.join(root, 'client'), stdio: 'inherit' });
    const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
    if (isCdn && !indexHtml.includes(`${cdnHost}/${cdnPrefix}/`)) {
      // 入口 HTML 没带上 CDN 前缀：多半是构建时 base 未生效（env 缺失 / BUILD_TYPE 不是 CDN / mode 不对）
      const refs = [...indexHtml.matchAll(/(?:src|href)="([^"]+)"/g)]
        .map((match) => match[1])
        .filter((url) => !url.startsWith('data:'));
      throw new Error([
        '入口 HTML 未引用预期的 CDN 地址，已中止发布',
        `期望前缀：${cdnHost}/${cdnPrefix}/`,
        `实际引用：${refs.length ? refs.join('  ') : '（未发现任何资源引用）'}`,
        `构建模式：${company}；env 文件 config/build-env-config/${company}.env`
          + `（BUILD_TYPE=${buildEnv.BUILD_TYPE || '未设置'}，`
          + `VITE_CDN_HOST=${buildEnv.VITE_CDN_HOST || '未设置'}，`
          + `VITE_CDN_PREFIX=${buildEnv.VITE_CDN_PREFIX || '未设置'}）`,
        '请确认该 env 文件中 BUILD_TYPE=CDN，且 VITE_CDN_HOST / VITE_CDN_PREFIX 与期望一致',
      ].join('\n'));
    }
    console.log('\n[前端] 上传 CDN 资源');
    if (isCdn) {
      const assetFolders = fs.readdirSync(path.join(distDir, 'assets'), { withFileTypes: true })
        .filter((entry) => entry.isDirectory()).map((entry) => entry.name);
      console.log(`CDN 资源目录：${cdnPrefix}/assets/${assetFolders.join('、') || '（未分目录）'}`);
      const uploader = new QiniuUploader(config.qiniu || {});
      const result = await uploadDistToQiniu(uploader, distDir, cdnPrefix);
      if (result.failed) throw new Error(`${result.failed} 个 CDN 资源上传失败，未修改远端应用`);
      console.log(`七牛资源上传完成：${result.success} 个文件`);
    } else {
      console.log('同源构建无需上传 CDN');
    }
    execFileSync(process.execPath, ['scripts/prepare-public.js', ...(isCdn ? ['--cdn'] : [])], { cwd: root, stdio: 'inherit' });
  }

  console.log('\n[部署] 创建部署压缩包');
  const deployDir = path.join(root, '.deploy');
  fs.rmSync(deployDir, { recursive: true, force: true });
  fs.mkdirSync(deployDir, { recursive: true });
  const archive = path.join(deployDir, 'battery-qrcode-online.tar.gz');
  const frontendArchive = path.join(deployDir, 'frontend-public.tar.gz');
  const frontendSsrArchive = path.join(deployDir, 'frontend-ssr.tar.gz');
  const envFile = path.join(deployDir, 'server.env');
  const dbCredentialsFile = path.join(deployDir, 'db-backup.cnf');
  // macOS 的 bsdtar 默认写入 AppleDouble / xattr 扩展头，远端解压会产生
  // “Ignoring unknown extended header keyword”告警与 ._* 垃圾文件，仅在 darwin 下禁用
  const tarNoXattrs = process.platform === 'darwin' ? ' --no-xattrs' : '';
  const tarEnv = { ...process.env, COPYFILE_DISABLE: '1' };
  if (options.deployBackend) {
    fs.writeFileSync(envFile, renderEnv(config.env), { mode: 0o600 });
    fs.writeFileSync(dbCredentialsFile, renderMysqlClientConfig(config.env), { mode: 0o600 });
    execSync(`tar -czf "${archive}"${tarNoXattrs} --exclude='node_modules' --exclude='.env' --exclude='logs' --exclude='uploads' --exclude='server/public' --exclude='server/ssr' package.json package-lock.json server shared`, {
      cwd: root, stdio: 'inherit', env: tarEnv,
    });
  }
  if (options.deployFrontend) {
    execSync(`tar -czf "${frontendArchive}"${tarNoXattrs} -C "${path.join(root, 'server/public')}" .`, {
      cwd: root, stdio: 'inherit', env: tarEnv,
    });
    execSync(`tar -czf "${frontendSsrArchive}"${tarNoXattrs} -C "${path.join(root, 'server/ssr')}" .`, {
      cwd: root, stdio: 'inherit', env: tarEnv,
    });
  }

  console.log('\n[部署] 连接服务器并上传');
  const conn = await sshConnect(config.ssh);
  // 维护页开关（服务根目录 .maintenance 标记文件，按请求探测无需重启）：
  // 替换线上文件前开启——旧进程可能读到新旧混杂的文件，返回半成品页面；健康检查通过后关闭。
  // 状态变量声明在 try 之外，finally 里才能读到
  let maintenanceOn = false;
  let remoteChanged = false; // 本次是否已经改动线上文件（决定失败后是否保留维护页）
  try {
    await execRemote(conn, `mkdir -p "${config.serverDir}/logs"`);
    if (options.deployBackend || options.deployFrontend) {
      console.log('\n[维护] 开启「系统升级中」维护页');
      await execRemote(conn, `touch "${config.serverDir}/.maintenance"`);
      maintenanceOn = true;
    }
    if (options.deployBackend) {
      await upload(conn, archive, `${config.serverDir}/release.tar.gz`);
      console.log('\n[后端] 解压代码与处理依赖');
      // migrate 目录按文件名扫描执行：本地已删除或改名的脚本若残留在远端，
      // 会与新包里的脚本撞编号或被重复执行。解压前备份并清空该目录的 .cjs，失败时还原。
      const extract = [
        `cd "${config.serverDir}"`,
        'rm -rf .migrate-prev && mkdir -p .migrate-prev',
        'if [ -d server/database/migrate ]; then cp -a server/database/migrate/. .migrate-prev/ && rm -f server/database/migrate/*.cjs; fi',
        'if tar -xzf release.tar.gz && test -f server/src/index.js; then rm -f release.tar.gz; rm -rf .migrate-prev; else rm -f release.tar.gz; mkdir -p server/database/migrate; cp -a .migrate-prev/. server/database/migrate/; rm -rf .migrate-prev; exit 1; fi',
      ].join(' && ');
      remoteChanged = true; // 解压开始即视为线上已改动，之后失败保留维护页
      await execRemote(conn, extract);
      await upload(conn, envFile, `${config.serverDir}/server/.env`);
      await execRemote(conn, `chmod 600 "${config.serverDir}/server/.env"`);
      if (options.install) {
        await execRemote(conn, `cd "${config.serverDir}/server" && npm install --omit=dev --no-audit --no-fund`);
      } else {
        // 首次部署时依赖缺失会让后面的 init-db / migrate 连 mysql2 都加载不到，必须先补齐
        await execRemote(conn, `cd "${config.serverDir}" && if [ ! -d node_modules ] && [ ! -d server/node_modules ]; then echo "首次部署：安装生产依赖"; cd server && npm install --omit=dev --no-audit --no-fund || exit 1; fi`);
      }
      if (options.initDb) await execRemote(conn, `cd "${config.serverDir}" && node server/database/init-db.js`);
      console.log('\n[后端] 数据库备份与增量迁移');
      if (!options.migrate) {
        console.log('已明确跳过数据库备份和增量迁移');
      } else {
        const credentialsPath = await uploadDbCredentials(conn, config, dbCredentialsFile);
        try {
          // 首次部署时目标库不存在，先建库建表；已有库才需要迁移前备份
          if (!(await databaseExists(conn, config, credentialsPath))) {
            console.log(`数据库 ${assertDatabaseName(config)} 不存在，执行初始化（建库 + 建表 + 超级管理员）`);
            await execRemote(conn, `cd "${config.serverDir}" && node server/database/init-db.js`);
          } else if (!options.dbBackup) {
            console.log('已明确跳过迁移前备份');
          } else {
            await backupDatabase(conn, config, credentialsPath);
          }
          await execRemote(conn, `cd "${config.serverDir}" && node server/database/migrate.js`);
        } finally {
          await execRemote(conn, `rm -f ${shellQuote(credentialsPath)}`);
        }
      }
    }

    if (options.deployFrontend) {
      console.log('\n[前端] 更新静态资源入口');
      await upload(conn, frontendArchive, `${config.serverDir}/frontend-public.tar.gz`);
      remoteChanged = true;
      const extractFrontend = `cd "${config.serverDir}" && rm -rf server/public.previous && if [ -d server/public ]; then mv server/public server/public.previous; fi; if mkdir -p server/public && tar -xzf frontend-public.tar.gz -C server/public && test -f server/public/index.html; then rm -f frontend-public.tar.gz && rm -rf server/public.previous; else rm -f frontend-public.tar.gz; rm -rf server/public; if [ -d server/public.previous ]; then mv server/public.previous server/public; fi; exit 1; fi`;
      await execRemote(conn, extractFrontend);
      await upload(conn, frontendSsrArchive, `${config.serverDir}/frontend-ssr.tar.gz`);
      const extractSsr = `cd "${config.serverDir}" && rm -rf server/ssr.previous && if [ -d server/ssr ]; then mv server/ssr server/ssr.previous; fi; if mkdir -p server/ssr && tar -xzf frontend-ssr.tar.gz -C server/ssr && test -f server/ssr/entry-server.js; then rm -f frontend-ssr.tar.gz && rm -rf server/ssr.previous; else rm -f frontend-ssr.tar.gz; rm -rf server/ssr; if [ -d server/ssr.previous ]; then mv server/ssr.previous server/ssr; fi; exit 1; fi`;
      await execRemote(conn, extractSsr);
    }

    if (options.deployBackend || options.deployFrontend) {
      console.log('\n[服务] 重启并检查健康状态（SSR 需要加载新产物）');
      const runtimeEnv = isCdn ? `CDN_ORIGIN="${cdnHost}" ` : '';
      // 后台进程必须重定向 stdin，避免 SSH 通道一直等待；健康检查失败返回非零并输出日志
      // 没有 systemd 单元时的兜底：自己拉起并记 pid 文件
      const nohupStart = [
        `if [ -f logs/${config.title}.pid ]; then kill $(cat logs/${config.title}.pid) 2>/dev/null || true; fi`,
        `sleep 2`,
        `${runtimeEnv}nohup node server/src/index.js > logs/${config.title}.log 2>&1 < /dev/null & echo $! > logs/${config.title}.pid`,
        `disown 2>/dev/null || true`,
      ].join('; ');
      const restart = [
        `cd "${config.serverDir}"`,
        // server 是根 workspaces 子包，依赖可能提升到根目录，两个位置都要判断
        `if [ ! -d node_modules ] && [ ! -d server/node_modules ]; then echo "未检测到依赖，开始安装生产依赖"; cd server && npm install --omit=dev --no-audit --no-fund || exit 1; cd "${config.serverDir}"; fi`,
        // 交给 systemd 的机器用 systemctl 重启：开机自启、崩溃自动拉起，
        // 也避免 nohup 另起一个实例去抢同一个端口
        `if systemctl list-unit-files 2>/dev/null | grep -q "^${config.title}.service"; then echo "通过 systemd 重启服务"; systemctl restart ${config.title}; else ${nohupStart}; fi`,
        `for i in $(seq 1 15); do if curl -fsS http://127.0.0.1:${config.port}/api/health; then rm -f "${config.serverDir}/.maintenance"; echo ""; echo "健康检查通过，已关闭维护页"; exit 0; fi; sleep 2; done`,
        `echo "健康检查失败，最近 30 行日志：" >&2`,
        `tail -n 30 logs/${config.title}.log >&2`,
        `exit 1`,
      ].join('; ');
      await execRemote(conn, restart);
      maintenanceOn = false;
    } else {
      console.log('\n未变更运行服务');
    }
    console.log(`\n部署完成：https://${config.domain}`);
  } finally {
    // 维护页仍开着说明发布中途失败：已经改过线上文件时保留维护页（避免访客看到半成品），
    // 还没动线上文件（构建包上传失败等）则直接关闭，不影响线上服务
    if (maintenanceOn) {
      try {
        if (remoteChanged) {
          console.error(`\n[维护] 发布中途失败且线上文件已变更，维护页保持开启。修复后重新发布，或确认服务正常后手动执行：rm ${config.serverDir}/.maintenance`);
        } else {
          await execRemote(conn, `rm -f "${config.serverDir}/.maintenance"`);
          console.error('\n[维护] 发布失败，线上文件未变更，已关闭维护页');
        }
      } catch (cleanupError) {
        console.error(`\n[维护] 关闭维护页失败：${cleanupError.message}，请手动执行：rm ${config.serverDir}/.maintenance`);
      }
    }
    conn.end();
    fs.rmSync(deployDir, { recursive: true, force: true });
  }
}

main()
  .catch((error) => { console.error(`\n部署失败：${error.message}`); process.exitCode = 1; })
  .finally(() => rl.close());
