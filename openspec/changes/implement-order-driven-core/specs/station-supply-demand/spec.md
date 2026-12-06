# station-supply-demand · Delta Spec

## ADDED Requirements

### Requirement: 资源种类与站点供需字段
`NETWORK.CARGO` MUST 扩到 4–6 种，每种含 `id/name/short/color/price/icon`，删除 `cap/load`，统一 1 节车厢 = 1 单位货物。站点 MUST 具有唯一 `produce`、`rate`、`stock`、`stockCap` 与 `demands` 数组；`rate` 由 `tier` 决定（1=6、2=4、3=2），`stockCap = rate*3`，库存满则停产。

#### Scenario: 每月补货与上限
- **GIVEN** 一座 tier3 小站产矿石、库存 3、`stockCap` 为 6
- **WHEN** `advance()` 执行产站补库存步骤
- **THEN** 库存变为 5；再连续推进两月后库存封顶为 6

### Requirement: 单产出与需求上限
一个城市 MUST 只生产一种资源；`demands.length` MUST NOT 超过 2，两个条目货种 MUST 不同且 MUST NOT 与本站 `produce` 同种。需求条目 MUST 挂在城市上，不绑定源站也不绑定玩家。

#### Scenario: 生成时守住上限
- **GIVEN** 某城已有 2 条需求（棉花、电子产品）且产矿石
- **WHEN** 需求生成规则尝试为其新增条目
- **THEN** 不新增；若后续生成，也只能是与本站产出不同且不与现有条目重复的种类上空缺位

### Requirement: 需求条目与部分交付
需求条目 MUST 形如 `{id,cargo,qty,due,reward}`，`qty` 是剩余欠量，允许部分交付后递减，`qty` 归零即完成并移除条目；到期未完成则移除并在需求板标注，不罚款。

#### Scenario: 分两次交付
- **GIVEN** 城市 B 有一条棉花需求 `qty=8`
- **WHEN** 玩家先送 3 单位、再送 5 单位
- **THEN** 第一次后 `qty=5` 且条目仍在，第二次后条目消失并结算报酬

### Requirement: 确定性数据生成
`registerNational()` MUST 给真实小站分配 `produce`、`rate` 与初始 `demands`，保证同圈小站形成顺向货流且基地 150km 圈内存在与基地需求配对的产出货种；`buildFromGtfs()` MUST 同步这些字段。生成过程 MUST NOT 使用 `Math.random`。

#### Scenario: 同开局同数据
- **GIVEN** 相同基地与相同 GTFS 快照
- **WHEN** 两次初始化
- **THEN** 所有站点的 `produce`、`rate` 与初始 `demands` 完全一致
