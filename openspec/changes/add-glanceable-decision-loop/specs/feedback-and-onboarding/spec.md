# feedback-and-onboarding · Delta Spec

> 替换现有「居中 toast 承接所有通知 + 结算只改数字 + 无确认的危险操作 + 8 步长教程 + 需先读 4 行说明的开局屏」。

## ADDED Requirements

### Requirement: 推进一月的因果可见
`renderAll()` MUST 用闭包 `lastMonth` 比较 `st.month`，月度变化时（且 `st.ledger` 存在）把 `#fb-last` 写成「上月净利 +X · 交付 N 笔 · 维护 -Y」（`N` 取 `L.items` 中正值项数量），并临时展开 `ledger` 面板，下一次 stage 变化时自动收起。系统 MUST NOT 新增模态或额外定时器（避免与 `auto` 的 1600ms 节奏叠加）。`#auto` 切换文案时 MUST 同时加 `.running` 状态（青色 +「■ 停止自动」）。

#### Scenario: 结算有摘要
- **GIVEN** 玩家点击「推进一月」，`state.ledger` 生成净利 +480、维护 -220、交付 2 笔
- **WHEN** `renderAll()` 刷新
- **THEN** `#fb-last` 显示该摘要、`ledger` 面板可见，玩家无需滚动右侧即可看到本月结果

#### Scenario: 自动运行不堆积
- **GIVEN** 自动运行已开启
- **WHEN** 连续推进 5 个月
- **THEN** `#fb-last` 始终显示最近一个月摘要，无弹窗、无定时器堆积、无面板状态错乱

### Requirement: 危险操作二次确认与快捷键
`data-cancel`（取消并丢弃货物）与 `#reset` MUST 在 `bind()` 内先 `window.confirm(...)` 明确后果，取消则直接 return；自动运行计时器的清理逻辑 MUST 保持。
`空格` MUST 在焦点不在 `input/select/textarea/button/.panel-head/.tabs` 内且无模态浮层时触发 `G.advance()`；`Esc` MUST 依次关闭图例 / 信息折叠 / 教程浮层；`preventDefault()` MUST 仅在实际处理时调用，不得影响 `#base-search` 输入或 MapLibre 键盘操作。

#### Scenario: 取消出车可反悔
- **GIVEN** 有一列在途列车
- **WHEN** 玩家点击 `×` 后在确认框选「取消」
- **THEN** 行程仍在途、货物不丢失、无任何 `emit()` 或状态变化；选「确定」才按原有 `G.cancelTrip()` 行为执行

#### Scenario: 空格推进但输入框不受影响
- **GIVEN** 焦点分别位于页面空白处与 `#base-search`
- **WHEN** 各按一次空格
- **THEN** 前者推进一月，后者正常输入空格字符且不推进月份

#### Scenario: Esc 逐层关闭
- **GIVEN** 图例与教程浮层同时可见
- **WHEN** 连按两次 `Esc`
- **THEN** 先收起图例、再关闭教程，游戏状态不变

### Requirement: 开局屏 3 秒可决策
`.start-sub` MUST 用一行简述玩法，原说明 MUST 移入 `#start-help` 折叠。路网就绪后 `renderBaseCards()` MUST 默认预选第一张随机小站卡，启用 `#start-btn` 并显示实际站名。卡片 MUST 只显示一项加成，选中后由 `#start-info` 展示完整加成。站名搜索和 `?base=` MUST 保留直接开局能力。

#### Scenario: 无需先选卡即可开始
- **GIVEN** 首次打开 `http://127.0.0.1:5199/`
- **WHEN** 开局屏渲染完成
- **THEN** 东部小站卡为选中态，开始按钮可用且文案含基地名，玩法简介只有一行

#### Scenario: 更换推荐站点
- **GIVEN** 已选中北部小站和近邻难度，各方向均有其他候选
- **WHEN** 点击「换一批」
- **THEN** 四个方向各更换一站，仍选中北部和近邻难度，开始按钮同步显示新的北部站名

#### Scenario: 调试入口不受影响
- **GIVEN** URL 为 `?base=east&z=6&lng=...&lat=...`
- **WHEN** 页面加载
- **THEN** 仍跳过开局屏直接以该基地开局并应用 `GameMap.debugView()`，不出现教程/开局屏拦截

### Requirement: 教程精简为情境提示
`src/tutorial.js` 的 `STEPS` MUST 由 8 步压到 3 步（① 接单发车 ② 推进结算 ③ 扩张升级），单步 `body` ≤40 字；`focus` MUST 指向 `#demand-board` / `#advance` / `#city-shop` 等具体元素，MUST NOT 再使用 `focus:'#map'` 给整张地图加 outline；`.tut-focus` MUST 改为 2px 内发光 + 三角指示；`.tutorial` 宽度 MUST 收至 320px 且 `bottom` 不压 `.map-hint`。
`check` / `checkProgress()` / `snapshotState()` / `tut-next.disabled` / `tutorial-btn` 重看协议 MUST 保留，仅第 1 步设 `check`；`tut-step` MUST 由 `render()` 按 `STEPS.length` 动态生成，MUST NOT 写死 `01 / 08`。

#### Scenario: 焦点指向具体控件
- **GIVEN** 教程第 1 步显示
- **WHEN** 检查 `.tut-focus`
- **THEN** 高亮落在 `#demand-board`（或同步骤的具体控件）上，整个地图区不被橙色框住

#### Scenario: 教程可随时重看且不放行错位
- **GIVEN** 玩家已完成教程并在第 4 月
- **WHEN** 点击底部「教程」重看
- **THEN** 步骤计数显示 `01 / 03`，第 1 步按实际 `check` 条件放行，跳过教程后主任务条恢复正常强调

#### Scenario: 教程浮层不遮挡地图提示
- **GIVEN** 教程显示且窗口 1600×900
- **WHEN** 页面渲染
- **THEN** `.tutorial` 与 `.map-hint`、`.map-tools` 不重叠，`map-hint` 短提示可读
