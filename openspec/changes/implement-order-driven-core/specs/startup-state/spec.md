# startup-state · Delta Spec

## ADDED Requirements

### Requirement: 单城开局与全部资产购买
开局 MUST 只有基地属于玩家：`state.cities = [homeStation()]`，`state.fleet = []`，`state.cash = 10000 + buff.cash`。`initialCities()` MUST 删除按方向取 `RING_PER_DIR=3` 个小站的逻辑，`ensureNational()` MUST NOT 再补齐开局一圈小站。其余站点 MUST 通过 `buyCity()` 购买，列车 MUST 通过商店购买，不得赠送。

#### Scenario: 开局状态
- **GIVEN** 玩家选好基地并点击开始经营
- **WHEN** `Game.init(base)` 完成
- **THEN** `state.cities` 仅含基地、`state.fleet` 为空、`state.cash` 为 `10000 + buff.cash`，地图与候选列表不出现任何免费开放的额外站点

#### Scenario: 第一次开张
- **GIVEN** 开局只有基地与 10000 现金
- **WHEN** 玩家购买 1 座配对城市、1 台列车并派出第一趟车
- **THEN** 总支出约 2450–2650，剩余现金仍足以容错 2–3 次失误，且交付能正常结算

### Requirement: 列车购买
商店 MUST 新增「购买列车」项，与「车辆换代」分开；`trainPrice() = 1600 + 600 * fleet.length`（递增）；车厢数仍由全局 `state.train` 等级决定。`BASES.buff.cars:1` MUST 改为等值初始资金，不得赠送列车。

#### Scenario: 递增价与等级同步
- **GIVEN** 玩家已有 1 台列车且仍为内燃等级
- **WHEN** 购买第 2 台列车
- **THEN** 支付 2200，两台车均为 4 节；随后换代为电力时两台车同步变为 5 节

### Requirement: 开局候选收敛与需求保底
初始 `cityCandidates()` MUST 用 `byDirection(list, 1)` 且最多展示 4 座（东南西北各 1）；已解锁城市达到 5 座后才放宽到 `perDir=2`。基地 MUST 自带唯一 `produce`、`rate`、初始 `stock` 与 1 条初始需求（不与产出同种）。`registerNational()` MUST 保证基地 150km 圈内至少存在一种与基地需求匹配的产出货种；开局 MUST 保底 2–3 条需求，其中至少 1 条可由「基地 + 一次购买」满足。

#### Scenario: 不会被候选淹没
- **GIVEN** 基地周边 150km 内有十余座未解锁站点
- **WHEN** 玩家查看解锁列表
- **THEN** 只展示 ≤4 座且四个方向各 1，其余不出现在初始候选中

#### Scenario: 一次购买即可闭环
- **GIVEN** 开局基地有 1 条棉花需求
- **WHEN** 玩家查看初始需求与候选城
- **THEN** 至少有一条需求的货种能在初始候选或基地库存中配对，买下对应城市后即可发第一趟车

### Requirement: 开局文案与教程
`index.html` 的 `start-sub`、`BASES[].lines` 中「开局开放：X 周围一圈小站点」、`src/tutorial.js` 前几步 MUST 改为「买第一座城 → 买第一台车 → 接第一单」的引导，不得再描述免费开放一圈站点。

#### Scenario: 教程首步
- **GIVEN** 新玩家开始游戏
- **WHEN** 教程第一步展示
- **THEN** 目标是购买第一座城市，且界面提示列车也需购买、当前现金为 10000 起
