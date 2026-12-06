# focus-task-guide · Delta Spec

> 替换现有「4 个 `.primary` 同屏 + 无当前任务提示」的呈现；不改 `src/game.js` 任何状态与规则。

## ADDED Requirements

### Requirement: 当前主任务必须由状态纯派生
`src/ui.js` MUST 提供 `focusTask(st)` 纯函数，只读 `st` 与 `G.estimate()` / `G.allDemands()` 等现有 API，返回 `{ stage, step, title, hint, targetSel, actionId, actionText, tone }`，并在 `renderAll(st)` 末尾由 `renderFocus(st)` 消费。系统 MUST NOT 在 `Game.state` 中新增字段、MUST NOT 修改 `src/game.js`、MUST NOT 在 `renderFocus` 内触发 `emit()`。

stage 判定 MUST 严格按以下优先级：草稿有订单且 `e.valid` → `launch`；草稿有订单且 `e.reason === '需要一列空闲列车'` → `train`；草稿有订单其余 → `fix`（`hint = e.reason`）；无草稿且 `st.trips.length` → `advance`；无草稿有需求 → `accept`；其余 → `advance`（提示刷新订单池）。`step` 映射 MUST 为 `accept`→1、`train/launch/fix`→2、`advance`→3。

#### Scenario: 开局首屏指向接单
- **GIVEN** 玩家刚通过 `?base=east` 开局，无草稿、无在途、需求板非空
- **WHEN** `renderAll()` 完成
- **THEN** 主任务条 step 为 1、stage 为 `accept`、文案指向需求板，`targetSel` 为 `#demand-board`

#### Scenario: 不可发车时明示原因
- **GIVEN** 草稿已含订单，`buildPlan()` 因资金不足返回 `valid:false` 与 `reason:'资金不足，发车需要 620'`
- **WHEN** 状态刷新
- **THEN** stage 为 `fix`、`hint` 为该 reason、`tone` 为 `warn`，且主任务条提供指向修正位置的动作入口

#### Scenario: 纯派生不污染状态
- **GIVEN** 任意游戏状态
- **WHEN** 连续调用 `focusTask(G.state)` 两次且中间无任何操作
- **THEN** 返回对象一致，`Game.state` 字段集合与数值不变，且不产生额外的 `emit()` 回调

### Requirement: 三步阶段条与唯一主按钮
`#app` 中 `</header>` 与 `<main>` 之间 MUST 有 `#focus-bar`（`height:44px; flex:none`，不使用 `position:fixed`），含 `#fb-steps`（① 接单 → ② 发车 → ③ 结算，当前步高亮）、`#fb-title`、`#fb-hint`、`#focus-action`、`#fb-last`。
同一时刻主界面 MUST 只有一个 `.primary`：stage 为 `accept/train/fix` 时是 `#focus-action`；`launch` 时是 `#launch-btn`；`advance` 时是 `#advance`。其余按钮 MUST 降级为 `.mini` / `.btn-soft`，但 MUST NOT 被禁用或隐藏。所有现有 id、`data-*` 属性与 `bind()` 事件委托 MUST 保留。

#### Scenario: 主按钮随阶段迁移
- **GIVEN** stage 从 `accept` 变为 `launch` 再变为 `advance`
- **WHEN** 每次 `renderAll()` 完成
- **THEN** 屏内 `.primary` 依次为 `#focus-action`、`#launch-btn`、`#advance`，始终恰好 1 个

#### Scenario: 教程显示时不出现双橙
- **GIVEN** `#tutorial` 不含 `.hidden`
- **WHEN** 主界面刷新
- **THEN** `#focus-bar` 进入 `.is-muted` 信息态、不渲染 `.primary`，阶段条与文案仍可见，`#tut-next` 仍可点击

#### Scenario: 主任务动作可定位
- **GIVEN** stage 为 `accept`
- **WHEN** 玩家点击 `#focus-action`
- **THEN** `#demand-board` 滚入视口并短暂获得 `.fb-pulse` 高亮，不修改任何游戏状态、不触发 `emit()`

### Requirement: 就地反馈位
`#fb-last` MUST 承接成功通知与上月净利摘要，替代原先居中的成功 toast；`#toast` MUST 只承接 `isErr === true` 的错误并移到不遮挡地图中心的角落，2.2s 自动消失。`Game.notify()` 的签名与 `f.onNotify` 协议 MUST NOT 改变。

#### Scenario: 成功通知不遮地图
- **GIVEN** 玩家点击「确认发车」
- **WHEN** `Game.dispatch()` 内 `notify('已发车 · …')` 触发
- **THEN** 文案出现在 `#fb-last` 与顶栏资金上浮提示中，地图中心不出现 toast

#### Scenario: 错误仍有明显提示
- **GIVEN** 玩家在 `#estimate` 无效时尝试发车
- **WHEN** `notify(reason, true)` 触发
- **THEN** 出现红色 toast，位置不覆盖 `.map-tools` 与 `.map-hint`，2.2s 后消失
