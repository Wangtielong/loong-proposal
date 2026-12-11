# Nano Banana 3 室内 1:1 锁白模生图配方（Day & Night 双阶防跳帧法）

要在网页端实现 **「镜头越过小人头顶俯冲进 3D 白模 → 严丝合缝原地溶解为 2K 日间实景 → 零跳帧叠化切换至 2K 夜景」** 的视觉奇观，调用 `scripts/nb3_gen.mjs` 时必须遵守以下两条工业级配方。

---

## 一、核心原则：奥卡姆白模 + 双阶参考锁死

1. **白模只保留真实建筑与家具大体块**（`templates/` 已自动内置平顶吊顶封板、8cm 踢脚线与窗帘盒）：不要往白模里塞繁琐的护墙板窄缝或画框线，把材质肌理、织物褶皱、灯具造型与挂画留给 Nano Banana 3。
2. **日间图（Stage A）**：`Image 1` 必须是 `export_dive_bases.mjs` 导出的 **`16:9` 人视角白模底图**，`Image 2..N` 是与业主确认的该空间软装/材质参考图。
3. **夜景图（Stage B）**：**必须在日间图生成并目视确认无误后再跑！** `Image 1` 传**刚刚生成的日间实景图**，`Image 2` 传**白模底图**。这样生成的夜景图，连木纹走向、沙发抱枕褶皱、挂画笔触都与日间图 **100% 像素级一致**，网页端日夜切换时丝滑如真实调光！

---

## 二、日间 2K 实景提示词结构（50 / 38 / 12 空间权重法）

`scripts/export_dive_bases.mjs` 已按此结构自动生成 `renders_nb3/nb3_day_jobs.json`，你可根据用户讨论的具体单品细节进一步打磨英文描述：

1. **几何与镜头绝对锁死声明（STRICT GEOMETRY & CAMERA LOCK）**
   - 明确声明 `Image 1 is absolute ground truth`：保持完全一致的机位、焦距 FOV、视平线高度、垂直建筑线条、墙体转折、吊顶高度、窗框分格与每一件家具的落位轮廓，严禁增删或挪动墙体门窗与主家具。
2. **第一层级：50% 建筑壳体大基调（PRIMARY ARCHITECTURAL SHELL）**
   - 墙面、平顶、地板材质、窗框金属色与窗外自然树冠/天光景深（保持大面克制留白，避免杂乱线条）。
3. **第二层级：38% 核心主家具与柜体（MAJOR FURNITURE ANCHORS）**
   - 将参考图 `Image 2..K` 一对一指定到白模底图中的具体位置（例如：`Right-side long straight sofa (strictly in Image 1's right sofa position): exact oatmeal-taupe suede low sculptural sofa from Image 3...`）。**一对一指派位置**是防止 AI 把床头柜和沙发张冠李戴的关键！
4. **第三层级：12% 灯具与艺术品点睛（RESTRAINED LIGHTING & ARTWORK ACCENTS）**
   - 指定主吊灯、壁灯、地毯和点睛油画的位置与克制比例（切忌塞满小摆件，保持建筑画廊级呼吸感）。
5. **建筑摄影机与光线质感（LIGHTING & PHOTOGRAPHY）**
   - `Hasselblad medium-format architectural camera with tilt-shift lens, dead-vertical walls, authentic soft contact occlusion, zero CGI gloss, zero clutter.`

---

## 三、封面情绪意识流大片配方（`assets/cover_mood/`）

首页封面不需要画完整大房间，而是生成 **4 ~ 6 张 `16:9` `2K` 建筑材质与光影微距静物大片**（呼应本案 5 色材质条）：
- **第 1 张（壳体光影）**：斜阳穿过树影投射在暖砂微水泥/肌理墙角上的温柔明暗过渡；
- **第 2 张（木石交接）**：浅色拉丝白橡木与多孔天然米色洞石的极简建筑收口微距；
- **第 3 张（织物微风）**：晨光透过亚麻纱帘洒在橡木地板上的柔和丁达尔微风感；
- **第 4 张（色彩点睛）**：与室内点睛挂画或砖红/草绿羊毛肌理呼应的艺术局部特写。
- **构图铁律**：画面中央保持适度柔和明度与呼吸留白，以便封面正中央的思源宋体克莱因蓝案名与 Slogan 清晰浮现、不撞花背景。
