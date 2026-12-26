import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

import { checkDirectory, format as formatUndefErrors } from './scripts/check-undef.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * 构建前检查未定义的变量：打包工具不查这类错误，带病的代码也能构建成功，上线后在渲染时报错白屏。
 * 构建时发现问题直接让构建失败；本地开发（vite dev）只在启动时提示，不阻塞调试。
 */
function checkUndef(command) {
  return {
    name: 'battery:check-undef',
    buildStart() {
      const errors = checkDirectory(path.resolve(dirname, 'src'));
      if (!errors.length) return;
      const detail = formatUndefErrors(errors);
      if (command === 'serve') this.warn(`[check-undef] 发现 ${errors.length} 处未定义的变量（发布前必须修复）：\n${detail}`);
      else this.error(`[check-undef] 发现 ${errors.length} 处未定义的变量，上线后会白屏，已中止构建：\n${detail}`);
    },
  };
}

export default defineConfig(({ command, mode, isSsrBuild }) => {
  const envFile = path.resolve(dirname, `../config/build-env-config/${mode}.env`);
  const env = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
  const isCdnBuild = command === 'build' && env.BUILD_TYPE === 'CDN';
  const cdnHost = (env.VITE_CDN_HOST || '').replace(/\/+$/, '');
  const cdnPrefix = (env.VITE_CDN_PREFIX || '').replace(/^\/+|\/+$/g, '');
  if (isCdnBuild && (!cdnHost || !cdnPrefix)) {
    throw new Error('CDN 构建缺少 VITE_CDN_HOST 或 VITE_CDN_PREFIX');
  }
  // CDN 静态资源按构建日期分目录（可用 CDN_ASSETS_DATE 覆盖，例如 hotfix 复写同一目录）。
  // 优先读进程环境变量：发布脚本给客户端与 SSR 两次构建锁定同一个日期，避免跨零点落到两个目录
  const assetsDate = (process.env.CDN_ASSETS_DATE || env.CDN_ASSETS_DATE || new Date().toISOString().slice(0, 10).replace(/-/g, '')).replace(/^\/+|\/+$/g, '');

  // 固定内容的静态图片（支付 / 客服二维码等）：地址必须稳定，不带日期、只带内容哈希，内容不变地址不变，
  // 外部（公众号、印刷物料等）可以直接引用。
  const STATIC_IMAGE = /\.(png|jpe?g|gif|webp|svg|ico)$/;

  return {
    base: isCdnBuild ? `${cdnHost}/${cdnPrefix}/` : '/',
    plugins: [react(), checkUndef(command)],
    ssr: { noExternal: true },
    server: {
      port: 5173,
      proxy: {
        // 只转发 /api/… 接口请求，用正则做前缀匹配。不能写 '/api'：那样前端路由 /api-tokens 也会被转发给后端，
        // 后端兜底返回 dist 里的 CDN 构建页面并带 CSP 头，本地刷新会白屏
        '^/api/': 'http://127.0.0.1:7201',
        '/uploads': 'http://127.0.0.1:7201',
      },
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      // JS / CSS 每次构建都会变，CDN 构建按日期子目录归档（…/assets/20261102/xxx.js），便于回滚。
      // 客户端与 SSR 构建必须一致：首屏 HTML 里的资源地址由 SSR 产物生成并直接指向 CDN，
      // 而上传到 CDN 的只有 client/dist，两边目录不一致时首屏会引用一个从未上传的地址（404）
      assetsDir: isCdnBuild ? `assets/${assetsDate}` : 'assets',
      rollupOptions: {
        output: {
          // 注意：一旦自定义 assetFileNames，Vite 不再自动拼接 assetsDir，非图片资源（CSS）要自己写回日期目录
          assetFileNames: (asset) => {
            const name = asset.names?.[0] || asset.name || '';
            return STATIC_IMAGE.test(name)
              ? 'assets/[name]-[hash][extname]'
              : `${isCdnBuild ? `assets/${assetsDate}` : 'assets'}/[name]-[hash][extname]`;
          },
        },
      },
    },
  };
});
