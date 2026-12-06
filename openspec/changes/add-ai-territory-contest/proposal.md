# Proposal: add-ai-territory-contest

## Why
订单驱动核心（v1）解决了前期反馈链断裂的问题，但后期需求板仍会退化为重复点击，现金溢出、城市解锁后失去持续价值。需要一个把「优化单个订单」升级为「预判对手、控制咽喉、算长期收益」的后期模块。

在远离玩家基地处放置 3 个 AI 阵营，以相同规则各自发育，形成抢站点的大作战：城市可从其他阵营按溢价买断，AI 也能买玩家的城；不买断也可进入对方城市经营，但收入需按城市等级交租。这样 `tier`、`cityPrice()`、`graph()`、订单报酬与地图 LOD 全部被复用，无需另造玩法。

## What Changes
- 把单一「已解锁站点」拆为 `discovered`（全阵营并集）与 `owned`（`ownerOf` 归属），`graph()`/`pathBetween()`/`syncGameLines()` 改跑 `discovered`，`cityCandidates()` 感知归属。
- 新增 3 个轻量 AI 阵营：只模拟领土、现金与确定性扩张启发式，不跑完整订单/列车模拟；地图上的 AI 列车仅为装饰。
- 新增买断/赎回、下月意图预告、冷却与接触条件；所有权转移严格不扰动在途状态。
- 新增交付分成（按目的站 `tier` 百分比）与过路费（按 `tier` 固定额），含上限与同城递减，并在派车预估与月度结算中单列。
- 新增阵营环/领地晕染的地图显示、对手面板、事件通知、站点详情卡的归属与买断价、终局排名板。

## Capabilities

### New Capabilities
- `territory-ownership`：全阵营城市图、归属不变量、转移边界与候选列表。
- `ai-actors`：3 个 AI 的开局、确定性扩张、意图预告与终局。
- `rent-and-toll`：交付分成、过路费、租费上限与结算透明度。
- `territory-ui`：阵营可视化、对手面板、通知与详情卡扩展。

### Modified Capabilities
- `implement-order-driven-core` 的 `orders-and-dispatch`（交付结算增加租费）、`territory-ownership` 依赖的 `cityCandidates()`/`buyCity()`、`map-supply-display`（阵营环与 LOD 扩展）、`economy-and-timeline`（结算明细）。

## Impact
- 主要文件：`src/game.js`、`data/network.js`、`src/map.js`、`src/ui.js`、`index.html`、`style.css`、`src/tutorial.js`。
- 依赖顺序：**必须在 `implement-order-driven-core` 完成后实施**；本提案依赖其定型的交付结算、城市集合与开局对称状态，核心未定型即动会返工。
- 数据文件 `data/national/*.json` 不改；`vendor/` 不改。
- 不引入新依赖、构建步骤或持久化。

## Out of Scope
AI 完整派车/订单模拟、共享区间容量的堵线战、竞价拍卖、宣战/联盟/外交、AI 主动升级列车、随机事件、存档、联机。

## Reference
详细设计、公式、数值与验收标准见 `docs/requirements-order-driven.md` 的「v2 后期模块：AI 阵营与领土争夺」章节。冲突时以该文档为准。开局规则与核心玩法见 `implement-order-driven-core` 提案及其 `startup-state` spec。
