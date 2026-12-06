/* 经营核心：确定性规划 + 门槛式成长，无骰子、无随机否决 */
(function (global) {
  'use strict';

  var N = global.NETWORK;
  var listeners = [];
  var state = null;
  var uid = 0;
  // 站点解锁：以「距已解锁站点的距离」为唯一成长门槛，实体是全国 GTFS 真实小站点
  var RING_PER_DIR = 3;        // 东/南/西/北 每方向挑 3 个小站点
  var RING_MIN_KM = 1;         // 只跳过与基地几乎重合的站点
  var START_RADIUS_KM = 120;   // 开局一圈的最远半径
  var UNLOCK_RANGE_KM = 150;   // 一次可解锁的最远距离（从任意已解锁站点算起）
  var LINK_RADIUS_KM = 180;    // 已解锁站点之间可编排行程的连边半径
  var DIRS = ['东', '南', '西', '北'];
  function geoKm(a, b) {
    var dx = (a.lon - b.lon) * Math.cos((a.lat + b.lat) * Math.PI / 360) * 111;
    var dy = (a.lat - b.lat) * 111;
    return Math.sqrt(dx * dx + dy * dy) * 1.15;
  }
  function direction(a, s) {
    var dx = (s.lon - a.lon) * Math.cos((a.lat + s.lat) * Math.PI / 360) * 111;
    var dy = (s.lat - a.lat) * 111;
    if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? '东' : '西';
    return dy > 0 ? '北' : '南';
  }

  function station(id) {
    if (N.realById[id]) return N.realById[id];
    for (var i = 0; i < N.stations.length; i++) if (N.stations[i].id === id) return N.stations[i];
    return null;
  }
  function corridor(id) {
    for (var i = 0; i < N.corridors.length; i++) if (N.corridors[i].id === id) return N.corridors[i];
    return null;
  }
  function train(id) {
    for (var i = 0; i < N.trains.length; i++) if (N.trains[i].id === id) return N.trains[i];
    return null;
  }
  function trainIndex(id) {
    for (var i = 0; i < N.trains.length; i++) if (N.trains[i].id === id) return i;
    return 0;
  }

  // 近似大圆距离，乘系数模拟铁路绕行；正式版可换成 stop_times / 累计距离
  function kmBetween(a, b) {
    var dx = (a.lon - b.lon) * Math.cos((a.lat + b.lat) * Math.PI / 360) * 111;
    var dy = (a.lat - b.lat) * 111;
    return Math.max(24, Math.sqrt(dx * dx + dy * dy) * 1.15);
  }

  function distanceToUnlocked(id, cities) {
    var a = station(id), best = Infinity, from = null;
    cities.forEach(function (cid) {
      var s = station(cid); if (!s) return;
      var d = geoKm(a, s);
      if (d < best) { best = d; from = cid; }
    });
    return { km:best, from:from };
  }
  // 基地对应的真实站点：同名优先，否则取最近
  function homeStation(b) {
    if (!N.real.length) return null;
    var exact = N.real.filter(function (s) { return s.name === b.name; })[0];
    if (exact) return exact;
    var hub = station(b.id), best = null, bd = Infinity;
    N.real.forEach(function (s) { var d = geoKm(hub, s); if (d < bd) { bd = d; best = s; } });
    return best;
  }
  function isHubStation(s) {
    return N.stations.some(function (h) { return h.name === s.name; });
  }
  // 开局免费开放基地 + 东/南/西/北 四个方向各若干真实站点
  // 只排除其它大城市本身（天津、石家庄…），紧邻基地的车站照常进入第一批
  function initialCities(b) {
    var home = homeStation(b);
    if (!home) return [b.id];
    var bucket = { '东':[], '南':[], '西':[], '北':[] };
    N.real.forEach(function (s) {
      if (s.id === home.id || isHubStation(s)) return;
      var km = geoKm(home, s);
      if (km < RING_MIN_KM || km > START_RADIUS_KM) return;
      bucket[direction(home, s)].push({ id:s.id, km:km });
    });
    var ring = [];
    DIRS.forEach(function (d) {
      bucket[d].sort(function (x, y) { return x.km - y.km; });
      bucket[d].slice(0, RING_PER_DIR).forEach(function (x) { ring.push(x); });
    });
    ring.sort(function (x, y) { return x.km - y.km; });
    return [home.id].concat(ring.map(function (x) { return x.id; }));
  }
  function cityPrice(km) {
    var buff = state && state.base.buff || {};
    var disc = buff.cityDiscount || buff.corridorDiscount || 1;
    return Math.max(100, Math.round((120 + km * 3) * disc / 50) * 50);
  }
  // 可解锁站点 = 距任意已解锁站点不超过 UNLOCK_RANGE_KM 的真实小站点
  function cityCandidates() {
    var out = [], unlocked = {};
    state.cities.forEach(function (id) { unlocked[id] = 1; });
    N.real.forEach(function (s) {
      if (unlocked[s.id]) return;
      if (isHubStation(s) && state.cities.length < 40) return; // 首选小站点，扩张到一定规模后才出现大城市
      var n = distanceToUnlocked(s.id, state.cities);
      if (n.km > UNLOCK_RANGE_KM) return;
      var from = station(n.from);
      out.push({ id:s.id, name:s.name, km:Math.round(n.km), from:from.name,
        dir:direction(from, s), price:cityPrice(n.km), tier:s.tier, produce:s.produce, demand:s.demand });
    });
    return out.sort(function (a, b) { return a.km - b.km; });
  }
  // 按东南西北轮转挑选，避免首选候选全挤在最近的一个方向
  function byDirection(list, perDir) {
    var bucket = { '东':[], '南':[], '西':[], '北':[] }, out = [];
    list.forEach(function (c) { (bucket[c.dir] || bucket['东']).push(c); });
    for (var i = 0; i < (perDir || 2); i++) {
      DIRS.forEach(function (d) { if (bucket[d][i]) out.push(bucket[d][i]); });
    }
    return out;
  }

  function base(id) {
    for (var i = 0; i < N.bases.length; i++) if (N.bases[i].id === id) return N.bases[i];
    return N.bases[0];
  }
  function init(baseId) {
    var b = base(baseId || (state && state.base ? state.base.id : N.bases[0].id));
    var buff = b.buff || {};
    state = {
      base: b,
      cash: 6000 + (buff.cash || 0),
      month: 1,
      cities: initialCities(b),
      home: null,
      citySpent: 0,
      train: 'diesel',
      cars: 3 + (buff.cars || 0),   // 已购车厢总数（全局资产）
      platform: 1,
      capacity: 4 + (buff.capacity || 0), // 每个站点区间每月可容纳的班次
      capacityUp: 0,
      fleet: [],
      draft: { stops: [], cargo: 'coal', cars: 2, freq: 3 },
      ledger: null,
      selectedRoute: null
    };
    uid = 0;
    state.home = state.cities[0];
    emit();
  }
  // GTFS 站点异步加载完成后，若仍处于开局兜底状态则换成一圈真实小站点
  function ensureNational() {
    if (!state || !N.real.length) return;
    if (state.cities.length > 1 || state.citySpent || state.fleet.length || state.month > 1) return;
    state.cities = initialCities(state.base);
    state.home = state.cities[0];
    emit();
  }
  function onChange(fn) { listeners.push(fn); }
  function emit() { listeners.forEach(function (f) { f(state); }); }
  function notify(msg, isErr) {
    listeners.forEach(function (f) { if (f.onNotify) f.onNotify(msg, isErr); });
    if (global.UI && global.UI.toast) global.UI.toast(msg, isErr);
  }

  function stationAvailable(id) { return state.cities.indexOf(id) >= 0; }

  // 已解锁站点构成的无向图：半径内互连，孤立站点兜底连最近的一个
  function graph() {
    var adj = {};
    state.cities.forEach(function (id) { adj[id] = []; });
    function link(a, b) {
      if (adj[a].indexOf(b) >= 0) return;
      adj[a].push(b); adj[b].push(a);
    }
    for (var i = 0; i < state.cities.length; i++) {
      for (var j = i + 1; j < state.cities.length; j++) {
        if (geoKm(station(state.cities[i]), station(state.cities[j])) <= LINK_RADIUS_KM) {
          link(state.cities[i], state.cities[j]);
        }
      }
    }
    state.cities.forEach(function (id) {
      if (adj[id].length) return;
      var best = null, bd = Infinity;
      state.cities.forEach(function (o) {
        if (o === id) return;
        var d = geoKm(station(id), station(o));
        if (d < bd) { bd = d; best = o; }
      });
      if (best) link(id, best);
    });
    return { adj: adj };
  }

  // Dijkstra：按里程找最短可达路径，自动补全中间站
  function pathBetween(from, to) {
    if (from === to) return [from];
    var g = graph(), dist = {}, prev = {}, open = [from];
    dist[from] = 0;
    while (open.length) {
      open.sort(function (a, b) { return (dist[a] || Infinity) - (dist[b] || Infinity); });
      var cur = open.shift();
      if (cur === to) break;
      (g.adj[cur] || []).forEach(function (nx) {
        var d = dist[cur] + kmBetween(station(cur), station(nx));
        if (dist[nx] === undefined || d < dist[nx]) {
          dist[nx] = d; prev[nx] = cur;
          if (open.indexOf(nx) < 0) open.push(nx);
        }
      });
    }
    if (dist[to] === undefined) return null;
    var path = [to];
    while (path[0] !== from) path.unshift(prev[path[0]]);
    return path;
  }

  // 容量按「站点区间」计算，取代原来的通道区间
  function intervalKey(a, b) { return a < b ? a + '|' + b : b + '|' + a; }
  function intervalsOf(stops) {
    var out = [];
    for (var i = 0; i < stops.length - 1; i++) {
      var k = intervalKey(stops[i], stops[i + 1]);
      if (out.indexOf(k) < 0) out.push(k);
    }
    return out;
  }
  function usedCapacity(key, excludeId) {
    return state.fleet.reduce(function (sum, r) {
      return r.id === excludeId || r.intervals.indexOf(key) < 0 ? sum : sum + r.freq;
    }, 0);
  }

  function allocatedCars() {
    return state.fleet.reduce(function (s, r) { return s + r.cars; }, 0);
  }
  function platformMaxCars() { return 4 + (state.platform - 1) * 2; }
  function maxCars() {
    return Math.max(0, Math.min(platformMaxCars(), train(state.train).haul, state.cars - allocatedCars()));
  }
  // 长编组跑不快：车厢数越多，可排班次越少；提速车辆则解锁高频
  function maxFreq(cars) {
    return Math.max(1, Math.min(8, Math.floor(train(state.train).speed * 5 - cars * 0.8 + 1)));
  }

  function addStop(id) {
    if (!stationAvailable(id)) { notify('「' + station(id).name + '」尚未解锁，先在右侧解锁周边站点', true); return; }
    var d = state.draft;
    if (!d.stops.length) { d.stops = [id]; emit(); return; }
    if (d.stops[d.stops.length - 1] === id) return;
    var path = pathBetween(d.stops[d.stops.length - 1], id);
    if (!path) { notify('两个站点尚未连通，先解锁沿线的中间站点', true); return; }
    d.stops = d.stops.concat(path.slice(1));
    emit();
  }
  function undoStop() { if (state.draft.stops.length) { state.draft.stops.pop(); emit(); } }
  function clearDraft() { state.draft.stops = []; emit(); }
  function setCargo(id) { state.draft.cargo = id; emit(); }
  function setCars(n) { state.draft.cars = n; clampDraft(); emit(); }
  function setFreq(n) { state.draft.freq = n; clampDraft(); emit(); }
  function clampDraft() {
    var d = state.draft;
    d.cars = Math.max(1, Math.min(d.cars, Math.max(1, maxCars())));
    d.freq = Math.max(1, Math.min(d.freq, maxFreq(d.cars)));
  }

  // 单趟经济模型（可解释：运力 × 单价 × 距离/供需系数 − 里程牵引成本）
  function economics(stops, cargoId, cars, freq) {
    var cargo = N.cargo[cargoId], tr = train(state.train);
    var out = { valid: false, reason: '', km: 0, supply: 0, demand: 0 };
    if (stops.length < 2) { out.reason = '至少选择 2 个站点'; return out; }
    var km = 0;
    for (var i = 0; i < stops.length - 1; i++) km += kmBetween(station(stops[i]), station(stops[i + 1]));
    var supply = 0, demand = 0, supplyFirst = Infinity, demandLast = -1;
    stops.forEach(function (id, idx) {
      var st = station(id);
      if (st.produce === cargoId) { supply++; supplyFirst = Math.min(supplyFirst, idx); }
      if (st.demand === cargoId) { demand++; demandLast = Math.max(demandLast, idx); }
    });
    var forward = supply > 0 && demand > 0 && supplyFirst < demandLast;
    var fit = supply > 0 && demand > 0 ? (forward ? 1.0 : 0.60)
      : ((supply > 0 || demand > 0) ? 0.65 : 0.35);
    var decay = 1 - Math.min(0.25, km / 8000); // 超长线的收益衰减
    var capacity = cars * cargo.cap;
    // 吨公里运价：收入 = 运力 × 里程 × 单价 × 供需/方向系数
    var buff = state.base.buff || {};
    var bonus = buff.cargo && buff.cargo[cargoId] ? buff.cargo[cargoId] : 1;
    var revenue = capacity * km * cargo.price * 0.006 * fit * decay * bonus;
    // 里程牵引成本：每趟固定基础 + 每节车厢重量成本，长编组可摊薄基础成本
    var cost = km * (tr.costKm * 0.9 + cars * cargo.load * 0.5) * (1 + 0.10 * (cars - 2)) * (buff.cost || 1);
    var keys = intervalsOf(stops);
    var electricOk = !tr.electricOnly || state.cities.length >= 12;
    var capOk = keys.every(function (k) { return usedCapacity(k) + freq <= state.capacity; });

    out.km = Math.round(km);
    out.supply = supply; out.demand = demand; out.fit = fit; out.forward = forward; out.bonus = bonus;
    out.capacity = capacity;
    out.revenue = Math.round(revenue);
    out.cost = Math.round(cost);
    out.profit = Math.round(revenue - cost);
    out.monthlyRevenue = Math.round(revenue * freq);
    out.monthlyCost = Math.round(cost * freq);
    out.monthlyProfit = Math.round((revenue - cost) * freq);
    out.duration = Math.round(km / (80 * tr.speed) * 10) / 10;
    out.intervals = keys;
    out.valid = true;
    if (cars > maxCars()) { out.valid = false; out.reason = '编组超出空闲车厢 / 到发线 / 牵引定数上限'; }
    else if (!electricOk) { out.valid = false; out.reason = '动车组需要至少 12 个已解锁站点'; }
    else if (!capOk) { out.valid = false; out.reason = '站点区间班次已达上限，需升级复线或减少班次'; }
    else if (out.profit <= 0) { out.valid = false; out.reason = '该行程单趟亏损，调整编组、货种或站点'; }
    return out;
  }
  function estimate() {
    var d = state.draft;
    return economics(d.stops, d.cargo, d.cars, d.freq);
  }

  var LAUNCH_FEE = 600;
  function launch() {
    var d = state.draft, e = estimate();
    if (!e.valid) { notify(e.reason, true); return; }
    if (state.cash < LAUNCH_FEE) { notify('资金不足，开行需 ' + LAUNCH_FEE + ' 启动费', true); return; }
    state.cash -= LAUNCH_FEE;
    state.fleet.push({
      id: 'R' + (++uid),
      stops: d.stops.slice(), cargo: d.cargo, cars: d.cars, freq: d.freq,
      km: e.km, profit: e.monthlyProfit, intervals: e.intervals,
      phase: state.fleet.length * 0.23, name: station(d.stops[0]).name + '—' + station(d.stops[d.stops.length - 1]).name
    });
    d.stops = []; clampDraft();
    notify('班列已开行 · 点击车次可高亮全程线路');
    emit();
  }
  function removeRoute(id) {
    state.fleet = state.fleet.filter(function (r) { return r.id !== id; });
    if (state.selectedRoute === id) state.selectedRoute = null;
    clampDraft(); emit();
  }
  function selectRoute(id) {
    var next = (!id || state.selectedRoute === id) ? null : id;
    if (next && !state.fleet.some(function (r) { return r.id === next; })) return;
    state.selectedRoute = next;
    emit();
  }

  function buyCity(id) {
    if (stationAvailable(id)) return;
    var c = cityCandidates().filter(function (x) { return x.id === id; })[0];
    if (!c) { notify('该站点超出当前可解锁范围，先解锁更近的站点', true); return; }
    if (state.cash < c.price) { notify('资金不足，需要 ' + c.price, true); return; }
    state.cash -= c.price;
    state.citySpent += c.price;
    state.cities.push(id);
    notify('已解锁 ' + c.name + ' · 距 ' + c.from + ' ' + c.km + ' km · 可继续向周边扩张');
    emit();
  }
  function buyTrain(id) {
    if (trainIndex(id) <= trainIndex(state.train)) return;
    var tr = train(id);
    if (state.cash < tr.price) { notify('资金不足，需要 ' + tr.price, true); return; }
    state.cash -= tr.price; state.train = id;
    clampDraft();
    notify('车辆换代：' + tr.name + ' · 提速并解锁更长编组/更高频次');
    emit();
  }
  function carPrice() { return 600 * state.cars; }
  function facilityList() {
    return [
      { key:'cars', name:'加挂一节车厢', desc:'车底总数 ' + state.cars + ' 节 · 空闲 ' + (state.cars - allocatedCars()), price:carPrice(), enabled:true },
      { key:'platform', name:'到发线改造 Lv.' + (state.platform + 1), desc:'最大编组 ' + platformMaxCars() + ' → ' + (platformMaxCars() + 2) + ' 节', price:1600 + (state.platform - 1) * 1200, enabled:state.platform < 3 },
      { key:'capacity', name:'复线 / 区间容量 +2', desc:'每站点区间每月班次 ' + state.capacity + ' → ' + (state.capacity + 2), price:2500 + state.capacityUp * 1500, enabled:state.capacityUp < 3 }
    ];
  }
  function buyFacility(key) {
    var f = facilityList().filter(function (x) { return x.key === key; })[0];
    if (!f || !f.enabled) return;
    if (state.cash < f.price) { notify('资金不足，需要 ' + f.price, true); return; }
    state.cash -= f.price;
    if (key === 'cars') { state.cars++; clampDraft(); }
    if (key === 'platform') { state.platform++; clampDraft(); }
    if (key === 'capacity') { state.capacity += 2; state.capacityUp++; }
    notify(f.name + ' 完成');
    emit();
  }

  function netWorth() {
    return state.cash + train(state.train).price + state.cars * 500 + state.citySpent * 0.8;
  }

  // 月度结算：平缓收入 − 阶梯式维护费，攒钱跨门槛后可行域骤增
  function advance() {
    var items = [], gross = 0;
    state.fleet.forEach(function (r) {
      var e = economics(r.stops, r.cargo, r.cars, r.freq);
      var p = e.monthlyProfit;
      gross += p;
      r.profit = p;
      items.push({ label: r.id + ' ' + r.name + ' ×' + r.freq, value: p });
    });
    var maintain = Math.round((state.cities.length * 15 + state.cars * 40) * (state.base.buff.maintain || 1));
    items.push({ label: '站点 / 车底维护费', value: -maintain });
    var total = gross - maintain;
    state.cash += total;
    state.month++;
    state.ledger = { month: state.month - 1, items: items, gross: gross, maintain: maintain, total: total };
    state.fleet.forEach(function (r, i) { r.phase = (r.phase + 0.28 + i * 0.07) % 1; });
    notify('第 ' + (state.month - 1) + ' 月结算 · 净利 ' + (total >= 0 ? '+' : '') + total);
    emit();
  }

  global.Game = {
    init: init, onChange: onChange, emit: emit, ensureNational: ensureNational,
    get state() { return state; },
    station: station, corridor: corridor, train: train, trainIndex: trainIndex,
    base: base, cityPrice: cityPrice,
    kmBetween: kmBetween, graph: graph, pathBetween: pathBetween, intervalsOf: intervalsOf,
    stationAvailable: stationAvailable, cityCandidates: cityCandidates, byDirection: byDirection,
    usedCapacity: usedCapacity,
    allocatedCars: allocatedCars, platformMaxCars: platformMaxCars, maxCars: maxCars, maxFreq: maxFreq,
    addStop: addStop, undoStop: undoStop, clearDraft: clearDraft,
    setCargo: setCargo, setCars: setCars, setFreq: setFreq,
    economics: economics, estimate: estimate, launch: launch, removeRoute: removeRoute, selectRoute: selectRoute,
    buyCity: buyCity, buyTrain: buyTrain, buyFacility: buyFacility, facilityList: facilityList,
    netWorth: netWorth, advance: advance, reset: init,
    LAUNCH_FEE: LAUNCH_FEE
  };
})(window);
