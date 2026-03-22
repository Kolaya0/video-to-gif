import { defineConfig } from 'vite';

// GitHub Pages 项目站地址为 /<仓库名>/，构建时由 CI 注入 VITE_BASE_PATH；本地开发用默认 /
const raw = process.env.VITE_BASE_PATH;
const base =
  !raw || raw === '/'
    ? '/'
    : `/${String(raw).replace(/^\/+|\/+$/g, '')}/`;

export default defineConfig({
  base,
});
