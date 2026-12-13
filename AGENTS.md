# 项目约定（所有 Agent 必读）

## 项目是什么

`火车大亨 / TRAIN TYCOON`：基于全国真实铁路 GTFS 快照的浏览器端铁路货运经营原型。需求板接单 → 分配车厢发车 → 交付赚钱 → 逐站解锁扩张 → 升级列车与设施，按天结算，列车按游戏分钟连续运行。

无构建工具、无 npm 依赖；ES5 风格 IIFE + `window` 全局单例。入口 `index.html`，`node serve.mjs` 起静态服务（端口 5199）。
加载顺序：`NETWORK`（含 `rail`、`territory`、`operations`、`industry`、`timetable`）→ `Game`（`src/game.js`）→ `GameMap`（`src/map.js`）→ `UI`（`src/ui.js`）→ `Tutorial`（`src/tutorial.js`）。`Game.onChange/emit` 是唯一观察者机制，`UI.renderAll` 全量 `innerHTML` 重绘，交互用 `closest('[data-*]')` 事件委托。

## 美术资源位置（重点）

所有美术资产集中在 `assets/art/`，不要在别处新建图片目录。

### 货种图标 `assets/art/icons/`

五种原材料和五种成品各使用一张 64×64 RGBA 透明底体素图标，文件名与 `NETWORK.cargo`、`NETWORK.products` 的 ID 一致。另有通用货箱 `crate.png`、金币 `coin.png` 和九张按设施 ID 命名的 96×96 图标。

- 三色取自 `src/map.js` 的 `CARGO_VOX`，与地图上逐节车厢的货物方块同源；8×8 网格（每格 8px）、2px 亮边（上/左）+ 暗边（下/右）、无水印。
- 订单、车厢和货场通过 `src/ui.js` 的 `UI.cargoIcon(id)` 取图。成品、设施、金币、独立车头和标题标识 `locomotive.png` 由 `node scripts/generate-voxel-icons.mjs` 生成，加 `--check` 只校验。
- 尺寸覆盖在 `style.css` 的 `.cargo-icon`（18px）、`.chip`（14px）、`.shop-item .sub`（12px），配合 `image-rendering:pixelated`。

### 列车图 `assets/art/trains/`

6 张 1024×1024 正投影体素图：`{diesel,electric,emu}-{top,side}.png`。

- `src/ui.js` 的 `trainIcon()` 使用另三张紧凑车头 `*-engine.png`，列表 32×20、编组 40×24。保留原始侧视图和俯视图供大尺寸示意使用，不要把带车厢的整图缩进列表。
- 配色对齐 `data/network.js` 的 `TRAINS`（`#e8a33d` / `#7fa9d8` / `#f2e6c9`），编组数对齐 `haul` 4/5/6。

### 外部素材库

造化插件素材库：https://zaohua.qq.com/library?engine=forgeax
库里有 `voxel-ui-kit-*`（icon / status-bar / counter / primitives / button）可作形态参考，但没有本项目的铁路货种图标。小图标优先本地程序化生成（能严格对齐网格与配色、无水印），不要用 AI 生图充当小图标（有水印、视角不遵循、并发限流）。

## 美术与体素约定

- **不改地图**：`src/map.js` 的 canvas overlay、`voxel()`、`CARGO_VOX` 渲染逻辑，以及 `index.html` 的 `.map-wrap` 地图区。地图改动量大，且体素风格在地图上观感不好。
- 体素表现只做**小剂量、信息型**：货种图标、车厢 / 数量方块串、节拍条分段、等级 / 库存填充。不把面板整体 3D / 等距化，不做面板背景纹理、动画帧或大尺寸立体渲染图。
- 新增方块元素用 CSS class / 小 `<span>`（可复用 `style.css` 里闲置的 `.seg .dot` / `.oi-dot` / `.li-dot`），不引入 canvas / SVG 新管线，不挂需要持久化的事件或动画状态。
- 节拍条若要改，需同步 `src/ui.js` 的 `updateTicks()`（唯一增量更新路径）。
- 视觉基调：深蓝硬边框 + 硬阴影 + 等宽字 + 像素缩放，见 `style.css` 开头的 CSS 变量；不要改配色变量。

## 实现规则

- 保持 ES5 风格与 IIFE 结构，不引入框架、打包器或依赖。
- 不破坏 `?base=` 调试入口、`reset()`、教程流程与 MapLibre 底图。
- 渲染层只读状态，`Game.emit()` 触发被动刷新；保持确定性（不用 `Math.random`）。
- 地图信息沿用分级显示（LOD）与网格标签避让，不得全量铺文字导致页面混乱。

## 预览方式（硬约定）

- 本项目预览**一律使用本机 Chrome** 打开 `http://127.0.0.1:5199/`（或带 `?base=&z=&lng=&lat=` 的调试地址），**不使用 IDE 内置浏览器 / `preview_url`**。
- 打开前先确认静态服务可达；若 `http://127.0.0.1:5199/` 不可达，用 `node serve.mjs`（端口 5199）拉起。
- Windows 下用 `Start-Process "C:\Program Files\Google\Chrome\Application\chrome.exe" "http://127.0.0.1:5199/..."` 打开，不要用 `--headless` 作为给玩家看的预览（headless 仅用于自测截图）。
- 这条约定对所有 Agent 生效；`CODEBUDDY.md` 与各 `.codebuddy/agents/*.md` 的「必读」已指向本文件，无需在各 agent 里重复。

## 调试通道（chrome-devtools MCP，自动调用）

**项目级配置源**：`.codebuddy/mcp.json`（随仓库提交）定义 `chrome-devtools` server；`scripts/setup-mcp.mjs` 把它幂等合并到 IDE 实际读取的用户级 `~/.codebuddy/mcp.json`（Windows `%USERPROFILE%\.codebuddy\mcp.json`）。CodeBuddy 官方文档明确用户级配置不随仓库提交、也没有项目级随仓库提交的 MCP 配置，因此用「仓库内配置源 + 一键合并」保证团队 clone 后可用。

- clone 后执行 `node scripts/setup-mcp.mjs`（`--check` 只检查不写）；脚本只更新同名 server、保留其它配置（如 `game-builder`），写入前自动备份为 `.bak.<时间戳>`。
- 配置内容：`type: stdio`、`command: npx`、`args: ["-y","chrome-devtools-mcp@latest","--no-usage-statistics","--no-performance-crux"]`、`cwd: ${workspaceFolder}`；Node 需 `^20.19.0 || ^22.12.0 || >=23`。
- 完成后到 IDE「我的 MCP」确认连接状态，必要时点「连接」或重载会话；包由 `npx` 按需从 npm 拉取，缓存在本机，不进仓库。
- **只用于开发调试会话**：不进项目依赖、不改产品代码；连接状态以 IDE「我的 MCP」为准。

验证改动时**按场景自动调用，不再手写 `.tmp-probe*.html` 或临时 Chrome profile 探针**：

| 场景 | 优先调用 |
|---|---|
| 改完页面/脚本的常规回归 | `list_console_messages` + `list_network_requests`（MapLibre 表达式校验、glyph/瓦片 404、`data/national/*.json`、`ipwho.is`），必要时 `get_console_message` / `get_network_request` |
| 断言 UI 与游戏状态 | `take_snapshot` 拿 uid；`evaluate_script` 读 `Game.state`、`GameMap.followingTrip`、canvas 像素（返回值须可 JSON 序列化） |
| 交互链路（教程、两组 tab、买城买车、发车、跟随、空格/Esc、hover 浮层） | `click` / `hover` / `fill_form` / `press_key` / `wait_for`，配 `take_snapshot` |
| 帧级问题（站名/overlay 粘滞、列车动画、缩放跟随） | `performance_start_trace` / `performance_stop_trace` / `performance_analyze_insight`、`emulate.cpuThrottlingRate`、`screencast_start` |
| 外部依赖不稳 | `mock_network` 固定 OpenFreeMap 瓦片/glyph 或 IP 定位结果，验证后 `remove_network_mock` |
| 长跑 30 天 / 定时器堆积 / 内存 | `take_heapsnapshot` 系列（需 `--memoryDebugging=true`） |
| 目视与交付截图 | `take_screenshot`（结构断言优先 `take_snapshot`） |

- Node 冒烟与 `read_lints` 仍是第一道检查，MCP 负责**真实 Chrome** 里的浏览器侧验证，不替代前者。
- MCP 未连接或工具不可用时，退回既有 headless 自测方式，并在结论里说明。
- 玩家预览仍按「预览方式（硬约定）」用本机 Chrome 打开 `http://127.0.0.1:5199/`；调试用独立实例，避免抢同一个 Chrome profile。

## 文档索引

- 现行规则与验收依据见 `openspec/project.md` 及其链接的 OpenSpec 增量规范。
- `openspec/changes/` 同时保留已落地与待办的提案，各项进度见对应的 `tasks.md`。
- `docs/requirements-order-driven.md` 仅供追溯初版设计，旧月制条款已由日制规范取代。
