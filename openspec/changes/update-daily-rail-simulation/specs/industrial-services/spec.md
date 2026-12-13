# industrial-services · Delta Spec

## ADDED Requirements

### Requirement: 日内工业调度
工业班列 MUST 使用与普通订单相同的时钟、站台和在途区间。每日一趟、连续往返、单次往返与按库存补货独立于商业订单的完单暂停。每日装卸额度和工厂产能只重置一次。

#### Scenario: 连续补充物料
- **GIVEN** 单站每日允许装卸四节，班列每趟两节且有足够物料和仓位
- **WHEN** 连续班列完成两次往返
- **THEN** 同日不再派出第三趟，次日额度恢复，已有物料和在途仓位不丢失
