# Design: add-ai-territory-contest

## D1. 保留 `state.cities` 语义，增量引入归属
不把 `Game` 重构为多主体引擎。`state.cities` 继续表示**玩家已占领**城市（绝大多数既有代码不用改），另增：

```js
state.discovered = [];  // 全阵营已开城市并集
state.owner = {};       // stationId -> 'player'|'ai1'|'ai2'|'ai3'
state.ai = [];          // 3 个 { id,name,color,home,cities,cash,intent,takeoverCooldown,rentMonth }
```

`discovered` 是 `state.cities` 与所有 `state.ai[i].cities` 的并集，与 `state.owner` 互为校验。每次 `emit()` 前跑一次不变量校验（开发期断言），防止归属与图不一致。

## D2. 轻量 AI 而非全量模拟
AI 不持有 `demands`/`fleet`/`train`，只用确定性启发式买城。理由：玩家无法观察 AI 的订单板，全量模拟昂贵且不可读，会退化成盲猜；轻量模型的博弈压力完全相同。装饰列车只在表现层绘制，不占用 `state.capacity` 区间容量，不产生租费。

决策顺序在 `aiTurn()` 中固定：预算计算 → 候选列表 → 优先级排序 → 买城 → 预告下月意图 → 租费入账上限裁剪。不得使用 `Math.random`，同级以站点 id 字典序打破平局。

## D3. 月度循环插入点
`advance()` 顺序扩展为：产站补库存 → 玩家列车推进与交付 → 需求到期与生成 → **AI 回合（含意图执行、买城、租费入账）** → 月末维护费与 `ledger` → `month++` → `emit()`。
AI 回合放在玩家之后，使玩家总能先对已预告的意图作出反应。终局判定放在 `month++` 之后。

## D4. 所有权变更的原子性
转移操作只写 `owner`、各阵营 `cities`、`cash` 与事件日志。站点上的 `demands/stock/rate/produce/tier` 与所有在途 `trip` 字段一律不动；`discovered` 集合内容不变。需求挂城市不挂玩家，任何阵营都能服务任何城的需求。

## D5. 租费的时点归属
- 过路费在列车**经过该站当月**按当时 owner 记入 `trip.tollLog`，交付时汇总支付。
- 交付分成在**卸货交付时**按当时 owner 计算。
因此中途买断只影响此后经过的站与交付分成，兼顾在途稳定性与「临门一脚买下对手目的城」的战术空间。

## D6. 可视化不占用已有颜色通道
阵营用站点圆点**外圈环/描边**与低缩放晕染表达，不改 `#7fe9d0`/`#ffd27a` 的已解锁/基地语义，也不与货种色块、需求圆点竞争。沿用 `stations(st, dim)` 的 `dim`、`realStationLabels()` 的 `used[key]` 网格避让与 Z6/Z9 LOD 分层。

## D7. 竞争必须是可选成本
租费上限 + 同城递减、预告窗口、买断价款付给原主人、被买走后仍可用且可赎回，四者共同保证玩家不觉得「被系统收税」或被强制剥夺。任何一条缺失都会显著损伤手感，不作为可选优化。

## D8. 终局
第 60 月或任一阵营占领 N 座 `tier=1` 枢纽时结算，按净资产/城数/累计利润出排名板。终局前最后一个月照常结算。

## D9. 开局对称与选项收敛
玩家与 3 个 AI 的开局都必须严格对称：`cities` 仅含 `home`、`fleet` 为空、`cash = 10000 + buff.cash`（AI 无 buff）、基地自带唯一产出与 1 条初始需求。删除 `initialCities()` 的按方向取小站逻辑与 `ensureNational()` 的补圈行为，否则 AI 会白得领土。

`state.cash` 提高只是容错，**解决「乱」的关键是收敛开局选项**：`cityCandidates()` 起步用 `byDirection(list, 1)` 且最多 4 座，已解锁 5 城后才放宽到 `perDir=2`；同时开局保底 2–3 条需求、其中至少 1 条可由「基地 + 一次购买」满足，并让教程前几步锁死引导。列车购买用递增价 `1600 + 600 * fleet.length` 避免开局无脑铺车。

起点缩到单城后 AI 与玩家的边界相遇会明显后移，AI 扩张速度需按 60 月终局实测校准（如前 10 月允许每月 3 城或提高预算上限）。
