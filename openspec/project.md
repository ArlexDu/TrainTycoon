# Project Context

## Purpose
`轨道经营 / RAIL TYCOON` — 基于全国真实铁路 GTFS 快照的浏览器端铁路货运经营原型。玩家按距离逐站解锁城市、接需求、派车发货、升级列车与设施。

## Tech Stack
- 纯前端、无构建工具、无 npm 依赖；ES5 风格 IIFE + `window` 全局单例。
- MapLibre GL JS（本地 `vendor/`）显示虚构地形、铁路、领地、站名和列车。Canvas 2D overlay 保留玩家站点标记。OpenFreeMap 仅提供字形。
- `serve.mjs` 为 Node 原生静态服务器，端口 5199；入口 `index.html`。
- 数据：`data/network.js`（`window.NETWORK`）、`data/national/index.json`、`data/national/network.json`。

## Global Singletons & Load Order
造化平台先加载 `vendor/zaohua-platform-sdk.js` 和 `src/platform.js`，上报加载状态并注册暂停与恢复回调。平台暂停期间，`UI` 停止调用 `Game.tick`。恢复后沿用玩家原先的运行状态。本机 Chrome 可独立运行，造化上传包和验证记录保留在本地。

`NETWORK` → `src/rail.js`、`src/territory.js`、`src/operations.js`、`src/industry.js`、`src/timetable.js`（挂载到 `NETWORK`）→ `Game`（`src/game.js`，经营核心 + `onChange/emit` 观察者）→ `src/terrain.js` → `GameMap`（`src/map.js`）→ `UI`（`src/ui.js`）→ `Tutorial`（`src/tutorial.js`）。
`src/voxel-yard.js` 和 `src/yard.js` 在教学模块之后加载。货场、`UI.renderAll` 和 `Tutorial.checkProgress` 订阅 `Game.onChange`；状态在 `Game.init(base)` 后才创建。

## Domain Conventions
- `NETWORK.terrainTile` 在本地按瓦片坐标生成虚构丘陵与等高线。地图不请求真实地形、水系、道路或城区瓦片。缺少 `createImageBitmap` 时使用纯色背景。地形只用于显示，不参与里程或运价计算。
- 地图、开局、订单、货场和途经站搜索统一使用车站的虚构名 `name`。同一快照中每站名字唯一，重开不变。`sourceName` 保留原名，供内部匹配预设基地、枢纽和工业试玩路线使用。站点 ID、坐标与铁路几何沿用原数据。
- 每天 1440 游戏分钟。发车自动走时，默认 1 秒对应 1 分钟，可切换 4×、16×、64×。暂停与隐藏标签页停止计时。`Game.tick(seconds)` 和 `Game.advance()` 共用 `advanceMinutes`，后者处理当日剩余时间至次日零点。
- `NETWORK.timetable.schedule` 冻结实际路线、车型、装卸批次和站台时段。内燃、电力、动车组各按 80、108、148 km/h 运行。每批准备 3 分钟，每节按货种耗时 3–8 分钟，起重机降低每节耗时。加建站台支持并行。装卸不改变里程，经过站不停车，卸完该批才入库或到账。在途换代从下一趟起生效。
- **确定性**：不使用 `Math.random`，无随机否决；需求/AI 行为由 `day` 与 id 哈希派生，可复盘。
- 普通开局等全国铁路网就绪后，在本地从东、南、西、北各抽一座可起步的单线小站，不请求 IP 定位。每局只能在这四站中选一座，附带区域加成。切换难度或卡片不换站，重新开局时 `Game.startingBases(seed, previous)` 根据新种子和上局候选抽站。站名搜索仅用于派车途经站。`?base=east`、`?base=站点ID` 与 `?industry=1` 保留为调试入口。
- 铁路图底栏保留运行与暂停、倍速、推进一天和体素货场。固定线路由侧栏管理，跳过教学后可在「信息」中重新开启。通过「排名」中的「重新开局」确认清空本局。
- `NETWORK.rail.route(ids)` 在铁路图上按指定顺序逐段用 A* 寻路。派车预估、区间容量、列车位置、跟随高亮及分站交付共用路线及累计里程。无路径时禁止发车。数据来源与更新见 [线网说明](../data/national/README.md)。
- 玩家与 AI 沿实际铁路逐站扩张。每条支线搜到第一站即停，并校验 A* 最短路未经过其他车站。`neighborKm` 缓存相邻站的轨道里程，购站与买断按该里程计算，单次上限 150 公里。快车跳停不提供跨站购买权。中立车站可以通过，装卸货可使用四方已开通的车站。
- 单站起步优先开放 60 公里内的小站与一般站。若范围内没有合适的站点，只开放最近的可购邻站。若首批邻站的产出全部与基地相同，本局会调整基地的产出，使首单可由一次买站完成。
- 四张区域卡要求基地与首单货源站能支撑一座盈利的基础工厂，按日售一件、往返运费和两站一车维护费筛选。区域卡的 D1 整单报酬最低 500，调试指定站点和原预设无此保底。教学期间购站保留工厂目标，玩家可主动切换。缺乏可达原料时可以保留本局结束教学。
- 同日派车预估以已入账经营收支加本趟利润、减当前全队和站点维护费计算，跨日不预收。车辆商店允许全队换代，动车组要求至少 12 站，资本支出只扣一次，在途快照保持原车型。
- `state.cities` 只存我方站点，`state.ai` 存三个对手，`state.discovered` 是四方站点的并集。`state.owner` 记录各站归属。经过对手站时在 `trip.tollLog` 锁定过路费及收款方，交付时结清并按目的地当时的归属分成。
- 建设费按小站 300、一般站 550、枢纽 1,000 加每公里 4 计算，应用基地折扣后取整到 50。购买相邻站时立即扣款并开通，库存、需求、站点归属和邻站候选同步更新。当日即可装卸货、建厂或继续逐站购买。购站不推进时间，交期只计实际运输时间。运营中的站点可以即时买断或赎回。
- `state.suggestion` 用建设成本搜索可达货源，比较至多八处候选。地图黄虚线标出逐站扩张路径。单趟收益按当前订单、运力和归属估算，不含建设投资、维护费和未来变动。
- 首单教学随实际购站、购车、接单、发车和交付状态更新，允许跳过和中途重开。首单优先推荐需要购站数量较少的货源。`state.orderHints` 按单笔运输预估我方需求和选中的对手需求，需求板优先显示可发车订单。首单可选拼单 `state.extraLoad` 需保证不降低首单装运量、能按时交付且单趟收益提高，玩家确认后才加入派车计划。
- `state.lines` 中的固定线路独占配车。绑定一笔目的站需求，扣除在途量，按往返里程、租费、卸货时刻和返站时刻检查利润、交期及赛期。沿途经站折返，返站有余单可立即再发。完单或过期后自动暂停，玩家明确续接同站同货种的新单。暂停保留列车，解散释放列车。
- `state.ledger` 逐笔汇总经营与投资现金流，`state.ledgers` 保存本局逐日账本。经营净利等于交付收入和工业品销售额扣除发车费、过路费、分成和维护。建站、买车、货场投资和站点交易单列。日末现金等于日初现金加经营净利和投资净额。
- 每座已通车的我方车站有一块 8 × 8 货场。`state.yards` 按站记录建筑和库存。原产货物使用站点原有库存，调入和成品占用货场仓容。建筑投资按八成计入净资产。站点被买断后保留仓库，赎回后恢复经营。
- `state.freight` 记录工业班列，与普通派车及固定线路共用列车、轨道和现金。排班后立即调度，可选每日一趟、连续往返、单次或按库存补货。发车锁定本次各站物料与装卸额度，跨日货物预留仓位，按真实停站作业结束时间入库或外销，返站后释放在途状态。单次班列返站后暂停，解散才释放车辆。
- 工厂在日末交付结清后按建造顺序消耗原料，随后产地补充次日库存，每条配方产出一件成品。共边起重机最多增加一次产能。成品可按八折当地出售、送往其他站加工或按原价外销。续运只带发车时已有的一件成品。成品独立存放在 `NETWORK.products`，不参与普通需求抽取。
- 仓库默认手动出售。每站每种成品可单独设置日末保留数量，零表示全卖。本站全部加工完成后，超额库存按当地售价记入当日销售，不动原料、在途货物和已锁定车厢。停运提示可打开仓库、班列或对应的赎回按钮。
- 普通开局的第一阶段完成首单运输后，主按钮进入第二阶段工厂教学。复用本局车站、列车和资金，返回地图可继续教学，首次销售成品并收到货款后完成。玩家可以跳过教学，也可随时从底栏进入货场。`?base=east&yard=1` 等全国路网就绪后直接打开星帆渡的货场。配方预览与普通订单共用按建设费寻路的货源搜索，每次只允许购买一个当前可购邻站。建厂、自动加工和出售分开结算。发货站的 `receipts` 按货种显示最近一次实际回款，外销收入只在收货站计一次。
- `?industry=1` 等待全国路网就绪后，按普通经营规则完成首单运输和第一次炼钢，第 3 日在玄槐洲开始工业试玩。普通基地通过底栏或车站详情进入货场。货场以 CSS 立体积木显示最近一次装卸、建筑与库存，实际运输按分钟运行，生产和经营账本按日结算。
- 货物图标由 `UI.cargoIcon` 统一提供。生产页可查看五种加工配方，仓容占用包含在途预留。派车计划显示去程编组，在途条与班列卡共用本趟时刻表的车头和实际装载。新增体素小图用 `node scripts/generate-voxel-icons.mjs --check` 校验。
- 开局可选择标准、近邻、激烈，调试参数分别为 `?base=north&difficulty=standard`、`close`、`intense`。目标起步间距分别约 1,500、600、230 公里，近距离局优先从同一铁路连通分量选站。
- AI 每日最多执行两项预告交易。第 8 日起优先为接近玩家的线路预留预算。AI 可以买断相邻站点，会给玩家保留最后一座站。AI 经营净收入按领地日产量总和 × 25 计算，每日上限 1,250。地图上的对手车点只展示路线。
- 第 60 日或任一方控制 60 座枢纽的当日结算后结束，按净资产、站点数、累计利润排名。运行 `node scripts/test-rail.mjs`、`node scripts/test-territory.mjs`、`node scripts/test-operations.mjs`、`node scripts/test-industry.mjs` 和 `node scripts/test-timetable.mjs` 验证。
- 渲染层只读状态，`Game.emit()` 触发被动刷新。

## 现行规则与验收依据
经营规则以本页和已落地的 OpenSpec 增量规范为准。同一条要求有多个版本时，按下方依赖顺序应用后续变更。未被修改的要求继续沿用。

- 开局、逐站购站、订单找货与铁路寻路见 [铁路经营](changes/add-railway-operations/specs/railway-operations/spec.md)、[开局规则](changes/add-railway-operations/specs/startup-state/spec.md) 和 [按序寻路](changes/add-railway-operations/specs/railway-routing/spec.md)。
- 运行时间、区间容量和结算顺序见 [每日经营](changes/update-daily-rail-simulation/specs/economy-and-timeline/spec.md) 与 [派车交付](changes/update-daily-rail-simulation/specs/orders-and-dispatch/spec.md)。区间容量为 4 列加基地加成。满载时等待车次结束，商店不出售区间扩容。
- 配车与装卸见 [固定线路](changes/update-daily-rail-simulation/specs/fixed-route-dispatch/spec.md)、[站台作业](changes/update-daily-rail-simulation/specs/station-handling/spec.md)、[体素货场](changes/add-voxel-freight-yards/specs/voxel-freight-yards/spec.md) 和 [工业调度](changes/update-daily-rail-simulation/specs/industrial-services/spec.md)。
- 竞争、交易与租费沿用 [AI 竞争规范](changes/add-ai-territory-contest/specs/)，回合、冷却和租费统计按日计算。

## 历史资料
[订单驱动需求文档](../docs/requirements-order-driven.md) 保留 v1、v2 的原始设计与数值，供追溯使用。旧版月制、按月走行里程和站点施工等待均已失效。

## OpenSpec Changes
依赖顺序：
1. `changes/implement-order-driven-core/` — 订单驱动核心与开局规则（v1）。单城开局已实现。首单保底、线路与日制以 5–8 的增量为准。
2. `changes/add-glanceable-decision-loop/` — 一目了然交互改造（纯表现层；后续 change 的侧栏/图例/反馈约定应以它为准）。
3. `changes/add-city-tier-rarity/` — 城市等级定级与紫系稀有度色板（数据层 + 表现层，依赖 2 的约定）。
4. `changes/add-ai-territory-contest/` — AI 阵营与领土争夺（v2，已接入每日经营）。
5. `changes/add-railway-operations/` — 追补按序寻路、逐站即时开通、找货与首单、竞争进度、固定配车和账本。
6. `changes/add-voxel-freight-yards/` — 追补加工、站台、工业往返、外销与普通开局教学。
7. `changes/update-daily-rail-simulation/` — 日内时钟、站台预约、按车型行驶、固定线路返程与手动续单。历史月制条款由这一变更取代。
8. [首厂与持续经营](changes/improve-first-industry-loop/specs/first-industry-loop/spec.md) — 开局收益、配方选择、全队换代和留存销售。运行 `node scripts/test-first-industry.mjs --all` 对 2,600 个种子产生的推荐站按站去重并覆盖三档竞争强度。
9. [选站与底栏精简](changes/simplify-start-and-controls/specs/feedback-and-onboarding/spec.md) — 普通开局固定四选一，取代此前的自选基地和换一批规则。保留调试、派车搜索、教学和重开能力。

## Implementation Rules
- 保持 ES5 风格与 IIFE 结构，不引入框架、打包器或依赖。
- 不破坏 `?base=` 调试入口、`reset()`、教程流程与 MapLibre 底图。
- 地图信息必须沿用分级显示（LOD）与网格标签避让，不得全量铺文字导致页面混乱。
