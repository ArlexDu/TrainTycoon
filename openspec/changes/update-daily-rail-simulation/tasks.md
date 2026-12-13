# Tasks: update-daily-rail-simulation

- [x] 1. 实现日内时钟、运行表、装卸与日界结算。
- [x] 2. 实现固定线路折返、连续发车、完单等待和手动续接。
- [x] 3. 同步地图、跟随、时钟控件、货场和普通教程。
- [x] 4. 验证分段与快进一致、三车型、排队、临界交付、跨日、续单和原有脚本。
- [x] 5. 用 Chrome 验证交互与控制台，严格校验变更。

## 验收记录

- `node scripts/test-timetable.mjs` 覆盖三车型、换代、同站排队、起重机、并行站台、即时卸货、空车返程、补货、续单、跨午夜、连续工业往返和分段推进一致性。
- `node scripts/test-rail.mjs` 与 `node scripts/test-operations.mjs` 使用真实铁路绕行北京南验证跨日交付，核对首单、即时购站、固定配车、难度和账本。
- `node scripts/test-territory.mjs` 与 `node scripts/test-industry.mjs` 覆盖跨日租费、归属、竞赛终局、仓位保留、配方、外销与工业账本。
- Chrome 的齐齐哈尔普通教学中，首单 2 节电子产品卸完收到 544，日结后进入本局体素货场。固定线路测试将需求设为 6 节、报酬 1800，首趟 4 节后空车返站，跟车延续到第二趟，余下 2 节卸完返站后自动暂停。新单由玩家点击接续。
- Chrome 工业试玩第 3 天从货场继续，地图显示多站运输及空车返回江桥。钢材外销到账 920，日结净利 321，期末现金 4769。
- `openspec validate --changes --strict` 校验原有和新增的所有变更。
