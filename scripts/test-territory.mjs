// node scripts/test-territory.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.window = globalThis;
await import('../data/network.js');
await import('../src/rail.js');
await import('../src/territory.js');
await import('../src/operations.js');
await import('../src/industry.js');
await import('../src/timetable.js');
await import('../src/game.js');
const N = window.NETWORK, G = window.Game;
const read = name => JSON.parse(readFileSync(new URL('../data/national/' + name, import.meta.url)));
N.registerNational(read('index.json'), read('network.json'));
const find = name => N.real.find(s => s.sourceName === name).id;
const xi = find('仙林'), nan = find('南京南');

function km(id1,id2) {
  const a = G.station(id1), b = G.station(id2);
  return 111 * 1.15 * Math.hypot((a.lon - b.lon) * Math.cos((a.lat + b.lat) * Math.PI / 360), a.lat - b.lat);
}

function simulate(base) {
  G.init(base);
  const st = G.state, all = [st, ...st.ai], history = [];
  assert.equal(st.ai.length,3);
  for (const [i,a] of all.entries()) {
    assert.deepEqual(a.cities,[a.home]);
    assert.equal(a.cash,10000 + (i ? 0 : st.base.buff.cash || 0));
    assert.equal(a.fleet.length,0);
    assert.equal(G.station(a.home).demands.length,1);
    if (i) assert.notEqual(G.station(a.home).tier,1);
    for (const b of all.slice(i+1)) assert.ok(km(a.home,b.home) >= (i ? 800 : 1500));
  }
  let contact = 0, bids = 0;
  while (!st.finished) {
    for (const a of st.ai) {
      assert.equal(a.budget,Math.min(Math.floor(a.cash * 0.35),3000));
      const plans = [a.intent,a.second].filter(Boolean);
      assert.ok(plans.reduce((v,p) => v + p.price,0) <= a.budget);
      for (const p of plans) {
        assert.ok(a.cities.some(id => G.adjacent(G.station(id),G.station(p.targetId)) &&
          N.rail.distance(id,p.targetId) <= 150 && G.pathBetween(id,p.targetId).length === 2));
        if (p.type === 'takeover') {
          bids++;
          assert.equal(G.ownerOf(p.targetId),p.owner);
          assert.equal(G.takeoverPrice(p.targetId,a.id),p.price);
          assert.notEqual(st.day,1);
        }
      }
    }
    G.advance();
    assert.ok(st.day <= 61);
    assert.equal(st.ledger.day,st.day - 1);
    assert.equal(st.trips.length,0);
    assert.deepEqual([...st.discovered].sort(), all.flatMap(a => a.cities).sort());
    for (const a of st.ai) {
      assert.ok(a.cash >= 0 && a.gained <= 2 && a.lastSpend <= a.lastBudget);
      assert.equal(a.rentDay,0);
      if (!contact && a.cities.some(id => km(id,st.home) <= 300)) contact = st.day - 1;
    }
    history.push(JSON.stringify([st.ai,st.owner,st.events[0],G.allDemands()]));
  }
  assert.ok(contact && contact <= 40 && bids > 0);
  assert.equal(st.finished.day,st.ledger.day);
  assert.ok(st.finished.day === 60 || G.ranking().some(a => a.hubs >= st.hubGoal));
  assert.deepEqual(G.ranking(),st.finished.ranking);
  assert.ok(G.ranking().every((a,i,r) => !i || r[i-1].worth >= a.worth));
  const frozen = JSON.stringify(st);
  G.advance(); G.buyFacility('locomotive'); G.dispatch();
  assert.equal(JSON.stringify(st),frozen);
  console.log(base,'首次接近玩家',contact,'日 · 买断预告',bids,'次 · 结算',st.finished.day,'日');
  return history;
}
const history = simulate('east');
assert.equal(history.length,60);
assert.deepEqual(simulate('east'),history);
for (const b of ['south','west','north','beijing']) simulate(b);

// 用真实的镇江周边站点重放中盘，不直接修改站点归属或 AI 决策。
function start(until = () => G.ownerOf(nan)) {
  G.reset('east');
  assert.equal(G.buyCity(xi),true);
  while (!until(G.state) && !G.state.finished) G.advance();
  assert.ok(!G.state.finished,'本局未出现预期的沿线争夺');
  if (G.ownerOf(xi) !== 'player') assert.ok(G.redeem(xi));
  return G.state;
}
function bidder(st,id) {
  return st.ai.find(a => [a.intent,a.second].some(p => p && p.targetId === id));
}
function load(id,city,cargo,reward=1000) {
  G.buyFacility('locomotive');
  G.station(city).demands.push({ id,city,cargo,reward,qty:1,due:60 });
  G.acceptOrder(id);
  const e = G.estimate();
  assert.equal(e.valid,true,e.reason);
  assert.equal(e.profit,e.revenue-e.cost-e.share-e.toll);
  G.dispatch();
  return e;
}
function fees(st,type) {
  return st.ledger.items.filter(i => i.type === type).reduce((sum,i) => sum-i.value,0);
}

{
  const target = find('马鞍山'), st = start(s => bidder(s,target));
  assert.ok(G.buyCity(target));
  G.advance();
  assert.ok(st.events.some(e => e.city === target && e.type === 'cancel'));
  assert.equal(G.ownerOf(target),'player');
}
{
  const st = start(s => bidder(s,xi)), a = bidder(st,xi), day = st.day;
  const plan = [a.intent,a.second].find(p => p && p.targetId === xi);
  assert.equal(plan.type,'takeover');
  const before = st.cash;
  G.advance();
  assert.equal(st.cash,before + plan.price - st.ledger.maintain);
  assert.equal(G.ownerOf(xi),a.id);
  assert.equal(a.takeoverCooldown,day+2);
  assert.ok(![a.intent,a.second].some(p => p && p.owner === 'player'));
  assert.equal(G.takeover(xi),false);
  const cash = a.cash, price = G.takeoverPrice(xi);
  assert.ok(G.redeem(xi));
  assert.equal(a.cash,cash + price);
  assert.equal(G.ownerOf(xi),'player');
  assert.equal(G.cityCandidates(a.id).find(c => c.id === xi).cooldown,3);
}
{
  const st = start(), a = G.actor(G.ownerOf(nan));
  G.station(xi).stock = G.station(find('南京')).stock = 0;
  const e = load('locked',st.home,G.station(nan).produce);
  assert.equal(e.load[0].from,nan);
  assert.equal(e.toll,120);
  const t = st.trips[0];
  assert.equal(t.tollLog[0].owner,a.id);
  const snapshot = () => JSON.stringify([st.discovered,t,t.intervals.map(k => G.usedCapacity(k)),{...G.station(nan),owner:null}]);
  const old = snapshot(), cash = a.cash, mine = st.cash, price = G.takeoverPrice(nan);
  assert.ok(G.takeover(nan));
  assert.equal(a.cash,cash+price);
  assert.equal(st.cash,mine-price);
  assert.equal(snapshot(),old);
  assert.equal(G.ownerOf(nan),'player');
  G.advance();
  assert.equal(fees(st,'toll'),120);
  assert.equal(a.rentDay,120);
  assert.equal(G.cityCandidates(a.id).find(c => c.id === nan).cooldown,2);
}
{
  const st = start(), day = st.day;
  // 跨日途经对手站。过站后买断，不能抹去已经产生、尚未交付结清的过路费。
  G.buyFacility('locomotive');
  G.station(st.home).demands.push({id:'via',city:st.home,cargo:'grain',qty:1,reward:50000,due:60});
  G.acceptOrder('via');
  G.addVia(nan); G.addVia(find('北京南'));
  const e = G.estimate(), owner = G.ownerOf(nan);
  assert.deepEqual(e.stops,[xi,nan,find('北京南'),st.home]);
  assert.equal(e.toll,120);
  G.dispatch(); G.advance();
  const trip = st.trips[0];
  assert.equal(fees(st,'toll'),0);
  assert.deepEqual(trip.tollLog.map(f => [f.city,f.owner,f.amount,f.day]),[[nan,owner,120,day]]);
  const before = JSON.stringify(trip);
  assert.ok(G.takeover(nan));
  assert.equal(JSON.stringify(trip),before);
  for (let i=1; i<e.etaDays; i++) G.advance();
  assert.equal(st.trips.length,0);
  assert.equal(st.ledger.items.find(i => i.city === nan && i.type === 'toll').owner,owner);
  assert.equal(st.ledger.gross,50000);
}
{
  const st = start();
  const e = load('arrival',nan,G.station(st.home).produce);
  assert.equal(e.share,300);
  assert.ok(G.takeover(nan));
  G.advance();
  assert.equal(fees(st,'share'),0);
  assert.equal(fees(st,'toll'),e.toll-120);
}
{
  const st = start(), a = G.actor(G.ownerOf(nan)), cash = a.cash;
  const bids = st.ai.flatMap(b => [b.intent,b.second]).filter(p => p && p.owner === a.id);
  G.station(nan).demands = [];
  const plans = [1,2,3].map(i => load('repeat'+i,nan,G.station(st.home).produce));
  // 两端均为对手站，装货站 30 和卸货站 120 都要从第三次起减半。
  assert.deepEqual(plans.map(e => [e.toll,e.share,e.payees[a.id]]),[[150,300,450],[150,300,450],[75,150,225]]);
  G.advance();
  assert.equal(fees(st,'share'),750);
  assert.equal(fees(st,'toll'),375);
  assert.equal(a.rentDay,1125);
  const sales = bids.reduce((sum,p) => sum + (G.ownerOf(p.targetId) === a.id ? 0 : p.price),0);
  assert.equal(a.cash,cash+a.rentDay+a.income-a.lastSpend+sales);
  G.advance();
  assert.equal(a.rentDay,0);
}
{
  const st = start(), a = G.actor(G.ownerOf(nan)), cap = 2000+200*a.cities.length;
  const e = load('cap',nan,G.station(st.home).produce,100000);
  st.dayLimit = st.day;
  G.advance();
  assert.ok(st.finished);
  assert.equal(fees(st,'toll') + fees(st,'share'),e.toll + e.share);
  assert.equal(a.rentDay,cap);
  assert.equal(st.finished.ranking.find(r => r.id === 'player').cash,st.cash);
}
G.clear();
assert.equal(G.state,null);
G.init('west');
assert.equal(G.state.events.length,0);
assert.equal(G.state.discovered.length,4);
console.log('对手开局、扩张、预告、抢先购买、买断赎回、在途保护、分成与过路费、终局和重置通过');
