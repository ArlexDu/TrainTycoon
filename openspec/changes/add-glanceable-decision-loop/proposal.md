# Proposal: add-glanceable-decision-loop

> 中文名：一目了然交互改造（首屏焦点、阶段式信息、地图自解释、就地反馈）
> 性质：**纯表现层 / 交互层改造**，不改经营规则、数值与确定性。

## Why

v1 订单驱动核心已把玩法闭环跑通，但界面是「仪表盘式平铺」：所有信息同权重常驻，玩家看不出**现在该做什么**。实际运行 `serve.mjs`（5199）截图评审（1600×900）与代码核对的结果：

1. **首屏没有唯一焦点**。同一屏存在 4 个 `.primary` 橙色主按钮（`#launch-btn`、`#advance`、`#start-btn`、`#tut-next`），加上顶栏 6 个数值、右侧 5 个等权 `.panel`、6 项 `.legend`、常驻 `.map-hint`、居中 `#toast`、400px 教程浮层同时争夺注意力；字号集中在 10–13px，边框与配色相近，没有主次层级。
2. **核心链路被割裂**。`01 需求板 → 02 派车` 在 346px 可滚动 `.side` 内（5 个面板需滚动），确认动作却在底部 154px `.timeline`；「在途列车」在顶栏 `#stats`、`#fleet`、`#timeline-rows` 重复三处；`#clock` 与 `#map-sub` 的调试性长串文字挤在地图标题下方，与图例叠字。
3. **地图是一套要背的密码**。5px 产出色块 / 2.5px 需求圆点、5 种货色、6 项图例，形状差异极小且无文字，必须来回对照左下角图例和 `.map-hint`。已存在的 `#station-tip` hover 浮层（`src/ui.js:184-215`）用的是 `M5`、`+305`、纯图标等内部缩写，扛不起「自解释」的职责。
4. **教程在抢焦点而不是给焦点**。`src/tutorial.js:10-59` 的 8 步教程单步正文 100+ 字，`setFocus('#map')` 给整张地图加 3px 橙色 outline，浮层常驻左下压住地图与 `map-hint`，且 `tut-next` 需完成 `check` 才放行；开局屏 `.start-sub` 又是 4 行长说明 + 4 张各含 3 条加成的卡片，首屏需读上千字才能开始第一次操作。
5. **反馈不定位、禁用无解释**。成功/失败都走居中 2.2s 的 `toast()`；`#launch-btn` 变灰但 `e.reason` 仅在 `e.stops.length && !e.valid` 时渲染（`src/ui.js` 的 `renderDispatch()`），`buildPlan()` 提前返回的 `reason`（`src/game.js:338,340,364,389`）玩家看不到；`data-cancel`（丢弃货物）与 `#reset` 无二次确认；月度结算只改右侧滚动区里 05 面板的数字，「推进一月」的因果链不可见。

结论：**缺的不是信息，而是唯一的视觉焦点和一条明确的下一步**。目标是把认知负荷从「读仪表盘 + 背图例 + 过教程」降为「看主任务条 → 点唯一主按钮」，且信息一条都不丢（只改变默认可见性）。

## What Changes

- 新增 `#focus-bar`（顶栏与 `main` 之间的 44px 常驻条，非 fixed 浮层）：三步阶段条「① 接单 → ② 发车 → ③ 结算」+ 由 `Game.state` 纯派生的当前主任务文案 + 唯一主按钮 + 就地反馈位。
- 新增 `UI.focusTask(st)` 纯函数与 `renderFocus(st)`：定义 `accept / train / launch / fix / advance` 5 个 stage 及优先级，不新增游戏状态、不改 `src/game.js`。
- 把 `.primary` 收敛为「当前唯一主按钮」：按 stage 在 `#focus-action` / `#launch-btn` / `#advance` 之间切换，其余降为 `.mini`；教程与开局浮层作为独立层单独处理。
- 侧栏改阶段式折叠：5 个 `.panel` 保留 id 与 render 函数，按 stage 自动展开 1 个主面板 + 1 个次面板，其余只留 `panel-head`；支持用户手动展开/收起（pinned 优先）。
- 去重与层级：顶栏 6 项收敛为 3 项核心 + 折叠「更多」；`#fleet` 收成一行管理入口，`.timeline` 作为唯一在途进度视图；`#clock` / `#map-sub` / `#timetable-hint` 长文案移入信息折叠；建立字号层级与固定颜色语义。
- 地图自解释：`.legend` 默认折叠成「? 图例」，`#station-tip` 文案自然语言化（货种名、库存/月产、需 `棉 ×8 · 剩 2 月 · +305`），`.map-hint` 压到一句 ≤24 字短提示；`#overlay` 的 `pointer-events:none`、LOD、网格避让、`filterHit()` 全部不动。
- 决策可读性：需求板加表头与自然语言期限，紧急态加左侧色条；预估单改为「结论行 + 可折叠明细」，`e.reason` 无条件可见并同步到禁用按钮旁；3 处空态改成带动作的可点引导。
- 反馈就地化：`toast` 只承接错误并移到非遮挡位置，成功信息进 `#fb-last` 与顶栏资金上浮；推进一月后给出上月净利摘要并自动展开 05 面板；危险操作二次确认；补 `空格` / `Esc` 快捷键；`<1000px` 给宽度提示。
- 开局屏与教程精简：`.start-sub` 压到 1 行价值主张，默认预选基地使 `#start-btn` 可用，卡片只留 1 个差异点；`STEPS` 8 步 → 3 步、单步 ≤40 字、`focus` 指向具体元素、去掉整图 outline。

## Capabilities

### New Capabilities
- `focus-task-guide`：主任务条、stage 派生、三步阶段条、唯一主按钮与就地反馈位。
- `progressive-panels`：阶段式侧栏折叠、重复信息去重、字号与颜色语义层级。
- `self-explaining-map`：图例折叠、hover 浮层自然语言化、提示精简与信息折叠。
- `decision-readability`：需求板表头/期限、预估单结论与原因、可操作空态。
- `feedback-and-onboarding`：就地反馈、结算摘要、危险确认、快捷键、开局屏与教程精简。

### Modified Capabilities
- v1 的 `UI.renderAll()` 及各 `renderXxx()`、`bind()`、`toast()`、`showStationTip()`；`index.html` 顶栏/侧栏/地图浮层/开局屏/教程 DOM；`style.css` 全局视觉规范；`src/tutorial.js` 的 `STEPS`、`setFocus()`、`render()`；`docs/requirements-order-driven.md` §3.1–3.3 描述的图例与提示呈现方式（减噪三原则本身不变）。

## Impact

- 主要文件：`index.html`、`style.css`、`src/ui.js`、`src/tutorial.js`；`src/map.js` 最多只做 `#station-tip` 文案联动的调用点核对（现有 `map.on('mousemove')` 已调 `UI.showStationTip`，**不要求修改**）。
- **`src/game.js`、`data/network.js`、`data/national/*.json`、`vendor/` 不改**：不改任何公式、状态字段、`notify()` 协议、`advance()` 月度顺序、`buildPlan()` 的 `reason` 文案来源。
- 保持 ES5 风格 IIFE + `window` 单例、无框架/构建/依赖/持久化；渲染层只读 `Game.state`，仍由 `emit()` 被动刷新。
- 兼容硬约束：不破坏 `?base=` 调试/分享入口、`reset()`、教程「重看」、`auto` 自动运行（1600ms）、MapLibre 底图与 `realStationLabels()` 的 LOD/网格避让、`GameMap.setFilter()`、站点 hover/点击/列车跟随、`#station-tip` 边界定位逻辑。
- 依赖顺序：与 `add-ai-territory-contest` **无强依赖**，可独立实施；但 `specs/territory-ui` 的对手面板、事件列表、终局排名板会与本次侧栏折叠、图例折叠、反馈规范冲突。若两者并行，应先合入本 change 的布局与反馈约定，再让 v2 面板按 `.panel` 折叠协议接入。
- `specs/` 下 5 份均为 Delta Spec（`## ADDED Requirements`），因为仓库尚无 `openspec/specs/` 基线目录；每条 Requirement 内写明其替换的现有实现。

## Out of Scope
经营规则/数值/公式与确定性、AI 阵营与领土（v2）、存档/联机/排行榜、完整移动端适配与断点重排、MapLibre 样式源与底图配色、地图 LOD/标签避让/筛选算法重写、新增依赖或构建步骤、i18n、图案素材重绘（沿用现有 `assets/art/`）、组件化/虚拟 DOM 重构。

## Reference
- `docs/requirements-order-driven.md` §3「地图显示（防混乱为硬约束）」与 §4 交互流程：减噪三原则、L0/L1/L2、徽标规范、详情卡与需求板分工，本提案不推翻，只调整「常驻文字」的默认可见性。
- `openspec/project.md` §Global Singletons & Load Order / §Implementation Rules：脚本加载顺序、渲染层只读状态、不得全量铺文字。
- 本 change 的 `design.md`（D1–D12）与 `tasks.md`（7 组可执行清单）；验收以 `specs/` 下 5 份 delta spec 的场景为准。
- 评审依据：1600×900 下 `http://127.0.0.1:5199/` 与 `?base=east` 的实际界面截图（临时文件，不纳入仓库）。
