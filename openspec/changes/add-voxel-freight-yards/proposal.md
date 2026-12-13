# Proposal: add-voxel-freight-yards

## Why
补录 72a32a3。玩家需要看到货物从车厢进入仓库、变成产品和带来收入的过程，普通开局也应能学会这套玩法。

## What Changes
- 为自有车站加入体素货场、加工配方、仓库、起重机和扩建站台。
- 加入多站工业往返、库存补货、外销与首单后的加工教学。
- 让同一种货物在接单、编组、加工和销售时使用相同图标。生产页可切换五种配方，仓容区分入库与预留。

## Impact
依赖 add-railway-operations 的站点、车队、线路与现金流。涉及 src/industry.js、voxel-yard.js、yard.js、game.js、tutorial.js、ui.js 与页面样式。
