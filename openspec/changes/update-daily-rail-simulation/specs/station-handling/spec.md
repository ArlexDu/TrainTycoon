# station-handling · Delta Spec

## ADDED Requirements

### Requirement: 站台时段与交付
每批货物 MUST 在指定站点装卸，作业时间取决于货种、节数、起重机及站台占用。卸完该批才可收款或入库。

#### Scenario: 两车同站
- **GIVEN** 同一座单站台车站已安排一列车装货
- **WHEN** 第二列车同时请求装货
- **THEN** 后车等待前车释放站台，排队与装货时车头均停在本站，预计到达包含等待时间
