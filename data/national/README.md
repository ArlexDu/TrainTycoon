# 全国车站与铁路网

`index.json` 使用[中国铁路 GTFS 快照](https://github.com/wensimehrp/chinese-railway-gtfs/releases)的车站和停靠顺序，版本为 20261124，来源许可为 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。

`network.json` 为铁路几何与站点匹配结果。铁路数据 © [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)，派生铁路数据库按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。输入为 ITrainRoute 的 `build/national-rails.jsonl`，其中每行是一条 OSM 正线的经纬度点列，筛选条件为 `railway=rail` 且没有 `service` 标记，坐标保留六位小数。本次输入文件的 SHA-256 为 `9d1c6848301f4012c8a72d7dacd9df139113cfea7968cf7b03f95cdfe23027aa`。

## 更新线网

正常运行只需仓库里的两个 JSON 文件。更新时，可在 ITrainRoute 中用 `tools/extract-national-rails.py` 从 [Open CR Map Data](https://crmapdata.lihugang.top/) 提供的 OSM PBF 提取正线，随后在本仓库执行以下命令。导入会覆盖 `network.json`。

```powershell
node scripts/import-rails.mjs ../ITrainRoute/build/national-rails.jsonl
node scripts/test-rail.mjs
```

## 数据约定

- GeoJSON 的每条 LineString 是车站或道岔间的一条双向边。只有共用端点才连通，图面交叉不构成道岔。根字段 `stations` 按 GTFS 电报码保存车站对应的端点坐标。
- 站房坐标在 1.5 公里内投影到最近正线。由于原数据省略了站内渡线，车站投影周围 120 米内的股道在游戏中合并为同一站点。线路在保留节点后按 8 米容差简化，适用于经营模拟，不能据此判断实际通行股道。
- 当前 3,250 条站点记录中有 3,221 条匹配到可用线路。个别记录共用坐标，不同连通分量之间无法行车。未匹配的站点保留搜索提示，发车时不跨越缺失轨道。
