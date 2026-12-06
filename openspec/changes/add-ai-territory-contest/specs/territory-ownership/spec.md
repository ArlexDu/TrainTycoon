# territory-ownership · Delta Spec

## ADDED Requirements

### Requirement: 全阵营城市图与归属注册
系统 MUST 维护 `state.discovered`（所有阵营已开城市的并集）与 `state.owner`（`stationId -> actorId`），`state.cities` 继续表示玩家已占领城市，`state.ai[i].cities` 表示各 AI 已占领城市；四者始终一致，并在 `emit()` 前校验。`graph()`、`pathBetween()`、`syncGameLines()` MUST 以 `discovered` 为节点集。

#### Scenario: 开局四份数据一致
- **GIVEN** 玩家与 3 个 AI 完成开局
- **WHEN** `Game.init()` 结束
- **THEN** `discovered` 等于 `state.cities` 与全部 `ai.cities` 的并集，且每个 id 在 `owner` 中有且仅有一个归属

#### Scenario: 路径可穿过他人城市
- **GIVEN** 城市 A 属玩家、B 属 `ai1`、C 属玩家，三者都在 `discovered` 中
- **WHEN** 玩家编排 A→C 的行程调用 `pathBetween()`
- **THEN** 返回的站点序列可包含 B，Dijkstra 不因 B 的归属而绕开

### Requirement: 候选列表感知归属
`cityCandidates()` MUST 为每个候选返回 `owner` 字段，并区分「未占领城」与「可买断城」；相邻判定仍使用 150km 解锁范围与 `cityPrice()`，方向轮转仍使用 `byDirection()`。

#### Scenario: 相邻敌方城市进入可买断列表
- **GIVEN** 敌方城市 B 与玩家领土相邻且满足买断冷却
- **WHEN** 玩家打开解锁/买断列表
- **THEN** B 以可买断项出现，标注 owner 与 `takeoverPrice()`，不与未占领项混排

### Requirement: 买断定价与价款归属
`takeoverPrice(id, buyer)` MUST 等于 `cityPrice(km) × tier系数 × 2.5`（tier1=2、tier2=1.4、tier3=1），且目标 MUST 出现在买方的 `cityCandidates()` 中。价款 MUST 全额支付给当前 owner。同一城被买断后 3 个月内不可再次买断；玩家赎回不受此冷却限制。

#### Scenario: AI 买走玩家城市
- **GIVEN** `ai1` 预告并获准买断玩家的 tier2 城市 B
- **WHEN** `takeover()` 执行
- **THEN** 玩家现金增加等于 `takeoverPrice(B,'ai1')`，`ai1.cash` 减少同额，`owner[B]` 变为 `ai1`，B 从 `state.cities` 移到 `ai1.cities`

#### Scenario: 冷却阻止反复买卖
- **GIVEN** 城市 B 刚被买断
- **WHEN** 冷却期内任意阵营尝试再次买断 B
- **THEN** 操作被拒绝且不改变任何状态

### Requirement: 所有权变更不扰动在途状态
所有权转移 MUST 只修改 `owner`、各阵营 `cities`、双方现金与事件日志，并触发 `emit()`；MUST NOT 改动站点的 `demands`（含 `qty`/`due`/`reward`）、`stock`、`rate`、`produce`、`tier`，MUST NOT 改动在途 `trip` 的 `stops`/`load`/`progress`/`due`/`reward`/`tollLog` 与 `usedCapacity()`，MUST NOT 从 `discovered` 中移除城市。需求挂城市不挂玩家，任何阵营都可服务任何城市的需求。

#### Scenario: 目的城在途中易主
- **GIVEN** 玩家列车正运送矿石到城市 B，B 在途中被 `ai1` 买断
- **WHEN** 列车抵达 B 并交付
- **THEN** 行程、装载、进度、截止期、订单报酬与 B 上的需求条目均不变，交付分成按抵达时的 owner 支付给 `ai1`

#### Scenario: 敌方城市的需求对我可见可送
- **GIVEN** `ai1` 拥有的城市 C 有一条棉花需求欠量 8
- **WHEN** 玩家查看需求板并派车送达 8 单位棉花
- **THEN** 需求正常扣减并结算报酬，玩家按规则支付租费，需求不因归属而被隐藏或拒绝
