# Proposal: add-city-tier-rarity

> 中文名：城市等级与稀有度色板
> 性质：数据层定级 + **纯表现层**呈现；不改经营公式、需求规则与地图渲染。

## Why
工程已有 `station.tier` 三档（1 枢纽 / 2 一般 / 3 小站），但 `registerNational()` 把所有真实站写死 `tier:3`，玩家几乎感受不到等级；`cityPrice()` 不看等级，hover 只显示 `TIER n` 这种内部代号。后续 v2 的买断系数、租费分成、AI 扩张优先级与终局枢纽计数都依赖 `tier`，不做实就没有战略重量。

目标：用现成的站点重要度给真实站定级，并在左侧购买面板、已拥有站点列表与 hover 浮层用一条稀有度色阶把它变得一眼可读，同时不引入新颜色语义冲突。

## What Changes
- `registerNational()` 用已存在的 `importance`（GTFS 车次停靠次数）按分位数给真实站定 tier1/2/3，确定性打破并列；`rateForTier()` 随之生效，手工 `STATIONS` 档位不变。
- 新增紫系单色相明度阶梯作为等级专用通道，以 `.tier-1/2/3` class 与可选 `--tier-*` 变量实现，不改 `:root` 现有变量，在颜色语义注释中登记。
- 在购买面板与已拥有站点列表输出静态「2px 竖条 + 中文徽章」，`showStationTip()` 的 `TIER n` 换成中文名与自然语言等级说明。
- 图例维持 6 项且默认折叠，不新增常驻文字。

## Capabilities

### New Capabilities
- `tier-grading`：按重要度分位数定级、确定性平局、产量联动与枢纽屏蔽兼容。
- `tier-rarity-ui`：紫色色板、徽章形态与位置、面板静态输出、hover 自然语言化与颜色通道登记。

### Modified Capabilities
- `implement-order-driven-core` 的 `map-supply-display`（hover 文案）、`station-supply-demand`（真实站 tier 与 rate 来源）；依赖 `add-glanceable-decision-loop` 的面板折叠、唯一主按钮、字号层级与图例折叠约定。

## Impact
- 改动文件：`data/network.js`（定级）、`src/ui.js`（`renderShop()` / `renderOwnedStations()` / `showStationTip()`）、`style.css`（`.tier-*` 与语义注释）。
- **不改**：`src/map.js`（canvas overlay、圆点尺寸/描边、LOD、网格避让、`filterHit()` 与 hover 调用点）、`src/game.js`（含 `cityPrice()`、`isHubStation()`、`cityCandidates()` 排序、需求规则）、`index.html` 结构、`:root` 既有变量、`.legend` 项数、`add-ai-territory-contest` 的 `takeoverPrice` 公式。
- 依赖顺序：在 `implement-order-driven-core` 与 `add-glanceable-decision-loop` 的约定之后实施；与 `add-ai-territory-contest` 无强依赖，紫系不得占用 v2 阵营环/晕染通道。
- 不引入依赖、构建步骤或持久化；保持 ES5 IIFE + `window` 单例、确定性与 `Game.emit()` 被动刷新。

## Out of Scope
`cityPrice()` 乘等级系数、需求条数上限或 `qty` 按等级分档、地图圆点按等级变色/变形、图例新增条目、改动既有配色变量、v2 买断/租费公式调整。

## Reference
- 交互评审结论来自 `transport-design` 团队的 `interaction-reviewer`，依据 `AGENTS.md`、`CODEBUDDY.md`、`openspec/changes/add-glanceable-decision-loop/` 与 `docs/requirements-order-driven.md`。
- 详细决策见本 change 的 `design.md`，验收以 `specs/` 下两份 delta spec 的场景为准。
