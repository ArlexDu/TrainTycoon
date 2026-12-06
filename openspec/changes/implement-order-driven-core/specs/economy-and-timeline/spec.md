# economy-and-timeline · Delta Spec

## ADDED Requirements

### Requirement: 时间刻度与走行
时间 MUST 以「月」为唯一刻度，`advance()` 推进一月；列车按 `distancePerMonth = 600 * train.speed` 走行，`duration = km/(80*train.speed)` 仅作风味显示；`due` MUST 以月计并按 `ceil(km/distancePerMonth)` 加缓冲。

#### Scenario: 长线更久
- **GIVEN** 内燃等级下两段行程分别 500km 与 3000km
- **WHEN** 计算走行月数与截止月
- **THEN** 3000km 的走行月数与截止期显著长于 500km

### Requirement: 报酬、成本与维护费
报酬、成本、维护费 MUST 按以下公式结算（可调参），且 `economics()` 为唯一真值来源：

```
reward    = qty * cargo.price * (6 + km*0.02) * urgency * bonus * decay
decay     = 1 - min(0.25, km/8000)
bonus     = base.buff.cargo[cargoId] || 1
urgency   = 1.0 ~ 1.3
tripCost  = km * train.costKm * 0.9 * (1 + cars*0.05)
maintain  = cities.length*15 + fleet.length*200 + 列车总节数*40
```

#### Scenario: 换代影响全部列车
- **GIVEN** 玩家有 2 台在营内燃列车
- **WHEN** 换代为电力
- **THEN** 两台车的节数与速度同步变化，成本与走行按新等级重算

### Requirement: 升级轴与节拍条
成长轴 MUST 收敛为：技术等级（车厢数/速度）、列车数量（并行订单）、城市解锁（订单池）、区间容量（并发上限）。`usedCapacity(key)+1 <= state.capacity` 表示在途列车占用。节拍条 MUST 显示每列在途列车的进度/ETA，光标沿用 `.tick`。

#### Scenario: 容量约束
- **GIVEN** 某区间已有 4 列在途列车且 `state.capacity = 4`
- **WHEN** 玩家尝试再派一列经过该区间
- **THEN** `estimate()` 判定不可用并给出原因

### Requirement: 月度结算明细
`state.ledger` MUST 包含各笔交付收入、发车/里程成本与维护费，`renderLedger()` MUST 分条展示并给出本月净利。

#### Scenario: 净利可追溯
- **GIVEN** 本月完成 2 笔交付并派出 1 趟车
- **WHEN** 查看月度结算
- **THEN** 两笔收入、对应成本与维护费分别可查，合计等于本月净利
