# ai-actors · Delta Spec

## ADDED Requirements

### Requirement: 三个远离玩家的 AI 开局
系统 MUST 在开局时从 `AI_BASES` 确定性地选出 3 个阵营，条件为距玩家基地 ≥1500km（`geoKm()`）、彼此 ≥800km；候选不足时按设计文档放宽并取最远组合。每个 AI MUST 与玩家**完全对称**：`cities` 仅含自己的 `home`、无免费一圈小站、`fleet` 为空、现金 10000、基地自带唯一产出与 1 条初始需求，并拥有独立阵营色与名称。开局不拥有枢纽。

#### Scenario: 选点与单城开局
- **GIVEN** 玩家选择北京为基地
- **WHEN** `Game.init('beijing')` 完成
- **THEN** 存在 3 个 AI，各自距玩家基地 ≥1500km、彼此 ≥800km，且各自 `cities.length === 1`、`cash === 10000`、无列车

#### Scenario: 开局完全对称
- **GIVEN** 玩家与 3 个 AI 完成开局
- **WHEN** 比较四方的 `cities.length`、`fleet.length` 与 `cash`（扣除玩家基地 buff 差额）
- **THEN** 四方一致，AI 不因旧的 `initialCities()` 补圈逻辑而白得领土

#### Scenario: 前期不接触
- **GIVEN** 开局刚完成
- **WHEN** 前若干个月仅有玩家推进
- **THEN** AI 不发起针对玩家的买断，因为其最近异阵营城距离 >300km

### Requirement: 确定性扩张启发式
AI MUST 只维护领土、现金与确定性启发式，不跑完整订单/列车模拟，不使用 `Math.random`。每月预算为 `min(cash*0.35, 3000)`，最多买 2 座城，使用 `cityPrice()` 与 150km 邻接判定，并以 `byDirection(list, 2)` 四面扩散。优先级依次为：①未占领且相邻且 `produce` 为己方缺失货种 ②未占领且相邻且 `tier` 更高 ③未占领且相邻且距离更近 ④争夺他方城市；同级按站点 id 字典序打破平局。第 ④ 项仅在 AI 与异阵营最近已占领城 ≤300km 时启用。

#### Scenario: 同开局同结果
- **GIVEN** 相同基地与相同操作序列
- **WHEN** 推进到第 30 月两次
- **THEN** 所有 AI 的 `cities`、`cash`、`intent` 完全一致

#### Scenario: 预算与数量上限
- **GIVEN** 某 AI 现金充裕且候选城很多
- **WHEN** `aiTurn()` 执行
- **THEN** 该月买入城市数 ≤2 且总支出 ≤ `min(cash*0.35, 3000)`

### Requirement: 下月意图预告与作废
AI 回合末尾 MUST 计算下月 `intent = {targetId, type, price}` 并在对手面板展示，下一次 `advance()` 才执行。若目标在此期间被买走或失效，意图 MUST 自动作废并重新计算，不得报错。AI 每 2 个月最多发起 1 次针对玩家的买断。

#### Scenario: 玩家抢先买断使意图作废
- **GIVEN** `ai1` 预告下月买断未占领城 D
- **WHEN** 玩家在该月内抢先买下 D 后推进一月
- **THEN** `ai1` 的意图作废且不执行买断，重新计算新意图，无任何异常或状态污染

### Requirement: 装饰列车与终局
AI 列车 MAY 在地图上绘制，但 MUST NOT 参与订单、占用 `state.capacity` 区间容量或产生租费。系统 MUST 在第 60 月或任一阵营占领 N 座 tier=1 枢纽时结算，按净资产/城数/累计利润给出排名板；终局前最后一个月照常结算。

#### Scenario: 装饰列车不干扰容量
- **GIVEN** 地图上有装饰 AI 列车运行
- **WHEN** 玩家在相邻区间派车
- **THEN** `usedCapacity()` 只统计玩家列车，装饰列车不占用容量也不收费
