# self-explaining-map · Delta Spec

> 替换现有「6 项常驻图例 + 长 `.map-hint` + 缩写 hover 浮层」的解释方式；`docs/requirements-order-driven.md` §3 的减噪三原则、LOD 与网格避让不变。

## ADDED Requirements

### Requirement: 图例按需展开
`.legend` MUST 默认收起为 `#legend-toggle`（`? 图例`），点击切换 `.legend.open` 并显示原有 6 项；展开状态存于 `src/ui.js` 闭包变量，MUST NOT 持久化。首次开局 MUST 由教程第 1 步自动展开一次，之后服从玩家选择。`.map-hint` MUST 压到 ≤24 字的一句短提示；`#timetable-hint` MUST 缩为「点条目跟随」；`ⓘ 信息` 折叠 MUST 承接被移走的长文案。

#### Scenario: 默认不铺文字
- **GIVEN** 玩家已完成教程并进入常规界面
- **WHEN** 查看地图左上角
- **THEN** 只有短标题、「? 图例」按钮与 `ⓘ 信息` 入口，6 项图例默认不可见

#### Scenario: 需要时可查图例
- **GIVEN** 图例收起
- **WHEN** 玩家点击 `? 图例`
- **THEN** 6 项图例完整显示，语义与色块与 `src/map.js` 的 `badge()` / `stations()` 一致；再次点击收起

### Requirement: hover 浮层自然语言化（复用现有 `#station-tip`）
`src/ui.js` 的 `showStationTip(id, x, y)` MUST 用自然语言表达供需：货种同时给图标与 `N.cargo[id].name`、库存 `库存 X/Y · 每月 +Z`、需求 `需 {货种} ×{qty} · 剩 N 月 · +{reward}`（`N = d.due - st.month`，≤0 显示「本月到期」）、候选站 `可解锁 · {方向} · {相邻} {km} km · +{price}`。MUST NOT 只以 `M5`、裸数字、`short` 缩写或纯图标作为唯一信息。
`tipId` 缓存、`innerWidth/innerHeight` 边界裁剪、`pointer-events:none`、`.hidden` 切换，以及 `src/map.js` 的 `mousemove/mouseout/click` 调用点 MUST 保持不变。

#### Scenario: 不用背图例也能读懂站点
- **GIVEN** 某已解锁站产煤、库存 12/20、每月 +4，且有「棉 ×8、第 5 月到期、报酬 305」的需求，当前第 3 月
- **WHEN** 鼠标 hover 该站
- **THEN** 浮层显示货种名「煤」、`库存 12/20 · 每月 +4`、`需 棉 ×8 · 剩 2 月 · +305`，无需对照图例

#### Scenario: 浮层不越界不抢点击
- **GIVEN** 鼠标靠近视口右/下边缘的站点
- **WHEN** 浮层显示
- **THEN** 浮层被裁剪在视口内、不拦截地图点击，鼠标移出后按现有 `hideStationTip()` 隐藏

### Requirement: 不通过 Canvas 铺字解决可读性
`#overlay` MUST 保持 `pointer-events:none` + `z-index:1`；`stations()` 的 LOD、`realStationLabels()` 的 `used[key]` 网格避让、`badge()` 的 5px 产出色块 / 至多 2 个需求圆点、`filterHit()` 与 `GameMap.setFilter()` MUST NOT 因本变更被重写或增加常驻文字。选中订单/列车时的 `dim` 淡化与源站/目的站/路径高亮 MUST 保持。

#### Scenario: 低缩放仍不铺文字
- **GIVEN** 缩放为 Z4 且图例处于展开状态
- **WHEN** overlay 重绘
- **THEN** Canvas 上不新增供需数字或站名，仅原有圆点/徽标与线网，文字信息仍由 hover 浮层按需提供

#### Scenario: 筛选与选中行为回归
- **GIVEN** `#filter-mode` 选「只看有需求」并选中一条需求
- **WHEN** 地图重绘
- **THEN** 过滤结果与路径高亮、无关站点淡化行为与改造前一致
