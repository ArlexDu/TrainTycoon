# Tasks: add-glanceable-decision-loop

> 前置条件：v1 订单驱动核心已落地；工作区当前含未提交改动（像素图标 + `#station-tip` hover 浮层），**以工作区现状为准，不要按 git HEAD 或旧版 `#station-detail` 实现**（见 `design.md` D0）。
> 每组按顺序执行；同一组内可并行。全程保持 ES5 风格 IIFE + `window` 单例，`src/game.js` / `data/` / `vendor/` 不改。

## 1. 骨架与视觉规范（先做，后续各组依赖）
- [ ] 1.1 `index.html` 在 `</header>` 与 `<main>` 之间插入 `#focus-bar`（`#fb-steps`、`#fb-title`、`#fb-hint`、`#focus-action`、`#fb-last`、`ⓘ 信息` 按钮与 `#more-stats` 容器、`#viewport-hint`）；保留所有现有 id / `data-*`。
- [ ] 1.2 `index.html` 给 `.legend` 包一层 `#legend-toggle`（`? 图例`）；给 5 个 `.panel` 加 `data-panel` / `data-stage`，`.panel-head` 加 `tabindex="0"` / `role="button"` / `aria-expanded`。
- [ ] 1.3 `index.html` 缩短 `.map-hint`（≤24 字）与 `#timetable-hint`；把 `#map-sub` 从 `.map-title` 移到 `#more-stats` 内，`.map-title` 只留短标题。
- [ ] 1.4 `index.html` 开局屏 `.start-sub` 改成 1 行价值主张，新增 `#start-help` 折叠承接原说明；教程浮层结构不变（宽度/位置在 CSS 改）。
- [ ] 1.5 `style.css` 顶部加 `--fs-*` 字号层级变量与颜色语义注释；中文正文优先系统无衬线、数字保留等宽；顶栏关键数值与 `#fb-title` ≥18px；`.primary` 降级样式 `.btn-soft`、`.fb-pulse`、`.panel.collapsed`、`.panel-head.current`、`.focus-bar`、`.fb-steps`、`.fb-last`、`.est-verdict`、`.est-detail`、`.orders-head`、`.launch-reason`、`.running`、`#viewport-hint` 补齐样式。
- [ ] 1.6 `style.css` 把 `#toast` 从地图正中移到右下非遮挡位（避开 `.map-tools` / `.map-hint`），保留 `.toast.show` / `.toast.err`；`.tut-focus` 改 2px 内发光 + 三角指示；`.tutorial` 宽 400→320 并调整 `bottom`。

## 2. 主任务条与唯一主按钮（核心）
- [ ] 2.1 `src/ui.js` 新增纯函数 `focusTask(st)`，按 `design.md` D2 的优先级返回 `{stage, step, title, hint, targetSel, actionId, actionText, tone}`；`G.estimate()` 在 `renderAll` 内只算一次并复用给 `renderDispatch()`。
- [ ] 2.2 `src/ui.js` 新增 `renderFocus(st)` 渲染三步阶段条、标题、hint、动作按钮；在 `renderAll(st)` 末尾调用，不触发 `emit()`、不写 `Game.state`。
- [ ] 2.3 实现唯一主按钮切换协议（`accept/train/fix` → `#focus-action`；`launch` → `#launch-btn`；`advance` → `#advance`），`#tutorial` 可见时 `#focus-bar` 进 `.is-muted`；其余按钮降 `.mini`/`.btn-soft` 但保持可点。
- [ ] 2.4 实现 `UI.focusAction()` 与 `data-focus-target` 委托：`scrollIntoView` 带存在性保护、目标加 1.2s `.fb-pulse`；`train` 额外定位 `#train-choice`；不修改状态。
- [ ] 2.5 `toast(msg, isErr)` 改造：`isErr` 走红框角落 toast；成功写 `#fb-last` + 顶栏 `#cash-float` 上浮动画；`Game.notify()` 协议不动。

## 3. 阶段式侧栏与去重
- [ ] 3.1 `src/ui.js` 新增 `syncPanels(task)` 与闭包内 `pinned = {}`；按 step 展开主/次面板（step1 `orders`+`dispatch`、step2 `dispatch`+`orders`、step3 `ledger`+`stations`），其余 `.collapsed` + `.panel-body.hidden`，主面板 `.panel-head.current`。
- [ ] 3.2 `.panel-head` 点击与 `Enter`/`Space` 键盘展开收起，维护 `aria-expanded` 与 pinned；`reset()` / 开局时清空 pinned；确保空格不误触发推进一月。
- [ ] 3.3 `renderStats()` 顶栏只留 `资金`/`月份`/`本月净利`，其余 3 项与 `#clock`、`#map-sub` 全文移入 `#more-stats` 并在 `renderAll` 同步刷新；`ⓘ 信息` 可展开。
- [ ] 3.4 `#fleet` 收成一行「在途 N 列 · 管理 ⌄」，展开后保留 `data-follow` / `data-cancel`；`renderTimeline()` / `updateTicks()` 不改，`#timeline-rows` 为唯一进度视图。
- [ ] 3.5 `#auto` 切换时加/去 `.running` 状态并改文案「■ 停止自动」；`reset()` 的计时器清理与 `hideStationTip()` 保持。
- [ ] 3.6 `#viewport-hint` 在 `innerWidth < 1000` 时显示并在 `resize` 更新；不动 `min-width:960px` 与 `overflow:hidden`。

## 4. 地图自解释
- [ ] 4.1 `src/ui.js` 的 `bind()` 增加 `#legend-toggle` 切换 `.legend.open`，展开状态存闭包；首次开局由教程第 1 步自动展开一次，之后服从玩家选择。
- [ ] 4.2 `showStationTip(id,x,y)` 文案自然语言化：图标 + `N.cargo[id].name`、`库存 X/Y · 每月 +Z`、`需 {货种} ×{qty} · 剩 N 月 · +{reward}`（≤0 → 「本月到期」）、`tip-foot` 价签带 `+`；`M5` / 裸数字 / `short` 不得作为唯一信息。
- [ ] 4.3 保持 `tipId` 缓存、边界裁剪、`pointer-events:none`、`.hidden` 切换与 `hideStationTip()`；**不修改** `src/map.js` 的 `mousemove/mouseout/click` 调用点、`#overlay` 属性、`stations()` LOD、`used[key]` 避让、`badge()`、`filterHit()`、`setFilter()`。
- [ ] 4.4 `ⓘ 信息` 与 `? 图例` 的文案分工核对：6 项图例语义仍与 `badge()` / `stations()` 一致，`map-hint` 与 `#timetable-hint` 短句不重复。

## 5. 决策可读性
- [ ] 5.1 `renderDemandBoard()` 加 `.orders-head` 表头；`title` 带完整货种名；`M{due}` → `剩 N 月` / 「本月到期」；报酬加 `+`；`.urgent` 加 3px 左侧色条；条数与截止月排序不变。
- [ ] 5.2 `renderDispatch()` 的 `#estimate` 改「`.est-verdict` 结论行 + `.est-detail` 可折叠明细」；明细默认收起，点「明细 ⌄」展开，6 行数值与改造前一致。
- [ ] 5.3 `e.reason` 在 `!e.valid && e.reason && st.draft.orderIds.length` 时无条件可见，并同步 `#launch-btn.title` 与新增 `#launch-reason`（`index.html` 补节点）；`launch-btn.disabled` 与「确认发车（成本 X）」保留。
- [ ] 5.4 三处空态（`#draft-orders`、`#estimate`、`.timeline-rows`）改为带 `data-focus-target` 的可点引导，复用 2.4 的滚动 + 高亮；不产生状态变化与 toast。

## 6. 反馈、开局屏与教程
- [ ] 6.1 `renderAll()` 内用闭包 `lastMonth` 比较 `st.month`，月度变化时写 `#fb-last`「上月净利 +X · 交付 N 笔 · 维护 -Y」并临时展开 `ledger` 面板；不新增模态/定时器，自动运行时自然覆盖。
- [ ] 6.2 `bind()` 内为 `data-cancel` 与 `#reset` 加 `window.confirm(...)`（明确后果，取消直接 return）；保留 `G.cancelTrip()` / `G.reset()` 原行为与计时器清理。
- [ ] 6.3 `document.keydown` 加快捷键：`空格` = `G.advance()`（排除输入/选择/按钮/`.panel-head`/`.tabs` 焦点与模态开局屏）、`Esc` 逐层关闭图例 / 信息折叠 / 教程；仅实际处理时 `preventDefault()`。
- [ ] 6.4 `src/tutorial.js` 的 `renderBaseCards()` 默认预选（IP 推荐可用优先，否则第一张预设卡）、`#start-btn` 默认可用并显示基地名、卡片只留 `b.lines[1]` 一条差异点、选中后 `#start-info` 展示完整加成；`#start-help` 折叠可展开；`begin()` / `initIpBase()` / `initSearch()` / `?base=` 路径不变。
- [ ] 6.5 `STEPS` 8 → 3 步（① 接单发车 ② 推进结算 ③ 扩张升级），单步 `body` ≤40 字，`focus` 指向 `#demand-board` / `#advance` / `#city-shop`，移除 `focus:'#map'`；只给第 1 步设 `check`，`checkProgress()` / `snapshotState()` / `tut-next.disabled` / `tutorial-btn` 协议保留。
- [ ] 6.6 `render()` 的 `tut-step` 由 `STEPS.length` 动态生成（不再写死 `01 / 08`）；核对 `setFocus()` 不产生整图 outline，教程浮层不压 `.map-hint`。

## 7. 验证与回归
- [ ] 7.1 对照 `specs/` 下 5 份 delta spec 的每个 Scenario 逐条自测（`focus-task-guide` / `progressive-panels` / `self-explaining-map` / `decision-readability` / `feedback-and-onboarding`），并核对 `design.md` D1–D12 的不变量。
- [ ] 7.2 可用性验收：1600×900 下打开 `http://127.0.0.1:5199/`，不看教程也能在 30 秒内完成「接一条需求 → 发车 → 推进一月」；主界面同屏 `.primary` 恒为 1 个；地图左上角无叠字；hover 任一已解锁站的浮层不依赖图例即可读懂。
- [ ] 7.3 回归 v1：需求生成/到期/交付、装载分配与 `buildPlan()` 的全部 `reason`、列车等级车厢数、站点解锁与 `byDirection()`、`?base=&z=&lng=&lat=`、`reset()`、教程重看/跳过、`auto` 自动运行 1600ms、`GameMap.setFilter()`、站点 hover/点击/列车跟随、`#station-tip` 边界定位、MapLibre 底图与 LOD/网格避让、`renderTimeline()` + `updateTicks()`。
- [ ] 7.4 长跑 30 月自动运行：无异常、无定时器堆积、无面板状态错乱、无徽标重叠、顶栏与 `#more-stats` 数值一致；确认全库无 `Math.random`，同开局同操作序列结果一致。
- [ ] 7.5 确认 `src/game.js`、`data/`、`vendor/` 未被修改；无新增依赖/构建步骤；`read_lints` 无新增错误；`git diff` 只涉及 `index.html`、`style.css`、`src/ui.js`、`src/tutorial.js` 与本 change 的 `openspec/` 文档。
