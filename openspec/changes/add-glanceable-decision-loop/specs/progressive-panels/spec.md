# progressive-panels · Delta Spec

> 替换现有「5 个等权面板全展开 + 顶栏 6 项 + 在途列车三处重复」的平铺呈现；信息只改默认可见性，不得丢失。

## ADDED Requirements

### Requirement: 阶段式侧栏折叠
5 个 `.panel` MUST 保留原 id、`renderXxx()` 渲染目标与事件委托，新增 `data-panel` / `data-stage`，`.panel-head` 支持点击与键盘（`Enter`/`Space`）展开收起并带 `aria-expanded`。`UI.syncPanels(task)` MUST 按 step 自动展开主面板 + 次面板：step1 → `orders`（次 `dispatch`）；step2 → `dispatch`（次 `orders`）；step3 → `ledger`（次 `stations`）；其余面板 MUST 加 `.collapsed` 且 `.panel-body` 加 `.hidden`。折叠 MUST 只切 class，MUST NOT 删除或重建 `innerHTML` / 节点。当前主面板 `.panel-head` MUST 带 `.current`。

#### Scenario: 折叠后渲染与事件仍有效
- **GIVEN** step 为 2，`upgrade` 与 `ledger` 面板处于 `.collapsed`
- **WHEN** `renderAll()` 刷新且玩家随后手动展开 `upgrade`
- **THEN** `#train-shop` / `#facility-shop` 内容是最新的，`data-train` / `data-facility` 点击仍生效，无重复绑定或空面板

#### Scenario: 手动展开优先
- **GIVEN** 玩家手动收起 `orders` 面板
- **WHEN** stage 从 2 变回 1 并触发自动同步
- **THEN** `orders` 保持收起（pinned 生效），`reset()` 后才恢复默认自动同步

#### Scenario: 键盘可操作
- **GIVEN** 焦点在某个 `.panel-head`
- **WHEN** 按 `Enter` 或 `Space`
- **THEN** 该面板展开/收起且 `aria-expanded` 同步，`空格` 不触发「推进一月」

### Requirement: 重复信息去重与信息不丢失
`renderStats()` 顶栏 MUST 默认只显示 `资金`、`月份`、`本月净利` 三项；`待满足需求`、`在途列车`、`已解锁站点`、`#clock` 全文、`#map-sub` 全文 MUST 移入 `ⓘ 信息` 折叠内并随 `renderAll()` 同步刷新，随时可查看。`#fleet` MUST 收成一行「在途 N 列 · 管理 ⌄」，展开后保留 `data-follow` / `data-cancel` 与跟随/取消能力；`#timeline-rows` MUST 是唯一的进度/ETA 视图，`updateTicks()` 的 90ms 更新 MUST 不变。`#map-sub` MUST 从 `.map-title` 移出，`.map-title` 只留「全国铁路运行图」。

#### Scenario: 顶栏收敛但可查
- **GIVEN** 游戏进行到第 5 月
- **WHEN** 玩家展开 `ⓘ 信息`
- **THEN** 能看到与顶栏同源的 6 项数值、基地/列车/车队信息与 GTFS 快照说明，且数值与当前状态一致

#### Scenario: 在途只有一处进度
- **GIVEN** 有 2 列在途列车
- **WHEN** 主界面渲染
- **THEN** 进度条与百分比只出现在 `.timeline`；`#fleet` 默认只显示一行数量入口，展开后提供跟随/取消操作，不重复显示进度条

#### Scenario: 标题与图例不再叠字
- **GIVEN** 地图左上角区域
- **WHEN** 页面在 1600×900 渲染
- **THEN** `.map-title` 只含短标题与「? 图例」按钮，`#map-sub` 长串不与该区域重叠

### Requirement: 视觉层级与固定颜色语义
`style.css` MUST 建立字号层级（辅助 10–11px / 正文 12–14px / 主任务与关键数值 18px），中文正文 MUST 优先系统无衬线字体，数字/代号保留等宽。颜色语义 MUST 固定：橙 `--accent` = 当前主任务 / 可点主操作，青 `--accent2` = 已达成 / 产能 / 正向，红 `--red` = 风险 / 到期 / 错误；禁用态 MUST 使用低饱和表现。MUST NOT 改变 `src/map.js` 中货种色、站点圆点 `#7fe9d0` / `#ffd27a` 的语义。`#app` 的 `min-width:960px` MUST 保留，并在 `innerWidth < 1000` 时通过 `#viewport-hint` 给出宽度提示。

#### Scenario: 关键数值一眼可读
- **GIVEN** 任意游戏界面
- **WHEN** 检查顶栏「资金」与 `#fb-title`
- **THEN** 两者字号 ≥18px 且与非当前信息形成明确大小/颜色对比

#### Scenario: 小窗口不被静默裁切
- **GIVEN** 窗口宽度 900px
- **WHEN** 页面渲染或 resize
- **THEN** 出现 `#viewport-hint` 提示建议宽度，不做完整断点重排，现有布局规则不变
