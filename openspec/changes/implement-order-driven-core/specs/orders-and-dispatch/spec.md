# orders-and-dispatch · Delta Spec

## ADDED Requirements

### Requirement: 确定性需求生成
`generateDemands()` MUST 由 `month` + 站点 id 哈希派生，不使用 `Math.random`；每月约 3–5 条（开局保底 2–3 条），遵守每城 ≤2、货种不重复且不与产出同类；下月订单可预览。需求到期 MUST 移除并标注。

#### Scenario: 可复盘
- **GIVEN** 相同开局与相同操作序列
- **WHEN** 推进到第 20 月两次
- **THEN** 每月生成的需求 id、货种、`qty`、`due` 完全一致

### Requirement: 列车实体与装载分配
`fleet[]` MUST 为列车实体 `{id,name,status,tripId,progress,phase}`；车厢数 MUST 由全局 `state.train` 的 `haul` 决定，不得单独购买或配置。`dispatch()` MUST 允许把 N 节车厢临时分配给若干货种与订单，`stops` 由 `pathBetween()` 自动补全，装卸 MUST 沿行程顺序执行。

#### Scenario: 一趟车混装两种货
- **GIVEN** 内燃等级 4 节车厢，矿石单需 3 单位、棉花单需 2 单位
- **WHEN** 玩家分配车厢并派车
- **THEN** 最多可装 4 节，装货与卸货按 `stops` 顺序分别在对应城市执行

#### Scenario: 在途锁定
- **GIVEN** 列车已发车、处于 `running`
- **WHEN** 玩家尝试改派或删除该列车
- **THEN** 操作被拒绝；抵达或卸空后才回到 `idle`

### Requirement: 逐站装卸与交付结算
`tickTrains()` MUST 按 `distancePerMonth = 600 * train.speed` 推进列车；经过装货站扣库存装车，经过卸货站按装载交付、扣减 `qty` 并即时入账报酬。`economics()` MUST 由出车预估与交付结算共用同一公式；`estimate()` 的结果与实际结算 MUST 一致。

#### Scenario: 预估与实际一致
- **GIVEN** 派车预估显示某趟报酬 1680、成本 495
- **WHEN** 列车完成交付并查看月度结算
- **THEN** 实际报酬与成本与预估数值一致（不含期间换代/升级等状态变化）

#### Scenario: 库存不足
- **GIVEN** 装货站某资源库存为 2，装载计划需要 3 单位
- **WHEN** 玩家派车或列车到达装货站
- **THEN** 不允许超发：派车时校验或按可用库存装车，库存不得为负

### Requirement: 月度闭环顺序
`advance()` MUST 按固定顺序执行：产站补库存 → 列车推进与交付 → 需求到期与生成 → 月末维护费与 `ledger` → `month++` → `emit()`。

#### Scenario: 到期与补单
- **GIVEN** 一条需求在第 10 月到期
- **WHEN** 推进到第 10 月
- **THEN** 该条目被移除并在需求板标注，同月按规则生成的新需求遵守全部约束
