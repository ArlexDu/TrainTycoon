# tier-rarity-ui · Delta Spec

## ADDED Requirements

### Requirement: 紫系等级专用色板
等级 MUST 使用下列紫系单色相明度阶梯，以 `.tier-1/2/3` class 或新增 `--tier-*` 变量实现；MUST NOT 修改 `:root` 既有变量，并 MUST 在颜色语义注释中登记为「城市等级专用通道」。

| tier | 名称 | 主色 | 亮边 | 暗边 |
|---|---|---|---|---|
| 1 | 枢纽 | `#c9a2ff` | `#e4ccff` | `#7d5bb5` |
| 2 | 一般站 | `#9a72d4` | `#c39ae8` | `#634a94` |
| 3 | 小站 | `#6d54a0` | `#8f74bd` | `#493575` |

tier3 徽章 MUST 以亮边描轮廓保证在 `#132033` 上可读。紫色 MUST NOT 用于 `.tip-head`/`.tip-foot`、`.primary`、当前主任务或 v2 阵营环/晕染。

#### Scenario: 不占用既有语义
- **GIVEN** 页面同时展示主按钮、正向数值、紧急订单红条、货种图标与等级徽章
- **WHEN** 检查各元素用色
- **THEN** 橙/青绿/红/货种色语义不变，紫色只出现在等级徽章与竖条上

### Requirement: 徽章形态、字号与静态输出
等级 MUST 以「2px 竖条 + 方块徽章」呈现，使用中文名「枢纽 / 一般站 / 小站」，字号 10–11px 系统无衬线，MUST NOT 复用 `.dim`（等宽）、MUST NOT 做成可点元素、`.primary` 形态或挂事件/动画状态。徽章 MUST 由 `renderShop()` 与 `renderOwnedStations()` 全量重绘时直接输出静态 HTML + class，位置在 `.name` 之后、末尾 `.dim 基地` 之前；MUST NOT 改 `data-city`/`data-focus-city`/`data-station-id` 结构。

#### Scenario: 折叠展开不丢徽章
- **GIVEN** 购买面板处于折叠态
- **WHEN** 阶段推进使面板展开
- **THEN** 徽章正常显示，不依赖展开/tab 事件或初始化钩子，且 pinned 行为不受影响

#### Scenario: 唯一主按钮不被抢
- **GIVEN** 列表里有多枚紫色徽章
- **WHEN** 检查主界面可点主按钮
- **THEN** 恰好 1 个 `.primary`，徽章均不可点且不使用 `--accent`

### Requirement: hover 自解释，图例不变
`showStationTip()` MUST 把 `TIER n` 换成中文徽章并补一句等级自然语言说明；MUST NOT 改动 `tipId` 缓存、`w=226`、`h = box.offsetHeight || 130` 边界裁剪、`pointer-events:none`、`.hidden` 切换与 `src/map.js` 调用点。`.legend` MUST 维持 6 项且默认折叠，不新增条目或常驻文字。

#### Scenario: hover 可读
- **GIVEN** 玩家悬停一座 tier1 站点
- **WHEN** 浮层显示
- **THEN** 出现中文「枢纽」与自然语言等级说明，不出现裸 `TIER 1`，浮层边界定位与调用点不变

#### Scenario: 图例不加项
- **GIVEN** 玩家展开图例
- **WHEN** 查看条目
- **THEN** 仍是原有 6 项，展开态不持久化

### Requirement: 地图与经营公式不动
本能力 MUST NOT 修改 `src/map.js`（canvas overlay、圆点尺寸/描边、LOD、网格避让、`filterHit()` 与 hover 调用点），MUST NOT 修改 `src/game.js`（含 `cityPrice()`、`isHubStation()`、`cityCandidates()` 排序与需求规则），MUST NOT 修改 `add-ai-territory-contest` 的 `takeoverPrice` 公式。

#### Scenario: 地图表现一致
- **GIVEN** 定级与色板已实施
- **WHEN** 在各缩放层级重绘地图
- **THEN** 站点圆点大小/颜色、徽标、需求色点与标签避让与实施前一致
