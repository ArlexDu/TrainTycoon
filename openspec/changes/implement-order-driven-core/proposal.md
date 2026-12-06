# Proposal: implement-order-driven-core

> **当前状态**：本提案描述的订单驱动核心已在本工程代码中实现（`generateDemands()`/`dispatch()`/`deliver()`/`trips` 等已存在），因此 `specs/` 下 4 份 capability spec 视为**已实现基线**，用于回归与供后续 change 引用。
> **唯一待办**：`startup-state` —— 代码仍为 `cash: 6000`、`initialCities()` 仍免费开放一圈小站，尚未改为单城开局与列车购买。执行时只做 `tasks.md` 第 1 组，其余组按回归核对处理，不要重复实现。

## Why
现有玩法是「永久循环班列 + 编组/班次滑块」的静态放置题：`economics()` 把整条线路压成一个 `fit` 系数算月收益，`advance()` 每月重算加钱，需求只是站点上的静态标签，没有订单、库存与交付，玩家看不懂钱怎么来的。

改为「出现需求 → 派车发货 → 交付 → 接下一单」，并让产出量与需求量在地图上直接可见。站点只产一种资源、最多挂 2 个需求，车厢数由列车等级决定，页面不能混乱。开局改为只有基地属于玩家、其余站点与列车都要买、初始资金提高，解决「前期有点乱」。

## What Changes
- 资源扩到 4–6 种；站点增加 `rate/stock/stockCap/demands`，删除静态 `produce/demand` 标签语义；需求成为可接订单并允许部分交付。
- 删除编组、班次、车底资产与相关滑块/商店项；`fleet[]` 改为列车实体，车厢数由全局 `state.train` 等级决定，装载分配作为每次出车的临时决策。
- 重写 `economics()`/`advance()`/`launch()`→`dispatch()`/`estimate()`，新增需求生成、逐站装卸、交付结算、维护费与月度结算。
- 地图新增分级显示的供需徽标、标签避让、筛选器、详情卡与需求板；体素列车逐节上色；节拍条改为在途进度。
- 开局：`state.cities` 仅含基地、`state.fleet` 为空、`state.cash = 10000 + buff.cash`；候选收敛；基地自带供需与需求保底；教程与所有开局文案同步。

## Capabilities

### New Capabilities
- `startup-state`：单城开局、列车购买、资金与候选收敛、基地初始供需与需求保底、教程文案。
- `station-supply-demand`：资源种类、单产出、≤2 需求、库存与产量、需求条目规则、确定性数据生成。
- `orders-and-dispatch`：需求生成与过期、列车实体与装载分配、逐站装卸、交付结算与出车预估。
- `map-supply-display`：分级显示、徽标与避让、筛选器、详情卡、需求板、体素列车。
- `economy-and-timeline`：时间刻度、报酬/成本/维护费公式、升级轴与节拍条。

### Modified Capabilities
- 无既有 OpenSpec capability（本工程此前无提案）；对应改造现有 `Game`/`GameMap`/`UI`/`NETWORK` 单例。

## Impact
- 主要文件：`data/network.js`、`src/game.js`、`src/map.js`、`src/ui.js`、`index.html`、`style.css`、`src/tutorial.js`。
- 数据文件 `data/national/*.json` 与 `vendor/` 不改；不引入依赖、构建步骤或持久化。
- **执行顺序**：本提案必须在 `add-ai-territory-contest` 之前完成；后者依赖本提案定型的交付结算与城市集合。

## Out of Scope
AI 阵营、领土归属、买断与租费（属 `add-ai-territory-contest`）；存档、多人、真实时刻表、逐车厢购买与解挂、随机事件、违约罚金、自动调度、货运中转拆拼。

## Reference
权威设计、公式、数值与验收标准见 `docs/requirements-order-driven.md` 第 0–9 章（含「开局规则变更」）。冲突时以该文档为准。
