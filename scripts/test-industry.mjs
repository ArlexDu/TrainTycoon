// node scripts/test-industry.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
globalThis.window = globalThis;
for (const file of ['data/network','src/rail','src/territory','src/operations','src/industry','src/timetable','src/game']) {
  await import('../'+file+'.js');
}
const G = window.Game, N = window.NETWORK;

// 从游戏目录表逐项校验，避免增加货种、设施或车型后界面出现破图。
function checkIcon(path, width, height) {
  const png = readFileSync(new URL('../assets/art/'+path+'.png',import.meta.url));
  assert.equal(png.toString('hex',0,8),'89504e470d0a1a0a',path);
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20),png[25]],[width,height,6],path);
}
for (const k of [...Object.keys(N.cargo),...Object.keys(N.products),'coin']) checkIcon('icons/'+k,64,64);
checkIcon('icons/locomotive',128,128);
for (const k of Object.keys(N.facilities)) checkIcon('icons/'+k,96,96);
for (const t of N.trains) checkIcon('trains/'+t.id+'-engine',160,96);

const read = file => JSON.parse(readFileSync(new URL('../data/national/'+file,import.meta.url)));
N.registerNational(read('index.json'), read('network.json'));
const id = name => N.real.find(s=>s.sourceName===name).id;
const south=id('齐齐哈尔南'), ore=id('江桥'), coal=id('汤池'), home=id('齐齐哈尔');
function check(result) { assert.ok(result.ok,result.reason); }
function demo() {
  G.clear();
  const to=N.startIndustryDemo(), st=G.state, I=G.industry;
  assert.equal(to,id('榆树屯'));
  assert.equal(G.searchStations(G.station(to).name)[0].id,to);
  assert.equal(st.day,3);
  assert.equal(st.cash,4448);
  assert.equal(st.freight.length,1);
  assert.equal(I.quantity(to,'steel'),1);
  return {to,st,I,y:I.yard(to)};
}
function advance() {
  G.advance();
  const l=G.state.ledger;
  assert.equal(l.closing,l.opening+l.capital+l.total);
  assert.equal(l.total,l.gross-l.dispatch-l.rent-l.maintain);
  assert.equal(l.closing,G.state.cash);
  return l;
}
// 四个普通基地从一座站开始，按首厂指引寻找货源、逐站通车、加工并收款。
for (const [base,expected] of Object.entries({north:'mill',east:'furnace',south:'furnace',west:'loom'})) {
  G.init(base);
  const I=G.industry, st=G.state, yard=st.home;
  let plan=I.recommend(yard);
  assert.equal(plan.type,expected);
  assert.deepEqual(st.yards,{});
  for (let step=0; plan.missing.length; step++) {
    assert.ok(step<6);
    const next=plan.missing[0].path.path[1];
    assert.ok(G.cityCandidates().some(c=>c.id===next && c.type==='buy'));
    assert.ok(G.buyCity(next));
    assert.equal(st.day,1);
    assert.equal(G.ownerOf(next),'player');
    plan=I.recommend(yard);
    assert.equal(plan.type,expected);
  }
  const start=st.cash, factory=N.facilities[plan.type], product=factory.output;
  check(I.build(yard,plan.type,0,0));
  assert.equal(st.cash,start-factory.cost);
  assert.equal(I.quantity(yard,product),0);
  if (base==='west') assert.equal(plan.trip,null);
  else {
    G.buyFacility('locomotive');
    assert.ok(plan.trip.ok);
    check(I.createLine({...plan.config,trainId:'T1'}));
    const src=I.preview(yard,plan.type).inputs.find(a=>a.line);
    assert.equal(src.line.id,'F1');
    check(I.manageLine('F1','toggle'));
    assert.ok(I.preview(yard,plan.type).inputs.some(a=>a.line?.paused));
    check(I.manageLine('F1','toggle'));
  }
  assert.equal(advance().sales,0);
  assert.equal(I.quantity(yard,product),1);
  const cash=st.cash;
  check(I.sell(yard,product,1));
  assert.equal(st.cash,cash+plan.local);
  assert.equal(I.yard(yard).receipts[product].amount,plan.local);
  assert.equal(advance().sales,plan.local);
}
// 先建厂再找原料。送往本站的其它物料不能假装完成煤炭补给。
{
  G.init('north');
  const I=G.industry, yard=G.state.home;
  check(I.build(yard,'mill',0,0));
  check(I.build(yard,'assembly',4,0));
  assert.equal(I.preview(yard,'assembly').inputs.find(a=>a.cargo==='steel').make,'furnace');
  check(I.build(yard,'furnace',4,4));
  assert.equal(I.preview(yard,'assembly').inputs.find(a=>a.cargo==='steel').upstream.type,'furnace');
  assert.equal(I.preview(yard,'mill').missing[0].path.path[1],south);
  assert.ok(G.buyCity(south));
  G.buyFacility('locomotive');
  check(I.createLine({to:yard,mode:'loop',trainId:'T1',loads:[{from:south,cargo:'electronics',units:1}]}));
  const p=I.preview(yard,'mill');
  assert.equal(p.missing[0].cargo,'coal');
  assert.equal(p.missing[0].path.path[1],id('榆树屯'));
  assert.equal(I.yard(yard).output.food,undefined);
}
// 真实铁路、多站装车、返程外销、财务与订单车队互斥。
{
  const {st,I,to,y}=demo(), f=st.freight[0];
  assert.deepEqual(f.stops,[ore,coal,to,ore]);
  assert.equal(f.km,Math.round(N.rail.route(f.stops).km));
  assert.equal(G.available(st.fleet[0]),false);
  assert.equal(I.createLine(f).ok,false);
  assert.equal(I.rate(to,y.buildings[0]),2);
  assert.equal(I.capacity(to).total,16);
  assert.equal(I.capacity(to).handling,8);
  assert.equal(I.build(to,'depot',7,7).ok,false);
  assert.equal(I.build(to,'crane',2,2).ok,false);
  assert.equal(I.build(to,'platform',0,7).ok,false);
  assert.equal(I.manage(to,'B1','upgrade').ok,false);
  assert.equal(st.cash,4448);
  const ledger=advance();
  assert.deepEqual(f.stops,[ore,coal,to,south,ore]);
  assert.equal(ledger.sales,920);
  assert.deepEqual(y.receipts.steel,{day:3,to:south,units:1,amount:920,lineId:'F1'});
  assert.equal(y.sales,0);
  assert.equal(I.yard(south).sales,920);
  assert.equal(ledger.total,321);
  assert.equal(y.bins.steel,1);
  assert.equal(y.output.steel,2);
  assert.equal(I.sell(to,'ore',1).ok,false);
  check(I.manageLine('F1','outlet'));
  check(I.build(to,'assembly',4,4));
  advance();
  assert.equal(y.output.machine,2);
  assert.equal(y.bins.steel,0);
  // 日末加工消耗两件，随后为次日补足原产库存。
  assert.equal(I.quantity(to,'electronics'),G.station(to).stockCap);
  check(I.manage(to,'B1','upgrade'));
  assert.equal(I.rate(to,y.buildings[0]),3);
  check(I.manage(to,'B4','pause'));
  check(I.sell(to,'machine',1));
  assert.equal(I.sell(to,'machine',1).ok,false);
  assert.equal(advance().sales,1408);
  assert.equal(y.bins.steel,1);
  check(I.manage(to,'B4','pause'));
  advance();
  check(I.manage(to,'B4','pause'));
  check(I.sell(to,'machine',1)); advance();
  advance(); advance();
  check(I.build(to,'platform',0,7));
  assert.equal(y.bins.steel,0);
  assert.equal(I.capacity(to).handling,16);
  check(I.manage(to,'B3','move',{x:7,y:0}));
  assert.equal(I.rate(to,y.buildings[0]),2);
}
// 跨日在途预留与返站释放。只在测试内调低速度，沿用实际铁路路线。
{
  const {st,I,to,y}=demo();
  check(I.manage(to,'B1','pause'));
  check(I.manageLine('F1','outlet'));
  const tr=G.train(st.train), speed=tr.kmh;
  tr.kmh=1.25;
  try {
    advance();
    assert.equal(st.trips.length,1);
    const trip=st.trips[0];
    assert.deepEqual(trip.load.map(l=>l.pickup),[0,1]);
    assert.deepEqual(I.capacity(to).transit,{ore:2,coal:1});
    assert.equal(I.capacity(to).free,12);
    G.cancelTrip(trip.id);
    assert.equal(st.trips.length,1);
    assert.equal(I.manageLine('F1','remove').ok,false);
    check(I.manageLine('F1','toggle'));
    advance();
    assert.equal(I.capacity(to).pending,0);
    assert.equal(y.bins.ore,2);
    assert.equal(y.bins.coal,1);
    advance(); advance();
    assert.equal(st.trips.length,0);
    assert.equal(y.bins.ore,2);
    assert.equal(st.freight[0].runs,2);
    check(I.manageLine('F1','remove'));
    assert.ok(G.available(st.fleet[0]));
  } finally { tr.kmh=speed; }
}
// 单趟、库存上下限、重复多站装载、仓容、拆除和旋转。
{
  const {st,I,to,y}=demo();
  check(I.manageLine('F1','remove'));
  check(I.manage(to,'B1','pause'));
  const line={to,trainId:'T1',mode:'refill',low:2,target:5,loads:[{from:coal,cargo:'coal',units:3}]};
  assert.equal(I.validate({...line,sale:true}).ok,false);
  assert.equal(I.validate({...line,low:6}).ok,false);
  assert.equal(I.validate({...line,loads:line.loads.concat(line.loads),mode:'loop'}).ok,false);
  assert.equal(I.validate({...line,loads:[{from:coal,cargo:'constructor',units:1}]}).ok,false);
  check(I.createLine(line));
  advance(); advance(); advance();
  assert.equal(y.bins.coal,5);
  assert.equal(st.freight[0].runs,2);
  check(I.manageLine('F2','remove'));
  check(I.createLine({...line,mode:'once'}));
  advance(); advance();
  assert.ok(st.freight[0].paused);
  assert.equal(y.bins.coal,8);
  assert.equal(I.manage(to,'B2','remove').ok,false);
  check(I.sell(to,'steel',1));
  check(I.manage(to,'B2','remove'));
  assert.equal(I.capacity(to).free,0);
  check(I.manageLine('F3','toggle'));
  advance();
  assert.match(st.freight[0].status,/仓容/);
  assert.equal(y.bins.coal,8);
  check(I.build(to,'mill',5,0,true));
  assert.equal(y.buildings.at(-1).w,3);
  assert.equal(y.buildings.at(-1).h,2);
}
// 产地直供、成品跨站入库、自动加工、仓库升级。
{
  const {I,st,to}=demo();
  check(I.manageLine('F1','remove'));
  check(I.build(home,'mill',0,0));
  check(I.createLine({to:home,trainId:'T1',mode:'once',loads:[{from:coal,cargo:'coal',units:1}]}));
  advance();
  assert.equal(I.quantity(home,'food'),1);
  check(I.manageLine('F2','remove'));
  check(I.createLine({to,trainId:'T1',mode:'once',loads:[{from:home,cargo:'food',units:1}]}));
  assert.equal(advance().sales,0);
  assert.equal(I.quantity(home,'food'),0);
  assert.equal(I.quantity(to,'food'),1);
  check(I.sell(to,'food',1));
  check(I.manageLine('F3','remove'));
  check(I.build(to,'railworks',5,4));
  check(I.createLine({to,trainId:'T1',mode:'once',loads:[{from:ore,cargo:'ore',units:2},{from:coal,cargo:'coal',units:1}]}));
  advance();
  assert.equal(I.quantity(to,'parts'),1);
  check(I.manage(to,'B2','upgrade'));
  assert.equal(I.capacity(to).total,24);
  assert.equal(I.quantity(to,'parts'),0);
  G.reset('north');
  assert.notEqual(st,G.state);
  assert.equal(I.build(to,'store',0,0).ok,false);
  assert.deepEqual(G.state.freight,[]);
  assert.deepEqual(G.state.yards,{});
}
// 试玩局全赛季不重复扣费，结束后禁止修改。
{
  const {st,I,to}=demo();
  while (!st.finished) advance();
  assert.equal(st.ledgers.length,60);
  assert.equal(I.sell(to,'steel',1).ok,false);
  assert.equal(I.manageLine('F1','remove').ok,false);
  assert.equal(st.freight[0].runs,59);
}
console.log('体素货场、工业班列、成品加工与整局账本测试通过。');
