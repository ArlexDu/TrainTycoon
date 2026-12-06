# Design: add-city-tier-rarity

## D1. 用现成重要度分位数定级
`registerNational()` 已存 `importance: trips[i]`，不需要新数据或新管线。按分位数而非固定阈值定档，避免枢纽泛滥：排序后前 5% 为 tier1、之后 15% 为 tier2、其余 tier3。并列值 MUST 以 `importance` 降序 + `idx` 升序排序后按位置索引切分，保证同快照结果一致、档位不漂移。手工 `STATIONS` 保留原 `tier`。

`rate` 由 `rateForTier(tier)` 派生（`stock`/`stockCap` 沿用 `rate*3`），使等级有最低限度的经营含义；这是本提案唯一触碰经济数值之处，范围限定在 `data/network.js`。若后续要求退回纯表现层，只需把真实站 `rate` 固定为 `rateForTier(3)` 而保留 tier 标签。

## D2. 不改枢纽屏蔽与候选排序
`isHubStation()` 按名字比对 `N.stations`，`cityCandidates()` 的屏蔽条件是 `isHubStation(s) && state.cities.length < 40`，与 `tier` 无关；因此按重要度产生的 tier1 真实站能正常进入候选。候选还要过 150km、`byDirection(ranked, perDir)` 与开局 `slice(0,4)`，排序键是 `needed[produce]` 优先 + km 升序，不看 tier/importance，故 tier1 在购买面板属低频出现——**色板可辨性不得押在它身上**，靠徽章与 hover 自解释即可。

## D3. 紫系单色相是唯一可行色阶
金/银/铜惯例全被货种色与 `--accent`/`--ink` 占满；橙、青绿、红是固定语义色；teal/gold/cream 是地图站点语义；灰蓝是禁用态；外圈环已预约给 v2 阵营色。紫色是仓库内唯一未使用的色相，单色相只用明度一个维度，不额外消耗语义通道：

| tier | 名称 | 主色 | 亮边 | 暗边 |
|---|---|---|---|---|
| 1 | 枢纽 | `#c9a2ff` | `#e4ccff` | `#7d5bb5` |
| 2 | 一般站 | `#9a72d4` | `#c39ae8` | `#634a94` |
| 3 | 小站 | `#6d54a0` | `#8f74bd` | `#493575` |

亮/暗边 2px 复用体素方块约定；tier3 在 `#132033` 上偏暗，徽章 MUST 以亮边描轮廓。

## D4. 形态与输出方式
3px 左侧色条已被 `.order-item.urgent`（红）与 `.panel-head.current`（橙）占用，等级改用 **2px 竖条 + 方块徽章**。徽章是 10–11px 系统无衬线的不可点信息标记，不得复用 `.dim`（等宽字体中文不齐），不得用 `--accent`、不得做成 `.primary` 或挂事件/动画状态。位置在 `.name` 之后、末尾 `.dim 基地` 之前。

面板折叠只切 class、不删不重建 `innerHTML`，因此徽章 MUST 由 `renderShop()` 与 `renderOwnedStations()` 每次全量重绘时直接输出静态 HTML + class，不依赖展开/tab 事件或初始化钩子，不改 `data-city`/`data-station-id` 结构。

## D5. hover 自解释而非图例
列表与 hover 已有中文名，图例不加第 7 项、维持 6 项默认折叠。`showStationTip()` 把 `TIER n` 换成中文徽章并补一句等级带来的自然语言说明；不得动 `tipId` 缓存、`w=226`、`h = box.offsetHeight || 130` 边界裁剪、`pointer-events:none`、`.hidden` 切换与 `src/map.js` 调用点。`.tip-head`/`.tip-foot` 的橙保留，紫色不接管。

## D6. 不动地图与经营公式
`AGENTS.md` 与 `add-glanceable-decision-loop` 约定 `src/map.js` 不改，且圆点外圈/描边已分配给 v2 阵营环，故本提案不做地图同源圆点。`cityPrice()` 不乘系数（否则与 v2 `takeoverPrice = cityPrice × tier系数 × 2.5` 双重计价），需求规则不按等级分档（撞「每城 ≤2」与多处硬编码 2，且 `rateForTier` 已在加权）。v2 规格无需修改。

## D7. 颜色语义登记
在 `style.css` 的颜色语义注释中登记紫系为「城市等级专用通道」，不改 `:root` 既有变量；新增 `--tier-*` 变量或直接使用 `.tier-1/2/3` class。
