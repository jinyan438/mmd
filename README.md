# MiniMax H3 Director Canvas

基于 React、TypeScript 和 React Flow 的节点画布，通过本地 ComfyUI 工作流生成视频。支持图片、视频、音频素材、提示词节点及生成结果预览。

## 开始使用

安装 Node.js 和 npm，并准备包含 H3 Director 工作流所需节点与模型的 ComfyUI 环境。

```sh
npm ci
npm run dev
```

打开 <http://localhost:5173>。后端默认运行在 <http://127.0.0.1:3456>，ComfyUI 默认地址为 <http://127.0.0.1:8188>，可在应用设置中修改。

## 构建与运行

```sh
npm run build
npm start
```

打开 <http://127.0.0.1:3456>。Windows 下安装依赖后，也可双击 `start.bat` 启动。

```sh
npm run typecheck
```

以上命令检查前端、后端与脚本的 TypeScript 类型。

## 本地数据

上传素材、生成视频、画布项目与设置保存在 `data/` 中，运行时会自动创建目录。`data/`、`node_modules/` 和 `dist/` 不提交到 Git；默认工作流位于 `server/workflows/H3Workflow.json`。
