# 项目约定（所有 Agent 必读）

## 项目是什么

`火车大亨 / TRAIN TYCOON`：基于全国真实铁路 GTFS 快照的浏览器端铁路货运经营原型。需求板接单 → 分配车厢发车 → 交付赚钱 → 逐站解锁扩张 → 升级列车与设施，时间刻度为「月」。

无构建工具、无 npm 依赖；ES5 风格 IIFE + `window` 全局单例。入口 `index.html`，`node serve.mjs` 起静态服务（端口 5199）。
加载顺序：`NETWORK` → `Game`（`src/game.js`）→ `GameMap`（`src/map.js`）→ `UI`（`src/ui.js`）→ `Tutorial`（`src/tutorial.js`）。`Game.onChange/emit` 是唯一观察者机制，`UI.renderAll` 全量 `innerHTML` 重绘，交互用 `closest('[data-*]')` 事件委托。

## 美术资源位置（重点）

所有美术资产集中在 `assets/art/`，不要在别处新建图片目录。

### 货种图标 `assets/art/icons/`

6 张 64×64 RGBA 透明底体素图标：`coal.png`、`ore.png`、`cotton.png`、`grain.png`、`electronics.png`，另 `crate.png` 为通用货箱（备用 / 插图）。

- 三色取自 `src/map.js` 的 `CARGO_VOX`，与地图上逐节车厢的货物方块同源；8×8 网格（每格 8px）、2px 亮边（上/左）+ 暗边（下/右）、无水印。
- 唯一接入点是 `src/ui.js` 的 `cargoIcon()`。目前 `coal` → `coal.png`、其余 4 种 → `crate.png`；改成 `id + '.png'` 即可让 5 种货各用各的图。
- 尺寸覆盖在 `style.css` 的 `.cargo-icon`（18px）、`.chip`（14px）、`.shop-item .sub`（12px），配合 `image-rendering:pixelated`。

### 列车图 `assets/art/trains/`

6 张 1024×1024 正投影体素图：`{diesel,electric,emu}-{top,side}.png`。

- `*-side.png` 已被 `src/ui.js` 的 `trainIcon()` 引用（26×20，节拍条 22×16）；`*-top.png` 目前未被引用，适合换代卡片 / 教程的 120×120 编组示意，不要塞进 20px 列表图标。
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

## 权威文档

- 项目上下文与实现规则：`openspec/project.md`
- 订单驱动核心改造需求：`docs/requirements-order-driven.md`
- 未实现的提案：`openspec/changes/`
