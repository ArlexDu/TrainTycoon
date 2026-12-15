// node scripts/test-first-industry.mjs [--all]
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
globalThis.window = globalThis;
for (const file of ['data/network','src/rail','src/territory','src/operations','src/industry','src/timetable','src/game']) {
  await import('../'+file+'.js');
}
const G=window.Game, N=window.NETWORK;
const read=name=>JSON.parse(readFileSync(new URL('../data/national/'+name+'.json',import.meta.url)));
N.registerNational(read('index'),read('network'));
const station=name=>N.real.find(s=>s.sourceName===name).id;
function check(result) { assert.ok(result.ok,result.reason); }
function deliver(start,mode) {
  G.init(start,mode);
  const s=G.state, I=G.industry, home=s.home, guide=s.orderHints.D1.guide;
  assert.equal(guide.path.length,2);
  if (start.firstSource) {
    assert.equal(guide.id,start.firstSource);
    assert.ok(G.demandById('D1').reward>=500);
    assert.ok(G.station(home).neighborKm[guide.id]<=60);
  }
  assert.ok(G.buyCity(guide.id));
  G.buyFacility('locomotive');
  G.acceptOrder('D1');
  const e=G.estimate();
  assert.ok(e.valid,e.reason);
  G.dispatch();
  G.advance();
  assert.equal(e.dayProfit,s.ledger.total);
  assert.equal(e.maintenance,s.ledger.maintain);
  return {s,home,I,p:I.recommend(home)};
}
function build({I,home,p}) {
  assert.equal(p.missing.length,0);
  check(I.build(home,p.type,0,0));
  if (p.trip) check(I.createLine({...p.config,trainId:'T1'}));
  G.advance();
  const k=N.facilities[p.type].output;
  assert.equal(I.quantity(home,k),1);
  assert.equal(G.state.ledger.sales,0);
  return k;
}

// 按真实教程用 D1 推荐的邻站，购买原车、运行首厂、出售、设留存。
const cards=new Map(), full=process.argv.includes('--all');
for (let seed=0;seed<(full?2600:6);seed++) {
  const group=G.startingBases(seed);
  assert.equal(group.length,4);
  for (const b of group) cards.set(b.stationId,b);
}
for (const b of cards.values()) {
  for (const mode of ['standard','close','intense']) {
    const run=deliver(b,mode), {s,I,home,p}=run;
    assert.ok(s.ledger.total>0,b.name);
    assert.ok(p.outlook.net>0,b.name);
    const k=build(run);
    check(I.sell(home,k,1));
    G.advance();
    assert.equal(s.ledger.sales,p.local);
    // AI 在生产后、维护前买断车站，日结按实际剩余站数收取维护费。
    assert.equal(s.ledger.maintain,G.maintenance());
    assert.equal(s.ledger.total,p.outlook.net + p.outlook.maintenance - s.ledger.maintain,b.name);
    assert.ok(s.ledger.total>0,b.name);
    if (I.attention()?.lost) {
      assert.ok(G.redeem(I.attention().lost));
      assert.equal(G.ownerOf(home),'player');
    }
    check(I.setReserve(home,k,1));
    G.advance();
    assert.equal(s.ledger.sales,p.local,b.name);
    assert.equal(I.quantity(home,k),1);
  }
}
console.log(cards.size+' 个推荐起点通过三档难度的首单、建厂、销售和留存校验。');

// 指定站点仅供调试，没有保底。米兰仍可作为途经站，首厂没有可达货源。
assert.equal(G.searchStations(G.station(station('米兰')).name)[0].id,station('米兰'));
assert.equal(deliver(station('米兰')).p.price,Infinity);
{
  const run=deliver(station('南仇')), {s,I,home}=run;
  assert.equal(s.ledger.total,-192);
  assert.equal(build(run),'food');
  assert.equal(I.attention().product,'food');
  for (let n=0;n<8;n++) G.advance();
  assert.equal(I.attention().space,1);
  assert.ok(s.freight[0].blocked);
  check(I.sell(home,'food',1));
  assert.equal(I.attention()?.space,undefined);
  assert.equal(s.freight[0].blocked,false);
  G.advance();
  assert.equal(s.ledger.total,192);
  for (const invalid of [-1,1.5,9,'0',NaN]) assert.equal(I.setReserve(home,'food',invalid).ok,false);
  assert.equal(I.setReserve(home,'grain',0).ok,false);
  assert.equal(I.setReserve(station('米兰'),'food',0).ok,false);
  const cash=s.cash;
  check(I.setReserve(home,'food',1));
  assert.equal(s.cash,cash);
  G.advance();
  assert.equal(s.ledger.sales,7*608);
  assert.equal(s.cash,cash+s.ledger.total);
  assert.equal(I.quantity(home,'food'),1);
  check(I.setReserve(home,'food',0));
  G.advance();
  assert.equal(s.ledger.sales,2*608);
  assert.equal(I.quantity(home,'food'),0);
  check(I.setReserve(home,'food',null));
  G.advance();
  assert.equal(s.ledger.sales,0);
  assert.equal(I.quantity(home,'food'),1);
  G.reset();
  assert.deepEqual(G.industry.yard(home).reserves,{});
}
// 自动出售发生在下游加工之后，不抢占上游材料。
{
  G.clear();
  const id=N.startIndustryDemo(), I=G.industry;
  check(I.manageLine('F1','outlet'));
  check(I.build(id,'assembly',4,4));
  check(I.setReserve(id,'steel',0));
  G.advance();
  assert.equal(I.quantity(id,'machine'),2);
  assert.equal(G.state.ledger.sales,0);
}
// 购置换代仅记一次资本支出，在途时刻表冻结。站点数和现金都由核心检查。
{
  const {s,I,p,home}=deliver(station('南仇'));
  check(I.build(home,p.type,0,0));
  check(I.createLine({...p.config,trainId:'T1'}));
  const cash=s.cash;
  assert.equal(G.buyTrain('emu'),false);
  assert.match(G.upgradeReason('emu'),/12/);
  assert.equal(G.buyTrain('electric'),true);
  assert.equal(G.buyTrain('electric'),false);
  assert.equal(G.buyTrain('diesel'),false);
  assert.equal(s.cash,cash-2600);
  assert.equal(s.trips[0].schedule.kmh,80);
  G.advance();
  assert.equal(s.ledger.capital,-3150);
  assert.equal(s.ledger.maintain,430);
  G.setRunning(true);
  assert.equal(s.trips[0].schedule.kmh,108);
}
{
  G.init('north');
  G.buyFacility('locomotive');
  const s=G.state;
  while (s.cities.length<12) assert.ok(G.buyCity(G.cityCandidates().find(c=>c.type==='buy').id));
  assert.equal(G.buyTrain('emu'),false);
  assert.match(G.upgradeReason('emu'),/还差/);
  s.cash=G.train('emu').price;
  assert.ok(G.buyTrain('emu'));
  assert.equal(s.cash,0);
  assert.equal(s.train,'emu');
}
{
  const run=deliver(station('桑日'),'intense'), {I,s,home}=run;
  const k=build(run);
  check(I.sell(home,k,1));
  check(I.setReserve(home,k,0));
  G.advance(); G.advance();
  assert.equal(I.attention().lost,home);
  assert.equal(I.setReserve(home,k,null).ok,false);
  assert.ok(G.redeem(home));
  assert.equal(I.attention()?.lost,undefined);
  assert.equal(I.yard(home).reserves[k],0);
  G.advance();
  assert.equal(s.ledger.sales,run.p.local);
}
console.log('调试基地、仓容恢复、上下游用料和全队换代通过。');
