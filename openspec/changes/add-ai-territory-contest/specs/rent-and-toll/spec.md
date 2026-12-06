# rent-and-toll · Delta Spec

## ADDED Requirements

### Requirement: 交付分成
系统 MUST 在卸货交付时按**当时** owner 计算 `deliveryShare = reward × SHARE[tier]`，其中 tier1=30%、tier2=20%、tier3=10%，并支付给该 owner。己方城市分成 MUST 为 0。

#### Scenario: 向敌方枢纽交付
- **GIVEN** `ai1` 拥有的 tier1 城市 B 有一条订单报酬 2000 的需求
- **WHEN** 玩家列车在 B 交付
- **THEN** 玩家获得 1400，`ai1.cash` 增加 600，月度结算中单列该笔分成

#### Scenario: 向己方城市交付
- **GIVEN** 目的城属玩家
- **WHEN** 玩家交付任意订单
- **THEN** 交付分成不产生

### Requirement: 过路费
系统 MUST 对 `trip.stops` 中每个非己方城市按 `TOLL[tier]`（120/70/30）计收过路费，装货站与卸货站也计入；费用在列车**经过该站当月**按当时 owner 记入 `trip.tollLog`，交付时汇总支付给对应 owner。

#### Scenario: 途经多阵营城市
- **GIVEN** 行程依次经过己方 A、`ai1` 的 tier3 城 B、`ai2` 的 tier1 城 C
- **WHEN** 列车完成行程并交付
- **THEN** `trip.tollLog` 分别记录 B 30 归 `ai1`、C 120 归 `ai2`，A 不计费

#### Scenario: 过路费时点归属
- **GIVEN** 列车第 3 月经过城市 B 时 B 属 `ai1`，第 5 月交付前 B 被玩家买断
- **WHEN** 汇总支付过路费
- **THEN** 该笔仍支付给 `ai1`；交付分成按第 5 月交付时的 owner 计算

### Requirement: 租费上限与同城递减
同一城每月被同一玩家使用超过 2 次后，其后续过路费与分成 MUST 减半；每个 AI 每月从玩家获得的租费总额 MUST 不超过 `2000 + 200 × 城数`，超额部分不计入 AI 现金。租费计入 AI 现金并参与下月预算。

#### Scenario: 上限裁剪
- **GIVEN** `ai1` 有 10 座城，本月玩家向其支付的租费累计已达 4000
- **WHEN** 又产生一笔 500 的交付分成
- **THEN** 该笔不增加 `ai1.cash`（上限为 4000），玩家侧仍按规则扣款并记录

### Requirement: 租费透明与可选
`estimate()` MUST 单列「预计过路费 / 交付分成 / 收款方」，`renderLedger()` MUST 单列本月租费支出明细；不得把租费仅隐藏在净利中。玩家 MUST 始终能通过绕路、买断或自己开替代城来避开租费。

#### Scenario: 派车前可预知成本
- **GIVEN** 草稿行程经过两座敌方城市且目的城属 `ai2`
- **WHEN** 玩家查看派车预估
- **THEN** 预估中分别显示过路费合计、交付分成与各自收款方，玩家可据此改线或买断
