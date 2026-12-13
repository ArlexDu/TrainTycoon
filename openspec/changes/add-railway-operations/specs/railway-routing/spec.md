# railway-routing · Delta Spec

## ADDED Requirements

### Requirement: 按序沿轨寻路
派车 MUST 保留手选途经站的顺序，按段用 A* 求解，冻结路线用于预览、实际里程、过站计费和地图跟随。

#### Scenario: 绕行与断路
- **GIVEN** 玩家在装卸站之间添加两个途经站
- **WHEN** 计算派车方案
- **THEN** 依次经过所选站，任一段不通时禁止发车，资金与库存保持原值
