# Tasks: add-ai-territory-contest

> 前置条件：`docs/requirements-order-driven.md` 第 1–9 章（v1 订单驱动核心，含「开局规则变更」）已实现并通过验收。
> 每组按顺序执行；同一组内可并行。

## 0. 前置校验：开局规则对齐
> 属于 v1 改造，但 v2 的对称性与节奏校准依赖它，开工前必须先确认。
- [ ] 0.1 `initialCities()` 只返回基地、`ensureNational()` 不再补圈；`state.cash = 10000 + buff.cash`、`state.fleet = []`。
- [ ] 0.2 商店新增「购买列车」项与 `trainPrice() = 1600 + 600 * fleet.length`，与换代分开；郑州 buff 的额外车底改为等值初始资金。
- [ ] 0.3 `cityCandidates()` 开局用 `perDir=1` 且最多 4 座，已解锁 5 城后放宽；`registerNational()` 保证基地 150km 圈内有配对货种；开局保底 2–3 条需求。
- [ ] 0.4 基地自带 `produce`/`rate`/`stock` 与 1 条初始需求；`index.html` 的 `start-sub`、`BASES[].lines`、`src/tutorial.js` 前几步与图例文案同步。

## 1. 数据层与阵营定义
- [ ] 1.1 `data/network.js` 新增 `AI_BASES`（候选基地 id/name/color/坐标）并导出到 `NETWORK`；`registerNational()` 生成的站点补默认 `owner:null`。
- [ ] 1.2 `src/game.js` 的 `init()` 增加 `state.discovered`、`state.owner`、`state.ai`；`homeStation()`/`geoKm()` 支持按 AI 基地调用（不再复用已废弃的 `initialCities()` 补圈逻辑）。
- [ ] 1.3 实现确定性选点：从 `AI_BASES` 选 3 个距玩家基地 ≥1500km、彼此 ≥800km 的基地；候选不足时按设计文档放宽规则。
- [ ] 1.4 为每个 AI 写入与玩家完全对称的开局：仅 `cities:[home]`、10000 现金、无列车、基地自带产出与 1 条初始需求，并把它们写入 `discovered`/`owner`。

## 2. 所有权与图重构
- [ ] 2.1 `graph()` 与 `pathBetween()` 的节点集改为 `state.discovered`；`syncGameLines()` 的 `railFeatureIds()` 跟随 `G.graph()` 自动适配。
- [ ] 2.2 `cityCandidates()` 增加 `owner` 字段与相邻判定：未占领城与可买断城区分返回，保留 `byDirection()` 与 `cityPrice()` 原逻辑。
- [ ] 2.3 实现 `ownerOf()`、`setOwner()` 不变量校验；在 `emit()` 前校验 `state.cities`、各 `ai.cities`、`discovered`、`owner` 四者一致。
- [ ] 2.4 `buyCity()` 对新占领城同步写 `discovered` 与 `owner`；保证 `citySpent` 等玩家侧统计不受影响。

## 3. AI 回合与扩张
- [ ] 3.1 实现 `aiTurn()` 并插入 `advance()` 的正确位置（玩家回合之后、月末结算之前）。
- [ ] 3.2 实现预算 `min(cash*0.35, 3000)`、每月 ≤2 城、确定性四级优先级与 id 字典序平局、`byDirection(list, 2)` 扩散。
- [ ] 3.3 实现接触条件（最近异阵营城 ≤300km 才启用争夺优先级）与 AI 使用 `cityPrice()` 的买城逻辑。
- [ ] 3.4 实现下月 `intent` 计算、失效作废（目标被抢先买断）与执行；实现每城 3 月冷却、AI 每 2 月最多 1 次针对玩家的买断。
- [ ] 3.5 实测校准扩张节奏：起点缩到单城后按 60 月终局检查边界相遇时点，必要时调整前 10 月购城数量或预算上限，保证中期形成争夺。

## 4. 买断与赎回
- [ ] 4.1 实现 `takeoverPrice(id, buyer)`：`cityPrice(km) × tier系数(2/1.4/1) × 2.5`，要求出现在买方候选列表中。
- [ ] 4.2 实现 `takeover()` / `redeem()`：价款全额付给当前 owner，只改归属与现金；玩家赎回不受 3 月冷却限制。
- [ ] 4.3 写转移边界保护：不动 `demands/stock/rate/produce/tier`、在途 `trip` 全字段、`usedCapacity()`、`discovered` 集合内容。
- [ ] 4.4 生成事件日志项（预告、买断、赎回、收租）供 UI 消费。

## 5. 租费与结算
- [ ] 5.1 实现 `rentFor()`：`SHARE[1/2/3] = 30%/20%/10%`、`TOLL[1/2/3] = 120/70/30`。
- [ ] 5.2 列车经过非己方站时按当时 owner 追加 `trip.tollLog`；`deliver()` 时汇总过路费并按当时 owner 计算交付分成，支付给 owner。
- [ ] 5.3 实现同城每月第 3 次起租费减半、每 AI 每月租费上限 `2000 + 200 × 城数`；超额部分不计入 AI 现金。
- [ ] 5.4 `estimate()` 单列「预计过路费 / 交付分成 / 收款方」；`renderLedger()` 单列本月租费支出明细。
- [ ] 5.5 终局判定与排名板数据（第 60 月或占领 N 座 tier=1 枢纽），最后一个月照常结算。

## 6. 地图与 UI
- [ ] 6.1 `src/map.js` 的 `stations()` 增加阵营外圈环、低缩放领地晕染、争夺边界虚线；沿用 LOD、网格避让与 `dim` 淡化。
- [ ] 6.2 `syncGameLines()` 按 owner 扩展 `setFeatureState({kind})`；`legend`、`map-hint` 更新为 4 阵营。
- [ ] 6.3 绘制装饰 AI 列车（不参与订单、不占区间容量、不产生租费）。
- [ ] 6.4 `index.html` / `src/ui.js` 新增对手面板（名字、城数、资金、下月意图、本月收租）、买断/赎回按钮、事件通知列表、终局排名板。
- [ ] 6.5 `#station-card` 增加归属、tier 租费、买断价与买断按钮；选中意图时在地图上高亮目标城。
- [ ] 6.6 `style.css` 补阵营环/晕染/对手面板/事件列表样式；`src/tutorial.js` 补「看领地与租费」一步并更新相关文案。

## 7. 验证
- [ ] 7.1 对照 `specs/` 下五份 delta spec（含 `startup-state`）的场景逐条自测，并对照 `docs/requirements-order-driven.md` 第 7 章与 10.10 的验收标准。
- [ ] 7.2 长跑 60 月自动运行，确认无异常、无徽标重叠、无归属不一致、AI 现金与租费上限不越界。
- [ ] 7.3 回归 v1：订单生成/交付、派车装载分配、列车等级车厢数、列车与城市购买、单城开局与候选收敛、基地初始供需与需求保底、站点解锁、基地选择、`?base=`、`reset()`、教程、月度结算、MapLibre 底图与真实线网走行；确认玩家与 3 个 AI 开局完全对称。
- [ ] 7.4 确认全库无 `Math.random`，同开局同操作序列结果一致；`read_lints` 无新增错误。
