// node scripts/test-operations.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
globalThis.window = globalThis;
for (const file of ['data/network','src/rail','src/territory','src/operations','src/game']) {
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
  assert.equal(st.ledgers.length,l.month);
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
  assert.ok(G.buyCity(south));
  assert.equal(G.ownerOf(south),null);
  assert.equal(st.cash,10000-c.price);
  assert.equal(G.buyCity(south),false);
  assert.equal(G.buyCity(id('榆树屯')),false);
  assert.ok(!G.cityCandidates().some(x => x.fromId === south));
  assert.equal(advance().capital,-c.price);
  assert.ok(G.stationAvailable(south));
  assert.ok(G.cityCandidates().some(x => x.id === id('榆树屯')));
  G.buyFacility('locomotive');
  return st;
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
  let paid = 0;
  for (const next of g.path.slice(1)) {
    assert.equal(st.suggestion.path[1],next);
    assert.ok(G.buyCity(next));
    assert.equal(st.suggestion.price + st.suggestion.paid,g.price-paid);
    paid += st.building[next].price;
    advance();
  }
  assert.equal(paid,g.price);
  assert.equal(st.suggestion,null);
  const e = G.estimate();
  assert.ok(e.valid);
  assert.equal(e.profit,g.profit);
  assert.equal(e.load[0].from,g.id);
  G.dispatch();
  assert.equal(advance().gross,e.revenue);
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
  assert.deepEqual(l.completed.map(x=>[x.lineId,x.trainId,x.stops]),[[key,'T1',[south,north]]]);
  assert.equal(st.lines[0].last,158);
  assert.equal(st.lines[0].departures,1);
  G.manageLine(key,'toggle');
  l = advance();
  assert.equal(l.dispatch,0);
  assert.equal(st.lines[0].last,-360);
  G.manageLine(key,'toggle');
  advance();
  assert.ok(st.lines[0].departures > 1);
  assert.ok(G.manageLine(key,'remove'));
  assert.ok(G.available(st.fleet[0]));
}
{
  const st = start();
  const d = G.demandById('D1');
  d.due = st.month;
  d.qty = 5; d.reward = 1000;
  G.saveLine({from:south,to:north,trainIds:['T1']});
  assert.equal(advance().gross,800);
  assert.equal(G.demandById('D1'),null);
  assert.ok(G.allDemands().every(x=>x.due >= st.month));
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
  assert.equal(advance().dispatch,0);
  assert.match(st.lines[0].status,/亏损/);
  G.station(north).demands = [];
  assert.equal(advance().dispatch,0);
  assert.match(st.lines[0].status,/等待匹配/);
}
{
  const st = start();
  const d = G.demandById('D1');
  d.qty = 4; d.reward = 20000; d.due = 60;
  const key = G.saveLine({from:south,to:north,trainIds:['T1'],via:[id('长春')]});
  const l = advance();
  assert.ok(l.dispatch && !l.gross);
  assert.deepEqual(st.trips[0].stops,[south,id('长春'),north]);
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
    if (!contact && G.cityCandidates().some(c=>c.owner)) contact = st.month-1;
  }
  assert.ok(st.lines[0].departures > 1);
  assert.ok(contact);
  assert.equal(st.finished.month,60);
  return contact;
}
const results = ['standard','close','intense'].map(play);
console.log('北部三档首次出现可交易的对手站',results);
assert.ok(results[0] > results[1] && results[1] > results[2]);
G.reset();
assert.equal(G.state.difficulty,'intense');
assert.equal(G.state.lines.length,0);
assert.equal(G.state.ledgers.length,0);
assert.deepEqual(G.state.building,{});
console.log('建设期、找货源、净利与现金、自动配车、跨月在途、暂停解散、难度与终局通过');
