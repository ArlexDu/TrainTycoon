# Design: implement-order-driven-core

## D1. 增量改造而非重写
保留五个 IIFE 单例、`Game.onChange/emit` 观察者、MapLibre 底图与真实线网几何，沿用 ES5 风格。`Game.state` 仍是唯一玩家状态源；不引入框架、打包器或依赖。

## D2. 需求挂城市，不挂玩家，也不绑定源站
需求条目属于站点对象，玩家自己从任意有库存的已解锁城市装货。这让「这边存 12 矿石、那边缺 8 矿石」在地图上直接可读，配对本身即玩法，也让多货种混装与中途装卸自然成立。此决策同时为 v2 的领土转移不扰动在途状态铺路。

## D3. 车厢数与装载分配分离
车厢数是列车等级的硬上限（长期成长），装载分配是每次出车的临时选择（单局背包题）。删除 `state.cars`/`draft.cars`/`fleet[].cars`/`allocatedCars()`/`maxCars()`/`platformMaxCars()`/`maxFreq()`/两个滑块与「加挂一节车厢」商店项，直接复用 `TRAINS.haul` 4/5/6。

## D4. `economics()` 保持唯一真值来源
现有 `estimate()`、`launch()`、`advance()` 三处都调 `economics()`。改造后由「出车预估」与「交付结算」共用同一套报酬/成本公式，避免预估与实际结算不一致；`deliver()` 只负责扣减库存、需求欠量与入账。

## D5. 时间以「月」为唯一刻度
`advance()` 推进一月，列车按 `distancePerMonth = 600 * train.speed` 沿行程走行；`duration = km/(80*speed)` 仅作风味显示。`positionOn()` 从往返循环插值改为单向进度插值，节拍条光标沿用 `.tick` 但显示 ETA/进度。

## D6. 确定性
需求生成由 `month` + 站点 id 哈希派生，不用 `Math.random`；下月订单可预览。延续工程「确定性规划 + 门槛式成长，无骰子、无随机否决」的气质。

## D7. 地图颜色通道与信息分层
站点圆点颜色保持「已解锁/基地/选中」语义；产出色块与需求圆点用 `cargo.color`。LOD 分 Z6/Z9 三档，徽标与真实站名共用 `realStationLabels()` 的 `used[key]` 网格避让，`stations(st, dim)` 的 `dim` 用于选中时淡化。信息分层是硬约束。

## D8. 开局靠收敛选项解决「乱」
`state.cash` 提高只是容错；真正减少前期混乱的是 `cityCandidates()` 起步 `perDir=1` 且最多 4 座、教程锁死引导、基地自带供需、开局需求保底。列车用递增价避免无脑铺车。

## D9. 为 v2 预留但不提前实现
本提案中 `state.cities` 仍表示玩家已解锁城市；不引入 `discovered`/`owner`/`ai`。但需求与交付逻辑不得假设「城市永远属于玩家」，所有权变更由 `add-ai-territory-contest` 追加。
