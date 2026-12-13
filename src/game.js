/* 经营核心：订单驱动 + 确定性需求，无骰子、无随机否决 */
(function (global) {
  'use strict';

  var N = global.NETWORK, TT = N.timetable;
  var listeners = [];
  var state = null, contest = null, ops = null, industry = null, aiDemandUid = 0;
  var uid = 0, demandUid = 0;

  // 经营只可逐站扩张，列车则可以穿过尚未购买的站点。
  var UNLOCK_RANGE_KM = 150;   // 一次可解锁的最远距离（从任意已解锁站点算起）
  var STATION_DAILY = 15;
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
      if (state.cities.length === 1 && state.base.firstSource) {
        var preferred = Number(y.id === state.base.firstSource) - Number(x.id === state.base.firstSource);
        if (preferred) return preferred;
      }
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
      industry.refreshStorage();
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
      status:'idle', tripId:null, progress:0, phase:'idle' });
    return id;
  }
  function locomotivePrice() { return 1600 + state.fleet.length * 600; }
  function trainMaintenance(model) { return 200 + train(model || state.train).haul * 40; }
  function maintenance(extraCities,extraTrains) {
    return (state.cities.length + (extraCities || 0)) * STATION_DAILY +
      (state.fleet.length + (extraTrains || 0)) * trainMaintenance();
  }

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
    var first = candidates.filter(function (c) { return c.id === state.base.firstSource; })[0];
    if (first) cargo = first.produce;
    if (!cargo) return;
    var qty = 2 + hash('starterQty:' + home.id) % 2;
    var reward = Math.round(qty * N.cargo[cargo].price * 8);
    home.demands.push({ id:'D' + (++demandUid), cargo:cargo, qty:qty, due:state.day + 5,
      reward:first ? Math.max(500,reward) : reward, guaranteed:!!first, city:home.id });
  }
  // 确定性需求：按 day + 站点 id 哈希派生，不用 Math.random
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
      var seed = state.day + ':' + k + ':' + cities.length + ':' + cities.join(',');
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
      var due = state.day + lead;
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
  function estimateRent(out) {
    var route = out.route, counts = {}, payees = {}, visits = [], booked = {};
    // 同站同日按实际经过时刻排序，已发车的列车在同一时刻优先。
    state.trips.forEach(function (t) {
      for (var j=t.nextVisit; j<t.route.passed.length && t.schedule.visits[j]<=out.schedule.end+TT.EPS; j++) {
        var at = t.schedule.visits[j], key = TT.dueDay(at)+'|'+t.route.passed[j];
        (booked[key] || (booked[key] = [])).push(at);
      }
    });
    route.passed.forEach(function (id,i) {
      var at = out.schedule.visits[i], day = i ? TT.dueDay(at) : state.day;
      var key = day + '|' + id, pending = 0;
      if (counts[key] === undefined) counts[key] = day === state.day ? contest.uses()[id] || 0 : 0;
      if (booked[key]) booked[key].forEach(function (when) { if (when<=at+TT.EPS) pending++; });
      visits[i] = ++counts[key] + pending;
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
      revenue:0, cost:0, profit:0, duration:0, etaDays:0, toll:0, share:0, payees:{},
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
    // 背包分配：先给每条订单 1 节保证多货种混装，再把剩余车厢按截止日顺序补齐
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
    loads.forEach(function (l) {
      l.pickup = stops.indexOf(l.from);
      l.dropIndex = stops.lastIndexOf(l.city);
    });
    // 先固定去程装卸下标，再把原途经站逆序接回货源。
    if (draft.roundTrip) stops = stops.concat(stops.slice(0,-1).reverse());
    for (var j = 1; j < stops.length; j++) {
      if (!N.rail.connected(stops[j - 1], stops[j])) {
        out.reason = station(stops[j - 1]).name + ' → ' + station(stops[j]).name + ' 无可用铁路路径';
        return out;
      }
    }
    var route = N.rail.route(stops);
    if (!route || !route.km) { out.reason = '线网不连通，无法发车'; return out; }
    var km = route.km;
    out.load = loads; out.stops = stops; out.route = route; out.km = Math.round(km);
    out.units = loads.reduce(function (s, l) { return s + l.units; }, 0);
    out.intervals = route.intervals;
    out.capOk = out.intervals.every(function (k) { return usedCapacity(k) + 1 <= state.capacity; });
    out.revenue = loads.reduce(function (s, l) { return s + Math.round(l.reward * l.units / l.qty); }, 0);
    out.schedule = TT.schedule(state,tr,stops,route,loads);
    estimateRent(out);
    // 保留最低计费里程，行驶和交付使用未取整的实际轨道里程。
    out.cost = freightCost(km);
    out.profit = out.revenue - out.cost - out.toll - out.share;
    out.duration = (out.schedule.end-out.schedule.start)/60;
    out.etaDays = TT.dueDay(out.schedule.end)-state.day+1;
    out.lateLoad = loads.filter(function (l,i) {
      return TT.dueDay(out.schedule.drops[i]) > Math.min(demandById(l.orders[0]).due,state.dayLimit);
    })[0] || null;
    var electricOk = !tr.electricOnly || state.cities.length >= 12;
    out.valid = true;
    if (!electricOk) { out.valid = false; out.reason = '动车组需要至少 12 个已解锁站点'; }
    else if (TT.dueDay(out.schedule.end) > state.dayLimit) { out.valid = false; out.reason = '赛期内无法跑完全程'; }
    else if (out.lateLoad) { out.valid = false; out.reason = '无法按期卸货'; }
    else if (!out.capOk) { out.valid = false; out.reason = '区间已满，等占用该区间的列车跑完全程后再发车'; }
    else if (state.cash < out.cost) { out.valid = false; out.reason = '资金不足，发车需要 ' + out.cost; }
    else if (out.profit <= 0) { out.valid = false; out.reason = '该趟预计亏损，换个订单组合'; }
    return out;
  }
  function estimate() {
    var e = buildPlan(state.draft);
    if (e.valid) {
      e.maintenance = maintenance();
      // 只合并今天已经发生的经营收支和本趟。跨日订单不提前计收入。
      if (e.etaDays === 1) e.dayProfit = ops.items().reduce(function (sum,item) {
        return item.type === 'capital' ? sum : sum + item.value;
      }, e.profit - e.maintenance);
    }
    return e;
  }
  function modelCost(km,tr,buff) {
    return Math.round(Math.max(24, km) * tr.costKm * 0.9 * (1 + tr.haul * 0.05) * (buff.cost || 1));
  }
  function freightCost(km) {
    return modelCost(km,train(state.train),state.base.buff);
  }

  function dispatch() {
    var e = estimate();
    if (!e.valid) { notify(e.reason, true); emit(); return; }
    launch(e,fleetById(state.draft.trainId),null);
    state.draft = { orderIds:[], trainId:null, stops:[], load:[] };
    state.selectedOrder = null;
    scheduleLines();
    notify('已发车 · ' + e.stops.length + ' 站 / ' + e.km + ' km · 装 ' + e.units + ' 单位');
    emit();
  }
  function launch(e,loco,lineId) {
    beginDay();
    state.cash -= e.cost;
    ops.record('dispatch','发车 ' + loco.name,-e.cost,lineId);
    if (!e.industry) e.load.forEach(function (l) { station(l.from).stock -= l.units; });
    var trip = { id:'P' + (++uid), industry:!!e.industry, trainId:loco.id, lineId:lineId, stops:e.stops.slice(), load:e.load.slice(),
      schedule:e.schedule, progress:0, km:e.km, route:e.route, intervals:e.intervals, etaDays:e.etaDays,
      cost:e.cost, revenue:e.revenue, delivered:{}, tollLog:[], nextVisit:0, paidTolls:0 };
    visitStops(trip,TT.now(state));
    state.trips.push(trip);
    state.running = true;
    loco.status = 'running'; loco.tripId = trip.id; loco.progress = 0;
    loco.phase = e.schedule.phases[0].phase;
  }
  function releaseTrain(id) {
    var loco = fleetById(id);
    loco.status = 'idle'; loco.tripId = null; loco.progress = 0; loco.phase = 'idle';
    loco.name = train(state.train).name + ' ' + loco.id.slice(1);
  }
  function cancelTrip(id) {
    if (state.finished) return;
    var t = null;
    for (var i = 0; i < state.trips.length; i++) if (state.trips[i].id === id) { t = state.trips[i]; break; }
    if (!t) return;
    if (t.lineId) { notify('请暂停线路，返站后可释放列车',true); return; }
    settleTolls(t,Infinity,ops.items());
    releaseTrain(t.trainId);
    state.trips = state.trips.filter(function (x) { return x.id !== id; });
    scheduleLines();
    if (!hasWork()) state.running = false;
    notify('已取消出车，装载货物丢弃', true);
    emit();
  }

  // 经过时锁定过路费收款方，卸货时按当前归属分成。重访同站按实际次数计算。
  function visitStops(t,time) {
    var r = t.route;
    while (t.nextVisit < r.passed.length && t.schedule.visits[t.nextVisit] <= time+TT.EPS) {
      var i = t.nextVisit++, id = r.passed[i], count = contest.visit(id);
      var rent = rentFor(id,0,count);
      if (rent.toll) t.tollLog.push({ city:id, owner:rent.owner, amount:rent.toll, day:state.day, visit:i });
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
  function pruneDraft() {
    state.draft.orderIds = state.draft.orderIds.filter(function (id) { return demandById(id); });
    if (!demandById(state.selectedOrder)) state.selectedOrder = state.draft.orderIds[0] || null;
    if (!state.draft.orderIds.length) state.draft.stops = [];
  }
  function tickTrains(time) {
    var items = ops.items(), changed = false;
    state.trips.forEach(function (t) {
      var loco = fleetById(t.trainId);
      var phase = TT.phaseAt(t.schedule,time);
      loco.phase = phase ? phase.phase : 'done';
      t.progress = TT.progress(t,time,phase);
      loco.progress = t.progress;
      visitStops(t,time);
      t.load.forEach(function (l, li) {
        if (t.delivered[li] || time+TT.EPS < t.schedule.drops[li]) return;
        changed = true;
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
        state.todayGross += pay;
        items.push({ type:'delivery',lineId:t.lineId,label:'交付 ' + N.cargo[l.cargo].short + ' ×' + got + ' @' + station(l.city).name, value:pay });
        var rate = rentFor(l.city,pay,l.useCount);
        contest.pay(rate.owner,l.city,rate.share,'share',items,t.lineId);
        if (d.qty <= 0) {
          var st = station(l.city);
          st.demands = st.demands.filter(function (x) { return x.id !== d.id; });
        }
      });
    });
    state.trips = state.trips.filter(function (t) {
      if (time+TT.EPS < t.schedule.end) return true;
      changed = true;
      settleTolls(t,Infinity,items);
      if (t.industry) industry.returned(t);
      state.completed.push({lineId:t.lineId,stops:t.stops,km:t.km,trainId:t.trainId,minute:state.minute});
      releaseTrain(t.trainId);
      return false;
    });
    if (changed) pruneDraft();
    return changed;
  }

  // 四个地理范围互斥，中部站点仍可通过搜索开局。
  function startRegion(s) {
    if (s.lon < 105) return 'west';
    if (s.lat >= 39) return 'north';
    if (s.lat <= 28) return 'south';
    if (s.lon >= 115) return 'east';
    return null;
  }
  // 用恢复后的产出和实际相邻轨道里程筛选。首厂只需基地和首单货源站。
  function starterSource(s,region) {
    var found = null, shortest = Infinity, buff = region==='custom' ? {} : base(region).buff;
    s.neighbors.forEach(function (i) {
      var t = N.real[i], km = s.neighborKm[t.id];
      if (km >= shortest || !N.isStarterNeighbor(t,km) || !canExpand(s,t,1) ||
          s.defaultProduce === t.defaultProduce) return;
      var cost = modelCost(2*km,train('diesel'),buff);
      if (!N.starterFactory(s.defaultProduce,t.defaultProduce,cost,2*STATION_DAILY + trainMaintenance('diesel'))) return;
      found = t.id; shortest = km;
    });
    return found;
  }
  function startingBases(seed, previous) {
    if (!N.rail || !N.real.length) return [];
    var pools = {east:[], south:[], west:[], north:[]}, choices = [], sources = {};
    N.real.forEach(function (s) {
      var region = startRegion(s);
      if (!region || s.tier !== 3 || !s.singleLine || isHubStation(s)) return;
      var source = starterSource(s,region);
      if (source) { sources[s.id] = source; pools[region].push(s); }
    });
    N.bases.forEach(function (b, i) {
      var anchor = homeStation(b);
      var pool = pools[b.id].filter(function (s) { return N.rail.connected(anchor.id,s.id); });
      if (!pool.length) return;
      if (previous && pool.length > 1) {
        pool = pool.filter(function (s) {
          return !previous.some(function (p) { return p.stationId === s.id; });
        });
      }
      var s = pick(pool,seed + ':' + b.id);
      choices.push({ id:b.id, stationId:s.id, firstSource:sources[s.id], name:s.name, lon:s.lon, lat:s.lat,
        title:DIRS[i] + '部小站', icon:b.icon, buff:b.buff,
        lines:['开局仅有 ' + s.name + ' 一站',b.lines[1],b.lines[2]] });
    });
    return choices;
  }
  function searchStations(keyword, limit) {
    var k = String(keyword || '').trim();
    if (!k || !N.real.length) return [];
    var out = [];
    N.real.forEach(function (s) {
      if (s.name.indexOf(k) < 0) return;
      out.push({ id:s.id, name:s.name, lon:s.lon, lat:s.lat,
        singleLine:!!s.singleLine, onRail:!!(N.rail && N.rail.point(s.id)),
        canStart:canStart(s), nearbyFactory:!!starterSource(s,'custom'), importance:s.importance || 0 });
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
  // 推荐卡直接带入本批抽中的站点和区域加成，站名搜索与调试入口仍按 id 开局。
  function init(start,difficulty) {
    var b;
    if (start && start.stationId) b = start;
    else if (start && N.realById[start]) b = customBaseFor(N.realById[start]);
    else if (start && station(start) && N.real.length) b = customBaseFor(homeStation(station(start)));
    else if (!start && state) b = state.base;
    else b = base(start);
    var buff = b.buff || {};
    difficulty = difficulty || (!start && state && state.difficulty);
    state = {
      base: b,
      difficulty:difficulty === 'close' || difficulty === 'intense' ? difficulty : 'standard',
      lines:[], suggestion:null,
      cash: 10000 + (buff.cash || 0),
      day:1, minute:0, running:false, speed:1, dayStarted:false, completed:[], todayGross:0,
      cities: initialCities(b),
      home: null,
      citySpent: 0,
      train: 'diesel',
      capacity: 4 + (buff.capacity || 0),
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
      beginDay:beginDay,record:ops.record,expansionSource:ops.expansionSource});
    state.home = state.cities[0];
    startContest();
    emit();
  }
  function seedCity(id) {
    var s = station(id), cd = candidateDemand(s);
    s.demands.push({ id:(s.owner === 'player' ? 'D' + (++demandUid) : 'A' + (++aiDemandUid)),
      cargo:cd.cargo, qty:cd.qty, due:state.day + 5,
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
    if (state.citySpent || state.trips.length) return;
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
    if (c.cooldown) { notify('该站还需 ' + c.cooldown + ' 天才能买断',true); return false; }
    if (state.cash < c.price) { notify('资金不足，需要 ' + c.price, true); return false; }
    if (!contest.buy(c)) return false;
    ops.invest(({buy:'购站 ',takeover:'买断 ',redeem:'赎回 '})[type] + c.name,-c.price);
    notify(state.events[0].message);
    emit();
    return true;
  }
  function buyCity(id) { return acquire(id,'buy'); }
  function takeover(id) { return acquire(id,'takeover'); }
  function redeem(id) { return acquire(id,'redeem'); }
  function upgradeReason(id) {
    if (state.finished) return '本局已结束';
    var tr = train(id);
    if (!tr || trainIndex(id) <= trainIndex(state.train)) return '仅可更换更高等级车型';
    if (!state.fleet.length) return '请先购买列车';
    if (tr.electricOnly && state.cities.length < 12) return '需开通 12 站（已有 '+state.cities.length+'）';
    if (state.cash < tr.price) return '还差 ' + (tr.price-state.cash);
    return '';
  }
  function buyTrain(id) {
    var reason = upgradeReason(id);
    if (reason) { notify(reason,true); return false; }
    var tr = train(id);
    state.cash -= tr.price; state.train = id;
    ops.invest('车型换代 ' + tr.name,-tr.price);
    state.fleet.forEach(function (t) { if (t.status === 'idle') t.name = tr.name + ' ' + t.id.slice(1); });
    notify('车辆换代：' + tr.name + ' · 全部列车 ' + tr.haul + ' 节、' + tr.kmh + ' km/h，已出发列车本趟保持原车型');
    emit();
    return true;
  }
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
    var id = addLocomotive();
    if (state.draft.orderIds.length && !state.draft.trainId) state.draft.trainId = id;
    notify(f.name + ' 完成');
    emit();
  }
  function netWorth(company) {
    var a = company || state;
    return a.cash + (a === state ? train(state.train).price + industry.worth() : 0) + a.fleet.length * 1200 + a.citySpent * 0.8;
  }

  // 旧日账本和货场记录保留至新一天首次运行，日内不会重复重置。
  function beginDay() {
    if (state.dayStarted) return;
    state.dayStarted = true;
    contest.beginDay();
    industry.beginDay();
  }
  function closeDay() {
    var items = ops.items();
    industry.produce();
    state.discovered.forEach(function (id) {
      var s = station(id);
      if (s.produce) s.stock = Math.min(s.stockCap, s.stock+s.rate);
    });
    var expired = 0;
    state.discovered.forEach(function (id) {
      var s = station(id), before = s.demands.length;
      // 截止日仍可完成交付，交付结算后清掉余单，避免次日继续接过期单。
      s.demands = s.demands.filter(function (d) { return d.due > state.day; });
      if (s.owner === 'player') expired += before - s.demands.length;
    });
    if (expired) items.push({ label:'到期未完成需求 ' + expired + ' 条', value:0 });
    generateDemands(false);
    state.ai.forEach(function (a) { generateDemands(false,a); });
    contest.turn();
    contest.clearUses();
    pruneDraft();
    state.ledger = ops.closeDay();
    state.ledger.completed = state.completed;
    state.completed = []; state.todayGross = 0;
    state.ledgers.push(state.ledger);
    state.day++; state.minute = 0; state.dayStarted = false;
    ops.checkOrders();
    contest.endDay();
    var total = state.ledger.total;
    notify('第 ' + (state.day - 1) + ' 日结算 · 净利 ' + (total >= 0 ? '+' : '') + total);
  }
  function scheduleLines() {
    ops.runLines();
    industry.runLines();
  }
  function hasWork() {
    return state.trips.length || state.lines.some(function (l) { return !l.paused && l.waitStock; }) ||
      state.freight.some(function (f) { return !f.paused && !f.blocked && !f.stocked; });
  }

  // 只在经过站、卸货、返站或日界处切分。即使一次跳过数小时，返站也能立即续发。
  function advanceMinutes(minutes,live) {
    if (!state || state.finished || !(minutes>0) || !isFinite(minutes) || (live && !state.running)) return;
    var end = TT.now(state)+minutes, dirty = false, running = state.running;
    while (!state.finished && TT.now(state) < end-TT.EPS) {
      if (!state.dayStarted) {
        beginDay(); scheduleLines();
        dirty = true;
      }
      var midnight = state.day*TT.DAY, time = Math.min(end,midnight);
      state.trips.forEach(function (t) {
        time = Math.min(time,t.schedule.end);
        if (t.nextVisit < t.route.passed.length) time = Math.min(time,t.schedule.visits[t.nextVisit]);
        t.schedule.drops.forEach(function (drop,i) {
          if (!t.delivered[i]) time = Math.min(time,drop);
        });
      });
      state.minute = time-(state.day-1)*TT.DAY;
      var changed = tickTrains(time);
      if (time+TT.EPS >= midnight) {
        closeDay(); dirty = true;
      } else if (changed) {
        scheduleLines(); dirty = true;
      }
      if (state.finished || ((changed || !state.dayStarted) && !hasWork())) {
        state.running = false;
        if (live) break;
      }
    }
    if (!running && !live) state.running = false;
    if (dirty || running !== state.running) emit();
  }
  function advance() {
    if (state && !state.finished) advanceMinutes(TT.DAY-state.minute);
  }
  function setRunning(on) {
    if (!state || state.finished) return;
    state.running = !!on;
    if (on) { beginDay(); scheduleLines(); }
    emit();
  }
  function changeSpeed() {
    if (!state || state.finished) return;
    state.speed = state.speed === 1 ? 4 : state.speed === 4 ? 16 : state.speed === 16 ? 64 : 1;
    emit();
  }
  function tick(seconds) {
    if (state && state.running) advanceMinutes(seconds*state.speed,true);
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
    maintenance:maintenance,upgradeReason:upgradeReason,
    allDemands: allDemands, demandById: demandById,
    acceptOrder: acceptOrder, removeOrder: removeOrder, selectOrder: selectOrder, setDraftTrain: setDraftTrain,
    addVia:addVia, removeVia:removeVia, estimate: estimate, dispatch: dispatch, cancelTrip: cancelTrip,
    buyCity: buyCity, buyTrain: buyTrain, buyFacility: buyFacility, facilityList: facilityList,
    actor:actor, ownerOf:ownerOf, takeoverPrice:takeoverPrice, takeover:takeover, redeem:redeem,
    rentFor:rentFor, ranking:function () { return contest.ranking(); },
    saveLine:function (config) { return ops.saveLine(config); },
    manageLine:function (id,action,orderId) { return ops.manageLine(id,action,orderId); },
    linePlan: function (line,orderId) { return ops.linePlan(line,orderId,true); },
    lineOrders: function (line) { return ops.lineOrders(line); },
    available:function (t) { return ops.available(t); },
    outstanding:function (d) { return ops.outstanding(d); },
    tripTimeline:function (t) { return TT.visual(t,TT.now(state)); },
    netWorth:netWorth, advance:advance, advanceMinutes:advanceMinutes, tick:tick,
    setRunning:setRunning, changeSpeed:changeSpeed, reset:init,
    startingBases:startingBases, searchStations: searchStations, initStation: init
  };
})(window);
