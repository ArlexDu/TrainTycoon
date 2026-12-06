/* 经营核心：订单驱动 + 确定性需求，无骰子、无随机否决 */
(function (global) {
  'use strict';

  var N = global.NETWORK;
  var listeners = [];
  var state = null;
  var uid = 0, demandUid = 0;

  // 站点解锁：以「距已解锁站点的距离」为唯一成长门槛，实体是全国 GTFS 真实小站点
  // 开局只有基地一座城，其余站点与列车都要购买（startup-state）
  var START_RADIUS_KM = 120;   // 保留给候选圈计算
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
  // 近似里程，乘系数模拟铁路绕行；24km 为最短计费里程
  function kmBetween(a, b) { return Math.max(24, geoKm(a, b)); }
  function hash(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function pick(arr, seed) { return arr[hash(seed) % arr.length]; }

  function station(id) {
    if (N.realById[id]) return N.realById[id];
    for (var i = 0; i < N.stations.length; i++) if (N.stations[i].id === id) return N.stations[i];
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
  function base(id) {
    for (var i = 0; i < N.bases.length; i++) if (N.bases[i].id === id) return N.bases[i];
    return N.bases[0];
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
  function homeStation(b) {
    if (!N.real.length) return null;
    var exact = N.real.filter(function (s) { return s.name === b.name; })[0];
    if (exact) return exact;
    var center = b.lon !== undefined ? { lon:b.lon, lat:b.lat } : station(b.id);
    if (!center) return null;
    var best = null, bd = Infinity;
    N.real.forEach(function (s) { var d = geoKm(center, s); if (d < bd) { bd = d; best = s; } });
    return best;
  }
  function isHubStation(s) {
    return N.stations.some(function (h) { return h.name === s.name; });
  }
  // GTFS 站点尚未异步载入时，先用最近的演示枢纽兜底，ensureNational() 之后再换掉
  function fallbackCity(b) {
    var center = b.lon !== undefined ? { lon:b.lon, lat:b.lat } : station(b.id);
    var best = N.stations[0], bd = Infinity;
    N.stations.forEach(function (s) {
      var d = center ? geoKm(center, s) : 0;
      if (d < bd) { bd = d; best = s; }
    });
    return best.id;
  }
  // 开局只给基地一座城；其余站点通过 buyCity() 购买
  function initialCities(b) {
    var home = homeStation(b);
    return [home ? home.id : fallbackCity(b)];
  }
  function cityPrice(km) {
    var buff = state && state.base.buff || {};
    var disc = buff.cityDiscount || buff.corridorDiscount || 1;
    return Math.max(100, Math.round((120 + km * 3) * disc / 50) * 50);
  }
  // 候选站点的预览需求：按站点 id 确定性派生，买下后落地成真实需求
  function candidateDemand(s) {
    var ids = Object.keys(N.cargo).filter(function (c) { return c !== s.produce; });
    return { cargo:ids[hash('cand:' + s.id) % ids.length],
      qty:2 + hash('candQty:' + s.id) % 4 };
  }
  // 可购买站点必须是与某个已解锁站点在同一车次线路上相邻的站点
  function cityCandidates() {
    var out = [], unlocked = {}, adjacentFrom = {};
    state.cities.forEach(function (id) { unlocked[id] = 1; });
    state.cities.forEach(function (id) {
      var s = station(id);
      if (!s || !s.neighbors) return;
      s.neighbors.forEach(function (j) {
        var k = 'g' + j;
        if (!unlocked[k] && !adjacentFrom[k]) adjacentFrom[k] = id;
      });
    });
    Object.keys(adjacentFrom).forEach(function (key) {
      var s = station(key);
      if (!s || unlocked[key]) return;
      if (isHubStation(s) && state.cities.length < 40) return;
      var from = station(adjacentFrom[key]), km = geoKm(from, s);
      if (km > UNLOCK_RANGE_KM) return;
      out.push({ id:s.id, name:s.name, km:Math.round(km), from:from.name,
        dir:direction(from, s), price:cityPrice(km), tier:s.tier,
        produce:s.produce, stock:s.stock, stockCap:s.stockCap, rate:s.rate,
        demand:candidateDemand(s), lineNeighbor:true });
    });
    // 优先给「产出正好是当前需求货种」的站点，避免玩家买错城卡在 fix 阶段
    var needed = {};
    state.cities.forEach(function (id) {
      var ds = station(id).demands;
      if (ds.length) needed[ds[0].cargo] = 1; // 每城优先服务第一条需求
    });
    var ranked = out.sort(function (a, b) {
      return (needed[a.produce] ? 0 : 1) - (needed[b.produce] ? 0 : 1) || a.km - b.km;
    });
    // 开局候选收敛：东南西北各 1 座且最多 4 座；已解锁 5 城后放宽到每方向 2 座
    var perDir = state.cities.length >= 5 ? 2 : 1;
    var picked = byDirection(ranked, perDir);
    if (state.cities.length < 5) picked = picked.slice(0, 4);
    // 与当前需求配对的城提到列表前面，第一次开张不必靠猜
    picked.sort(function (a, b) { return (needed[b.produce] ? 1 : 0) - (needed[a.produce] ? 1 : 0); });
    return picked;
  }
  function byDirection(list, perDir) {
    var bucket = { '东':[], '南':[], '西':[], '北':[] }, out = [];
    list.forEach(function (c) { (bucket[c.dir] || bucket['东']).push(c); });
    for (var i = 0; i < (perDir || 2); i++) {
      DIRS.forEach(function (d) { if (bucket[d][i]) out.push(bucket[d][i]); });
    }
    return out;
  }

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
  function intervalKey(a, b) { return a < b ? a + '|' + b : b + '|' + a; }
  function intervalsOf(stops) {
    var out = [];
    for (var i = 0; i < stops.length - 1; i++) {
      var k = intervalKey(stops[i], stops[i + 1]);
      if (out.indexOf(k) < 0) out.push(k);
    }
    return out;
  }
  // 区间容量 = 同时在途列车占用的区间数
  function usedCapacity(key, excludeId) {
    return state.trips.reduce(function (sum, t) {
      return t.id === excludeId || t.intervals.indexOf(key) < 0 ? sum : sum + 1;
    }, 0);
  }

  function onChange(fn) { listeners.push(fn); }
  function emit() { listeners.forEach(function (f) { f(state); }); }
  function notify(msg, isErr) {
    listeners.forEach(function (f) { if (f.onNotify) f.onNotify(msg, isErr); });
    if (global.UI && global.UI.toast) global.UI.toast(msg, isErr);
  }

  function stationAvailable(id) { return state.cities.indexOf(id) >= 0; }
  function fleetById(id) {
    for (var i = 0; i < state.fleet.length; i++) if (state.fleet[i].id === id) return state.fleet[i];
    return null;
  }
  function idleTrain() {
    for (var i = 0; i < state.fleet.length; i++) if (state.fleet[i].status === 'idle') return state.fleet[i];
    return null;
  }
  function addLocomotive() {
    var tr = train(state.train);
    var id = 'T' + (++uid);
    state.fleet.push({ id:id, name:tr.name + ' ' + (state.fleet.length + 1),
      status:'idle', tripId:null, progress:0, phase:0 });
    return id;
  }
  function locomotivePrice() { return 1600 + state.fleet.length * 600; }

  // 基地自带 1 条初始需求，货种来自初始候选的产出：买下 1 座城即可完成第一次交付
  function seedStarterDemands() {
    var home = station(state.home);
    if (!home) return;
    var cargoIds = Object.keys(N.cargo).filter(function (c) { return c !== home.produce; });
    var pairable = [];
    cityCandidates().forEach(function (c) {
      if (c.produce && c.produce !== home.produce && pairable.indexOf(c.produce) < 0) pairable.push(c.produce);
    });
    var cargo = pairable.length ? pairable[hash('starter:' + home.id) % pairable.length]
      : pick(cargoIds, 'starter:' + home.id);
    if (!cargo) return;
    var qty = 2 + hash('starterQty:' + home.id) % 2;
    home.demands.push({ id:'D' + (++demandUid), cargo:cargo, qty:qty, due:state.month + 5,
      reward:Math.round(qty * N.cargo[cargo].price * 8), city:home.id });
  }
  // 确定性需求：按 month + 站点 id 哈希派生，不用 Math.random
  function generateDemands(initial) {
    var cities = state.cities;
    if (initial) {
      cities.forEach(function (id) { station(id).demands = []; });
      seedStarterDemands();
    }
    var count = initial ? 2 : Math.min(5, Math.max(2, Math.round(cities.length / 6)));
    var cargoIds = Object.keys(N.cargo), stocked = {};
    cities.forEach(function (id) {
      var s = station(id);
      if (s.produce && s.stock > 0) stocked[s.produce] = 1;
    });
    for (var k = 0; k < count; k++) {
      var seed = state.month + ':' + k + ':' + cities.length + ':' + cities.join(',');
      var cid = pick(cities, 'city:' + seed);
      var st = station(cid);
      if (!st || st.demands.length >= 2) continue;
      var used = {}; used[st.produce] = 1;
      st.demands.forEach(function (d) { used[d.cargo] = 1; });
      var choices = cargoIds.filter(function (c) { return !used[c]; });
      if (!choices.length) continue;
      var local = choices.filter(function (c) { return stocked[c]; });
      var cargo = pick(local.length ? local : choices, 'cargo:' + seed + cid);
      var qty = 2 + hash('qty:' + seed + cid) % 6;
      var lead = 3 + hash('due:' + seed + cid) % 4;
      var due = state.month + lead;
      var km = 120 + hash('km:' + seed + cid) % 480;
      var decay = 1 - Math.min(0.25, km / 8000);
      var bonus = state.base.buff.cargo && state.base.buff.cargo[cargo] || 1;
      var urgency = 1 + 0.3 * (7 - lead) / 7;
      var reward = Math.round(qty * N.cargo[cargo].price * (6 + km * 0.02) * urgency * bonus * decay);
      st.demands.push({ id:'D' + (++demandUid), cargo:cargo, qty:qty, due:due,
        reward:reward, city:cid });
    }
  }
  function allDemands() {
    var out = [];
    state.cities.forEach(function (id) {
      station(id).demands.forEach(function (d) {
        out.push({ id:d.id, cargo:d.cargo, qty:d.qty, due:d.due, reward:d.reward,
          city:id, cityName:station(id).name });
      });
    });
    return out.sort(function (a, b) { return a.due - b.due || (a.id < b.id ? -1 : 1); });
  }
  function demandById(id) {
    var list = allDemands();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) {
      var st = station(list[i].city);
      for (var j = 0; j < st.demands.length; j++) if (st.demands[j].id === id) return st.demands[j];
    }
    return null;
  }
  function acceptOrder(id) {
    var d = demandById(id);
    if (!d) return;
    if (state.draft.orderIds.indexOf(id) < 0) state.draft.orderIds.push(id);
    state.selectedOrder = id;
    if (!fleetById(state.draft.trainId) || fleetById(state.draft.trainId).status !== 'idle') {
      var t = idleTrain(); state.draft.trainId = t ? t.id : null;
    }
    emit();
  }
  function removeOrder(id) {
    state.draft.orderIds = state.draft.orderIds.filter(function (x) { return x !== id; });
    if (state.selectedOrder === id) state.selectedOrder = null;
    emit();
  }
  function selectOrder(id) {
    state.selectedOrder = (!id || state.selectedOrder === id) ? null : id;
    emit();
  }
  function setDraftTrain(id) {
    var t = fleetById(id);
    state.draft.trainId = t && t.status === 'idle' ? id : null;
    emit();
  }

  // 有该资源库存、离目的站最近的已解锁站点
  function sourceFor(cargo, destId) {
    var dest = station(destId), best = null, bd = Infinity;
    state.cities.forEach(function (id) {
      var s = station(id);
      if (s.produce !== cargo || s.stock <= 0 || id === destId) return;
      var d = geoKm(s, dest);
      if (d < bd) { bd = d; best = s; }
    });
    return best;
  }
  // 出车计划：N 节车厢按订单分配给若干货种，站点序列由 Dijkstra 自动补全
  function buildPlan() {
    var tr = train(state.train), out = {
      load:[], stops:[], km:0, cars:tr.haul, units:0, intervals:[],
      revenue:0, cost:0, profit:0, duration:0, etaMonth:0,
      capOk:true, valid:false, reason:''
    };
    var orders = state.draft.orderIds.map(demandById).filter(Boolean)
      .sort(function (a, b) { return a.due - b.due; });
    if (!orders.length) { out.reason = '先在需求板选择一条需求'; return out; }
    var loco = fleetById(state.draft.trainId);
    if (!loco || loco.status !== 'idle') { out.reason = '需要一列空闲列车'; return out; }
    // 背包分配：先给每条订单 1 节保证多货种混装，再把剩余车厢按截止月顺序补齐
    var remaining = tr.haul, loads = [], stockLeft = {};
    orders.forEach(function (d) {
      if (remaining <= 0) return;
      var from = sourceFor(d.cargo, d.city);
      if (!from) return;
      var left = stockLeft[from.id] === undefined ? from.stock : stockLeft[from.id];
      if (left <= 0) return;
      stockLeft[from.id] = left - 1;
      remaining--;
      loads.push({ cargo:d.cargo, units:1, from:from.id, orders:[d.id],
        city:d.city, reward:d.reward, qty:d.qty });
    });
    for (var pass = 0; pass < tr.haul && remaining > 0; pass++) {
      var added = false;
      for (var i = 0; i < loads.length && remaining > 0; i++) {
        var l = loads[i], left = stockLeft[l.from] || 0;
        if (left <= 0 || l.units >= l.qty) continue;
        stockLeft[l.from] = left - 1;
        l.units++; remaining--; added = true;
      }
      if (!added) break;
    }
    if (!loads.length) { out.reason = '暂无对应资源的库存，先推进一月产出'; return out; }
    var stops = [];
    function appendPath(to) {
      var from = stops.length ? stops[stops.length - 1] : to;
      var path = stops.length ? pathBetween(from, to) : [to];
      if (!path) return false;
      path.slice(stops.length ? 1 : 0).forEach(function (id) { stops.push(id); });
      return true;
    }
    appendPath(loads[0].from);
    var fromIds = [];
    loads.forEach(function (l) { if (fromIds.indexOf(l.from) < 0) fromIds.push(l.from); });
    fromIds.forEach(function (id) { if (stops.indexOf(id) < 0) appendPath(id); });
    var drops = [];
    loads.forEach(function (l) { if (drops.indexOf(l.city) < 0 && stops.indexOf(l.city) < 0) drops.push(l.city); });
    while (drops.length) {
      var cur = stops[stops.length - 1], best = null, bd = Infinity;
      drops.forEach(function (id) {
        var d = geoKm(station(cur), station(id));
        if (d < bd) { bd = d; best = id; }
      });
      if (!appendPath(best)) { drops.splice(drops.indexOf(best), 1); continue; }
      drops.splice(drops.indexOf(best), 1);
    }
    var usable = loads.filter(function (l) { return stops.indexOf(l.from) < stops.indexOf(l.city); });
    if (!usable.length) { out.reason = '装卸顺序无法排列，换个订单组合'; return out; }
    var km = 0;
    for (var i = 0; i < stops.length - 1; i++) km += kmBetween(station(stops[i]), station(stops[i + 1]));
    out.load = usable; out.stops = stops; out.km = Math.round(km);
    out.units = usable.reduce(function (s, l) { return s + l.units; }, 0);
    out.intervals = intervalsOf(stops);
    out.capOk = out.intervals.every(function (k) { return usedCapacity(k) + 1 <= state.capacity; });
    out.revenue = Math.round(usable.reduce(function (s, l) { return s + l.reward * l.units / l.qty; }, 0));
    out.cost = Math.round(km * tr.costKm * 0.9 * (1 + tr.haul * 0.05) * (state.base.buff.cost || 1));
    out.profit = out.revenue - out.cost;
    out.duration = Math.round(km / (80 * tr.speed) * 10) / 10;
    out.etaMonth = Math.max(1, Math.ceil(km / (600 * tr.speed)));
    var electricOk = !tr.electricOnly || state.cities.length >= 12;
    out.valid = true;
    if (!electricOk) { out.valid = false; out.reason = '动车组需要至少 12 个已解锁站点'; }
    else if (!out.capOk) { out.valid = false; out.reason = '区间在途列车已达容量上限，升级复线'; }
    else if (state.cash < out.cost) { out.valid = false; out.reason = '资金不足，发车需要 ' + out.cost; }
    else if (out.profit <= 0) { out.valid = false; out.reason = '该趟预计亏损，换个订单组合'; }
    return out;
  }
  function estimate() { return buildPlan(); }

  function dispatch() {
    var e = estimate();
    if (!e.valid) { notify(e.reason, true); return; }
    var loco = fleetById(state.draft.trainId);
    state.cash -= e.cost;
    e.load.forEach(function (l) { station(l.from).stock -= l.units; });
    var trip = { id:'P' + (++uid), trainId:loco.id, stops:e.stops.slice(), load:e.load.slice(),
      progress:0, km:e.km, intervals:e.intervals, etaMonth:e.etaMonth,
      cost:e.cost, revenue:e.revenue, delivered:{} };
    state.trips.push(trip);
    loco.status = 'running'; loco.tripId = trip.id; loco.progress = 0; loco.phase = 0;
    state.draft = { orderIds:[], trainId:null, stops:[], load:[] };
    state.selectedOrder = null;
    notify('已发车 · ' + e.stops.length + ' 站 / ' + e.km + ' km · 装 ' + e.units + ' 单位');
    emit();
  }
  function cancelTrip(id) {
    var t = null;
    for (var i = 0; i < state.trips.length; i++) if (state.trips[i].id === id) { t = state.trips[i]; break; }
    if (!t) return;
    var loco = fleetById(t.trainId);
    if (loco) { loco.status = 'idle'; loco.tripId = null; loco.progress = 0; }
    state.trips = state.trips.filter(function (x) { return x.id !== id; });
    notify('已取消出车，装载货物丢弃', true);
    emit();
  }

  // 在途列车按 600*speed km/月 前进，经过卸货站即交付
  function tickTrains(items) {
    var tr = train(state.train), dpm = 600 * tr.speed, done = [];
    state.trips.forEach(function (t) {
      t.progress = Math.min(1, t.progress + dpm / Math.max(1, t.km));
      var loco = fleetById(t.trainId);
      if (loco) { loco.progress = t.progress; loco.phase = t.progress; }
      var segs = [], total = 0;
      for (var i = 0; i < t.stops.length - 1; i++) {
        var d = kmBetween(station(t.stops[i]), station(t.stops[i + 1]));
        segs.push(d); total += d;
      }
      var target = t.progress * total, acc = 0, idx = 0;
      for (var j = 0; j < segs.length; j++) {
        idx = j + 1;
        if (acc + segs[j] >= target) break;
        acc += segs[j];
      }
      t.load.forEach(function (l, li) {
        if (t.delivered[li] || t.stops.indexOf(l.city) > idx) return;
        t.delivered[li] = 1;
        var d = demandById(l.orders[0]);
        if (!d) return;
        var qtyBefore = d.qty, got = Math.min(qtyBefore, l.units);
        var pay = Math.round(d.reward * got / qtyBefore);
        d.qty -= got; d.reward -= pay;
        state.cash += pay;
        items.push({ label:'交付 ' + N.cargo[l.cargo].short + ' ×' + got + ' @' + station(l.city).name, value:pay });
        if (d.qty <= 0) {
          var st = station(l.city);
          st.demands = st.demands.filter(function (x) { return x.id !== d.id; });
        }
      });
      if (t.progress >= 1) done.push(t.id);
    });
    done.forEach(function (id) {
      var t = state.trips.filter(function (x) { return x.id === id; })[0];
      var loco = t && fleetById(t.trainId);
      if (loco) { loco.status = 'idle'; loco.tripId = null; loco.progress = 0; }
      state.trips = state.trips.filter(function (x) { return x.id !== id; });
    });
  }

  // 离指定坐标最近的单线小站（IP 推荐基地）
  function nearestSingleStation(lon, lat) {
    var center = { lon:lon, lat:lat }, best = null, bd = Infinity;
    N.real.forEach(function (s) {
      if (!s.singleLine) return;
      var d = geoKm(center, s);
      if (d < bd) { bd = d; best = s; }
    });
    return best;
  }
  function searchStations(keyword, limit) {
    var k = String(keyword || '').trim();
    if (!k || !N.real.length) return [];
    var out = [];
    N.real.forEach(function (s) {
      if (s.name.indexOf(k) < 0) return;
      out.push({ id:s.id, name:s.name, lon:s.lon, lat:s.lat,
        singleLine:!!s.singleLine, importance:s.importance || 0 });
    });
    return out.sort(function (a, b) {
      return (b.singleLine ? 1 : 0) - (a.singleLine ? 1 : 0) || a.importance - b.importance;
    }).slice(0, limit || 8);
  }
  function customBaseFor(s) {
    return { id:'custom', name:s.name, title:'自选小站', icon:'▣',
      lon:s.lon, lat:s.lat, stationId:s.id,
      desc:'以 ' + s.name + ' 为基地开局，无额外加成。', buff:{},
      lines:['开局：仅 ' + s.name + ' 一座城，其余要买','无额外加成','按距离逐站解锁'] };
  }
  function init(baseId) {
    var b;
    if (baseId && N.realById[baseId]) b = customBaseFor(N.realById[baseId]);
    else if (!baseId && state && state.base && state.base.id === 'custom') b = state.base;
    else b = base(baseId || (state && state.base ? state.base.id : N.bases[0].id));
    var buff = b.buff || {};
    state = {
      base: b,
      cash: 10000 + (buff.cash || 0),
      month: 1,
      cities: initialCities(b),
      home: null,
      citySpent: 0,
      train: 'diesel',
      capacity: 4 + (buff.capacity || 0),
      capacityUp: 0,
      fleet: [],
      trips: [],
      draft: { orderIds:[], trainId:null, stops:[], load:[] },
      selectedOrder: null,
      ledger: null
    };
    uid = 0; demandUid = 0;
    state.home = state.cities[0];
    resetCityEconomy();
    generateDemands(true);
    emit();
  }
  function resetCityEconomy() {
    state.cities.forEach(function (id) {
      var s = station(id);
      s.stock = s.stockCap;
      s.demands = [];
    });
  }
  // GTFS 站点异步加载完成后，把开局兜底的演示枢纽换成真实基地站点（仍只有一座城）
  function ensureNational() {
    if (!state || !N.real.length) return;
    if (state.citySpent || state.trips.length || state.fleet.length || state.month > 1) return;
    if (N.realById[state.cities[0]]) return;
    var home = homeStation(state.base);
    if (!home) return;
    state.cities = [home.id];
    state.home = home.id;
    resetCityEconomy();
    generateDemands(true);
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
    // 把商店里预览过的需求落地，保证「看到的」就是「买到的」
    var sd = station(id);
    if (sd && !sd.demands.length) {
      var cd = candidateDemand(sd);
      sd.demands.push({ id:'D' + (++demandUid), cargo:cd.cargo, qty:cd.qty,
        due:state.month + 5, reward:Math.round(cd.qty * N.cargo[cd.cargo].price * 8), city:id });
    }
    generateDemands(false);
    notify('已解锁 ' + c.name + ' · 新订单池已生效');
    emit();
  }
  function buyTrain(id) {
    if (trainIndex(id) <= trainIndex(state.train)) return;
    var tr = train(id);
    if (state.cash < tr.price) { notify('资金不足，需要 ' + tr.price, true); return; }
    state.cash -= tr.price; state.train = id;
    state.fleet.forEach(function (t) { t.name = tr.name + ' ' + t.id.slice(1); });
    notify('车辆换代：' + tr.name + ' · 全部列车 ' + tr.haul + ' 节、速度 ×' + tr.speed);
    emit();
  }
  function facilityList() {
    return [
      { key:'locomotive', name:'购入一列列车', desc:'并行订单数 +1 · 现有 ' + state.fleet.length + ' 列', price:locomotivePrice(), enabled:true },
      { key:'capacity', name:'复线 / 区间容量 +1', desc:'每区间同时在途列车 ' + state.capacity + ' → ' + (state.capacity + 1), price:2500 + state.capacityUp * 1500, enabled:state.capacityUp < 3 }
    ];
  }
  function buyFacility(key) {
    var f = facilityList().filter(function (x) { return x.key === key; })[0];
    if (!f || !f.enabled) return;
    if (state.cash < f.price) { notify('资金不足，需要 ' + f.price, true); return; }
    state.cash -= f.price;
    if (key === 'locomotive') addLocomotive();
    if (key === 'capacity') { state.capacity++; state.capacityUp++; }
    notify(f.name + ' 完成');
    emit();
  }
  function netWorth() {
    return state.cash + train(state.train).price + state.fleet.length * 1200 + state.citySpent * 0.8;
  }

  // 月度结算：产出 → 在途推进/交付 → 需求到期与补单 → 维护费
  function advance() {
    var items = [];
    state.cities.forEach(function (id) {
      var s = station(id);
      if (s.produce) s.stock = Math.min(s.stockCap, s.stock + s.rate);
    });
    tickTrains(items);
    var expired = 0;
    state.cities.forEach(function (id) {
      var s = station(id), before = s.demands.length;
      s.demands = s.demands.filter(function (d) { return d.due >= state.month; });
      expired += before - s.demands.length;
    });
    if (expired) items.push({ label:'到期未完成需求 ' + expired + ' 条', value:0 });
    generateDemands(false);
    var tr = train(state.train);
    var maintain = Math.round(state.cities.length * 15 + state.fleet.length * 200 + state.fleet.length * tr.haul * 40);
    items.push({ label:'站点 / 列车维护费', value:-maintain });
    state.cash -= maintain;
    var total = items.reduce(function (s, x) { return s + x.value; }, 0);
    var gross = items.reduce(function (s, x) { return s + (x.value > 0 ? x.value : 0); }, 0);
    state.month++;
    state.ledger = { month:state.month - 1, items:items, gross:gross, maintain:maintain, total:total };
    notify('第 ' + (state.month - 1) + ' 月结算 · 净利 ' + (total >= 0 ? '+' : '') + total);
    emit();
  }

  global.Game = {
    init: init, onChange: onChange, emit: emit, ensureNational: ensureNational,
    get state() { return state; },
    station: station, train: train, trainIndex: trainIndex, base: base,
    kmBetween: kmBetween, graph: graph, pathBetween: pathBetween, intervalsOf: intervalsOf,
    stationAvailable: stationAvailable, cityCandidates: cityCandidates, byDirection: byDirection,
    usedCapacity: usedCapacity, fleetById: fleetById,
    allDemands: allDemands, demandById: demandById,
    acceptOrder: acceptOrder, removeOrder: removeOrder, selectOrder: selectOrder, setDraftTrain: setDraftTrain,
    estimate: estimate, dispatch: dispatch, cancelTrip: cancelTrip,
    buyCity: buyCity, buyTrain: buyTrain, buyFacility: buyFacility, facilityList: facilityList,
    netWorth: netWorth, advance: advance, reset: init,
    nearestSingleStation: nearestSingleStation, searchStations: searchStations, initStation: init
  };
})(window);
