# tier-grading · Delta Spec

## ADDED Requirements

### Requirement: 按重要度分位数定级
`registerNational()` MUST 用已存在的 `importance`（GTFS 车次停靠次数）给真实站定级：按 `importance` 降序 + `idx` 升序排序后，前 5% 为 tier1、之后 15% 为 tier2、其余 tier3；并列值 MUST 按排序后的位置索引切分，不得用固定阈值导致档位漂移。手工 `STATIONS` MUST 保留原 `tier`。

#### Scenario: 同快照一致
- **GIVEN** 相同 GTFS 快照
- **WHEN** 两次调用 `registerNational()`
- **THEN** 每个真实站的 `tier` 完全一致，且三档数量符合 5% / 15% / 80% 的分位

#### Scenario: 并列不漂移
- **GIVEN** 大量站点 `importance` 相同且跨越 5% 边界
- **WHEN** 定级完成
- **THEN** 边界处由 `idx` 升序决定归属，结果确定且不随遍历顺序变化

### Requirement: 产量随等级派生
真实站的 `rate` MUST 由 `rateForTier(tier)` 派生（6 / 4 / 2），`stock` 与 `stockCap` 沿用 `rate*3`。这是本能力唯一允许触碰经济数值之处，范围限定在 `data/network.js`。

#### Scenario: 枢纽产量更高
- **GIVEN** 一座定级为 tier1 的真实站与一座 tier3 的真实站
- **WHEN** 读取两者的 `rate` 与 `stockCap`
- **THEN** 分别为 6 / 18 与 2 / 6

### Requirement: 不改枢纽屏蔽与候选排序
`isHubStation()` MUST 继续按名字比对 `N.stations`，`cityCandidates()` 的屏蔽条件与排序键 MUST NOT 因 `tier` 改变；按重要度产生的 tier1 真实站 MUST 能正常进入候选列表。

#### Scenario: tier1 真实站可购买
- **GIVEN** 一座不与手工枢纽同名、与已解锁站线路相邻且距离 ≤150km 的 tier1 真实站
- **WHEN** 调用 `cityCandidates()`
- **THEN** 它出现在候选中且带回 `tier:1`，不因等级或 `cities.length < 40` 被屏蔽

#### Scenario: 候选排序不变
- **GIVEN** 多个候选站等级不同
- **WHEN** 生成候选与购买面板列表
- **THEN** 排序仍是 `needed[produce]` 优先 + km 升序，方向轮转与开局 `slice(0,4)` 规则不变
