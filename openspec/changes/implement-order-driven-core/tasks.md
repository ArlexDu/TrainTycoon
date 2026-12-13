# Tasks: implement-order-driven-core

> 权威设计见 `docs/requirements-order-driven.md` 第 0–9 章。每组按顺序执行；同一组内可并行。
> 开局已按下列 1.1–1.4 实现。第 2–7 组为初版清单，包含已替换的实现方案。实际铁路、经营与货场验收记录见 [铁路经营](../add-railway-operations/tasks.md)、[体素货场](../add-voxel-freight-yards/tasks.md) 和 [日内运行](../update-daily-rail-simulation/tasks.md)。

## 1. 开局规则
- [x] 1.1 `src/game.js` 的 `initialCities()` 改为只返回基地、`ensureNational()` 不再补圈；`init()` 中 `state.cash = 10000 + buff.cash`、`state.fleet = []`。
- [x] 1.2 商店新增「购买列车」项与 `locomotivePrice() = 1600 + 600 * fleet.length`，与换代分开；`BASES.buff.cars:1` 改为等值初始资金。
- [x] 1.3 `cityCandidates()` 开局用 `perDir=1`，已解锁 5 城后放宽到 `perDir=2`。AI 预告目标额外保留。基地保底一条可配对需求，购站后追加该站的需求。
- [x] 1.4 基地自带 `produce`/`rate`/`stock` 与 1 条初始需求；`index.html` 的 `start-sub`、`BASES[].lines`、`src/tutorial.js` 前几步与图例文案同步。

## 2. 数据层
- [ ] 2.1 `data/network.js` 的 `CARGO` 扩到 4–6 种，加 `icon`、去 `cap/load`，统一 1 节车厢 = 1 单位。
- [ ] 2.2 `s()` 增加 `rate/stock/stockCap/demands`，站点对象按 `tier` 定 `rate` 与 `stockCap = rate*3`。
- [ ] 2.3 `registerNational()` 与 `buildFromGtfs()` 同步新字段；保证同圈小站形成顺向货流、基地 150km 圈内存在配对货种。
- [ ] 2.4 `src/map.js` 顶部补齐每种资源的 `CARGO_VOX` 体素配色。

## 3. 列车与装载
- [x] 3.1 删除 `state.cars`、`draft.cars`/`freq`、`fleet[].cars`、`allocatedCars()`、`maxCars()`、`platformMaxCars()`、`maxFreq()`、`clampDraft()` 编组裁剪、两个滑块与「加挂一节车厢」商店项。
- [x] 3.2 `fleet[]` 改为列车实体 `{id,name,status,tripId,progress,phase}`；车厢数取 `G.train(state.train).haul`。
- [ ] 3.3 `state.draft` 改为 `{orderIds,trainId,stops,load}`；实现 `assignCars()` 背包分配与 `dispatch()`，`stops` 由 `pathBetween()` 自动补全。
- [x] 3.4 `intervalsOf`/`usedCapacity` 语义改为同时在途列车占用区间数；`platform` 设施改为影响单站装卸或移除。

## 4. 需求与月度闭环
- [ ] 4.1 实现 `generateDemands()`（确定性、每城 ≤2、货种不重复且不与产出同类、`due`/`reward`）、需求到期与下月预览。
- [ ] 4.2 重写 `advance()`：产站补库存 → `tickTrains()` 按 `distancePerMonth` 推进 → 逐站装卸与 `deliver()` → 需求到期/生成 → 月末维护费与 `ledger` → `month++` → `emit()`。
- [ ] 4.3 重写 `economics()` 为出车预估与交付结算共用；`estimate()` 保留给派车面板；`launch()` 改 `dispatch()`，处理 `LAUNCH_FEE`、库存扣减与列车锁定。
- [x] 4.4 `renderLedger()` 增加交付收入明细；`renderStats` 增加「待满足需求 / 在途列车」。

## 5. 地图
- [ ] 5.1 `stations()` 加供需徽标、LOD 三档、筛选器与 `dim` 淡化；`realStationLabels()` 共用网格避让。
- [ ] 5.2 `hover` 提示简化；`pickStation()` 接详情卡；`map.on('click')` 改为进入派车流程。
- [ ] 5.3 `trains()` 逐节取 `CARGO_VOX`；`positionOn()` 改单向插值；`syncGameLines()` 随 `G.graph()` 自动适配。
- [ ] 5.4 新增 `GameMap.setFilter()`；图例与 `map-hint` 更新。

## 6. UI 与结算面板
- [ ] 6.1 `index.html` 增加需求板面板、详情卡容器、筛选工具栏、商店列车项；移除两个滑块与相关标签。
- [ ] 6.2 `src/ui.js` 新增 `renderDemandBoard()`、`renderDispatch()`、`renderStationCard()`；`renderDraft` → 派车面板；删除滑块绑定；`facilityList()` 区分购买列车与换代。
- [x] 6.3 `renderTimeline()` 改为在途进度/ETA 列表，`updateTicks()` 同步调整。
- [ ] 6.4 `style.css` 补徽标筛选器、需求板条目、详情卡、装载分配控件样式。

## 7. 教程与验证
- [ ] 7.1 `src/tutorial.js` 改为「买第一座城 → 买第一台车 → 接需求 → 分配车厢 → 发车 → 交付 → 升级」流程。
- [ ] 7.2 对照 `specs/` 下五份 delta spec 的场景逐条自测，并对照 `docs/requirements-order-driven.md` 第 7 章的 10 条验收标准。
- [ ] 7.3 回归：MapLibre 底图、`railPath()` 真实线网走行、按距离解锁、基地选择、`?base=`、`reset()`、月度结算面板。
- [ ] 7.4 确认全库无 `Math.random`，同开局同操作序列结果一致；`read_lints` 无新增错误。
