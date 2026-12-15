// node scripts/test-rail.mjs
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
const read = file => JSON.parse(readFileSync(new URL('../data/national/' + file, import.meta.url)));
const feed = read('index.json'), geo = read('network.json');

// 直接连通的边绕远，短路径经过两个道岔。另一条线在图面交叉但没有共用节点。
const a = [110,30], b = [111,30], p = [110.3,30.1], q = [110.6,30.1];
const c = [110.5,29], d = [110.5,31];
const toy = N.createRailGraph({
  stations:{ A:a, B:b, C:c, D:d },
  features:[[a,[110,31],b], [p,a], [p,q], [b,q], [c,d]].map(coordinates => ({geometry:{coordinates}}))
}, ['A','B','C','D'].map(code => [code,0,0,code]));
assert.deepEqual(toy.route(['g0','g1']).points, [a,p,q,b]);
assert.deepEqual(toy.route(['g1','g0','g1']).points, [b,q,p,a,p,q,b]);
assert.ok(N.railPosition(toy.route(['g0','g1']), 0.5)[1] > 30.09);
assert.equal(toy.route(['g0','g1','g2']), null);
assert.equal(toy.route(['g0','unknown']), null);
assert.deepEqual(Object.keys(toy.nextStations('g0')),['g1']);
// 道岔的两条支线均应开放。A 到 C 存在长绕线，实际最短路经 B，不得直接买 C。
const fork = N.createRailGraph({
  stations:{ A:a, B:b, C:[111.3,30], D:[110.3,30.3] },
  features:[[a,p],[p,b],[p,[110.3,30.3]],[b,[111.3,30]],[a,[110,31],[111.3,30]]]
    .map(coordinates => ({geometry:{coordinates}}))
}, ['A','B','C','D'].map(code => [code,0,0,code]));
assert.deepEqual(Object.keys(fork.nextStations('g0')).sort(),['g1','g3']);
assert.deepEqual(fork.route(['g0','g2']).passed,['g0','g1','g2']);

G.init('east');
assert.equal(G.pathBetween('g0','g1'), null);
assert.deepEqual(G.startingBases(42),[]);
N.registerNational(feed, geo);
G.ensureNational();
const rail = N.rail;
const id = name => N.real.find(s => s.sourceName === name).id;
const display = name => G.station(id(name)).name;
// 检查整张路网，包括同名记录和没有匹配到轨道的站点。
const originalNames = new Set(feed.stations.map(row => row[0]));
const names = N.real.map(s => s.name);
assert.equal(new Set(names).size,feed.stations.length);
for (const s of N.real) {
  const prefix = s.name.slice(0,2);
  assert.equal(s.name.length,3);
  assert.ok(!originalNames.has(s.name) && !originalNames.has(prefix) && !originalNames.has(s.name.slice(1)),s.name);
  assert.ok(G.searchStations(prefix).some(hit => hit.id === s.id && hit.name === s.name),s.name);
}
assert.deepEqual(N.real.map(s => s.sourceName),feed.stations.map(row => row[0]));
assert.equal(G.state.base.name,G.station(G.state.home).name);
assert.ok(G.state.ai.every(a => a.name === G.station(a.home).name + '铁路'));
assert.deepEqual(G.searchStations('镇江'),[]);
assert.equal(G.searchStations(display('镇江'))[0].id,G.state.home);
assert.equal(G.state.home, id('镇江'));
assert.equal(N.real.filter(s => rail.point(s.id)).length, Object.keys(geo.stations).length);
assert.equal(G.searchStations(display('衡水南'))[0].onRail, false);

// 抽站只依赖种子和上局候选。重新开局不改动区域模板或已选中的实际站点。
const first = G.startingBases(42);
assert.deepEqual(first.map(b => b.id),['east','south','west','north']);
assert.deepEqual(G.startingBases(42),first);
assert.equal(new Set(first.map(b => b.stationId)).size,4);
const second = G.startingBases(42,first);
assert.equal(second.length,4);
assert.ok(second.every((b,i) => b.stationId !== first[i].stationId));
assert.notDeepEqual(G.startingBases(43),first);
for (const b of first.concat(second)) {
  const s = G.station(b.stationId);
  assert.equal(s.name,b.name);
  assert.equal(s.tier,3);
  assert.ok(s.singleLine && rail.point(s.id));
  assert.equal(b.id, s.lon < 105 ? 'west' : s.lat >= 39 ? 'north' : s.lat <= 28 ? 'south' : 'east');
  if (b.id === 'east') assert.ok(s.lon >= 115);
  assert.deepEqual(b.buff,G.base(b.id).buff);
  G.init(b,'intense');
  assert.deepEqual(G.state.cities,[s.id]);
  assert.equal(G.state.ai.length,3);
  const starter = s.demands[0];
  const source = G.cityCandidates().find(c => c.type === 'buy' && c.produce === starter.cargo);
  assert.ok(source && s.neighborKm[source.id] <= 60, b.name);
  assert.ok(G.buyCity(source.id));
  G.buyFacility('locomotive');
  G.acceptOrder(starter.id);
  assert.ok(G.estimate().valid);
  G.reset();
  assert.equal(G.state.home,s.id);
  assert.equal(G.state.difficulty,'intense');
  assert.deepEqual(G.state.base.buff,b.buff);
  G.init(s.id);
  assert.deepEqual(G.state.base.buff,{});
}
assert.deepEqual(G.startingBases(42),first);

// 快车能直达扎兰屯，经营仍须逐站买入。齐齐哈尔南与榆树屯之间没有连续停靠的车次。
G.init('north');
const chain = '齐齐哈尔 齐齐哈尔南 榆树屯 昂昂溪 富拉尔基 虎尔虎拉 龙江 碾子山 成吉思汗 扎兰屯'.split(' ').map(id);
assert.deepEqual(G.pathBetween(chain[0],chain.at(-1)),chain);
assert.deepEqual(G.cityCandidates().map(c => c.name).sort(),['高头','齐齐哈尔南'].map(display).sort());
for (let i=1; i<chain.length; i++) {
  const opts = G.cityCandidates(), next = opts.find(c => c.id === chain[i]);
  assert.equal(next?.fromId,chain[i-1]);
  assert.equal(next.km,Math.round(rail.distance(next.fromId,next.id)));
  const cash = G.state.cash;
  for (const later of chain.slice(i+1)) {
    assert.ok(!opts.some(c => c.id === later));
    assert.equal(G.buyCity(later),false);
    assert.equal(G.state.cash,cash);
  }
  assert.ok(G.buyCity(next.id));
  assert.equal(G.state.cash,cash-next.price);
  assert.equal(G.state.day,1);
  assert.equal(G.state.ledgers.length,0);
  assert.ok(G.stationAvailable(next.id));
  assert.equal(G.state.links[next.id],next.fromId);
  assert.equal(G.ownerOf(next.id),'player');
}
G.init('north');
assert.equal(G.buyCity(id('富裕')),false);
assert.ok(G.buyCity(id('高头')));
assert.ok(G.cityCandidates().some(c => c.id === id('冯屯')));

// 大连与唯一邻站大连北的默认产出相同，首单仍应能由一次买站完成。
const dalian = G.station(id('大连')), original = dalian.produce;
G.init(dalian.id);
assert.deepEqual(G.cityCandidates().map(c => c.name),[display('大连北')]);
assert.notEqual(dalian.demands[0].cargo,dalian.produce);
assert.ok(G.buyCity(id('大连北')));
G.buyFacility('locomotive');
G.acceptOrder(dalian.demands[0].id);
assert.ok(G.estimate().valid);
G.reset('north');
assert.equal(dalian.produce,original);

function checkRoute(stops, route) {
  const { points, cumulative, km, stopKm, intervals } = route;
  assert.ok(km > 0);
  assert.equal(points.length, cumulative.length);
  assert.equal(stopKm.length, stops.length);
  assert.equal(km, cumulative.at(-1));
  // 任意两点之间必须存在原始线段，不能抄近路、切弯或跨站补直线。
  const segments = new Set();
  for (const i of intervals) {
    const line = geo.features[i].geometry.coordinates;
    for (let j = 1; j < line.length; j++) {
      segments.add(line[j-1] + '>' + line[j]);
      segments.add(line[j] + '>' + line[j-1]);
    }
  }
  for (let i = 1; i < points.length; i++) {
    assert.ok(cumulative[i] > cumulative[i-1]);
    assert.ok(segments.has(points[i-1] + '>' + points[i]));
    const mid = N.railPosition(route, (cumulative[i-1] + cumulative[i]) / (2 * km));
    const y = lat => Math.asinh(Math.tan(lat * Math.PI / 180));
    assert.ok(Math.abs(mid[0] - (points[i-1][0] + points[i][0]) / 2) < 1e-8);
    assert.ok(Math.abs(y(mid[1]) - (y(points[i-1][1]) + y(points[i][1])) / 2) < 1e-8);
  }
  stops.forEach((s, i) => {
    const pos = N.railPosition(route, stopKm[i] / km);
    assert.ok(pos.every((x,j) => Math.abs(x - rail.point(s)[j]) < 1e-8));
  });
}

for (const base of N.bases) {
  G.init(base.id);
  assert.equal(G.state.home,id(base.sourceName));
  assert.equal(base.name,G.station(G.state.home).name);
  const starter = G.station(G.state.home).demands[0];
  G.buyCity(G.cityCandidates().find(c => c.produce === starter.cargo).id);
  assert.equal(G.state.day,1);
  assert.equal(G.state.orderHints[starter.id].kind,'train');
  G.buyFacility('locomotive');
  G.acceptOrder(starter.id);
  const e = G.estimate();
  assert.ok(e.valid, base.name + e.reason);
  checkRoute(e.stops, e.route);
  G.dispatch();
  G.advance();
  assert.equal(G.state.ledger.gross, e.revenue);
  assert.equal(G.state.trips.length, 0);
}

G.reset('east');
G.buyCity(id('仙林'));
G.advance();
G.buyFacility('locomotive');
const fromXianlin = () => G.station(G.state.home).demands.find(d => d.cargo === G.station(id('仙林')).produce);
const order = fromXianlin();
G.acceptOrder(order.id);
const direct = G.estimate();
G.addVia(id('大港南'));
G.addVia(id('丹徒'));
const plan = G.estimate();
assert.ok(plan.valid && plan.km > direct.km);
assert.deepEqual(plan.stops, ['仙林','大港南','丹徒','镇江'].map(id));
checkRoute(plan.stops, plan.route);
const reverse = plan.stops.slice().reverse();
const backward = rail.route(reverse);
checkRoute(reverse, backward);
assert.deepEqual(backward.points, plan.route.points.slice().reverse());
assert.deepEqual(backward.intervals, plan.intervals);
assert.deepEqual(G.pathBetween(id('大港南'), id('镇江')), ['大港南','丹徒','镇江'].map(id));
assert.ok(rail.distance(id('丹徒'), id('镇江')) < 20);

// 跨海断路时，预估失败，发车不能扣款、扣库存或占车。
const cash = G.state.cash, stock = G.station(id('仙林')).stock;
G.addVia(id('海口'));
assert.match(G.estimate().reason, /无可用铁路路径/);
G.dispatch();
assert.equal(G.state.cash, cash);
assert.equal(G.station(id('仙林')).stock, stock);
assert.equal(G.state.fleet[0].status, 'idle');
G.removeVia(2);
G.dispatch();
assert.deepEqual(G.state.trips[0].route.points, plan.route.points);
assert.deepEqual(G.state.draft.stops, []);
G.advance();
assert.equal(G.state.ledger.gross, plan.revenue);

// 长途绕行时进入最后一段仍不能提前交付。
G.reset('east');
G.buyCity(id('仙林'));
G.advance();
G.buyFacility('locomotive');
const longOrder = fromXianlin();
longOrder.qty = 2;
longOrder.reward = 5000;
G.acceptOrder(longOrder.id);
G.addVia(id('北京南'));
assert.equal(G.estimate().etaDays, 2);
G.dispatch();
G.advance();
assert.equal(G.state.ledger.gross, 0);
G.advance();
assert.equal(G.state.ledger.gross, 5000);

// 重新加载同一快照时，站名与是否加载了轨道几何无关。
N.registerNational(feed);
assert.deepEqual(N.real.map(s => s.name),names);
console.log('虚构站名与搜索、铁路寻路、逐站扩张、四方随机小站、预设基地及尽头站首单、多站派车、断路与分日交付通过');
