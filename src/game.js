/* 经营核心：订单驱动 + 确定性需求，无骰子、无随机否决 */
(function (global) {
  'use strict';

  var N = global.NETWORK;
  var listeners = [];
  var state = null, contest = null, ops = null, industry = null, aiDemandUid = 0;
  var uid = 0, demandUid = 0;

  // 经营只可逐站扩张，列车则可以穿过尚未购买的站点。
  var UNLOCK_RANGE_KM = 150;   // 一次可解锁的最远距离（从任意已解锁站点算起）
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
  function kmBetween(a, b) { return N.rail ? N.rail.distance(a.id, b.id) : Infinity; }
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

  function homeStation(b) {
    if (!N.real.length) return null;
    if (b.stationId && N.realById[b.stationId]) return N.realById[b.stationId];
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
  function cityPrice(km, buyer, tier) {
    var buff = (!buyer || buyer === 'player') && state && state.base.buff || {};
    var disc = buff.cityDiscount || buff.corridorDiscount || 1;
    var fixed = tier === 1 ? 1000 : tier === 2 ? 550 : 300;
    return Math.round((fixed + km * 4) * disc / 50) * 50;
  }
  // 候选站点的预览需求：按站点 id 确定性派生，买下后落地成真实需求
  function candidateDemand(s) {
    var ids = Object.keys(N.cargo).filter(function (c) { return c !== s.produce; });
    return { cargo:ids[hash('cand:' + s.id) % ids.length],
      qty:2 + hash('candQty:' + s.id) % 4 };
  }
  function canExpand(from, to, cityCount) {
    return !!from.neighborKm && from.neighborKm[to.id] <= UNLOCK_RANGE_KM &&
      (cityCount >= 40 || !isHubStation(to));
  }
  function canStart(s) {
    return s.neighbors.some(function (i) { return canExpand(s, N.real[i], 1); });
  }
  // 只对已解锁站点的轨道邻站做方位和供需排序。
  function cityCandidates(buyer) {
    var a = contest.actor(buyer || 'player');
    if (!a) return [];
    var choices = contest.neighbors(a);
    if (a !== state) return choices;
    var needed = {};
    state.cities.forEach(function (id) {
      var ds = station(id).demands;
      if (ds.length) needed[ds[0].cargo] = 1;
    });
    function match(x,y) { return Number(!!needed[y.produce]) - Number(!!needed[x.produce]); }
    var ranked = choices.filter(function (c) { return !c.owner; }).sort(function (x,y) {
      return match(x,y) || x.km - y.km;
    });
    var picked = byDirection(ranked, state.cities.length >= 5 ? 2 : 1);
    // 可抢先的目标即使超出方向列表，也应能在预告里直接购买。
    ranked.forEach(function (c) {
      if (picked.indexOf(c) >= 0) return;
      if (state.ai.some(function (ai) {
        return (ai.intent && ai.intent.targetId === c.id) || (ai.second && ai.second.targetId === c.id);
      })) picked.push(c);
    });
    return picked.sort(match).concat(choices.filter(function (c) { return c.owner; }));
  }
  function ownerOf(id) { return contest && contest.owner(id); }
  function actor(id) { return contest && contest.actor(id); }
  function takeoverPrice(id,buyer) { return contest.price(id,buyer); }
  function rentFor(id,reward,count) { return contest.rentFor(id,reward,count); }
  function byDirection(list, perDir) {
    var bucket = { '东':[], '南':[], '西':[], '北':[] }, out = [];
    list.forEach(function (c) { (bucket[c.dir] || bucket['东']).push(c); });
    for (var i = 0; i < (perDir || 2); i++) {
      DIRS.forEach(function (d) { if (bucket[d][i]) out.push(bucket[d][i]); });
    }
    return out;
  }

  // 路线可途经任何接轨站，所有阵营已开的站都能装卸。容量按实际途经的无向轨道区间计算。
  function graph() { return N.rail; }
  function pathBetween(from, to) {
    if (from === to && station(from)) return [from];
    var route = N.rail && N.rail.route([from, to]);
    return route ? route.passed : null;
  }
  function intervalsOf(stops) {
    var route = N.rail && N.rail.route(stops);
    return route ? route.intervals : [];
  }
  // 区间容量 = 同时在途列车占用的区间数
  function usedCapacity(key, excludeId) {
    return state.trips.reduce(function (sum, t) {
      return t.id === excludeId || t.intervals.indexOf(key) < 0 ? sum : sum + 1;
    }, 0);
  }

  function onChange(fn) { listeners.push(fn); }
  function emit() {
    if (state) {
      contest.validate();
      ops.refreshOrders();
    }
    listeners.forEach(function (f) { f(state); });
  }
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
    for (var i = 0; i < state.fleet.length; i++) if (ops.available(state.fleet[i])) return state.fleet[i];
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
  function trainMaintenance() { return 200 + train(state.train).haul * 40; }

  // 基地自带 1 条初始需求，货种来自初始候选的产出：买下 1 座城即可完成第一次交付
  function seedStarterDemands() {
    var home = station(state.home);
    if (!home) return;
    var cargoIds = Object.keys(N.cargo).filter(function (c) { return c !== home.produce; });
    var pairable = [], candidates = cityCandidates();
    candidates.forEach(function (c) {
      if (c.produce && c.produce !== home.produce && pairable.indexOf(c.produce) < 0) pairable.push(c.produce);
    });
    // 少数尽头站与唯一邻站产出相同。只在开局调整基地产业，让首单可以在邻站装货。
    if (!pairable.length && candidates.length) {
      pairable.push(candidates[0].produce);
      home.produce = pick(cargoIds, 'home:' + home.id);
    }
    var cargo = pairable.length ? pairable[hash('starter:' + home.id) % pairable.length]
      : pick(cargoIds, 'starter:' + home.id);
    if (!cargo) return;
    var qty = 2 + hash('starterQty:' + home.id) % 2;
    home.demands.push({ id:'D' + (++demandUid), cargo:cargo, qty:qty, due:state.month + 5,
      reward:Math.round(qty * N.cargo[cargo].price * 8), city:home.id });
  }
  // 确定性需求：按 month + 站点 id 哈希派生，不用 Math.random
  function generateDemands(initial, company) {
    var cities = (company || state).cities;
    if (!cities.length) return;
    if (initial) {
      cities.forEach(function (id) { station(id).demands = []; });
      seedStarterDemands();
      return;
    }
    var count = Math.min(5, Math.max(2, Math.round(cities.length / 6)));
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
      var bonus = !company && state.base.buff.cargo && state.base.buff.cargo[cargo] || 1;
      var urgency = 1 + 0.3 * (7 - lead) / 7;
      var reward = Math.round(qty * N.cargo[cargo].price * (6 + km * 0.02) * urgency * bonus * decay);
      st.demands.push({ id:company ? 'A' + (++aiDemandUid) : 'D' + (++demandUid), cargo:cargo, qty:qty, due:due,
        reward:reward, city:cid });
    }
  }
  function allDemands() {
    var out = [];
    state.discovered.forEach(function (id) {
      station(id).demands.forEach(function (d) {
        out.push({ id:d.id, cargo:d.cargo, qty:d.qty, due:d.due, reward:d.reward,
          city:id, cityName:station(id).name });
      });
    });
    return out.sort(function (a, b) { return a.due - b.due || (a.id < b.id ? -1 : 1); });
  }
  function demandById(id) {
    for (var i = 0; i < state.discovered.length; i++) {
      var ds = station(state.discovered[i]).demands;
      for (var j = 0; j < ds.length; j++) if (ds[j].id === id) return ds[j];
    }
    return null;
  }
  function acceptOrder(id) {
    if (state.finished) return;
    var d = demandById(id);
    if (!d) return;
    if (state.draft.orderIds.indexOf(id) < 0) state.draft.orderIds.push(id);
    state.selectedOrder = id;
    if (!ops.available(fleetById(state.draft.trainId))) {
      var t = idleTrain(); state.draft.trainId = t ? t.id : null;
    }
    emit();
  }
  function removeOrder(id) {
    if (state.finished) return;
    state.draft.orderIds = state.draft.orderIds.filter(function (x) { return x !== id; });
    if (!state.draft.orderIds.length) state.draft.stops = [];
    if (state.selectedOrder === id) state.selectedOrder = null;
    emit();
  }
  function selectOrder(id) {
    state.selectedOrder = (!id || state.selectedOrder === id) ? null : id;
    emit();
  }
  function setDraftTrain(id) {
    if (state.finished) return;
    var t = fleetById(id);
    state.draft.trainId = ops.available(t) ? id : null;
    emit();
  }

  function addVia(id) {
    if (!state || state.finished || !state.draft.orderIds.length || !N.realById[id]) return;
    var via = state.draft.stops;
    if (!N.rail || !N.rail.point(id)) { notify('该站缺少可用轨道', true); return; }
    if (via[via.length - 1] === id) { notify('上一站已是' + station(id).name, true); return; }
    via.push(id);
    emit();
  }
  function removeVia(index) {
    if (!state || state.finished || index < 0 || index >= state.draft.stops.length) return;
    state.draft.stops.splice(index, 1);
    emit();
  }
  // 允许租用他方货源。球面距离下界先排除明显更远的站，减少跨全国的重复寻路。
  function sourceFor(cargo, destId) {
    var dest = station(destId), best = null, bd = Infinity;
    state.discovered.forEach(function (id) {
      var s = station(id);
      if (s.produce !== cargo || s.stock <= 0 || id === destId || geoKm(s,dest) * 0.7 >= bd) return;
      var d = kmBetween(s, dest);
      if (d < bd) { bd = d; best = s; }
    });
    return best;
  }
  // 以 A* 的实际经过站及里程预估。一次停靠的过路费与所有卸货共用一次计数。
  function estimateRent(out, tr) {
    var route = out.route, counts = {}, payees = {}, visits = [];
    var pending = {}, dpm = 600 * tr.speed;
    // 在途列车会先结算。发车站当场计次，不能提前算入本月尚未到站的车次。
    state.trips.forEach(function (t) {
      var r = t.route;
      for (var j = t.nextVisit; j < r.passed.length; j++) {
        var when = Math.max(1, Math.ceil((r.passedKm[j] - t.progress * r.km) / dpm));
        var k = when + '|' + r.passed[j];
        pending[k] = (pending[k] || 0) + 1;
      }
    });
    route.passed.forEach(function (id,i) {
      var month = Math.max(1, Math.ceil(route.passedKm[i] / dpm));
      var key = month + '|' + id;
      if (counts[key] === undefined) counts[key] = month === 1 ? contest.uses()[id] || 0 : 0;
      visits[i] = ++counts[key] + (route.passedKm[i] > 0 ? pending[key] || 0 : 0);
      var rate = rentFor(id,0,visits[i]);
      if (!rate.toll) return;
      out.toll += rate.toll;
      payees[rate.owner] = (payees[rate.owner] || 0) + rate.toll;
    });
    out.load.forEach(function (l) {
      var rate = rentFor(l.city,Math.round(l.reward * l.units / l.qty),visits[route.stopVisit[l.dropIndex]]);
      out.share += rate.share;
      if (rate.share) payees[rate.owner] = (payees[rate.owner] || 0) + rate.share;
    });
    out.payees = payees;
  }
  // 出车计划：按订单配载，依次装货、通过指定站、卸货。
  function buildPlan(draft, source, preview) {
    var tr = train(state.train), out = {
      load:[], stops:[], km:0, cars:tr.haul, units:0, intervals:[],
      revenue:0, cost:0, profit:0, duration:0, etaMonth:0, toll:0, share:0, payees:{},
      capOk:true, valid:false, reason:''
    };
    if (state.finished) { out.reason = '本局已结算'; return out; }
    var orders = draft.orderIds.map(demandById).filter(Boolean)
      .sort(function (a, b) { return a.due - b.due; });
    if (!orders.length) { out.reason = '先在需求板选择一条需求'; return out; }
    var loco = fleetById(draft.trainId);
    if (!preview && (!loco || loco.status !== 'idle' || (!source && !ops.available(loco)))) {
      out.reason = '需要一列空闲列车'; return out;
    }
    if (!N.rail) { out.reason = '铁路网尚未就绪，暂时无法发车'; return out; }
    // 背包分配：先给每条订单 1 节保证多货种混装，再把剩余车厢按截止月顺序补齐
    var remaining = tr.haul, loads = [], stockLeft = {}, unreachable = null;
    orders.forEach(function (d) {
      if (remaining <= 0) return;
      var qty = ops.outstanding(d);
      if (!qty) return;
      var from = source || sourceFor(d.cargo, d.city);
      if (!from) {
        if (state.discovered.some(function (id) {
          var s = station(id);
          return s.produce === d.cargo && s.stock > 0 && id !== d.city;
        })) unreachable = d.city;
        return;
      }
      var left = stockLeft[from.id] === undefined ? from.stock : stockLeft[from.id];
      if (left <= 0) return;
      stockLeft[from.id] = left - 1;
      remaining--;
      loads.push({ cargo:d.cargo, units:1, from:from.id, orders:[d.id],
        city:d.city, reward:Math.round(d.reward * qty / d.qty), qty:qty });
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
    if (unreachable) { out.reason = '没有通往' + station(unreachable).name + '的铁路路径'; return out; }
    if (!loads.length) {
      out.reason = orders.some(ops.outstanding) ? '缺少货源或库存，查看沿线建议' : '所需货物已全部在途';
      return out;
    }
    var stops = [], drops = [];
    function append(id) {
      if (stops[stops.length - 1] !== id) stops.push(id);
    }
    loads.forEach(function (l) {
      if (stops.indexOf(l.from) < 0) append(l.from);
      if (drops.indexOf(l.city) < 0) drops.push(l.city);
    });
    draft.stops.forEach(append);
    // 指定站保留点击顺序，只有剩余卸货站按铁路里程就近安排。
    while (drops.length) {
      var cur = stops[stops.length - 1], best = 0, bd = Infinity;
      drops.forEach(function (id, idx) {
        var d = cur === id ? 0 : N.rail.distance(cur, id);
        if (d < bd) { bd = d; best = idx; }
      });
      append(drops.splice(best, 1)[0]);
    }
    for (var j = 1; j < stops.length; j++) {
      if (!N.rail.connected(stops[j - 1], stops[j])) {
        out.reason = station(stops[j - 1]).name + ' → ' + station(stops[j]).name + ' 无可用铁路路径';
        return out;
      }
    }
    var route = N.rail.route(stops);
    if (!route) { out.reason = '线网不连通，无法发车'; return out; }
    var km = route.km;
    loads.forEach(function (l) { l.dropIndex = stops.lastIndexOf(l.city); });
    out.load = loads; out.stops = stops; out.route = route; out.km = Math.round(km);
    out.units = loads.reduce(function (s, l) { return s + l.units; }, 0);
    out.intervals = route.intervals;
    out.capOk = out.intervals.every(function (k) { return usedCapacity(k) + 1 <= state.capacity; });
    out.revenue = loads.reduce(function (s, l) { return s + Math.round(l.reward * l.units / l.qty); }, 0);
    estimateRent(out, tr);
    // 保留最低计费里程，行驶和交付使用未取整的实际轨道里程。
    out.cost = freightCost(km);
    out.profit = out.revenue - out.cost - out.toll - out.share;
    out.duration = Math.round(km / (80 * tr.speed) * 10) / 10;
    out.etaMonth = Math.max(1, Math.ceil(km / (600 * tr.speed)));
    // 多站卸货按各自的到站月份判断交期，首单教学和需求板共用这个预估。
    out.lateLoad = loads.filter(function (l) {
      var months = Math.max(1, Math.ceil(route.stopKm[l.dropIndex] / (600 * tr.speed)));
      return state.month + months - 1 > Math.min(demandById(l.orders[0]).due,state.monthLimit);
    })[0] || null;
    var electricOk = !tr.electricOnly || state.cities.length >= 12;
    out.valid = true;
    if (!electricOk) { out.valid = false; out.reason = '动车组需要至少 12 个已解锁站点'; }
    else if (!out.capOk) { out.valid = false; out.reason = '区间在途列车已达容量上限，升级复线'; }
    else if (state.cash < out.cost) { out.valid = false; out.reason = '资金不足，发车需要 ' + out.cost; }
    else if (out.profit <= 0) { out.valid = false; out.reason = '该趟预计亏损，换个订单组合'; }
    return out;
  }
  function estimate() { return buildPlan(state.draft); }
  function freightCost(km) {
    var tr = train(state.train);
    return Math.round(Math.max(24, km) * tr.costKm * 0.9 * (1 + tr.haul * 0.05) * (state.base.buff.cost || 1));
  }

  function dispatch() {
    var e = estimate();
    if (!e.valid) { notify(e.reason, true); return; }
    launch(e,fleetById(state.draft.trainId),null);
    state.draft = { orderIds:[], trainId:null, stops:[], load:[] };
    state.selectedOrder = null;
    notify('已发车 · ' + e.stops.length + ' 站 / ' + e.km + ' km · 装 ' + e.units + ' 单位');
    emit();
  }
  function launch(e,loco,lineId) {
    state.cash -= e.cost;
    ops.record('dispatch','发车 ' + loco.name,-e.cost,lineId);
    if (!e.industry) e.load.forEach(function (l) { station(l.from).stock -= l.units; });
    var trip = { id:'P' + (++uid), industry:!!e.industry, trainId:loco.id, lineId:lineId, stops:e.stops.slice(), load:e.load.slice(),
      progress:0, km:e.km, route:e.route, intervals:e.intervals, etaMonth:e.etaMonth,
      cost:e.cost, revenue:e.revenue, delivered:{}, tollLog:[], nextVisit:0, paidTolls:0 };
    visitStops(trip,0);
    state.trips.push(trip);
    loco.status = 'running'; loco.tripId = trip.id; loco.progress = 0; loco.phase = 0;
  }
  function cancelTrip(id) {
    if (state.finished) return;
    var t = null;
    for (var i = 0; i < state.trips.length; i++) if (state.trips[i].id === id) { t = state.trips[i]; break; }
    if (!t) return;
    if (t.industry) { notify('工业班列请在货场暂停，返站后可释放列车',true); return; }
    var loco = fleetById(t.trainId);
    if (loco) { loco.status = 'idle'; loco.tripId = null; loco.progress = 0; }
    state.trips = state.trips.filter(function (x) { return x.id !== id; });
    notify('已取消出车，装载货物丢弃', true);
    emit();
  }

  // 经过时锁定过路费收款方，卸货时按当前归属分成。重访同站按实际次数计算。
  function visitStops(t, travelled) {
    var r = t.route;
    while (t.nextVisit < r.passed.length && r.passedKm[t.nextVisit] <= travelled + 1e-8) {
      var i = t.nextVisit++, id = r.passed[i], count = contest.visit(id);
      var rent = rentFor(id,0,count);
      if (rent.toll) t.tollLog.push({ city:id, owner:rent.owner, amount:rent.toll, month:state.month, visit:i });
      t.load.forEach(function (l) {
        if (r.stopVisit[l.dropIndex] === i) l.useCount = count;
      });
    }
  }
  function settleTolls(t, through, items) {
    while (t.paidTolls < t.tollLog.length && t.tollLog[t.paidTolls].visit <= through) {
      var fee = t.tollLog[t.paidTolls++];
      contest.pay(fee.owner, fee.city, fee.amount, 'toll', items,t.lineId);
    }
  }
  function tickTrains(items,completed) {
    var tr = train(state.train), dpm = 600 * tr.speed, done = [];
    state.trips.forEach(function (t) {
      t.progress = Math.min(1, t.progress + dpm / t.route.km);
      var loco = fleetById(t.trainId);
      if (loco) { loco.progress = t.progress; loco.phase = t.progress; }
      var travelled = t.progress * t.route.km;
      visitStops(t, travelled);
      t.load.forEach(function (l, li) {
        if (t.delivered[li] || travelled + 1e-8 < t.route.stopKm[l.dropIndex]) return;
        t.delivered[li] = 1;
        settleTolls(t,t.route.stopVisit[l.dropIndex],items);
        if (t.industry) {
          industry.unload(t,l);
          if (l.sale) {
            var market = rentFor(l.city,N.products[l.cargo].price*l.units,l.useCount);
            contest.pay(market.owner,l.city,market.share,'share',items,t.lineId);
          }
          return;
        }
        var d = demandById(l.orders[0]);
        if (!d) return;
        var qtyBefore = d.qty, got = Math.min(qtyBefore, l.units);
        var pay = Math.round(d.reward * got / qtyBefore);
        d.qty -= got; d.reward -= pay;
        state.cash += pay;
        items.push({ type:'delivery',lineId:t.lineId,label:'交付 ' + N.cargo[l.cargo].short + ' ×' + got + ' @' + station(l.city).name, value:pay });
        var rate = rentFor(l.city,pay,l.useCount);
        contest.pay(rate.owner,l.city,rate.share,'share',items,t.lineId);
        if (d.qty <= 0) {
          var st = station(l.city);
          st.demands = st.demands.filter(function (x) { return x.id !== d.id; });
        }
      });
      if (t.progress >= 1) {
        settleTolls(t,Infinity,items);
        if (t.industry) industry.returned(t);
        if (t.lineId) completed.push({lineId:t.lineId, stops:t.stops, km:t.km, trainId:t.trainId});
        done.push(t.id);
      }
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
      if (!s.singleLine || !canStart(s)) return;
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
        singleLine:!!s.singleLine, onRail:!!(N.rail && N.rail.point(s.id)),
        canStart:canStart(s), importance:s.importance || 0 });
    });
    return out.sort(function (a, b) {
      if ((a.name === k) !== (b.name === k)) return a.name === k ? -1 : 1;
      return (b.singleLine ? 1 : 0) - (a.singleLine ? 1 : 0) || a.importance - b.importance;
    }).slice(0, limit || 8);
  }
  function customBaseFor(s) {
    return { id:'custom', name:s.name, title:'自选小站', icon:'▣',
      lon:s.lon, lat:s.lat, stationId:s.id,
      desc:'以 ' + s.name + ' 为基地开局，无额外加成。', buff:{},
      lines:['开局：仅 ' + s.name + ' 一座城，其余要买','无额外加成','按距离逐站解锁'] };
  }
  function init(baseId,difficulty) {
    var b;
    if (baseId && N.realById[baseId]) b = customBaseFor(N.realById[baseId]);
    else if (baseId && station(baseId) && N.real.length) b = customBaseFor(homeStation(station(baseId)));
    else if (!baseId && state && state.base && state.base.id === 'custom') b = state.base;
    else b = base(baseId || (state && state.base ? state.base.id : N.bases[0].id));
    var buff = b.buff || {};
    difficulty = difficulty || (!baseId && state && state.difficulty);
    state = {
      base: b,
      difficulty:difficulty === 'close' || difficulty === 'intense' ? difficulty : 'standard',
      building:{}, lines:[], suggestion:null,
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
      ledger:null, ledgers:[]
    };
    uid = 0; demandUid = 0;
    ops = N.createOperations(state,{plan:buildPlan, launch:launch, source:sourceFor, cityPrice:cityPrice,
      canExpand:canExpand, emit:emit, notify:notify});
    industry = N.createIndustry(state,{launch:launch,cost:freightCost,emit:emit,invest:ops.invest,
      record:ops.record,expansionSource:ops.expansionSource});
    state.home = state.cities[0];
    startContest();
    emit();
  }
  function seedCity(id) {
    var s = station(id), cd = candidateDemand(s);
    s.demands.push({ id:(s.owner === 'player' ? 'D' + (++demandUid) : 'A' + (++aiDemandUid)),
      cargo:cd.cargo, qty:cd.qty, due:state.month + 5,
      reward:Math.round(cd.qty * N.cargo[cd.cargo].price * 8), city:id });
  }
  function startContest() {
    aiDemandUid = 0;
    N.real.concat(N.stations).forEach(function (s) {
      if (s.defaultProduce) s.produce = s.defaultProduce;
      s.owner = null; s.stock = s.stockCap; s.demands = [];
    });
    contest = N.createContest(state, { station:station, homeStation:homeStation, canStart:canStart,
      geoKm:geoKm, canExpand:canExpand, direction:direction, byDirection:byDirection,
      cityPrice:cityPrice, netWorth:netWorth, candidateDemand:candidateDemand, seedCity:seedCity, invest:ops.invest });
    generateDemands(true);
  }
  // GTFS 站点异步加载完成后，把开局兜底的演示枢纽换成真实基地站点（仍只有一座城）
  function ensureNational() {
    if (!state || !N.real.length) return;
    if (state.citySpent || Object.keys(state.building).length || state.trips.length) return;
    if (N.realById[state.cities[0]]) return;
    var home = homeStation(state.base);
    if (!home) return;
    state.cities = [home.id];
    state.home = home.id;
    state.selectedOrder = null;
    state.draft.orderIds = [];
    state.draft.stops = [];
    demandUid = 0;
    startContest();
    emit();
  }

  function acquire(id,type) {
    if (state.finished || stationAvailable(id)) return false;
    var c = cityCandidates().filter(function (x) { return x.id === id; })[0];
    if (!c || type !== c.type) { notify('该站不在可交易范围内', true); return false; }
    if (c.cooldown) { notify('该站还需 ' + c.cooldown + ' 个月才能买断',true); return false; }
    if (state.cash < c.price) { notify('资金不足，需要 ' + c.price, true); return false; }
    if (!contest.buy(c)) return false;
    ops.invest(({buy:'建设 ',takeover:'买断 ',redeem:'赎回 '})[type] + c.name,-c.price);
    if (type === 'buy') {
      notify(c.name + ' 开工 · 下月通车');
    } else notify(state.events[0].message);
    emit();
    return true;
  }
  function buyCity(id) { return acquire(id,'buy'); }
  function takeover(id) { return acquire(id,'takeover'); }
  function redeem(id) { return acquire(id,'redeem'); }
  function buyTrain(id) {
    if (state.finished) return;
    if (trainIndex(id) <= trainIndex(state.train)) return;
    var tr = train(id);
    if (state.cash < tr.price) { notify('资金不足，需要 ' + tr.price, true); return; }
    state.cash -= tr.price; state.train = id;
    ops.invest('车型换代 ' + tr.name,-tr.price);
    state.fleet.forEach(function (t) { t.name = tr.name + ' ' + t.id.slice(1); });
    notify('车辆换代：' + tr.name + ' · 全部列车 ' + tr.haul + ' 节、速度 ×' + tr.speed);
    emit();
  }
  // 复线 / 区间容量升级暂不开放，只在列车列表里提供购入列车
  function facilityList() {
    return [
      { key:'locomotive', name:'购入一列列车', desc:'并行订单数 +1 · 现有 ' + state.fleet.length + ' 列', price:locomotivePrice(), enabled:true }
    ];
  }
  function buyFacility(key) {
    if (state.finished) return;
    var f = facilityList().filter(function (x) { return x.key === key; })[0];
    if (!f || !f.enabled) return;
    if (state.cash < f.price) { notify('资金不足，需要 ' + f.price, true); return; }
    state.cash -= f.price;
    ops.invest(f.name,-f.price);
    if (key === 'locomotive') {
      var id = addLocomotive();
      if (state.draft.orderIds.length && !state.draft.trainId) state.draft.trainId = id;
    }
    if (key === 'capacity') { state.capacity++; state.capacityUp++; }
    notify(f.name + ' 完成');
    emit();
  }
  function netWorth(company) {
    var a = company || state;
    var building = a === state ? Object.keys(a.building).reduce(function (s,id) { return s+a.building[id].price; },0) : 0;
    return a.cash + (a === state ? train(state.train).price + industry.worth() : 0) + a.fleet.length * 1200 + (a.citySpent + building) * 0.8;
  }

  // 月度结算：产出 → 玩家推进/交付 → 需求刷新 → AI 执行预告 → 维护、排名及下一期预告。
  function advance() {
    if (!state || state.finished) return;
    contest.beginMonth();
    var items = ops.items(), completed = [];
    state.discovered.forEach(function (id) {
      var s = station(id);
      if (s.produce) s.stock = Math.min(s.stockCap, s.stock + s.rate);
    });
    ops.runLines();
    industry.beginMonth();
    tickTrains(items,completed);
    industry.produce();
    var expired = 0;
    state.discovered.forEach(function (id) {
      var s = station(id), before = s.demands.length;
      // 截止月仍可完成交付，交付结算后清掉余单，避免下月继续接过期单。
      s.demands = s.demands.filter(function (d) { return d.due > state.month; });
      if (s.owner === 'player') expired += before - s.demands.length;
    });
    if (expired) items.push({ label:'到期未完成需求 ' + expired + ' 条', value:0 });
    contest.complete();
    generateDemands(false);
    state.ai.forEach(function (a) { generateDemands(false,a); });
    contest.turn();
    contest.clearUses();
    state.draft.orderIds = state.draft.orderIds.filter(function (id) { return demandById(id); });
    if (!demandById(state.selectedOrder)) state.selectedOrder = state.draft.orderIds[0] || null;
    if (!state.draft.orderIds.length) state.draft.stops = [];
    state.ledger = ops.closeMonth();
    state.ledger.completed = completed;
    state.ledgers.push(state.ledger);
    state.month++;
    contest.endMonth();
    var total = state.ledger.total;
    notify('第 ' + (state.month - 1) + ' 月结算 · 净利 ' + (total >= 0 ? '+' : '') + total);
    emit();
  }

  // 回到基地选择页：清空全部对局状态（不 emit，避免渲染层读到 null）
  function clear() {
    state = null; contest = null; ops = null; industry = null; uid = 0; demandUid = 0;
  }

  global.Game = {
    init: init, clear: clear, onChange: onChange, emit: emit, ensureNational: ensureNational,
    get state() { return state; },
    get industry() { return industry; },
    station: station, train: train, trainIndex: trainIndex, base: base,
    kmBetween: kmBetween, graph: graph, pathBetween: pathBetween, intervalsOf: intervalsOf,
    stationAvailable: stationAvailable, cityCandidates: cityCandidates, byDirection: byDirection,
    adjacent:function (a,b) { return canExpand(a,b,40); },
    usedCapacity: usedCapacity, fleetById: fleetById, trainMaintenance:trainMaintenance,
    allDemands: allDemands, demandById: demandById,
    acceptOrder: acceptOrder, removeOrder: removeOrder, selectOrder: selectOrder, setDraftTrain: setDraftTrain,
    addVia:addVia, removeVia:removeVia, estimate: estimate, dispatch: dispatch, cancelTrip: cancelTrip,
    buyCity: buyCity, buyTrain: buyTrain, buyFacility: buyFacility, facilityList: facilityList,
    actor:actor, ownerOf:ownerOf, takeoverPrice:takeoverPrice, takeover:takeover, redeem:redeem,
    rentFor:rentFor, ranking:function () { return contest.ranking(); },
    saveLine:function (config) { return ops.saveLine(config); },
    manageLine:function (id,action) { return ops.manageLine(id,action); },
    available:function (t) { return ops.available(t); },
    outstanding:function (d) { return ops.outstanding(d); },
    netWorth: netWorth, advance: advance, reset: init,
    nearestSingleStation: nearestSingleStation, searchStations: searchStations, initStation: init
  };
})(window);
