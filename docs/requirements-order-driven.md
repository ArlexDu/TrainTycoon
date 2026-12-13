# 需求文档：订单驱动玩法 + 站点供需地图显示

> 本文保留初版需求与原始数值。现行经营规则见 [项目上下文](../openspec/project.md)。[铁路经营](../openspec/changes/add-railway-operations/proposal.md) 规定按序寻路与购站即用，[体素货场](../openspec/changes/add-voxel-freight-yards/proposal.md) 补充工业运输、加工和教学。[按日运行](../openspec/changes/update-daily-rail-simulation/proposal.md) 取代下文的月制、固定每月里程和到站即交付规则。日内按车型时速行驶，卸完到账，日末汇总，固定线路按单往返。

> 交付目的：交给 AI 直接按此文档改造 `c:/Projects/Transport` 工程。
> 工程现状：纯前端、无构建工具，`window.NETWORK` / `Game` / `GameMap` / `UI` / `Tutorial` 五个 IIFE 全局单例；MapLibre GL + Canvas overlay；`src/game.js` 为经营核心，`src/map.js` 为地图绘制与交互，`data/network.js` 为静态数据层。

---

## 0. 目标与现状

把现有「永久循环班列 + 滑块优化」改成「出现需求 → 派车发货 → 交付 → 接下一单」，并且**产出量与需求量必须在地图上直接可见**。

硬约束：

- 一个城市只生产一种资源；
- 一个城市最多同时挂 2 个需求；
- 页面不能混乱（信息分层是验收项，不是可选项）。

现状要点（供定位代码）：

- `data/network.js` 的 `s()` 构造 `{id,name,lon,lat,tier,produce,demand}`，`produce`/`demand` 各是单个货种 ID；`CARGO` 只有 `coal`/`electronics` 两种，含 `price/cap/load/color/short`；`registerNational()` 给真实小站按最近枢纽继承产/需并按索引奇偶翻转。
- `src/game.js` 的 `economics()` 把整条线路压成 `fit` 系数（0.35 / 0.60 / 0.65 / 1.0）算月收益；`advance()` 每月对每列班列重算 `economics()` 加钱；**没有库存、没有订单、没有交付**。
- 编组是 `state.cars`（车底资产）、`state.draft.cars`、`fleet[].cars` 三个整数；班次是整数 `freq`；`TRAINS.haul` 为 4/5/6，已是「等级决定车厢」的雏形；`state.train` 是全局车型单例。
- `src/map.js` 的 `stations(st, dim)` 画已解锁站点像素圆点与名称（名称在 `home || zoom>6` 时显示），`hover` 时画 `name · 产X 需Y`；`realStationLabels()` 在 Z9/Z10/Z11 分级显示真实站名并做网格避让；`positionOn()` 用 `u = t<.5 ? t*2 : (1-t)*2` 做去程/回程循环插值；`trains()` 按 `CARGO_VOX[r.cargo]` 给整列车上色。
- `src/game.js` 的 `graph()` + `pathBetween()`（Dijkstra）负责经营层寻址，`src/map.js` 的 `railPath()`（BFS）负责真实线网几何，`intervalsOf()`/`usedCapacity()`/`state.capacity` 负责区间容量。
- `index.html` 侧栏三个面板（01 行程编排 / 02 财富与升级 / 03 月度结算），底部节拍条，`#overlay` canvas 承担全部经营层绘制；`src/ui.js` 的 `renderAll()` 订阅 `Game.onChange`。
- `src/game.js` 文件头明确「确定性规划 + 门槛式成长，无骰子、无随机否决」，全库无 `Math.random`。
- 开局现状：`initialCities(b)` 按东南西北各取 `RING_PER_DIR=3` 个真实小站免费开放一圈（开局约 13 站），`ensureNational()` 在 GTFS 加载后补齐；`state.cash = 6000 + buff.cash`，`state.fleet = []`。

### 开局规则变更（本次明确）

前期太乱，开局改为「**只有基地是你的，其余站点与列车都要买**」，并提高初始资金：

1. `state.cities = [homeStation()]`，**仅基地一座**；`initialCities()` 删除按方向取小站的逻辑，`ensureNational()` 不再补齐开局一圈小站，只保留基地对应的真实站。`START_RADIUS_KM`、`RING_PER_DIR` 保留给 v2 的候选圈计算或移除。
2. `state.fleet = []`，**列车必须购买**；商店新增「购买列车」项，与「车辆换代」分开；`trainPrice() = 1600 + 600 * fleet.length`（递增），全局等级仍决定每列车厢数。
3. `state.cash = 10000 + buff.cash`（原 6000）。开局最低启动成本：1 台车 1600 + 1 座城约 250–450 + 发车成本 600 ≈ 2450–2650，留出约 7300 容错 2–3 次失误。
4. **基地必须自带初始供需**：基地有唯一 `produce`、`rate`、初始 `stock`，并挂 1 条初始需求（不与产出同种）。这样开局只需买 1 座配对城市 + 1 台列车即可完成第一次交付，避免「买了城还没法开张」。
5. **开局候选收敛**：初始 `cityCandidates()` 用 `byDirection(list, 1)` 且最多展示 4 座（东南西北各 1）；已解锁城市达到 5 座后才放宽到 `perDir=2`。钱多 + 全站可买反而更乱，收敛选项才是解决「乱」的关键。
6. **开局需求保底**：`registerNational()` 保证基地 150km 圈内至少存在一种与基地需求匹配的产出货种；开局保底 2–3 条需求，其中至少 1 条可由「基地 + 一次购买」满足。
7. 文案同步：`index.html` 的 `start-sub`、`BASES[].lines` 的「开局开放：X 周围一圈小站点」、`src/tutorial.js` 前几步改为「买第一座城 → 买第一台车 → 接第一单」的引导。

---

## 1. 数据模型

### 1.1 资源

`NETWORK.CARGO` 扩到 4–6 种，建议：煤炭 `coal`、矿石 `ore`、棉花 `cotton`、粮食 `grain`、电子产品 `electronics`。每种保留 `id/name/short/color/price`，新增 `icon`（单字或符号）；删除 `cap`/`load`，**统一为 1 节车厢 = 1 单位货物**，简化装载分配为背包题。每种补一个 `CARGO_VOX` 体素配色（`src/map.js` 顶部常量表）。

### 1.2 站点供需（核心约束）

站点对象改为：

```js
{ id, name, lon, lat, tier, hub, idx, real,
  produce: 'ore',           // 唯一产出货种，可为 null
  rate: 4,                  // 每月产量（单位）
  stock: 12, stockCap: 12,  // 当前库存 / 库存上限
  demands: [                // 长度 0..2，硬上限 2
    { id:'D17', cargo:'cotton', qty:8, due:14, reward:1680 },
    { id:'D18', cargo:'electronics', qty:3, due:20, reward:900 }
  ]
}
```

规则：

1. **一个城市只生产一种资源**（`produce` 单值）。
2. **一个城市最多同时 2 个需求条目**，两个条目货种必须不同；需求条目不得与本站 `produce` 同种（避免原地交付）。
3. 需求条目本身就是可接的订单，`qty` 是**剩余欠量**（允许部分交付，交付后递减，不要求一次拉满）；`due` 为截止月；`qty` 归零即完成、条目消失。
4. 需求**不绑定源站**：玩家自己从任意有该资源库存的已解锁城市装货。这样「这边存 12 矿石、那边缺 8 矿石」在地图上一目了然，配对本身就是玩法，也让多货种混装自然成立。
5. `rate` 由 `tier` 决定（建议 1枢纽=6、2一般=4、3小站=2），`stockCap = rate*3`；库存满则停产。
6. `registerNational()` 仍需给真实小站分配 `produce`、`rate` 与初始 `demands`，保证同圈小站之间能形成顺向货流；`buildFromGtfs()` 同步这些字段；`init()` 与 `ensureNational()` 产出的站点必须带齐新字段；基地按开局规则自带产出与 1 条初始需求。

### 1.3 列车与车厢（车厢不用单独设置）

- 车厢数由列车等级唯一决定，直接复用 `TRAINS.haul`：内燃 4、电力 5、动车组 6 节；`speed`/`costKm`/`price`/`color`/`electricOnly` 保留。
- **删除**：`state.cars`、`state.draft.cars`、`fleet[].cars`、`allocatedCars()`、`maxCars()`、`platformMaxCars()`、`maxFreq()`、`draft.cars`/`draft.freq` 滑块、商店「加挂一节车厢」、`clampDraft()` 中的编组裁剪、基地 buff 的 `cars`。
- `state.train` 仍是全局技术等级，决定所有列车的节数与速度；`fleet[]` 从「永久班列」改为**列车实体**：

```js
{ id, name, status:'idle'|'running', tripId:null, progress:0, phase:0 }
```

  可购买多台（**开局 0 台**，价格 `trainPrice() = 1600 + 600 * fleet.length`），列车数量 = 并行订单数。
- 保留 `state.capacity`（区间容量升级）与 `usedCapacity()`，语义从「每月班次累加」改为「同时在途列车占用区间数」；`platform`/`capacity` 设施升级保留，`platform` 的用途改为影响单站同时装卸列车数或 station 容量（若无必要可直接移除该项）。
- `BASES.buff.cars:1`（郑州）改为等值初始资金（开局列车必须购买，不赠送）。

### 1.4 出车单（装载分配）

一次派车生成 `trip`：

```js
{ id, trainId, stops:[...], progress:0, etaMonth,
  load: [ { cargo:'ore', units:3, from:'g12', orders:['D17'] }, ... ]
}
```

- 车厢**不能单独配置或购买**，但出车时可把 N 节车厢临时分配给若干货种与订单（背包题：N 节、各单欠量、顺路顺序）。
- `stops` 由装货站与卸货站按 `pathBetween()`（Dijkstra）自动补全顺序；装卸必须沿行程顺序执行（先装后卸）。
- 列车在途 `status:'running'`，不可改派、不可删除（可取消并丢弃已装货物）；抵达或卸空后回 `idle`。
- 出车草稿 `state.draft` 改为 `{ orderIds:[], trainId, stops:[], load:[] }`。

---

## 2. 玩法闭环

`advance()` 每次推进一月，顺序固定：

1. 各产站 `stock = min(stockCap, stock + rate)`。
2. 在途列车按 `distancePerMonth = 600 * train.speed` km 沿行程折线前进；经过装货站扣库存装车、经过卸货站按装载交付并扣减需求 `qty`、即时入账报酬；到终点或卸空 → `idle`。
3. 需求到期检查（过期条目消失，v1 不罚款但要在需求板标注）；按**确定性规则**（由 `month` + 站点 id 哈希派生，不用 `Math.random`）补充新需求，遵守每城 ≤2、货种不重复、不与产出同类；下月订单可预览。
4. 月末扣维护费、写 `state.ledger`、`month++`，触发 `emit()` 让 `UI.renderAll` 刷新。

需求生成密度按已解锁城市数与 `tier` 控制（建议每月 3–5 条，开局保底 2–3 条，其中至少 1 条可由「基地 + 一次购买」满足），使「解锁城市」从加节点变成开新订单池；150km 解锁门槛与 `graph()` 保持不变。开局只有基地时订单池极小，保底规则是必需的。

---

## 3. 地图显示（防混乱为硬约束）

### 3.1 三条减噪原则

1. **只有已解锁站点（`state.cities`）画供需徽标**；未解锁候选站（`cityCand`）维持橙色虚线框，供需只在 hover 与商店里预览。
2. **分级显示（LOD）**，复用现有 `importance` 与缩放分级：

| 层级 | 条件 | 显示内容 |
|---|---|---|
| L0 | `zoom < 6` | 仅站点圆点（沿用现有 teal/gold 语义）+ 产出色小方块 + 需求角标，无文字无数字 |
| L1 | `6 ≤ zoom < 9` | 紧凑徽标：`煤12`（短名+库存）、需求至多两个小色点+数字；城名仅 `home` 与 hover 显示 |
| L2 | `zoom ≥ 9` | 展开为站名 + `产出 12/月4`、`需 棉8 · 电3`，启用标签避让 |
| hover / 选中 | 任意层级 | 详情卡，显示精确数值与订单列表 |

3. **筛选器**：在 `.map-tools` 加一组开关（全部 / 只看有需求 / 只看有库存 / 按货种筛选），由 `GameMap.setFilter()` 控制；选中某个订单或列车时，其余站点徽标按 `stations(st, dim)` 现有 `dim` 参数淡化，并高亮源站、目的站与路径。

### 3.2 徽标规范

- 站点圆点颜色**不改**（仍是「已解锁 / 基地 / 选中」语义），避免与图例冲突。产出用紧贴圆点右下的 5px 方块，颜色取 `cargo.color`；需求用紧贴右上的小圆点，颜色取所需资源色，2 个时左右并排。
- 数字用 `10px monospace` + 深色描边（复用 `realStationLabels()` 的 `strokeText` 做法），保证底图上可读；需求接近 `due` 时徽标加橙红描边/闪烁，不加额外文字。
- **标签避让**：复用 `realStationLabels()` 的 `used[key]` 网格（cellW≈72、行高 20），徽标也走同一套占位登记；视口外站点直接跳过；同一屏最多渲染 N 个完整徽标，超出的降级为 L0 小色块。
- 数量表达统一为「库存数字」与「欠量数字」，不显示百分比、不显示进度条。

### 3.3 详情卡与需求板

- 点击站点弹 HTML 浮层 `#station-card`：站名 / tier / 产出（货种、`stock/stockCap`、`rate` 每月）、需求条目列表（货种短名、`qty`、`due`、报酬）、可用操作（从该站装货 / 以此为目的地筛选）。hover 的 canvas 单行提示保留但简化为站名+一行摘要。
- 侧栏新增 `01 / 需求板` 面板（原「行程编排」改为 `02 / 派车`），作为文字索引：按截止月排序的需求条目，点击即在地图上高亮并进入派车流程。这样地图不承担全部信息量。
- 图例 `.legend` 补充「产出色块 / 需求圆点」两项；`map-hint` 文案同步更新。

---

## 4. 交互流程

1. 玩家在需求板点一条需求，或点地图上的需求徽标 → 进入派车草稿。
2. 选择一列 `idle` 列车 → 显示该列车等级带来的 N 节车厢。
3. 挑选装货站（有对应资源库存）与已选需求，把 N 节车厢分配给若干货种/订单；可追加「顺路的其他城市需求」（即中途拉棉花），系统用 `pathBetween()` 自动补全站点序列并给出预计里程、走行月数、区间容量校验、收益预估。
4. 确认发车（保留 `LAUNCH_FEE` 或改为按里程的发车成本），扣库存、锁列车、生成 `trip`。
5. 地图上体素列车按每节车厢的 `cargo` 上色（`trains()` 里整列 `CARGO_VOX[r.cargo]` 改为逐节取色）；`positionOn()` 从往返循环插值改成单向进度插值；底部节拍条改为「在途列车进度 / ETA」列表，光标沿用 `.tick`，`updateTicks()` 同步调整。
6. 逐站装卸并结算，需求满足后徽标消失，玩家继续接单。

---

## 5. 数值与公式（建议值，可标为待调参）

```
distancePerMonth = 600 * train.speed        // km/月，走行刻度
durationHint = km / (80 * train.speed)      // 沿用现有 duration，仅作风味显示
due       = month + ceil(km / distancePerMonth) + 2 + urgencyOffset
reward    = qty * cargo.price * (6 + km*0.02) * urgency * bonus * decay
decay     = 1 - min(0.25, km/8000)         // 沿用
bonus     = base.buff.cargo[cargoId] || 1  // 沿用
urgency   = 1.0 ~ 1.3，按 due 远近
tripCost  = km * train.costKm * 0.9 * (1 + cars*0.05)
maintain  = cities.length*15 + fleet.length*200 + 列车总节数*40
trainPrice= 1600 + 600 * fleet.length            // 购买一台新列车
cityPrice = max(100, round((120+km*3)*disc/50)*50)  // 沿用，开局第一座城约 250–450
LAUNCH_FEE= 600                                  // 或按里程的发车成本
开局现金  = 10000 + buff.cash
区间容量校验：usedCapacity(key) + 1 <= state.capacity（在途列车占用）
```

`economics()` 改为「出车预估」与「交付结算」两处共用；`estimate()` 保留给派车面板。换代价格（`electric` 2600 / `emu` 9000）、`electricOnly` 需 12 个已解锁站点等门槛保留；开局最低启动成本约 2450–2650，剩余资金应能容错 2–3 次失误。

---

## 6. 需要改动的文件与函数

| 文件 | 改动 |
|---|---|
| `data/network.js` | 扩 `CARGO`（4–6 种、加 `icon`、去 `cap/load`）；`s()` 增加 `rate/stock/stockCap/demands`；`registerNational()` 与 `buildFromGtfs()` 同步且保证基地 150km 圈内有配对货种；`BASES.buff.cars` 与基地文案更新 |
| `src/game.js` | 删除编组/班次相关字段与函数；`initialCities()` 改为只返回基地、`ensureNational()` 不再补圈、开局现金改 10000；`cityCandidates()` 开局用 `perDir=1` 且最多 4 座；新增 `trainPrice()` / `buyTrainUnit()` 与 `generateDemands()` / `acceptOrder()` / `assignCars()` / `dispatch()` / `deliver()` / `tickTrains()`；重写 `economics()`、`advance()`、`launch()`→`dispatch()`、`estimate()`；`fleet[]` 改列车实体且开局为空；`intervalsOf`/`usedCapacity` 改为实时占用 |
| `src/map.js` | `stations()` 加徽标与 LOD/筛选/避让；`realStationLabels()` 共用避让网格；`hover` 提示改造；`trains()` 逐节取 `CARGO_VOX`；`positionOn()` 改单向；`map.on('click')` 与 `pickStation()` 接详情卡；新增 `GameMap.setFilter()` |
| `src/ui.js` | 新增 `renderDemandBoard()`、`renderDispatch()`、`renderStationCard()`；删 `cars-range`/`freq-range` 绑定；`renderDraft` → 派车面板；`renderStats` 增加「待满足需求 / 在途列车」；`renderTimeline()` 改在途进度；`renderLedger` 增加交付收入明细；商店增加列车购买按钮与价格显示，`facilityList()` 区分购买列车与换代 |
| `index.html` | 新增需求板面板、详情卡容器、筛选工具栏、商店「购买列车」项；移除两个滑块与相关标签；`start-sub` 等开局/图例/提示/教程文案更新 |
| `style.css` | 徽标筛选器、需求板条目、详情卡、装载分配控件的样式 |
| `src/tutorial.js` | 教程改为「买第一座城 → 买第一台车 → 接需求 → 分配车厢 → 发车 → 交付 → 升级」的新流程 |

---

## 7. 验收标准

1. 地图上每个已解锁站点能看到产出货种与库存数字；有需求的站点能看到 1–2 个需求色点与欠量数字，且与需求板数据一致。
2. 任意站点 `produce` 为单值、`demands.length ≤ 2`、货种互不相同且不与 `produce` 相同；需求生成、过期、部分交付、补单都遵守该约束。
3. 缩放 L0/L1/L2 与筛选器切换时无徽标重叠、无视口外绘制；Z9 以上与真实站名共存不打架。
4. 一次派车可用 N 节车厢装载两种货物、在中途两个城市分别卸货；交付后库存与需求欠量正确扣减，报酬即时入账。
5. 列车在途不可改派，按 `distancePerMonth` 推进，节拍条进度与地图列车位置一致；到期未完成的需求正确过期。
6. 换代（`buyTrain`）后所有列车节数与速度同步变化；购买新列车增加并行订单数；站点解锁后新需求池生效。
7. 无 `Math.random`，同样的开局与操作序列得到同样的需求刷新结果；`reset()` 后状态干净。
8. 原有能力不回归：MapLibre 底图、`railPath()` 真实线网走行、按距离解锁站点、基地选择、教程、月度结算面板、`?base=` 调试入口均正常。
9. 开局 `state.cities` 仅含基地、`state.fleet` 为空、`state.cash = 10000 + buff.cash`；地图与候选列表不出现任何免费开放的额外站点，初始候选 ≤4 座且按方向各 1。
10. 基地自带产出与 1 条初始需求，开局保底 2–3 条需求中至少 1 条可由「基地 + 一次购买」满足；初始资金足以完成一次最低启动（买 1 城 + 买 1 车 + 发车）并容错 2–3 次失误。

---

## 8. 明确不做（v1 范围外）

不做存档、多人、真实时刻表/发车点、逐车厢购买与解挂、随机事件、违约罚金与声誉系统、自动调度/循环行程、货运中转拆拼。保留现有 MapLibre 底图、真实线网 BFS 几何、站点按距离解锁、基地选择、教程、月度结算面板。

---

## 9. 待确认的三个决策点（已给默认值，AI 可直接按默认实现）

1. 「一个城市最多产生 2 个需求」本稿解释为**同时挂在城上的需求条目上限 2**；若是指「每月最多新生成 2 条需求」，需改需求生成规则。
2. `state.train` 默认保持全局技术等级（买列车只加并行度，改动最小）；若要逐列车独立升级，需给列车实体加 `level` 并改 `buyTrain()`。
3. 时间刻度默认以「月」为唯一单位（`advance()` 推进一月，列车每月走 `600*speed` km）；若要改成「日」，`due`、`distancePerMonth`、节拍条都要同步调整。

---

# v2 后期模块：AI 阵营与领土争夺

> 定位：接在第 1–9 章的订单驱动核心**完成之后**实施，不要与核心改造同时上线。本模块依赖 `discovered/owned` 拆分与交付结算，核心未定型就动会返工。
> 目标：解决后期订单板重复、现金溢出、城市解锁后无持续价值的问题，把「优化单个订单」升级为「预判对手、控制咽喉、算长期收益」。

## 10.1 设计原则

1. **AI 用轻量模型**：只维护领土、现金与确定性启发式，不跑完整订单/列车模拟。理由：玩家看不见 AI 的订单板，全量模拟既昂贵又不可读，博弈会变成盲猜。地图上的 AI 列车只做装饰。
2. **确定性**：AI 行为不得使用 `Math.random`，由 `actorId + month + 站点 id` 哈希派生，行为可预判、可复盘，延续工程「无骰子」气质。
3. **租费是可选成本**：玩家总能绕路、买断或自己开替代城；AI 意图提前一个月预告；被买走的城市仍可使用且可赎回。避免把竞争做成「被系统收税」或强制剥夺。
4. **所有权变更不扰动在途状态**：需求挂城市不挂玩家，转移只改归属与现金。

## 10.2 数据模型

为减少改动量，保留 `state.cities` 表示**玩家已占领**的城市，另增：

```js
state.discovered = [];   // 所有阵营已开城市的并集，graph()/pathBetween()/syncGameLines() 的唯一节点集
state.owner = {};        // { stationId: 'player' | 'ai1' | 'ai2' | 'ai3' }
state.ai = [             // 3 个 AI 阵营
  { id:'ai1', name, color, home, cities:[home], cash:10000,
    intent:null, takeoverCooldown:0, rentMonth:0 }
];
state.month / cash / fleet / train / capacity  // 玩家侧沿用，不并入 actors 通用结构
```

`state.cities` 与 `state.ai[i].cities` 是 `discovered` 的划分；`owner` 与这两者必须始终一致（作为不变量校验）。

`data/network.js` 新增 `AI_BASES`（候选基地、阵营色、名称、显示名），`registerNational()` 生成的站点默认 `owner:null`。

## 10.3 AI 开局与扩张

- **选点**：从 `AI_BASES` 里确定性地选出 3 个，条件为距玩家基地 `≥1500km`（`geoKm()`），且 AI 彼此 `≥800km`；若候选不足则放宽距离并取最远组合。
- **开局**：AI 必须与玩家**完全对称**——每个 AI 只有自己的基地一座城（`cities:[home]`）、初始资金 10000、无免费一圈小站、无列车；基地同样自带产出与 1 条初始需求。开局不拥有枢纽。不得保留旧的 `initialCities()` 一圈免费站，否则 AI 白得领土破坏对称。
- **每月预算**：`budget = min(cash * 0.35, 3000)`，每月最多买 2 座城。扩张使用与玩家相同的 `cityPrice()` 及 150km 邻接判定，用 `byDirection(list, perDir=2)` 保证四面均匀而非一条线冲到底。
- **节奏校准**：因双方起点都缩到单城，边界相遇会明显后移。需按 60 月终局校准扩张速度（如前 10 月允许每月 3 城或提高预算上限），确保中期仍能形成争夺；这是实现后必须实测的调参项。
- **确定性优先级**（同级按站点 id 字典序打破平局）：
  1. 未占领、与己方领土相邻、且 `produce` 为己方领土内缺失的货种；
  2. 未占领、相邻、`tier` 更高；
  3. 未占领、相邻、距离更近；
  4. 争夺玩家或其他 AI 的城市（启用条件见下）。
- **接触条件**：只有当 AI 与另一阵营最近的已占领城 `≤300km` 时才启用第 4 项，避免开局期围剿、保证中期（约第 20–30 月）才碰上边界。
- **装饰列车**：可在 AI 领土内画少量往返体素列车，不参与订单、不占用 `state.capacity` 区间容量、不产生租费。

## 10.4 买断、预告与赎回

- `takeoverPrice(id, buyer) = cityPrice(km) × tier系数 × 2.5`，`km` 为买方的 `cityPrice()` 距离；`tier系数` 为 1枢纽=2、2一般=1.4、3小站=1。要求该城出现在买方的 `cityCandidates()` 中（相邻可达）。
- **价款全额付给当前 owner**：AI 买走玩家城市等于一次强制但高价且公平的资产出售，降低剥夺感；玩家买 AI 城市同理。
- **预告**：AI 回合末尾计算下月 `intent = { targetId, type:'buy'|'takeover', price }` 并在对手面板展示；下一次 `advance()` 才执行。若目标在此期间被买走或失效，意图自动作废并重新计算，不得报错。
- **冷却**：同一城被买断后 3 个月内不可再次买断；每个 AI 每 2 个月最多发起 1 次针对玩家的买断。玩家买断无冷却但受资金与相邻限制。
- **赎回**：玩家可随时按 `takeoverPrice()` 赎回自己失去的城，不受 3 个月冷却限制。

## 10.5 租费与结算

- **交付分成**：`deliveryShare = reward × SHARE[tier]`，`SHARE` 为目的站 1枢纽=30%、2一般=20%、3小站=10%；在卸货交付时按**当时** owner 计算并支付给 owner。
- **过路费**：`toll = Σ TOLL[tier]`，对 `trip.stops` 中每个非己方城市收取（装货站、卸货站也计入），`TOLL` 为 120/70/30；在列车经过该站的当月按**当时** owner 记入 `trip.tollLog`，交付时汇总支付。
  - 这样中途买断只影响「此后经过的站」和「交付分成」，既落实在途稳定性，也保留「临门一脚买下对手目的城收他分成」的战术空间。
- **上限与递减**：同一城每月被同一玩家使用超过 2 次后租费减半；每个 AI 每月从玩家获得的租费总额上限 `2000 + 200 × 城数`（可调）。租费计入 AI 现金并参与下月预算，但受此上限约束。
- **透明度**：派车预估 `estimate()` 单列「预计过路费 / 交付分成 / 收款方」；`renderLedger` 单列本月支出明细；不得把租费藏进净利。
- **需求归属**：`demands` 挂在城市对象上，与 owner 无关；任何阵营都可服务任何城市的需求，交付时按上述规则交租。`stock/rate/produce` 同理不随归属变化。

## 10.6 所有权变更边界（不变量）

所有权转移**只修改** `owner`、`discovered` 划分、双方现金与事件日志，并触发 `emit()`。**不得改动**：

- 站点的 `demands`（含 `qty`/`due`/`reward`）、`stock`、`rate`、`produce`、`tier`；
- 在途 `trip` 的 `stops`、`load`、`progress`、`due`、`reward`、`tollLog` 与区间占用 `usedCapacity()`；
- `state.discovered` 的集合内容（城市不会因转移而消失或从图上移除）；
- 任何订单的完成/过期判定与需求生成规则。

## 10.7 地图显示与对手面板（延续防混乱原则）

- **阵营色用站点圆点的外圈环/描边**表示，不用填充色：填充/色块已被货种色与需求圆点占用，`#7fe9d0` 已解锁语义与 `#ffd27a` 基地语义保持。
- **LOD**：`zoom < 6` 只画淡淡的领地晕染与阵营环；`6 ≤ zoom < 9` 环 + 己方徽标；`zoom ≥ 9` 完整显示并在争夺边界（不同 owner 的相邻城之间）画细虚线。徽标避让沿用第 3 章的网格。
- `syncGameLines()` 的 `setFeatureState({kind})` 增加按 owner 的着色；图例 `.legend` 加 4 个阵营；`map-hint` 更新。
- 侧栏新增紧凑的 **对手面板**：每个 AI 的名字、城数、资金、当前 `intent`（下月目标与价格）、本月收租额；选中/点击可跳转地图高亮。
- **通知**：AI 买断、预告、赎回、租费支出用现有 `#toast` 与一条事件列表呈现，不用弹窗打断。
- 站点详情卡 `#station-card` 增加归属、`tier` 租费、买断价与买断按钮；派车预估单列租费行。

## 10.8 终局

领土战需要终点，否则只是把重复往后推。建议第 60 月结算，或任一阵营占领 N 座 `tier=1` 枢纽时提前结束；按净资产、占领城数、累计利润给出排名板。终局前的最后一个月仍正常结算租费与订单。

## 10.9 代码接触点

| 文件 | 改动 |
|---|---|
| `src/game.js` | 新增 `state.discovered/owner/ai`、`aiTurn()`、`takeover()`、`redeem()`、`rentFor()`；`cityCandidates()`/`buyCity()` 感知 owner 与相邻；`graph()`/`pathBetween()` 跑 `discovered`；`deliver()`/`economics()`/`estimate()` 扣租费；`advance()` 追加 AI 回合并输出事件；`emit()` 前校验所有权不变量 |
| `data/network.js` | 新增 `AI_BASES`；`registerNational()` 补默认 `owner`；基地文案更新 |
| `src/map.js` | `stations()` 加阵营环与领地晕染、争夺边界；`syncGameLines()` 按 owner 着色；装饰 AI 列车；`pickStation()` 详情卡显示归属与买断价 |
| `src/ui.js` / `index.html` | 新增对手面板、买断/赎回按钮、意图预告、事件通知；派车预估与结算单列租费；图例与提示更新；终局排名板 |
| `style.css` / `src/tutorial.js` | 阵营环、晕染、对手面板样式；教程补「看领地与租费」一步 |

## 10.10 验收标准

1. 开局 3 个 AI 均与玩家相距 ≥1500km、彼此 ≥800km，各自只有基地一座城与 10000 资金、无免费小站、无列车（与玩家完全对称）；前若干月互不接触。
2. `state.cities`、`state.ai[i].cities`、`state.discovered`、`state.owner` 四者始终一致；任何买断后不变量校验通过。
3. 买断只改归属和现金：在途列车、需求条目、库存、区间占用、截止时间全部不变；需求仍可由任意阵营服务。
4. AI 意图提前一个月可见且可被玩家抢先买断作废；冷却与接触条件生效；AI 买玩家城市时价款到账。
5. 交付分成按到达时 owner、过路费按经过时 owner 结算；租费上限与同城递减生效；派车预估与月度结算数值一致。
6. AI 扩张每月 ≤2 城、预算不超上限、同级优先级按 id 字典序确定；无 `Math.random`，同开局同操作序列结果一致。
7. 各缩放层级无徽标重叠，阵营环不与货种色块/需求圆点混淆；对手面板与事件通知正常刷新。
8. 终局按约定条件触发并给出排名；v1 全部能力不回归。

## 10.11 明确不做与待确认

**不做**：AI 完整派车/订单模拟、共享区间容量的堵线战、竞价拍卖、宣战/联盟/外交、AI 主动升级列车、随机事件、存档、多人联机。

**待确认（已给默认值）**：AI 数量固定 3；终局默认第 60 月；装饰 AI 列车默认开启但纯表现层；AI 不占用玩家区间容量。
