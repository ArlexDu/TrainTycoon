# orders-and-dispatch · Delta Spec

## MODIFIED Requirements

### Requirement: 逐站装卸与交付结算
发车 MUST 锁定原料和在途需求量，移动按实际铁路公里和设计速度计算。到站排队和逐节装卸时里程保持不变。每批卸完后 MUST 按实际交付量结算并扣减需求，预估交期计入该批作业结束的时间。

#### Scenario: 到达与交付
- **GIVEN** 列车在最后一站开始卸货，里程进度已满
- **WHEN** 最后一节尚未卸完
- **THEN** 车仍占用站台与区间，不计入这批收入，卸完后才释放对应运量

## REMOVED Requirements

### Requirement: 月度闭环顺序
**Reason**: 日内发车、卸货和返站可以多次发生，按月执行一次无法表现真实时刻。
**Migration**: 采用下面的日结顺序。原先的期数、生产与维护数值按天计。

## ADDED Requirements

### Requirement: 日结顺序
时钟 MUST 先处理当日所有到期的行驶和作业事件，再依次加工、补给、清理过期需求、生成新单、执行对手行动、结算维护和账本并进入次日。即时购站不触发日结。

#### Scenario: 仅余五分钟
- **WHEN** 玩家在 23:55 点击推进一天
- **THEN** 只处理五分钟和一次日结，次日从零点开始，车次余下的时间与预约完整保留
