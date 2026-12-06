# decision-readability · Delta Spec

> 替换现有「`×6 临忻 M5 · 305` 缩写条目 + 6 行平铺预估单 + 无解释的灰按钮 + 描述性空态」。不改 `buildPlan()` 的任何公式与 `reason` 文案来源。

## ADDED Requirements

### Requirement: 需求板表头与自然语言期限
`renderDemandBoard()` MUST 增加 `.orders-head` 表头（货 / 目的地 / 期限 / 报酬）；条目 MUST 保留 `cargoIcon()` 并在 `title` 中给出完整货种名；期限 MUST 由 `d.due - st.month` 换算为 `剩 N 月`（≤0 显示「本月到期」），MUST NOT 只以 `M{due}` 呈现；报酬 MUST 带 `+` 前缀；`.urgent`（`due - month <= 2`）MUST 用 3px 左侧色条 `--red` 表达，MUST NOT 通过增加文字/闪烁表达。`demand-count` 的条数与「按截止月排序」语义 MUST 保持。

#### Scenario: 一眼看清一条需求
- **GIVEN** 当前第 3 月，需求「棉 ×8 @临忻，M5，305」
- **WHEN** 需求板渲染
- **THEN** 表头可见，条目显示货种图标（title 含「棉」）、`×8 临忻`、`剩 2 月`、`+305`，并有红色左侧色条

#### Scenario: 本月到期不被误读
- **GIVEN** 某需求 `d.due === st.month`
- **WHEN** 需求板渲染
- **THEN** 显示「本月到期」而非 `剩 0 月` 或 `M{month}`

### Requirement: 预估单先结论后明细、原因无条件可见
`renderDispatch()` 的 `#estimate` MUST 以 `.est-verdict` 结论行开头：`✓ 可发车 · 预计净收益 +{profit}`（`e.valid`）或 `✕ {e.reason}`（无效）；现有 6 行 `.line` MUST 收进可折叠 `.est-detail`（默认收起，点「明细 ⌄」展开）。
`!e.valid && e.reason && st.draft.orderIds.length` 时 reason MUST 无条件可见（修复现实现仅在 `e.stops.length` 时显示的盲区），并同步写入 `#launch-btn` 的 `title` 与新增的 `#launch-reason`。`launch-btn.disabled = !e.valid` 与「确认发车（成本 X）」文案 MUST 保留，但 MUST NOT 只靠灰按钮表达失败原因。

#### Scenario: buildPlan 提前返回时也有解释
- **GIVEN** 草稿含订单但 `buildPlan()` 因「暂无对应资源的库存，先推进一月产出」提前返回（`e.stops` 为空）
- **WHEN** 派车面板渲染
- **THEN** 结论行与 `#launch-reason` 都显示该原因，`#launch-btn` 禁用且 `title` 一致，玩家知道下一步是推进一月

#### Scenario: 明细按需展开
- **GIVEN** 一个有效的出车计划
- **WHEN** 面板首次渲染、随后点击「明细 ⌄」
- **THEN** 首次只突出结论行；点击后 6 行（行程/装载/区间容量/预计走行/收入成本/净收益）完整可见且数值与改造前一致

### Requirement: 空态必须带可点动作
`#draft-orders`「尚未选择订单」、`#estimate`「接单后在此预览装载与收益」、`.timeline-rows` 空态 MUST 改为带 `data-focus-target` 的可点引导（如「去接单 ↑」「先在需求板接一条需求 ↑」「看需求」），委托到 `bind()` 并复用 `focus-action` 的滚动 + `.fb-pulse` 高亮。空态 MUST NOT 修改游戏状态、MUST NOT 触发 `emit()`。

#### Scenario: 空态直达目标
- **GIVEN** 尚未选择任何订单且侧栏 `orders` 面板处于折叠
- **WHEN** 玩家点击 `#estimate` 空态里的「先在需求板接一条需求 ↑」
- **THEN** `orders` 面板展开、需求板滚入视口并短暂高亮，草稿仍为空

#### Scenario: 引导不产生副作用
- **GIVEN** 任意空态
- **WHEN** 点击其引导动作
- **THEN** `Game.state` 完全不变，不出现 toast，不推进月份
