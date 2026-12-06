# territory-ui · Delta Spec

## ADDED Requirements

### Requirement: 阵营可视化不占用已有颜色通道
阵营 MUST 以站点圆点的外圈环/描边与低缩放领地晕染表达，MUST NOT 改动 `#7fe9d0`（已解锁）与 `#ffd27a`（基地）语义，MUST NOT 与货种色块、需求圆点使用同一视觉通道。`syncGameLines()` 的 `setFeatureState({kind})` 按 owner 扩展；图例与 `map-hint` 更新为 4 阵营。

#### Scenario: 徽标与阵营环共存
- **GIVEN** 一座 `ai1` 拥有的城市既有产出又有 2 个需求
- **WHEN** 在 Z9 以上绘制该站
- **THEN** 圆点外圈为 `ai1` 阵营色，产出色块与需求圆点仍按货种色显示，三者可区分

### Requirement: 分级显示与避让
`zoom < 6` MUST 只画淡淡领地晕染与阵营环；`6 ≤ zoom < 9` 显示环 + 己方徽标；`zoom ≥ 9` 完整显示并在不同 owner 的相邻城之间画争夺边界虚线。徽标 MUST 沿用 `realStationLabels()` 的网格避让与 `stations(st, dim)` 的 `dim` 淡化，视口外不绘制，任何层级不得出现徽标重叠。

#### Scenario: 低缩放不铺文字
- **GIVEN** 地图缩放为 Z4 且已有多阵营领土
- **WHEN** 重绘 overlay
- **THEN** 不绘制供需数字与城名，只画圆点、阵营环与晕染

#### Scenario: 选中订单时淡化无关站点
- **GIVEN** 玩家选中一条需求或一段行程
- **WHEN** 地图重绘
- **THEN** 源站、目的站与路径高亮，其余站点徽标按 `dim` 淡化

### Requirement: 对手面板、通知与详情卡
侧栏 MUST 提供紧凑的对手面板，展示每个 AI 的名字、城数、资金、下月 `intent`（目标与价格）、本月收租额；点击可跳转地图高亮。AI 买断、预告、赎回与租费支出 MUST 通过现有 `#toast` 与一条事件列表呈现，不得用弹窗打断。`#station-card` MUST 增加归属、tier 租费、买断价与买断按钮；派车预估 MUST 单列租费行。终局 MUST 显示排名板。

#### Scenario: 意图可定位
- **GIVEN** `ai1` 预告下月买断城市 B
- **WHEN** 玩家在对手面板点击该意图
- **THEN** 地图高亮 B 并显示其买断价，玩家可直接抢先买断

#### Scenario: 事件不打断操作
- **GIVEN** 玩家正在编排行程
- **WHEN** AI 回合发生买断与收租
- **THEN** 信息以 toast 与事件列表呈现，编排草稿不被清空或阻塞
