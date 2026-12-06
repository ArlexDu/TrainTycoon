# map-supply-display · Delta Spec

## ADDED Requirements

### Requirement: 供需徽标与颜色通道
只有已解锁站点 MUST 画供需徽标；未解锁候选维持橙色虚线框，供需只在 hover 与商店预览。站点圆点颜色 MUST 保持「已解锁/基地/选中」语义；产出 MUST 用紧贴圆点右下的 5px 方块取 `cargo.color`，需求 MUST 用紧贴右上的小圆点取所需资源色，2 个时并排。数量只显示库存数字与欠量数字，不显示百分比或进度条。

#### Scenario: 三通道可区分
- **GIVEN** 某站既有产出又有 2 个需求
- **WHEN** 在 Z9 以上绘制
- **THEN** 圆点、产出色块与两个需求圆点各自可区分，数字与需求板一致

### Requirement: 分级显示与避让
`zoom < 6` MUST 只画圆点与小色块、无文字数字；`6 ≤ zoom < 9` 显示紧凑徽标；`zoom ≥ 9` 展开站名与完整数值。徽标 MUST 与 `realStationLabels()` 共用网格避让，视口外不绘制，超量的完整徽标降级为 L0 小色块，任何层级不得重叠。

#### Scenario: 低缩放不铺文字
- **GIVEN** 缩放为 Z4
- **WHEN** 重绘 overlay
- **THEN** 不绘制供需数字与城名，只画圆点与色块

#### Scenario: 与真实站名共存
- **GIVEN** 缩放 Z11 且一屏内有大量真实站名
- **WHEN** 重绘 overlay
- **THEN** 徽标与站名共用避让网格，无重叠、无视口外绘制

### Requirement: 筛选器、详情卡与需求板
`GameMap.setFilter()` MUST 支持全部 / 只看有需求 / 只看有库存 / 按货种筛选；选中订单或列车时其余徽标 MUST 按 `dim` 淡化并高亮源站、目的站与路径。点击站点 MUST 弹出 `#station-card`，显示精确数值与订单列表；侧栏 MUST 有按截止月排序的需求板，点击即在地图高亮并进入派车流程。

#### Scenario: 从需求板到派车
- **GIVEN** 需求板上有一条棉花需求
- **WHEN** 玩家点击该条目
- **THEN** 地图高亮目的城与相关站点，派车草稿进入待分配状态

### Requirement: 体素列车与单向走行
`trains()` MUST 按每节车厢的 `cargo` 取 `CARGO_VOX` 上色；`positionOn()` MUST 改为单向进度插值，不得再往返循环。

#### Scenario: 混装列车外观
- **GIVEN** 一趟车前 3 节装矿石、后 1 节装棉花
- **WHEN** 绘制该列车
- **THEN** 机车之后各节分别呈现矿石与棉花的体素配色，且列车沿行程单向前进
