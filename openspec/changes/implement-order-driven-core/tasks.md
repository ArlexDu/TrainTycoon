# Tasks: implement-order-driven-core

> 按原编号核对 [现行规则](../../project.md)。勾选项记录已落地的行为，替代说明记录已退出使用的旧方案。验收脚本均从仓库根目录用 Node 运行。

## 1. 开局规则
- [x] 1.1 `initialCities()` 只返回基地。`ensureNational()` 不补送站点，初始车队为空，资金为 10000 加基地奖励。
- [x] 1.2 `locomotivePrice()` 按 1600 加已有列车数乘 600 定价，购车和换代分开。
- [x] 1.3 按铁路邻站和方向推荐可购站点，每方向先选一座，满五站后放宽到两座。额外保留 AI 预告中的可购目标。
- [x] 1.4 基地首单与可购邻站配对，开通车站后立即追加需求。开局文案与首单教程同步。

[开局修订](../add-railway-operations/specs/startup-state/spec.md) 以一次购站即可发首单取代原来的开局订单数量指标。

## 2. 数据层
- [x] 2.1 `data/network.js` 定义五种基础货物及其图标、颜色和价格。一节车厢装一单位货物。
- [x] 2.2 `s()`、`registerNational()` 与 `buildFromGtfs()` 均初始化产出、产量、库存、容量与需求。原产库存上限为产量的三倍。
- [x] 2.3 `seedStarterDemands()` 按实际可购邻站选首单货种。尽头站也能用一座邻站配对，重置恢复原产出。见 `scripts/test-rail.mjs`。
- [x] 2.4 订单货种与加工品的颜色分别来自 `NETWORK.cargo` 和 `NETWORK.products`，地图车厢读取对应货物颜色。

原来的同圈就近配货由铁路邻接和首单配对取代。独立的 `CARGO_VOX` 色表随地图车厢改用 MapLibre 图层而退出使用。

## 3. 列车与装载
- [x] 3.1 移除编组与班次滑块、单独加挂车厢和旧编组裁剪逻辑。
- [x] 3.2 车队按列车实体管理。发车时锁定本趟车型、车厢数和时速，换代从下一趟生效。
- [x] 3.3 `buildPlan()` 按需求、库存和在途量配载，`NETWORK.rail.route()` 按途经站顺序寻路，`dispatch()` 确认发车。
- [x] 3.4 `usedCapacity()` 按占用区间的车次计数。区间已满时等待在途车次结束，站台扩建影响站内装卸。见 `scripts/test-operations.mjs` 和 `scripts/test-timetable.mjs`。

## 4. 需求与日结
- [x] 4.1 `generateDemands()` 按游戏日和站点确定性生成需求。每站最多两条，货种互异且排除本站产出。截止日交付完毕后清理余单并补单。
- [x] 4.2 `advanceMinutes()` 处理经过站、卸货、返站和日界。`advance()` 快进至次日零点，`closeDay()` 负责加工、补给、订单更新、AI、维护和账本。
- [x] 4.3 `estimate()` 与派车共用 `buildPlan()`。发车锁定库存、车次与运费，各批货物卸完才入账，部分交付保留余单。
- [x] 4.4 `renderLedger()` 展示每日收支和逐笔明细，`renderStats()` 展示待满足需求和在途列车数。

[日内运行](../update-daily-rail-simulation/specs/orders-and-dispatch/spec.md) 取代按月推进和固定里程。

- [ ] 4.5 原 4.1 中的下一期订单预览尚未实现。目前需求板只展示已有订单和截止日，AI 的交易预告另行展示。

## 5. 地图
- [x] 5.1 `badge()` 显示产出方块和需求色点，`filterHit()` 过滤徽标。站名由 MapLibre 按缩放等级和标签碰撞规则显示，精确数量在悬浮提示和详情卡查看。
- [x] 5.2 点击站点显示详情卡并可选择订单。派车时按点击顺序添加途经站。即时购站后可直接查看已开通站和剩余货源路径。
- [x] 5.3 `positionOn()`、车厢和跟车镜头使用发车时的铁路轨迹与实际进度。单次派车按计划停靠，固定线路按单折返。
- [x] 5.4 `GameMap.setFilter()` 支持需求、库存与货种筛选，图例和地图提示说明颜色与交互。

[铁路寻路](../add-railway-operations/specs/railway-routing/spec.md) 与 [固定线路](../update-daily-rail-simulation/specs/fixed-route-dispatch/spec.md) 取代站间直线插值和统一单程假设。

## 6. UI 与结算面板
- [x] 6.1 `index.html` 提供需求板、详情卡、筛选器和购车入口。
- [x] 6.2 `renderDemandBoard()`、`renderDispatch()`、`renderCard()` 分别展示订单、派车计划和站点详情。购车与车型换代分开处理。
- [x] 6.3 `renderTimeline()` 和 `updateTicks()` 展示实际车厢、装卸阶段、进度和预计卸完或返站时间。
- [x] 6.4 `style.css` 覆盖筛选器、需求条目、详情卡和自动装载清单。

## 7. 教程与验证
- [x] 7.1 普通开局按开站、购车、接单、自动配载、发车、收款和日结推进，再进入 [加工销售教学](../add-voxel-freight-yards/specs/voxel-freight-yards/spec.md)。
- [x] 7.2 按下表对照初版十项验收标准。Chrome 在镇江开通十站后抽查 Z5、Z8、Z11，Z5 邻近站点光晕会重叠，Z8 与 Z11 可分辨站名。跨场景的视觉检查仍由 [交互验收 7.4](../add-glanceable-decision-loop/tasks.md) 跟踪。
- [x] 7.3 Chrome 回归 `?base=north`、逐站开通、货源建议缩短及清除、跟车、日结和重置。四座预设基地及尽头站首单由 `scripts/test-rail.mjs` 覆盖。
- [x] 7.4 检查游戏源码未调用 `Math.random()`。用 `node --check` 校验脚本语法，确定性由 `scripts/test-territory.mjs` 和 `scripts/test-timetable.mjs` 检查。

### 初版验收项对照
[原需求第 7 章](../../../docs/requirements-order-driven.md) 的编号用于追溯。按现行规则执行以下检查。

| 原编号 | 当前验收内容 | 检查位置 |
| --- | --- | --- |
| 1、3 | 供需色点、悬浮数值和缩放避让 | 本清单 5.1、7.2 |
| 2、4 | 每站需求约束、混装、部分交付、到期与补单 | `scripts/test-operations.mjs` |
| 5、6 | 在途锁定、逐站装卸、实际时速、换代与并行容量 | `scripts/test-timetable.mjs`、`scripts/test-operations.mjs` |
| 7、8 | 确定性、重置、真实寻路与页面回归 | 本清单 7.3、7.4 |
| 9、10 | 单站开局、资金、候选及一次购站配对 | `scripts/test-rail.mjs`、`scripts/test-operations.mjs` |
