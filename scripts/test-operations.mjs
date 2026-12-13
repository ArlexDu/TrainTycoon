// node scripts/test-operations.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
globalThis.window = globalThis;
for (const file of ['data/network','src/rail','src/territory','src/operations','src/industry','src/timetable','src/game']) {
  await import('../' + file + '.js');
}
const G = window.Game, N = window.NETWORK;
const read = name => JSON.parse(readFileSync(new URL('../data/national/' + name,import.meta.url)));
N.registerNational(read('index.json'),read('network.json'));
const id = name => N.real.find(s => s.name === name).id;
const south = id('齐齐哈尔南'), north = id('齐齐哈尔');

function advance() {
  const st = G.state;
  G.advance();
  const l = st.ledger;
  assert.equal(st.ledgers.length,l.day);
  assert.equal(st.ledgers.at(-1),l);
  assert.equal(l.closing,st.cash);
  assert.equal(l.opening+l.change,l.closing);
  assert.equal(l.items.reduce((sum,x)=>sum+x.value,0),l.change);
  assert.equal(l.total,l.gross-l.dispatch-l.rent-l.maintain);
  assert.equal(l.capital+l.total,l.change);
  return l;
}
function start(mode='standard') {
  G.init('north',mode);
  const st = G.state;
  const c = G.cityCandidates().find(x => x.id === south);
  const before=G.netWorth();
  assert.equal(G.buyCity(id('榆树屯')),false);
  assert.ok(G.buyCity(south));
  assert.equal(G.ownerOf(south),'player');
  assert.equal(st.day,1);
  assert.equal(st.citySpent,c.price);
  assert.equal(G.netWorth(),before-c.price*0.2);
  assert.equal(G.station(south).demands[0].cargo,c.demand.cargo);
  assert.equal(st.cash,10000-c.price);
  assert.equal(G.buyCity(south),false);
  assert.equal(st.cash,10000-c.price);
  assert.ok(G.cityCandidates().some(x => x.fromId === south));
  assert.ok(G.stationAvailable(south));
  assert.equal(advance().capital,-c.price);
  assert.ok(G.cityCandidates().some(x => x.id === id('榆树屯')));
  G.buyFacility('locomotive');
  return st;
}
// 基地加成保留。用单线容量模拟满载，第二列车必须等第一趟结束。
{
  G.init('east');
  assert.equal(G.state.capacity,6);
  const st = start();
  assert.equal(st.capacity,4);
  assert.deepEqual(G.facilityList().map(f=>f.key),['locomotive']);
  const before = [st.cash,st.fleet.length,st.capacity];
  G.buyFacility('capacity');
  assert.deepEqual([st.cash,st.fleet.length,st.capacity],before);
  st.capacity = 1;
  G.buyFacility('locomotive');
  const order = G.demandById('D1');
  order.qty = 5; order.reward = 1000;
  G.acceptOrder(order.id);
  G.dispatch();
  const first = st.trips[0], section = first.intervals[0];
  assert.equal(G.usedCapacity(section),1);
  G.acceptOrder(order.id);
  const blocked = G.estimate();
  assert.equal(blocked.valid,false);
  assert.equal(blocked.capOk,false);
  assert.match(blocked.reason,/区间已满.*跑完全程/);
  const cash = st.cash, stock = G.station(south).stock;
  G.dispatch();
  assert.equal(st.trips.length,1);
  assert.equal(st.cash,cash);
  assert.equal(G.station(south).stock,stock);
  G.advanceMinutes(first.schedule.end-N.timetable.now(st));
  assert.equal(G.usedCapacity(section),0);
  assert.ok(G.estimate().valid);
  G.dispatch();
  assert.equal(advance().gross,1000);
}
// 购站资金不足时不得创建需求、取得所有权或扩展购买范围。
{
  G.init('north');
  const st=G.state, cost=G.cityCandidates().find(c=>c.id===south).price;
  st.cash=cost-1;
  assert.equal(G.buyCity(south),false);
  assert.equal(G.ownerOf(south),null);
  assert.equal(st.cash,cost-1);
  assert.equal(st.citySpent,0);
  assert.equal(G.station(south).demands.length,0);
  assert.ok(!G.cityCandidates().some(c=>c.fromId===south));
}
// 同日买车并连开两站，开通后立即可装货。首单只需推进一次结算。
{
  G.init('north');
  const st = G.state;
  assert.equal(st.orderHints.D1.kind,'expand');
  assert.equal(st.orderHints.D1.guide.id,south);
  assert.equal(st.orderHints.D1.guide.price,450);
  G.buyFacility('locomotive');
  assert.ok(G.buyCity(id('高头')));
  // 即时通车后，冯屯成为更便宜的首单货源，原先的齐齐哈尔南也仍可购买。
  assert.equal(st.orderHints.D1.kind,'expand');
  assert.deepEqual(st.orderHints.D1.guide.path,[id('高头'),id('冯屯')]);
  assert.equal(st.orderHints.D1.guide.price,250);
  assert.ok(G.buyCity(south));
  assert.equal(st.cash,7700);
  assert.deepEqual(st.draft.orderIds,[]);
  G.acceptOrder('D1');
  assert.ok(G.estimate().valid);
  assert.equal(st.day,1);
  const h = st.orderHints;
  assert.equal(h.D1.kind,'ready');
  assert.equal(h.D1.source,south);
  assert.equal(h.D1.profit,G.estimate().profit);
  assert.deepEqual(st.draft.orderIds,['D1']);
  for (const other of [h.D2,h.D3]) {
    assert.equal(other.kind,'expand');
    assert.deepEqual(other.guide.path,[south,id('榆树屯'),id('汤池')]);
    assert.equal(other.guide.price,600);
    assert.equal(other.guide.arrival,1);
  }
  G.dispatch();
  assert.equal(st.extraLoad,null);
  assert.equal(st.orderHints.D1.kind,'moving');
  const first = advance();
  assert.equal(first.total,113);
  assert.equal(first.capital,-2300);
  assert.equal(first.day,1);
  assert.equal(first.gross,544);
  assert.equal(st.orderHints.D1,undefined);
}
{
  G.init('north');
  const st = G.state;
  G.buyCity(id('高头'));
  G.buyCity(south);
  G.buyFacility('locomotive');
  advance();
  G.acceptOrder('D1');
  const suggestion = st.extraLoad;
  assert.deepEqual(suggestion,{id:'D5',units:2,profit:1585});
  assert.equal(Object.values(st.orderHints).filter(x=>x.kind==='ready').length,3);
  G.addVia(id('长春'));
  assert.equal(st.extraLoad,null);
  G.removeVia(0);
  G.acceptOrder(suggestion.id);
  assert.equal(G.estimate().profit,suggestion.profit);
  assert.deepEqual(G.estimate().load.map(x=>x.units),[2,2]);
  G.dispatch();
  assert.equal(st.orderHints.D4.kind,'busy');
  assert.equal(advance().total,1180);
  assert.equal(G.demandById('D1'),null);
  assert.equal(G.demandById(suggestion.id).qty,1);
}
{
  G.init('north');
  G.acceptOrder('D1');
  G.buyCity(south);
  assert.equal(G.state.orderHints.D1.kind,'train');
  G.buyFacility('locomotive');
  assert.equal(G.state.orderHints.D1.kind,'ready');
  assert.ok(G.estimate().valid);
}
{
  const st = start();
  G.acceptOrder('D1');
  assert.equal(G.estimate().profit,518);
  G.dispatch();
  const ledger = advance();
  assert.equal(ledger.total,128);
  assert.equal(ledger.change,128-1600);
  assert.equal(ledger.dispatch,26);
  G.acceptOrder('D3');
  const g = st.suggestion;
  assert.deepEqual(g.path.map(i => G.station(i).name),['齐齐哈尔','高头','冯屯','塔哈']);
  assert.equal(g.km,30);
  assert.equal(g.price,800);
  assert.ok(g.before < 0 && g.profit > 0 && !g.late);
  assert.equal(g.arrival,st.day);
  const day = st.day;
  let paid = 0;
  for (const next of g.path.slice(1)) {
    assert.equal(st.suggestion.path[1],next);
    const price=G.cityCandidates().find(c=>c.id===next).price;
    assert.equal(st.suggestion.price,g.price-paid);
    assert.ok(G.buyCity(next));
    paid += price;
    assert.equal(st.day,day);
    assert.equal(G.ownerOf(next),'player');
  }
  assert.equal(paid,g.price);
  assert.equal(st.suggestion,null);
  const e = G.estimate();
  assert.ok(e.valid);
  assert.equal(e.profit,g.profit);
  assert.equal(e.load[0].from,g.id);
  G.dispatch();
  const delivered = advance();
  assert.equal(delivered.gross,e.revenue);
  assert.equal(delivered.day,g.arrival);
  assert.equal(delivered.capital,-g.price);
}
{
  const st = start();
  G.acceptOrder('D1');
  const config = {from:south,to:north,trainIds:['T1'],orderId:'D1'};
  assert.equal(G.saveLine({...config,to:south}),false);
  assert.equal(G.saveLine({...config,trainIds:['T1','T1']}),false);
  const key = G.saveLine(config);
  assert.ok(key);
  assert.equal(G.saveLine(config),false);
  assert.equal(st.draft.orderIds.length,0);
  assert.ok(!G.available(st.fleet[0]));
  let l = advance();
  assert.equal(l.total,128);
  assert.deepEqual(l.completed.map(x=>[x.lineId,x.trainId,x.stops]),[[key,'T1',[south,north,south]]]);
  assert.equal(st.lines[0].last,158);
  assert.equal(st.lines[0].departures,1);
  assert.ok(st.lines[0].paused && st.lines[0].waiting);
  assert.equal(G.manageLine(key,'toggle'),false);
  l = advance();
  assert.equal(l.dispatch,0);
  assert.equal(st.lines[0].last,-360);
  const next = G.lineOrders(st.lines[0])[0];
  assert.ok(next);
  assert.equal(G.manageLine(key,'assign','D1'),false);
  assert.ok(G.manageLine(key,'assign',next.id));
  advance();
  assert.ok(st.lines[0].departures > 1);
  assert.ok(G.manageLine(key,'remove'));
  assert.ok(G.available(st.fleet[0]));
}
{
  const st = start();
  const d = G.demandById('D1');
  d.due = st.day;
  d.qty = 5; d.reward = 1000;
  G.saveLine({from:south,to:north,trainIds:['T1']});
  assert.equal(advance().gross,1000);
  assert.equal(st.lines[0].departures,2);
  assert.equal(G.demandById('D1'),null);
  assert.ok(G.allDemands().every(x=>x.due >= st.day));
}
{
  const st = start();
  G.buyFacility('locomotive');
  const d = G.demandById('D1');
  d.qty = 5; d.reward = 1000;
  G.saveLine({from:south,to:north,trainIds:st.fleet.map(t=>t.id)});
  const l = advance();
  assert.equal(l.gross,1000);
  assert.equal(l.dispatch,52);
  assert.equal(st.lines[0].departures,2);
  assert.equal(G.demandById(d.id),null);
  G.station(north).demands = [{id:'loss',city:north,qty:3,cargo:'electronics',reward:1,due:60}];
  assert.ok(G.manageLine(st.lines[0].id,'assign','loss'));
  assert.equal(advance().dispatch,0);
  assert.match(st.lines[0].status,/亏损/);
  G.station(north).demands = [];
  assert.equal(advance().dispatch,0);
  assert.match(st.lines[0].status,/待接单/);
}
{
  const st = start();
  const d = G.demandById('D1');
  d.qty = 4; d.reward = 20000; d.due = 60;
  const key = G.saveLine({from:south,to:north,trainIds:['T1'],via:[id('北京南')]});
  const l = advance();
  assert.ok(l.dispatch && !l.gross);
  assert.deepEqual(st.trips[0].stops,[south,id('北京南'),north,id('北京南'),south]);
  assert.equal(G.outstanding(d),0);
  assert.equal(G.manageLine(key,'remove'),false);
  assert.ok(G.manageLine(key,'toggle'));
  let income = 0;
  while (st.trips.length && !st.finished) {
    const next = advance();
    assert.equal(next.dispatch,0);
    income += next.gross;
  }
  assert.equal(income,20000);
  assert.ok(G.manageLine(key,'remove'));
}
function play(mode) {
  const st = start(mode);
  G.saveLine({from:south,to:north,trainIds:['T1']});
  let contact = 0;
  while (!st.finished) {
    advance();
    for (const id of st.discovered) {
      const s = G.station(id);
      assert.ok(s.demands.length <= 2);
      assert.equal(new Set(s.demands.map(d => d.cargo)).size,s.demands.length);
      assert.ok(s.demands.every(d => d.cargo !== s.produce && d.qty > 0 && d.due >= st.day));
    }
    if (!contact && G.cityCandidates().some(c=>c.owner)) contact = st.day-1;
  }
  assert.equal(st.lines[0].departures,1);
  assert.ok(st.lines[0].waiting);
  assert.ok(contact);
  assert.equal(st.finished.day,60);
  return contact;
}
const results = ['standard','close','intense'].map(play);
console.log('北部三档首次出现可交易的对手站',results);
assert.ok(results[0] > results[1] && results[1] > results[2]);
G.reset();
assert.equal(G.state.difficulty,'intense');
assert.equal(G.state.lines.length,0);
assert.equal(G.state.ledgers.length,0);
assert.deepEqual(G.state.cities,[north]);
assert.equal(G.stationAvailable(south),false);
assert.ok(G.cityCandidates().some(c=>c.id === south && c.type === 'buy'));
console.log('即时购站、找货源、净利与现金、自动配车、跨日在途、暂停解散、难度与终局通过');
