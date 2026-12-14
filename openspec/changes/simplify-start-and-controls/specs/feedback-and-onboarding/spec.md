## ADDED Requirements

### Requirement: Four choices per ordinary start
普通开局 MUST 仅提供东、南、西、北各一座随机小站，默认选中东部。不得通过开局页面搜索其他站、重抽或进入固定试玩局。

#### Scenario: 选择开局站
- **WHEN** 玩家切换竞争强度、查看说明或点选其他方向
- **THEN** 四个站点保持不变，确认后使用所选站点、区域加成和难度

#### Scenario: 调试与派车
- **WHEN** 开发者使用既有调试链接或玩家在派车面板搜索途经站
- **THEN** 仍可按原规则调试与搜索，不会提供新的普通开局选项

### Requirement: Essential footer controls
铁路图底栏 MUST 只常驻运行与暂停、倍速、推进一天和体素货场四项操作。

#### Scenario: 管理本局
- **WHEN** 玩家需要管理固定线路、再次开启教学或重新开局
- **THEN** 可分别从侧栏、信息面板和排名窗口进入。取消重开时保留进度，确认后回到重新抽取的四张卡
