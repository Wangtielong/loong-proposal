<div align="center">

# Loong Proposal · 王铁龙 3D 交互空间提案 Skill

**承接 `cad-to-3d` 建筑白模，通过多轮主案级引导追问，一键升维生成可交互的 3D 室内设计方案汇报网页**

剥洋葱式平面推演 · 2D 原位生长 3D 与真实经纬度日照 · 全屋收纳飞出溯源 · 1:1 小人带路 + Nano Banana 3 日夜显影 · 3D 数字孪生与第一人称漫游

[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/License-PolyForm_Noncommercial_1.0.0-002FA7.svg)](LICENSE)
[![Three.js](https://img.shields.io/badge/Engine-Three.js_WebGL-1d1d1f.svg)](https://threejs.org/)
[![Nano Banana 3](https://img.shields.io/badge/Renderer-Nano_Banana_3_(2K)-002FA7.svg)](docs/nano-banana-setup.md)
[![Skill](https://img.shields.io/badge/Agent_Skill-Claude_Code_%7C_Antigravity_%7C_Cursor_%7C_Codex-002FA7.svg)](SKILL.md)

<br />

<img src="assets/hero_avatar_moodboard.jpg" alt="1:1 克莱因蓝小人扇形视野与右侧软装材质瀑布流联动" width="92%" />

</div>

---

## 这是什么？（与 `cad-to-3d` 的上下游关系）

最复杂的**平面布局、空间比例与动线关系**，AI 替代不了，依然由室内设计师自己把控。这套 Skill 真正做的，是把你用前置开源工具 **[Wangtielong/cad-to-3d](https://github.com/Wangtielong/cad-to-3d)** 生成好的 3D 建筑白模（`data/white.json`），升维成一套**业主一眼能看懂、完全没有翻 PPT 割裂感、还能亲自走进去逛完的网页端 3D 交互提案**。

更重要的是：**它不是一个「丢进去瞎猜一锅端」的 One-Shot 工具，而是一套专为零基础小白与不同能力大模型设计的「六关追问 + 硬门禁」引导系统**——AI 会先帮你给白模做体检抓硬伤、科普并检查 Nano Banana 3 生图通道、一步步用通俗选择题与你敲定动线方向、展示空间与 `50 / 35 / 15` 材质软装比例，画好平面走动视野图请你**二次确认**后，再严丝合缝渲染出整套交互提案：

| 全屋柜体抛物线飞出列队 · 悬停虚线溯源 | 镜头俯冲白模 · 1:1 显影 Nano Banana 3 实景 |
| :---: | :---: |
| <img src="assets/hero_storage_array.jpg" alt="全屋收纳柜体飞出分组列队与容积延米统计" width="100%" /> | <img src="assets/hero_nb3_daylight.jpg" alt="1:1 锁死白模透视生成的 2K 室内实景" width="100%" /> |

<div align="center">
  <img src="assets/hero_fp_night_tour.jpg" alt="右上角随时切入数字孪生与第一人称全屋日夜联动漫游" width="88%" />
</div>

---

## 核心能力与防呆设计一览

- **冻结通用数据驱动提案引擎（弱模型也不跑崩）**：复杂的 2D→3D 像素级对齐、镜头越顶俯冲（自动计算跟拍方位角防 180° 乱翻）、冬夏至天文太阳轨迹、抛物线收纳阵列与第一人称漫游全部封装在 `templates/js/w/proposal-app.js` 中。AI **无需手写任何 Three.js 运镜代码**，只需填好 `docs/proposal-brief.md` 与 `data/proposal.json`；
- **前置白模质量医生（`scripts/audit_white_model.mjs`）**：自动排查小白常见白模硬伤（厨卫被糊成实心水泥块、无门密室、全屋无窗、0 组收纳柜、家具穿墙重叠），用大白话告知风险并自动生成一键回炉修复指令，同时导出真实房间安全机位清单 `debug/space_inventory.json`，彻底杜绝模型手猜坐标；
- **苏格拉底式多轮追问 + 意向充足度门禁**：内置 [追问话术库](docs/socratic-interview-guide.md) 与结构化 [《空间提案总纲》模板](templates/proposal-brief.template.md)。当业主只给一句“现代简约”或参考图不足 4 张/空间时，强制继续追问墙顶地壳体、主家具与点睛材质，或辅助生成软装单品参考卡；
- **平面动线与小人走动视野图二次确认（`scripts/validate_proposal.mjs`）**：自动校验正交动线穿墙碰撞、机位面壁，并生成标有 **归家/私密/家政三条动线 + 1:1 小人漫游路线 + 蓝色扇形视野朝向** 的 `debug/proposal_plan_check.png`，看图拍板后再开画；
- **Nano Banana 3 双阶防跳帧生图 + 零代码手动兜底**：`scripts/export_dive_bases.mjs` 按俯冲落点 1:1 导出 `16:9` 白模底图；支持 Google 官方 API、任意自定义兼容 Gemini 格式的中转/聚合 API，以及**完全不配 API Key 的网页端手动传图兜底模式**（自动生成 `docs/manual-nb3-prompts.md`）。

---

## 跑出同款效果的 3 个真实前提（开源交底）

1. **前置 3D 白模地基必须先打扎实**：体块比例、门洞位置、窗台高度与收纳高柜必须先在 `cad-to-3d` 里抠准确——白模底子越准，Nano Banana 3 长出来的实景透视越稳；
2. **自备 Nano Banana 3（`gemini-nano-banana-3`）生图渠道**：整套方案约需生成 10~15 张 2K 素材（支持 Google AI Studio 官方直连、任意第三方兼容中转 API，或网页端手动传图，详见 [零基础获取与配置指南](docs/nano-banana-setup.md)）；
3. **模型建议**：虽然本仓库已将所有 3D 镜头翻转封装进冻结引擎、并用 5 道脚本门禁兜底普通模型，但若使用具备高思考强度的主流编程模型（如 Claude Opus / Sonnet、Gemini Pro、GPT-5 等），在审美追问与材质提示词润色上体验会更细腻流畅。

---

## 4 步零基础上手

### 1. 安装两个配套 Skill（白模 + 空间提案）

```bash
# 1) 如果还没装前置「CAD 转 3D 白模」Skill：
git clone https://github.com/Wangtielong/cad-to-3d.git ~/.claude/skills/cad-to-3d

# 2) 安装本仓库「Loong Proposal 3D 交互空间提案」Skill：
git clone https://github.com/Wangtielong/loong-proposal.git ~/.claude/skills/loong-proposal
```

> 同样兼容 **Antigravity / Cursor / Codex / OpenCode** 等所有支持 `SKILL.md` 的 AI Agent 工具。

### 2. 准备好你的白模目录与（可选）软装意向图

确认你已通过 `cad-to-3d` 生成了包含 `data/white.json` 的项目文件夹；手头如果有小红书 / Pinterest 收藏的沙发、木材、灯具或氛围参考图，也可以放在旁边备用（没有也没关系，AI 会一步步带你选并用 Nano Banana 3 补齐）。

### 3. 发一句话启动引导式共创

```text
请使用 loong-proposal Skill，读取 ./我的白模项目/ 目录，带我一步步制作 3D 交互空间网页提案。
先帮我检查环境、Nano Banana 3 生图通道和当前白模的质量，每一步都先问我确认再往下走。
```

### 4. 跟着 AI 完成 6 关问答，本地直开汇报网页

AI 会依次带你完成：**环境与生图交底 → 白模体检 → 动线与展示空间确认 → 分空间材质软装共创 → 看平面走动图二次确认 → 生成 2K 日夜实景与全章节零报错巡检**，最后启动本地服务直开 `proposal.html`！

---

## 仓库目录结构

```text
.
├── SKILL.md                             # AI Agent 核心入口（7 条防呆铁律 + 6 关单步停顿追问工作流）
├── README.md                            # 本说明文档
├── LICENSE                              # PolyForm Noncommercial License 1.0.0
├── docs/
│   ├── nano-banana-setup.md             # 小白零基础获取与配置 Nano Banana 3 生图资源指南（含手动兜底）
│   ├── white-model-doctor.md            # 白模常见不合常理硬伤排查与回炉优化话术手册
│   ├── socratic-interview-guide.md      # 业主/设计师多轮追问模板与「四维意向充足度」判定标准
│   └── nb3-prompt-formula.md            # Nano Banana 3 室内 1:1 锁白模双阶防跳帧生图配方
├── scripts/
│   ├── env_check.mjs                    # 门禁 0：Node/浏览器与 Nano Banana 3 生图通道自动探测
│   ├── audit_white_model.mjs            # 门禁 1：白模 12 项合理性体检 + 房间/门/安全机位自动提取
│   ├── init_proposal.mjs                # 无损挂载冻结提案渲染壳与《空间提案总纲》模板
│   ├── validate_proposal.mjs            # 门禁 2：总纲完整性 + 正交动线穿墙碰撞校验 + 2D 走动视野核对图生成
│   ├── export_dive_bases.mjs            # 门禁 3：按俯冲落点 1:1 导出 16:9 白模底图 + 自动生成日夜任务单
│   ├── nb3_gen.mjs                      # 零依赖 Nano Banana 3 批量生图脚本（支持官方 Gemini API 及自定义中转地址）
│   ├── capture_qa.mjs                   # 门禁 4：全章节 + 数字孪生无头 Chrome 零报错巡检截图
│   └── serve.mjs                        # 零依赖本地静态预览服务器
├── templates/
│   ├── proposal.html                    # 冻结的通用 3D 空间提案交互页（自适应任意展示空间数量）
│   ├── proposal-brief.template.md       # 结构化《空间提案总纲》填空模板
│   ├── css/model.css                    # 建筑画廊极简 UI 样式
│   ├── js/                              # 冻结的 Three.js 数据驱动提案引擎（含 proposal-app.js / avatars.js / interior-detail.js）
│   └── schema/                          # data/proposal.json Schema 规范与完整示例
└── assets/                              # 脱敏成品展示图
```

---

## 提案网页交互与快捷键

| 操作 / 按键 | 提案汇报模式 | 数字孪生自由看模模式（右上角切换） |
| :---: | :--- | :--- |
| `鼠标左键点击 / 滚轮` | 顺滑推进 / 回退汇报章节 | 左键旋转视角（或切换平移模式拖拽） |
| `→ / ↓ / Space / Enter` | 下一章节 | 按住 `Space` 临时切换左键平移拖拽 |
| `← / ↑ / Backspace` | 上一章节 | `ESC` 一键返回刚才的汇报章节 |
| `N` | 切换白模日间 / 夜间四通道暖光 | 切换全屋日间 / 2700K 夜间建筑暖光 |
| `C` | 开合全屋窗帘 | 开合全屋窗帘（也可直接点击 3D 门扇/窗帘单独开合） |
| `F` / `P` | 收纳章节按 `F` 切换「原位 / 飞出阵列」 | 数字孪生下按 `P` 开启/关闭「第一人称小人全屋漫游」 |

---

## License / 授权声明

本项目采用 **[PolyForm Noncommercial License 1.0.0](LICENSE)**（非商用源码可用协议）发布：

- **允许（Permitted）**：欢迎个人下载、学习、研究、测试及非商业性质的体验与分享（分发时须保留本协议及下方版权声明）。
- **禁止（Not Permitted）**：**严禁任何形式的商业使用**，包括但不限于二次开发后售卖、商业项目/外包交付盈利，或由企业、第三方平台封装集成至商业产品 / SaaS 服务中牟利。
- **商业授权（Commercial Licensing）**：如需用于商业用途、企业内部/平台集成或定制合作，请通过 GitHub 联系仓库作者获取商业授权。

```text
Required Notice: Copyright (c) 2026 Wangtielong / Loong-Proposal Contributors (https://github.com/Wangtielong/loong-proposal)
```
