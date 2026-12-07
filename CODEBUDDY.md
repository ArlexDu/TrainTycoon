# 项目说明

本项目的全部约定、美术资源位置与实现规则见 @AGENTS.md ，开始工作前先读它。

- 美术资产只有两个目录：`assets/art/icons/`（64×64 货种体素图标）与 `assets/art/trains/`（三级列车的俯视 / 侧视图）。修改或新增美术资源前，必读 `AGENTS.md` 的「美术资源位置」与「美术与体素约定」两节。
- 地图渲染（`src/map.js`）不要改；体素表现只做小剂量、信息型的 UI 方块。
- 项目上下文另见 `openspec/project.md`，需求见 `docs/requirements-order-driven.md`。
- **预览约定**：一律用本机 Chrome 打开 `http://127.0.0.1:5199/`，不要用 IDE 内置浏览器；服务由 `node serve.mjs` 提供，详见 `AGENTS.md` 的「预览方式（硬约定）」。
- **调试通道**：`chrome-devtools` MCP 的项目级配置源在 `.codebuddy/mcp.json`，clone 后先跑 `node scripts/setup-mcp.mjs` 接入；验证改动时按 `AGENTS.md` 的「调试通道（chrome-devtools MCP，自动调用）」调用对应工具，不再写临时探针页。
