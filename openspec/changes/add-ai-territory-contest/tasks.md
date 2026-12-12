# Tasks: add-ai-territory-contest

> 实现与验证记录见 [项目上下文](../../project.md)。`node scripts/test-territory.mjs` 覆盖五种开局、确定性长跑、预告与买断、跨月租费、终局及重置。Chrome 已验证地图定位、交易、教程、租费明细及自动运行结束。
>
> 前置条件：`implement-order-driven-core` 提案已完成并通过验收（含 `startup-state` 的单城开局对称状态）。
> 每组按顺序执行；同一组内可并行。

## 1. 数据层与阵营定义
- [x] 1.1 `data/network.js` 新增 `AI_BASES`（候选基地 id/name/坐标，颜色按席位从 `factionColors` 分配）并导出到 `NETWORK`；`registerNational()` 生成的站点补默认 `owner:null`。
- [x] 1.2 `src/game.js` 的 `init()` 增加 `state.discovered`、`state.owner`、`state.ai`；`homeStation()`/`geoKm()` 支持按 AI 基地调用（不再复用已废弃的 `initialCities()` 补圈逻辑）。
- [x] 1.3 实现确定性选点：从 `AI_BASES` 选 3 个距玩家基地 ≥1500km、彼此 ≥800km 的基地；候选不足时按设计文档放宽规则。
- [x] 1.4 为每个 AI 写入与玩家完全对称的开局：仅 `cities:[home]`、10000 现金、无列车、基地自带产出与 1 条初始需求，并把它们写入 `discovered`/`owner`。

## 2. 所有权与图重构
- [x] 2.1 保留 A* 寻路使用的全国铁路图，允许中立站通行。装卸货和需求使用四方的 `state.discovered`，领地着色复用实际铁路区间。
- [x] 2.2 `cityCandidates()` 增加 `owner` 字段与相邻判定：未占领城与可买断城区分返回，保留 `byDirection()` 与 `cityPrice()` 原逻辑。
- [x] 2.3 实现 `ownerOf()` 及占领、交易后的归属不变量校验；在 `emit()` 前校验 `state.cities`、各 `ai.cities`、`discovered`、`owner` 四者一致。
- [x] 2.4 `buyCity()` 对新占领城同步写 `discovered` 与 `owner`；保证 `citySpent` 等玩家侧统计不受影响。

## 3. AI 回合与扩张
- [x] 3.1 实现 `aiTurn()` 并插入 `advance()` 的正确位置（玩家回合之后、月末结算之前）。
- [x] 3.2 实现预算 `min(cash*0.35, 3000)`、每月 ≤2 城、确定性四级优先级与 id 字典序平局、`byDirection(list, 2)` 扩散。
- [x] 3.3 实现接触条件（最近异阵营城 ≤300km 才启用争夺优先级）与 AI 使用 `cityPrice()` 的买城逻辑。
- [x] 3.4 实现下月 `intent` 计算、失效作废（目标被抢先买断）与执行；实现每城 3 月冷却、AI 每 2 月最多 1 次针对玩家的买断。
- [x] 3.5 实测校准扩张节奏：起点缩到单城后按 60 月终局检查边界相遇时点，必要时调整前 10 月购城数量或预算上限，保证中期形成争夺。

## 4. 买断与赎回
- [x] 4.1 实现 `takeoverPrice(id, buyer)`：`cityPrice(km) × tier系数(2/1.4/1) × 2.5`，要求出现在买方候选列表中。
- [x] 4.2 实现 `takeover()` / `redeem()`：价款全额付给当前 owner，只改归属与现金；玩家赎回不受 3 月冷却限制。
- [x] 4.3 写转移边界保护：不动 `demands/stock/rate/produce/tier`、在途 `trip` 全字段、`usedCapacity()`、`discovered` 集合内容。
- [x] 4.4 生成事件日志项（预告、买断、赎回、收租）供 UI 消费。

## 5. 租费与结算
- [x] 5.1 实现 `rentFor()`：`SHARE[1/2/3] = 30%/20%/10%`、`TOLL[1/2/3] = 120/70/30`。
- [x] 5.2 列车经过非己方站时按当时 owner 追加 `trip.tollLog`；`deliver()` 时汇总过路费并按当时 owner 计算交付分成，支付给 owner。
- [x] 5.3 实现同城每月第 3 次起租费减半、每 AI 每月租费上限 `2000 + 200 × 城数`；超额部分不计入 AI 现金。
- [x] 5.4 `estimate()` 单列「预计过路费 / 交付分成 / 收款方」；`renderLedger()` 单列本月租费支出明细。
- [x] 5.5 终局判定与排名板数据（第 60 月或占领 N 座 tier=1 枢纽），最后一个月照常结算。

## 6. 地图与 UI
- [x] 6.1 `src/map.js` 通过 MapLibre 图层增加阵营外圈环、低缩放领地晕染、争夺边界虚线；使用 LOD、symbol 碰撞避让与线路外淡化。
- [x] 6.2 `syncGameLines()` 按 owner 扩展 `setFeatureState({kind})`；`legend`、`map-hint` 更新为 4 阵营。
- [x] 6.3 绘制装饰 AI 列车（不参与订单、不占区间容量、不产生租费）。
- [x] 6.4 `index.html` / `src/ui.js` 新增对手面板（名字、城数、资金、下月意图、本月收租）、买断/赎回按钮、事件通知列表、终局排名板。
- [x] 6.5 `#station-card` 增加归属、tier 租费、买断价与买断按钮；选中意图时在地图上高亮目标城。
- [x] 6.6 `style.css` 补阵营环/晕染/对手面板/事件列表样式；`src/tutorial.js` 补「看领地与租费」一步并更新相关文案。

## 7. 验证
- [ ] 7.1 对照 `specs/` 下四份 delta spec 的场景逐条自测，并对照 `docs/requirements-order-driven.md` 10.10 的验收标准。
- [ ] 7.2 长跑 60 月自动运行，确认无异常、无徽标重叠、无归属不一致、AI 现金与租费上限不越界。
- [ ] 7.3 回归 `implement-order-driven-core` 的五份 delta spec：订单生成/交付、派车装载分配、列车等级车厢数、单城开局、徽标 LOD、站点解锁、基地选择、`?base=`、`reset()`、教程、月度结算与 MapLibre 底图；确认玩家与 3 个 AI 开局完全对称。
- [ ] 7.4 确认全库无 `Math.random`，同开局同操作序列结果一致；`read_lints` 无新增错误。
