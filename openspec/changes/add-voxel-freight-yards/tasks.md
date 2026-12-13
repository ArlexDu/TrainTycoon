# Tasks: add-voxel-freight-yards

- [x] 1. 实现工厂、仓储、邻接、升级与配方，分离生产与销售。
- [x] 2. 实现多站装货、往返、预留仓容、续运与外销。
- [x] 3. 接入普通教学和示例开局。脚本验收见 scripts/test-industry.mjs。
- [x] 4. 统一原料、成品、建筑与车头小图。用 `node scripts/generate-voxel-icons.mjs --check` 复核新图，`scripts/test-industry.mjs` 按游戏配置检查尺寸和透明通道。
- [x] 5. Chrome 切换五种工厂配方，在 1024 和 1600 像素宽度检查生产、建造、班列与仓库面板。确认仓位预留 3 格，到货后转为入库 3 格。
- [x] 6. Chrome 对照工业班列与在途条逐节装卸矿石、煤炭及钢材，外销到账 920，返站后清空车厢。在途换代保持四节，下一趟计划显示五节。
