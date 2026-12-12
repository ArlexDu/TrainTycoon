# Project Context

## Purpose
`轨道经营 / RAIL TYCOON` — 基于全国真实铁路 GTFS 快照的浏览器端铁路货运经营原型。玩家按距离逐站解锁城市、接需求、派车发货、升级列车与设施。

## Tech Stack
- 纯前端、无构建工具、无 npm 依赖；ES5 风格 IIFE + `window` 全局单例。
- MapLibre GL JS（本地 `vendor/`）+ OpenFreeMap 矢量底图；Canvas 2D overlay 承担全部经营层绘制。
- `serve.mjs` 为 Node 原生静态服务器，端口 5199；入口 `index.html`。
- 数据：`data/network.js`（`window.NETWORK`）、`data/national/index.json`、`data/national/network.json`。

## Global Singletons & Load Order
`NETWORK` → `src/rail.js`（挂载到 `NETWORK`）→ `Game`（`src/game.js`，经营核心 + `onChange/emit` 观察者）→ `GameMap`（`src/map.js`）→ `UI`（`src/ui.js`）→ `Tutorial`（`src/tutorial.js`）。
`UI.renderAll` 与 `Tutorial.checkProgress` 订阅 `Game.onChange`；状态在 `Game.init(base)` 后才创建。

## Domain Conventions
- 时间刻度为「月」，`Game.advance()` 推进一月；`UI` 的自动运行每 1600ms 调一次。
- **确定性**：不使用 `Math.random`，无随机否决；需求/AI 行为由 `month` 与 id 哈希派生，可复盘。
- `NETWORK.rail.route(ids)` 在铁路图上按指定顺序逐段用 A* 寻路。派车预估、区间容量、列车位置、跟随高亮及月度交付共用路线及累计里程。无路径时禁止发车。数据来源与更新见 [线网说明](../data/national/README.md)。
- 站点等级分枢纽、一般站和小站。解锁沿用 GTFS 相邻停站、`UNLOCK_RANGE_KM=150` 及线网连通检查。未购车站可以通过，装卸货限已购站。
- 渲染层只读状态，`Game.emit()` 触发被动刷新。

## Authoritative Design Docs
- `docs/requirements-order-driven.md` 第 1–9 章：订单驱动核心改造（v1）。
- `docs/requirements-order-driven.md` v2 后期模块：AI 阵营与领土争夺（本提案的设计依据）。

## OpenSpec Changes
依赖顺序：
1. `changes/implement-order-driven-core/` — 订单驱动核心与开局规则（v1）。核心已实现，仅 `startup-state` 单城开局待办；其 4 份 capability spec 视为已实现基线。
2. `changes/add-glanceable-decision-loop/` — 一目了然交互改造（纯表现层；后续 change 的侧栏/图例/反馈约定应以它为准）。
3. `changes/add-city-tier-rarity/` — 城市等级定级与紫系稀有度色板（数据层 + 表现层，依赖 2 的约定）。
4. `changes/add-ai-territory-contest/` — AI 阵营与领土争夺（v2，前置为 v1 完成；紫系色板不得占用其阵营环通道）。

## Implementation Rules
- 保持 ES5 风格与 IIFE 结构，不引入框架、打包器或依赖。
- 不破坏 `?base=` 调试入口、`reset()`、教程流程与 MapLibre 底图。
- 地图信息必须沿用分级显示（LOD）与网格标签避让，不得全量铺文字导致页面混乱。
