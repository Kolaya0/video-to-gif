# 视频转 GIF

纯浏览器端处理，视频不上传服务器。

## 部署到 GitHub Pages

1. 在 GitHub 上新建仓库，把本项目推上去（需包含 `package-lock.json`）。
2. 打开仓库 **Settings → Pages**。
3. **Build and deployment** 里 **Source** 选 **GitHub Actions**（不要选 Branch）。
4. 推送任意提交到 `main` 或 `master` 分支，或手动运行 **Actions → Deploy to GitHub Pages → Run workflow**。
5. 部署完成后，站点地址一般为：

   `https://<你的用户名>.github.io/<仓库名>/`

若本地构建想模拟线上路径，可执行：

```bash
set VITE_BASE_PATH=/你的仓库名/
npm run build
npx vite preview
```

（PowerShell 用 `$env:VITE_BASE_PATH="/仓库名/"; npm run build`）
