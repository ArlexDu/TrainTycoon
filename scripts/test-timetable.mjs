// node scripts/test-timetable.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
globalThis.window = globalThis;
for (const file of ['data/network','src/rail','src/territory','src/operations','src/industry','src/timetable','src/game']) {
  await import('../'+file+'.js');
}
const G = Game, N = NETWORK, T = N.timetable;
const read = name => JSON.parse(readFileSync(new URL('../data/national/'+name,import.meta.url)));
N.registerNational(read('index.json'),read('network.json'));
const id = name => N.real.find(s => s.sourceName === name).id;
const from = id('齐齐哈尔南'), to = id('齐齐哈尔');
function start(qty=5, count=1) {
  G.init('north');
  assert.ok(G.buyCity(from));
  for (let i=0;i<count;i++) G.buyFacility('locomotive');
  const d=G.demandById('D1');
  d.qty=qty; d.reward=qty*400;
  return G.state;
}
function line(st) {
  return G.saveLine({from,to,trainIds:st.fleet.map(x=>x.id),orderId:'D1'});
}
const near = (x,y) => assert.ok(Math.abs(x-y)<1e-6,x+' ≠ '+y);
const until = time => G.advanceMinutes(time-T.now(G.state));

// 三种车型行驶时速、停站时间与经过站无作业时不停靠。
{
  const st=start(), stops=[from,id('长春'),to], route=N.rail.route(stops);
  const loads=[{pickup:0,dropIndex:2,cargo:'coal',units:3}];
  for (const [model,kmh] of [['diesel',80],['electric',108],['emu',148]]) {
    const schedule=T.schedule(st,G.train(model),stops,route,loads);
    const trip={schedule,route};
    assert.deepEqual(schedule.phases.map(p=>p.phase),['loading','moving','moving','unloading']);
    near(schedule.travel,route.km/kmh*60);
    near(schedule.end,schedule.travel+42);
    near(T.progress(trip,20),0);
    near(T.progress(trip,51)*route.km,kmh/2);
    near(T.progress(trip,schedule.end-10),1);
  }
}
// 关掉时间时装货和行驶都冻结。换代不改变在途车次，货在目的站卸完才收款。
{
  const st=start(2);
  G.acceptOrder('D1');
  const e=G.estimate();
  G.dispatch();
  assert.equal(st.running,true);
  const t=st.trips[0], p=t.schedule;
  assert.deepEqual(p,e.schedule);
  G.setRunning(false);
  G.tick(10);
  near(st.minute,0);
  G.changeSpeed(); G.setRunning(true); G.tick(1.5);
  near(st.minute,6);
  assert.equal(G.tripTimeline(t).cars.length,1);
  G.buyTrain('electric');
  assert.equal(t.schedule.kmh,80);
  const cash=st.cash;
  const move=p.phases[1];
  until((move.start+move.end)/2);
  near(t.progress,0.5);
  G.setRunning(false); G.tick(100);
  near(t.progress,0.5);
  G.setRunning(true);
  until(p.end-1);
  assert.equal(G.tripTimeline(t).phase,'unloading');
  assert.equal(G.tripTimeline(t).cars.length,1);
  near(t.progress,1);
  assert.equal(st.cash,cash);
  assert.equal(G.demandById('D1').qty,2);
  G.tick(100);
  assert.equal(st.cash,cash+800);
  assert.equal(st.running,false);
  near(st.minute,p.end);
  assert.equal(st.trips.length,0);
  assert.match(st.fleet[0].name,/电力/);
  G.advance();
  assert.equal(st.ledger.gross,800);
  assert.equal(st.ledger.closing,st.cash);
}
// 同站两列车共享预约。相同预览不影响排队，起重机加速，新增站台支持并行。
{
  const st=start(5,2);
  const config={from,to,via:[]};
  const a=G.linePlan(config,'D1'), b=G.linePlan(config,'D1');
  assert.deepEqual(a.schedule,b.schedule);
  assert.ok(G.industry.build(from,'crane',0,0).ok);
  const c=G.linePlan(config,'D1');
  assert.ok(c.schedule.dwell<a.schedule.dwell);
  line(st);
  const [first,second]=st.trips;
  assert.deepEqual([first.load[0].units,second.load[0].units],[4,1]);
  assert.equal(G.tripTimeline(second).phase,'waiting');
  near(second.schedule.bookings[0].start,first.schedule.bookings[0].end);
  assert.equal(second.schedule.visits[0],0);
  assert.equal(G.outstanding(G.demandById('D1')),0);
  G.advance();
  assert.equal(st.ledger.gross,2000);
  const fresh=start(5,2);
  assert.ok(G.industry.build(from,'crane',0,0).ok);
  Object.assign(G.industry.yard(from).bins,{machine:1,steel:3});
  assert.ok(G.industry.build(from,'platform',0,1).ok);
  line(fresh);
  assert.deepEqual(fresh.trips.map(t=>t.schedule.bookings[0].platform),[0,1]);
  assert.ok(fresh.trips.every(t=>G.tripTimeline(t).phase==='loading'));
}
// 同日连续两趟，卸完后空车按原路折返。后续需求必须显式续接。
{
  const st=start(), key=line(st), l=st.lines[0], a=st.trips[0];
  until(a.schedule.drops[0]);
  assert.equal(G.demandById('D1').qty,1);
  assert.equal(st.todayGross,1600);
  assert.equal(G.tripTimeline(a).returning,true);
  assert.deepEqual(G.tripTimeline(a).cars,[]);
  near(a.progress,0.5);
  until(a.schedule.end);
  assert.equal(l.departures,2);
  assert.equal(st.trips[0].load[0].units,1);
  G.tick(500);
  assert.equal(st.todayGross,2000);
  assert.equal(st.completed.length,2);
  assert.ok(l.waiting && l.paused && !st.running);
  assert.ok(!G.available(st.fleet[0]));
  G.station(to).demands.push({id:'next',city:to,cargo:l.cargo,qty:1,reward:500,due:6});
  G.advance();
  assert.equal(l.departures,2);
  assert.equal(st.ledger.gross,2000);
  G.acceptOrder('next');
  assert.equal(st.orderHints.next.resume.lineId,key);
  assert.equal(st.draft.trainId,null);
  assert.ok(G.manageLine(key,'assign','next'));
  assert.deepEqual(st.draft.orderIds,[]);
  assert.ok(st.running);
  assert.equal(l.departures,3);
  G.tick(500);
  assert.equal(st.todayGross,500);
  assert.ok(l.waiting);
}
// 午夜前卸完、跨日返程仍合约。恰好午夜交付计入当天，晚一分钟不能接。
for (const offset of [-1,0,1]) {
  const st=start(2), d=G.demandById('D1');
  d.due=1;
  const config={from,to,via:[]};
  const drop=G.linePlan(config,d.id).schedule.drops[0];
  G.advanceMinutes(T.DAY-drop+offset);
  const p=G.linePlan(config,d.id);
  assert.equal(p.valid,offset<=0);
  line(st);
  G.advance();
  assert.equal(st.day,2);
  assert.equal(st.minute,0);
  assert.equal(st.ledger.gross,offset>0 ? 0 : 800);
  assert.equal(st.trips.length,offset>0 ? 0 : 1);
  assert.ok(st.lines[0].waiting);
  G.advance();
  assert.equal(st.ledger.gross,0);
  assert.equal(st.trips.length,0);
}
// 暂停线路允许当前车次返站。缺货等到次日补给，保留原单继续。
{
  const st=start(8);
  G.station(from).stock=2;
  const key=line(st);
  G.tick(120);
  assert.ok(st.lines[0].waitStock && st.running);
  G.advance();
  assert.equal(st.ledger.gross,800);
  G.tick(1);
  assert.equal(st.lines[0].departures,2);
  assert.ok(G.manageLine(key,'toggle'));
  G.tick(150);
  assert.equal(st.trips.length,0);
  assert.equal(st.lines[0].departures,2);
  assert.equal(G.demandById('D1').qty,2);
  assert.ok(G.manageLine(key,'toggle'));
  G.advance(); G.advance();
  assert.equal(G.demandById('D1'),null);
}
// 不同分段方式的日结结果相同，连续工业班列用同一套装卸和容量规则。
function result(split) {
  const st=start(5);
  line(st);
  if (split) for (let i=0;i<4*1440;i++) G.advanceMinutes(0.25);
  else G.advance();
  return JSON.stringify([st.lines,st.ledgers,st.cash,st.ai,st.trips]);
}
assert.equal(result(true),result(false));
{
  const st=start();
  const cfg={from,cargo:G.station(from).produce,units:2};
  assert.ok(G.industry.createLine({trainId:'T1',to,loads:[cfg],mode:'continuous'}).ok);
  const t=st.trips[0];
  until(t.schedule.drops[0]-0.1);
  assert.equal(G.industry.quantity(to,cfg.cargo),0);
  assert.equal(G.industry.capacity(to).pending,2);
  until(t.schedule.drops[0]);
  assert.equal(G.industry.quantity(to,cfg.cargo),2);
  assert.equal(G.industry.capacity(to).pending,0);
  until(t.schedule.end);
  assert.equal(st.freight[0].runs,2);
  G.advance();
  assert.equal(st.freight[0].runs,2);
  assert.equal(G.industry.quantity(to,cfg.cargo),4);
}
G.reset();
assert.equal(G.state.running,false);
assert.equal(G.state.day,1);
assert.equal(G.state.minute,0);
console.log('日内运行、时速、装卸排队、自动返程、待接单、跨日、工业连续发车及快进一致性通过');
