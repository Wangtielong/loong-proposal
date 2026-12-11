# Nano Banana 3 生图能力获取与零基础配置指南

> 本指南专为零基础室内设计师与业主编写。当 `scripts/env_check.mjs` 检测到尚未配置生图通道时，AI 必须用通俗友好的语言向用户介绍以下三种通用方式，协助用户选定最顺手的一种。

---

## 为什么这套空间提案需要 Nano Banana 3？

在本提案工作流中，3D 白模负责**精准锁死建筑尺度、墙体门窗与家具透视关系**，而 **Nano Banana 3（模型 ID：`gemini-nano-banana-3`）** 负责两件普通生图模型很难做好的事：
1. **严格锁死白模几何不跑偏**：把 16:9 人视角 3D 白模底图 + 你挑的 4~10 张沙发/木材/灯具/挂画参考图同时喂给它，它能在**分毫不改门洞、窗框和家具摆位**的前提下，渲染出建筑摄影级的 2K 日间效果图；
2. **日夜切换零跳帧**：以刚生成的日间效果图做底，一键转换出同一机位、同一套家具纹理的 2700K 暖光/蓝调夜景图，让网页汇报里的「白模俯冲 → 日间 → 夜景」丝滑叠化。

一套包含 3 个核心展示空间（日/夜共 6 张）+ 封面材质情绪片（4 张）的完整提案，大约只需生成 **10 ~ 15 张 2K 图片**。

---

## 在哪里可以获得 Nano Banana 3 的生图资源？（三种通用方式任选）

### 方式 A｜Google 官方直连通道（推荐有 Google 账号 / 海外支付卡的用户）

- **获取地址**：前往 **Google AI Studio**（`https://aistudio.google.com/apikey`）登录并创建 `GEMINI_API_KEY`（支持本地高清白模底图与多张本地软装参考图输入，稳定度最高）。
- **本地安全配置方法**（Key 只存在你自己电脑上，不会上传仓库）：
  ```bash
  mkdir -p ~/.config/loong-proposal
  echo 'GEMINI_API_KEY="粘贴你的Key"' >> ~/.config/loong-proposal/.env
  ```

---

### 方式 B｜任意第三方兼容 API 中转 / 聚合平台（适合无海外支付卡的用户）

如果你没有海外支付卡，可自行选用任意支持 `gemini-nano-banana-3`（兼容 Google Gemini 原生 API 格式）的第三方模型 API 聚合 / 中转平台，按量获取自己的 API Key 与接口地址（Base URL）：
- **本地安全配置方法**（写入 `~/.config/loong-proposal/.env`）：
  ```bash
  mkdir -p ~/.config/loong-proposal
  cat <<'EOF' >> ~/.config/loong-proposal/.env
  GEMINI_BASE_URL="https://你的中转平台域名/v1beta"
  GEMINI_API_KEY="粘贴你的Key"
  EOF
  ```
- 如果你的 AI Agent 本身已经装有你自己的生图 Skill 或生图 MCP，也可以直接告诉你的 Agent：「直接调用我现有的生图工具按 `renders_nb3/nb3_day_jobs.json` 跑图」。
- 配置完成后，重新运行 `node scripts/env_check.mjs` 显示 `✅ 已就绪` 即可全自动批量出图。

---

### 方式 C｜零代码「网页端手动生图」兜底模式（完全不配 API Key 也能跑通！）

如果你完全不想折腾 API Key，**本 Skill 依然可以 100% 帮你把网页提案跑通**！
1. 告诉 AI：「我选方式 C，手动生图」；
2. AI 会在 **Stage 3** 自动为你导出每个房间像素级对齐的高清 3D 白模底图（在项目的 `renders_nb3/*_base_16x9.png`），并自动生成一份保姆级中文操作清单 **`docs/manual-nb3-prompts.md`**；
3. 你只需打开任何你能用上的支持 Nano Banana 3 的网页界面（如 **Google AI Studio 网页版、Gemini 网页版或任意支持 Nano Banana 3 的在线生图工作台**），按清单提示：
   - 拖入白模底图 + 软装参考图；
   - 复制粘贴清单里写好的提示词，生成 `16:9` 图片；
   - 下载保存到清单指定的文件名（如 `renders_nb3/living_day_2k.jpg`）；
4. 告诉 AI「图放好啦」，AI 会立刻帮你装进 3D 交互网页并完成全套检验！

---

## 安全铁律（AI 与用户共同遵守）

- **严禁把任何 API Key 写进 `proposal.html`、`proposal.json` 或任何 `.js` 代码文件里**；
- 项目根目录下的 `.env` 已由 `init_proposal.mjs` 自动加入 `.gitignore`，切勿将含有密钥的文件推送到公开 GitHub 仓库。
