# Project Context

## Purpose
`轨道经营 / RAIL TYCOON` — 基于全国真实铁路 GTFS 快照的浏览器端铁路货运经营原型。玩家按距离逐站解锁城市、接需求、派车发货、升级列车与设施。

## Tech Stack
- 纯前端、无构建工具、无 npm 依赖；ES5 风格 IIFE + `window` 全局单例。
- MapLibre GL JS（本地 `vendor/`）与 OpenFreeMap 矢量底图显示铁路、领地、站名和列车。Canvas 2D overlay 保留玩家站点标记。
- `serve.mjs` 为 Node 原生静态服务器，端口 5199；入口 `index.html`。
- 数据：`data/network.js`（`window.NETWORK`）、`data/national/index.json`、`data/national/network.json`。

## Global Singletons & Load Order
`NETWORK` → `src/rail.js`、`src/territory.js`、`src/operations.js`、`src/industry.js`（挂载到 `NETWORK`）→ `Game`（`src/game.js`，经营核心 + `onChange/emit` 观察者）→ `GameMap`（`src/map.js`）→ `UI`（`src/ui.js`）→ `Tutorial`（`src/tutorial.js`）。
`src/voxel-yard.js` 和 `src/yard.js` 在教学模块之后加载。货场、`UI.renderAll` 和 `Tutorial.checkProgress` 订阅 `Game.onChange`；状态在 `Game.init(base)` 后才创建。

## Domain Conventions
- 时间刻度为「月」，`Game.advance()` 推进一月；`UI` 的自动运行每 1600ms 调一次。
- **确定性**：不使用 `Math.random`，无随机否决；需求/AI 行为由 `month` 与 id 哈希派生，可复盘。
- `NETWORK.rail.route(ids)` 在铁路图上按指定顺序逐段用 A* 寻路。派车预估、区间容量、列车位置、跟随高亮及月度交付共用路线及累计里程。无路径时禁止发车。数据来源与更新见 [线网说明](../data/national/README.md)。
- 玩家与 AI 沿实际铁路逐站扩张。每条支线搜到第一站即停，并校验 A* 最短路未经过其他车站。`neighborKm` 缓存相邻站的轨道里程，购站与买断按该里程计算，单次上限 150 公里。快车跳停不提供跨站购买权。中立车站可以通过，装卸货可使用四方已开通的车站。
- 单站起步优先开放 60 公里内的小站与一般站。若范围内没有合适的站点，只开放最近的可购邻站。若首批邻站的产出全部与基地相同，本局会调整基地的产出，使首单可由一次买站完成。
- `state.cities` 只存我方站点，`state.ai` 存三个对手，`state.discovered` 是四方站点的并集。`state.owner` 记录各站归属。经过对手站时在 `trip.tollLog` 锁定过路费及收款方，交付时结清并按目的地当时的归属分成。
- 建设费按小站 300、一般站 550、枢纽 1,000 加每公里 4 计算，应用基地折扣后取整到 50。购买相邻站时立即扣款并开通，库存、需求、站点归属和邻站候选同步更新。当月即可装卸货、建厂或继续逐站购买。购站不推进月份，交期只计实际运输时间。运营中的站点可以即时买断或赎回。
- `state.suggestion` 用建设成本搜索可达货源，比较至多八处候选。地图黄虚线标出逐站扩张路径。单趟收益按当前订单、运力和归属估算，不含建设投资、维护费和未来变动。
- 首单教学随实际购站、购车、接单、发车和交付状态更新，允许跳过和中途重开。首单优先推荐需要购站数量较少的货源。`state.orderHints` 按单笔运输预估我方需求和选中的对手需求，需求板优先显示可发车订单。首单可选拼单 `state.extraLoad` 需保证不降低首单装运量、能按时交付且单趟收益提高，玩家确认后才加入派车计划。
- `state.lines` 中的固定线路独占分配的列车。推进时先补库存，再匹配未被手动草稿占用的真实需求，扣除在途数量，检查交期、区间容量和单趟利润。每月用同一套派车与交付逻辑结算。暂停保留列车，解散释放列车。线路净利扣除配车维护，站点维护只在公司账本统计。
- `state.ledger` 逐笔汇总经营与投资现金流，`state.ledgers` 保存本局逐月账本。经营净利等于交付收入和工业品销售额扣除发车费、过路费、分成和维护。建站、买车、货场投资和站点交易单列。月末现金等于月初现金加经营净利和投资净额。
- 每座已通车的我方车站有一块 8 × 8 货场。`state.yards` 按站记录建筑和库存。原产货物使用站点原有库存，调入和成品占用货场仓容。建筑投资按八成计入净资产。站点被买断后保留仓库，赎回后恢复经营。
- `state.freight` 记录工业班列，与普通派车及固定线路共用列车、轨道和现金。每月补充库存并处理商业线路后调度工业班列。发车锁定本次各站物料与装卸额度，跨月货物预留仓位，按实际停靠里程入库或外销，返站后释放在途状态。单次班列返站后暂停，解散才释放车辆。
- 工厂按建造顺序在交付后消耗原料，每条配方产出一件成品。共边起重机最多增加一次产能。成品可按八折当地出售、送往其他站加工或按原价外销。续运只带发车时已有的一件成品。成品独立存放在 `NETWORK.products`，不参与普通需求抽取。
- 普通开局的第一阶段完成首单运输后，主按钮进入第二阶段工厂教学。复用本局车站、列车和资金，返回地图可继续教学，首次销售成品并收到货款后完成。玩家可以跳过教学，也可随时从底栏进入货场。`?base=east&yard=1` 等全国路网就绪后直接打开镇江的货场。配方预览与普通订单共用按建设费寻路的货源搜索，每次只允许购买一个当前可购邻站。建厂、自动加工和出售分开结算。发货站的 `receipts` 按货种显示最近一次实际回款，外销收入只在收货站计一次。
- `?industry=1` 等待全国路网就绪后，按普通经营规则完成首单运输和第一次炼钢，第 3 月在榆树屯开始工业试玩。普通基地通过底栏或车站详情进入货场。货场以 CSS 立体积木显示最近一次装卸、建筑与库存，实际运输和结算仍以游戏月份为准。
- 开局可选择标准、近邻、激烈，调试参数分别为 `?base=north&difficulty=standard`、`close`、`intense`。目标起步间距分别约 1,500、600、230 公里，近距离局优先从同一铁路连通分量选站。
- AI 每月最多执行两项预告交易。第 8 月起优先为接近玩家的线路预留预算。AI 可以买断相邻站点，会给玩家保留最后一座站。AI 经营净收入按领地月产量总和 × 25 计算，每月上限 1,250。地图上的对手车点只展示路线。
- 第 60 月或任一方控制 60 座枢纽的当月结算后结束，按净资产、站点数、累计利润排名。运行 `node scripts/test-rail.mjs`、`node scripts/test-territory.mjs`、`node scripts/test-operations.mjs` 和 `node scripts/test-industry.mjs` 验证。
- 渲染层只读状态，`Game.emit()` 触发被动刷新。

## Authoritative Design Docs
- `docs/requirements-order-driven.md` 第 1–9 章：订单驱动核心改造（v1）。
- `docs/requirements-order-driven.md` v2 后期模块：AI 阵营与领土争夺（本提案的设计依据）。

## OpenSpec Changes
依赖顺序：
1. `changes/implement-order-driven-core/` — 订单驱动核心与开局规则（v1）。核心已实现，仅 `startup-state` 单城开局待办；其 4 份 capability spec 视为已实现基线。
2. `changes/add-glanceable-decision-loop/` — 一目了然交互改造（纯表现层；后续 change 的侧栏/图例/反馈约定应以它为准）。
3. `changes/add-city-tier-rarity/` — 城市等级定级与紫系稀有度色板（数据层 + 表现层，依赖 2 的约定）。
4. `changes/add-ai-territory-contest/` — AI 阵营与领土争夺（v2，已接入月度经营）。

## Implementation Rules
- 保持 ES5 风格与 IIFE 结构，不引入框架、打包器或依赖。
- 不破坏 `?base=` 调试入口、`reset()`、教程流程与 MapLibre 底图。
- 地图信息必须沿用分级显示（LOD）与网格标签避让，不得全量铺文字导致页面混乱。
