# Tasks: add-city-tier-rarity

> 前置：`implement-order-driven-core` 已实现、`add-glanceable-decision-loop` 的面板与反馈约定已生效。
> 严格范围：只改 `data/network.js`、`src/ui.js`、`style.css`；不得改 `src/game.js`、`src/map.js`、`index.html` 结构。

## 1. 定级
- [ ] 1.1 `data/network.js` 的 `registerNational()` 按 `importance` 降序 + `idx` 升序排序，取前 5% 为 tier1、之后 15% 为 tier2、其余 tier3，并列按位置索引切分；写入站对象 `tier`。
- [ ] 1.2 把 `rateForTier(3)` 改为 `rateForTier(tier)`，`stock`/`stockCap` 沿用 `rate*3`；手工 `STATIONS` 档位不动。
- [ ] 1.3 自测：同快照两次 `registerNational()` 结果一致，各档数量符合分位数，`isHubStation()` 与 `cityCandidates()` 行为不变。

## 2. 色板与语义登记
- [ ] 2.1 `style.css` 新增 `.tier-1/2/3`（或 `--tier-*`）与 `.tier-badge`、`2px 竖条` 样式，使用 D3 的主色/亮边/暗边；不改 `:root` 既有变量。
- [ ] 2.2 在颜色语义注释处登记紫系为城市等级专用通道；tier3 徽章以亮边描轮廓。

## 3. 面板与 hover
- [ ] 3.1 `src/ui.js` 的 `renderShop()` 在 `.name` 之后输出 `<span class="tier-badge tier-N">中文名</span>` 与竖条，保持 `data-city` / `data-focus-city` 结构不变。
- [ ] 3.2 `renderOwnedStations()` 同样输出静态徽章，位置在 `.name` 之后、末尾 `.dim 基地` 之前，不改 `data-station-id`。
- [ ] 3.3 `showStationTip()` 的 `TIER n` 换成中文徽章并补一句等级自然语言说明；不动 `tipId` 缓存、`w=226`、`h` 裁剪、`pointer-events:none`、`.hidden` 与 `src/map.js` 调用点；`.tip-head`/`.tip-foot` 的橙保留。
- [ ] 3.4 图例维持 6 项与默认折叠，不新增条目与常驻文字。

## 4. 验证
- [ ] 4.1 对照 `specs/` 下两份 delta spec 的场景逐条自测。
- [ ] 4.2 确认紫系与货种色、三语义色、列车色、地图站点色、禁用态色、v2 阵营环通道均无冲突；徽章不可点、不用 `--accent`、不抢唯一主按钮。
- [ ] 4.3 回归：面板阶段式折叠与 pinned、唯一主按钮与焦点态、图例折叠、hover 自然语言化与边界定位、字号层级、`?base=`、`reset()`、教程、MapLibre 底图与 LOD/网格避让。
- [ ] 4.4 确认全库无 `Math.random`，同开局同操作序列结果一致；`read_lints` 无新增错误。
