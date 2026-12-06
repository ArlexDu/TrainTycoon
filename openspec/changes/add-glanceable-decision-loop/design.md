# Design: add-glanceable-decision-loop

## D0. 基线（实施前必读）
工作区含一批未提交改动，当前真值为：`index.html` 有 `#station-tip`（`class="station-tip hidden"`）、**没有** `#station-detail`；`src/ui.js` 导出 `{ init, toast, showStationTip, hideStationTip }`，有 `cargoIcon()` / `trainIcon()` / `showStationTip(id,x,y)` / `hideStationTip()` / `renderAll()` / `bind()`；`src/map.js` 的 `map.on('mousemove')` 已调用 `global.UI.showStationTip(hover, clientX, clientY)`；`style.css` 有 `.cargo-icon/.train-icon/.station-tip/.tip-*` 样式。教程 `src/tutorial.js` 仍是 8 步 `STEPS`。**不要按旧版的 `#station-detail` / `showStationDetail` 实现，也不要重写 hover 浮层机制。**

## D1. 单一真值：focusTask 是纯派生，不新增状态
在 `src/ui.js` 内新增 `function focusTask(st)`，只读 `st`、`G.estimate()`、`G.allDemands()`、`G.fleetById()` 等现有 API，返回
`{ stage, step, title, hint, targetSel, actionId, actionText, tone }`。
**不写 `Game.state`、不加字段、不在 `src/game.js` 加观察者、不缓存跨月状态**（唯一允许的 UI 局部记忆是面板 pinned、图例展开、上月 month 比较值，均在 `src/ui.js` 闭包内，随 `reset()` 清空）。
`renderAll(st)` 末尾调用 `renderFocus(st)`；`renderFocus` 只操作 `#focus-bar` 与按钮 class，不触发 `emit()`，避免观察者回环。

## D2. stage 优先级（固定顺序，不得自行发挥）
```
e = G.estimate()                     // 每次 renderAll 一次即可，renderDispatch 复用同一结果
if (st.draft.orderIds.length) {
    e.valid                          -> 'launch'  （step 2）
    e.reason === '需要一列空闲列车'   -> 'train'   （step 2）
    else                             -> 'fix'     （step 2，hint = e.reason）
} else if (st.trips.length)            -> 'advance' （step 3）
  else if (G.allDemands().length)      -> 'accept'  （step 1）
  else                                 -> 'advance' （step 3，hint 提示刷新订单池）
```
`step` 映射三步阶段条 `① 接单 → ② 发车 → ③ 结算`：`accept`→1，`train/launch/fix`→2，`advance`→3。
`fix` 不是错误弹窗：主任务条显示 `e.reason` 与一个「去修正」入口（按 reason 指向需求板 / 列车选择 / 商店），玩家始终知道卡在哪一步。
`tone` 取 `normal | good | warn`：`launch`/`good` 用青色结论，`fix`/`warn` 用红色，其余 normal。

## D3. 唯一主按钮的切换协议
- 新增 `#focus-action`（在 `#focus-bar` 内）；`accept / train / fix` 阶段它是唯一 `.primary`，点击执行 `UI.focusAction()`：滚动 `targetSel` 进视口（`scrollIntoView({block:'nearest'})`，ES5 环境注意该 API 在 Chromium 可用，需做 `if (node.scrollIntoView)` 保护）+ 给目标加 1.2s 的 `.fb-pulse` 高亮；`train` 额外定位 `#train-choice`。
- `launch` 阶段：唯一 `.primary` 为 `#launch-btn`，`#focus-action` 隐藏；`advance` 阶段：唯一 `.primary` 为 `#advance`，`#focus-action` 隐藏。
- 其余按钮（`#auto`、`#tutorial-btn`、`#reset`、`#tut-next`、`#start-btn`）统一为 `.mini` / `.btn-soft`；**开局屏与教程是独立浮层（z-index 50/45），其主按钮不计入主界面主按钮数**，但为避免同屏双橙：教程显示时（`#tutorial` 不含 `.hidden`）主任务条进入 `.is-muted` 信息态（不显示 `.primary`，仅显示阶段与文案）。
- 保留所有现有 id、`data-*` 属性与 `bind()` 事件委托，只切换 class 与文案；不得因「唯一主按钮」禁用或隐藏玩法按钮。

## D4. `#focus-bar` 的位置与结构
插在 `</header>` 与 `<main>` 之间，`#app` 的 flex 列里：
```
<div id="focus-bar" class="focus-bar">
  <span class="fb-steps" id="fb-steps"></span>      <!-- ① 接单 → ② 发车 → ③ 结算 -->
  <span class="fb-title" id="fb-title"></span>      <!-- 当前主任务，14–18px -->
  <span class="fb-hint"  id="fb-hint"></span>       <!-- 一句原因/补充，≤30 字 -->
  <button id="focus-action" class="primary"></button>
  <span class="fb-last"  id="fb-last"></span>       <!-- 就地反馈 / 上月净利摘要 -->
</div>
```
`height:44px; flex:none`；`main` 仍 `flex:1`，`.timeline` 仍 154px。1600×900 下 `main` 可用高度约 646px，不挤压地图底图与 overlay 重投影。不使用 `position:fixed`，避免遮挡；不新增模态层。

## D5. 侧栏阶段式折叠（保留 DOM 与渲染函数）
- 每个 `.panel` 加 `data-panel="orders|dispatch|stations|upgrade|ledger"` 与 `data-stage="1|2|3|4|5"`；`.panel-head` 加 `tabindex="0"`、`role="button"`、`aria-expanded`。
- `UI.syncPanels(task)`：按 `task.step` 决定展开集合 —— step1 → `orders`（次：`dispatch`）；step2 → `dispatch`（次：`orders`）；step3 → `ledger`（次：`stations`）。其余 `.panel` 加 `.collapsed`，其 `.panel-body` 加 `.hidden`（**只改 class，不删 innerHTML 内容，不重建节点**），保证所有 `renderXxx()` 与事件委托继续有效；当前主面板 `.panel-head` 加 `.current`。
- 用户手动展开/收起写入闭包内 `pinned = {}`，自动同步跳过被 pin 的面板；`reset()` 与开局 `begin()` 时清空 pinned。
- 折叠/展开必须可用键盘（`Enter` / `Space` 在 `.panel-head` 上），且不触发 `空格=推进一月` 快捷键（见 D10 的排除条件）。
- 面板编号 `01`–`05` 文案保留，避免教程文案与截图基线大幅漂移。

## D6. 去重与信息不丢失
- `renderStats()` 顶栏默认只显示 3 项：`资金`、`月份`、`本月净利`（取 `st.ledger ? st.ledger.total : 0`）；其余 3 项（待满足需求 / 在途列车 / 已解锁站点）与 `#clock` 全文、`#map-sub` 全文一起移入 `#focus-bar` 的 `ⓘ 信息` 折叠（或同一折叠内的 `#more-stats`）。**折叠可随时展开，数值必须是最新的**（在 `renderAll` 里同步刷新）。
- `#fleet` 收成一行「在途 N 列 · 管理 ⌄」，点击展开后保留原有 `data-follow` / `data-cancel` 条目与事件；`.timeline` 为唯一进度/ETA 视图，`updateTicks()` 的 90ms 更新逻辑不动。
- `#timetable-hint` 与 `.map-hint` 合并语义：`.map-hint` 压到 ≤24 字，`#timetable-hint` 保留但缩为「点条目跟随」。
- `#map-sub` 从 `.map-title` 移出（避免与图例叠字），改在信息折叠内显示；`.map-title` 只留「全国铁路运行图」。

## D7. 地图自解释（复用已有 `#station-tip`）
- `.legend` 6 项默认收起，改为 `<button id="legend-toggle">? 图例</button>` + `.legend.open` 展开；展开状态存闭包变量（不持久化）；首次开局由教程第 1 步自动展开一次，之后服从用户选择。
- `showStationTip()` 文案自然语言化：货种显示 `N.cargo[id].name`（图标 + 文字）、库存 `库存 12/20 · 每月 +4`、需求 `需 棉 ×8 · 剩 2 月 · +305`（由 `d.due - st.month` 换算，≤0 显示「本月到期」）、`tip-foot` 价格带 `+` 与「可解锁」；`M5`、裸数字、`short` 缩写不得再作为唯一信息。
- `tipId` 缓存、边界定位（`innerWidth/innerHeight` 裁剪）、`pointer-events:none` 与 `.hidden` 切换逻辑保持不动；`src/map.js` 的 `mousemove/mouseout/click` 调用点不改。
- `#overlay` 仍是 `pointer-events:none` + `z-index:1`；`stations()` 的 LOD、`used[key]` 网格避让、`badge()` 的 5px 色块 / 2 需求圆点、`filterHit()` / `GameMap.setFilter()` 一律不动 —— 文字密度不通过往 Canvas 铺字解决，只通过 hover 就近解释。

## D8. 决策可读性
- `renderDemandBoard()` 增加 `.orders-head` 表头（货 / 目的地 / 期限 / 报酬）；条目保留 `cargoIcon()` 并在 `title` 里带完整货种名；`M{due}` 改为 `剩 N 月`（`N = d.due - st.month`，≤0 → `本月到期`），金额显示 `+{num(d.reward)}`；`.urgent`（`due - month <= 2`）加 3px 左侧色条 `--red`，不新增文字。
- `renderDispatch()` 的 `#estimate` 改「结论 + 明细」：`#estimate` 首行为 `.est-verdict`（`✓ 可发车 · 预计净收益 +1,240` / `✕ {e.reason}`），现有 6 行 `.line` 收进 `.est-detail`，默认收起，点「明细 ⌄」展开；`e.reason` 在 `!e.valid && e.reason && st.draft.orderIds.length` 时**无条件可见**（修复「`e.stops.length` 才显示」导致的盲区），并同步写入 `#launch-btn` 的 `title` 与 `#launch-reason`。
- `launch-btn` 文案保留「确认发车（成本 X）」，禁用态旁边必须有 `#launch-reason` 文字；不允许只靠灰按钮表达失败。
- 空态带动作：`draft-orders` 的「尚未选择订单」→「去接单 ↑」、`#estimate` 的「接单后在此预览装载与收益」→「先在需求板接一条需求 ↑」、`.timeline-rows` 空态加「看需求」；用 `data-focus-target` 委托到 `bind()`，复用 D3 的滚动 + `.fb-pulse`。

## D9. 反馈就地化与结算摘要
- `toast(msg, isErr)`：`isErr === true` 时保留红框 toast，但把 `#toast` 从地图正中移到右下非遮挡位（如 `right:16px; bottom:64px`，避开 `.map-tools` 与 `.map-hint`），仍 2.2s 自动消失；`!isErr` 时不再弹居中 toast，改为写入 `#fb-last`（如「已发车 · 5 站 / 320 km」）并给顶栏资金 `.v.gold` 加 `#cash-float` 的 `+/-X` 上浮动画（CSS 动画，1s 后移除 class）。`Game.notify()` / `f.onNotify` 协议不改。
- 「推进一月」的因果：在 `renderAll()` 内用闭包 `lastMonth` 比较 `st.month`，变化时（且 `st.ledger` 存在）把 `#fb-last` 写成「上月净利 +X · 交付 N 笔 · 维护 -Y」（`N` 由 `L.items` 中正值项数量得出），并临时展开 05 面板（在下一次 stage 变化时自动收起）。**不新增模态、不新增定时器**，避免与 `auto` 的 1600ms 节奏叠加；自动运行时摘要自然被下一月覆盖。
- 危险操作二次确认：`data-cancel`（丢弃货物）与 `#reset` 在 `bind()` 内先 `window.confirm(...)`，取消则直接 return；文案明确后果。不得破坏自动运行计时器的清理逻辑。
- 「自动运行」按钮切换文案的同时加 `.running` 状态（青色 + 文案「■ 停止自动」），使状态可见。

## D10. 快捷键与宽度提示
- `空格` = `G.advance()`，条件：焦点不在 `input/select/textarea/button/.panel-head/.tabs` 内且无模态浮层（`#start-screen` 不含 `.hidden` 时不生效）；`Esc` = 关闭图例 / 信息折叠 / 教程浮层（按层级依次）。绑定在 `document` 的 `keydown` 上，`preventDefault()` 仅在实际处理时调用，不影响 MapLibre 键盘操作与 `#base-search` 输入。
- `#app` 保持 `min-width:960px`；新增 `#viewport-hint`，仅在 `innerWidth < 1000` 时提示「建议窗口 ≥1000px 或收起侧栏」（不做完整断点重排），并在 `resize` 时更新。

## D11. 开局屏与教程精简
- 开局屏：`.start-sub` 压到 1 行价值主张（≤30 字，如「这边产煤、那边缺货：接单派车赚差价」），原说明进 `#start-help` 折叠；`renderBaseCards()` 默认预选 —— IP 推荐可用时优先它，否则第一张预设卡，`#start-btn` 默认可用并显示基地名；卡片只显示 `b.lines[1]` 一条差异点，选中后完整加成在 `#start-info` 展示；`?base=` 直接开局路径、`begin()`、`initSearch()`、`initIpBase()` 协议不变。
- 教程：`STEPS` 由 8 步压到 3 步（① 接单发车 ② 推进结算 ③ 扩张升级），单步 `body` ≤40 字；`focus` 指向 `#demand-board` / `#advance` / `#city-shop` 等具体元素，**移除 `focus:'#map'` 整图 outline**；`.tut-focus` 由 3px outline 改为 2px 内发光 + 三角指示；`.tutorial` 宽度 400→320、`bottom` 调整到不压 `.map-hint`。
- `check` / `checkProgress()` / `snapshotState()` / `tut-next.disabled` / `tutorial-btn` 重看协议保留，只给第 1 步设 `check`；`tut-step` 的 `01 / 08` 由 `render()` 按 `STEPS.length` 动态生成，不写死。

## D12. 视觉规范与不变量
- `style.css` 顶部新增字号层级变量（`--fs-10/12/14/18/24`）并逐步替换关键处：阶段/主任务 18px、关键数值 18px、正文 12–14px、辅助 10–11px；中文正文优先 `"Microsoft YaHei","PingFang SC",sans-serif`，数字/代号保留 `Consolas,monospace`（避免 Courier New 中文混排字宽不齐）。
- 颜色语义固定并写注释：`--accent`（橙）= 当前主任务 / 可点主操作，`--accent2`（青）= 已达成 / 产能 / 正向，`--red` = 风险 / 到期 / 错误；禁用态用低饱和而非同形灰底；不与 `map.js` 的货种色、站点圆点 `#7fe9d0` / `#ffd27a` 语义冲突。
- 不变量：ES5 风格 IIFE、`window` 单例、渲染层只读状态、`emit()` 被动刷新、无 `Math.random`、无新依赖/构建、无持久化；`?base=`、`reset()`、教程、`auto`、`GameMap.setFilter()`、hover 浮层、列车跟随、MapLibre 底图与 LOD 避让全部回归通过。
