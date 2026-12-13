/* 订单找货、固定线路与每日账本。派车统一复用 Game 的配载、区间与租费规则。 */
(function (global) {
  'use strict';
  var N = global.NETWORK;
  N.createOperations = function (st,rules) {
    var G = global.Game, journal = [], opening = st.cash, lineUid = 0;
    function record(type,label,value,lineId) {
      journal.push({type:type,label:label,value:value,lineId:lineId || null});
    }
    function invest(label,value) { record('capital',label,value); }
    function outstanding(d) {
      var qty = d.qty;
      st.trips.forEach(function (t) {
        t.load.forEach(function (l,i) {
          if (!t.delivered[i] && l.orders[0] === d.id) qty -= l.units;
        });
      });
      return Math.max(0,qty);
    }

    // 以购站费为边权，从当前可购邻站搜索，逐站解锁不消耗天数。
    function expansionSources(cargo,city,limit) {
      var queue = [], best = {}, found = [];
      function push(id,path,price) {
        if (best[id] !== undefined && best[id] <= price) return;
        best[id] = price;
        queue.push({id:id,path:path.concat(id),price:price});
      }
      G.cityCandidates().forEach(function (c) {
        if (c.type === 'buy') push(c.id,[c.fromId],c.price);
      });
      // 只比较建设成本最低的几处货源，每个预估均按实际轨道里程与车厢数计算。
      while (queue.length && found.length < limit) {
        queue.sort(function (a,b) { return b.price-a.price || (a.id < b.id ? 1 : -1); });
        var x = queue.pop(), s = G.station(x.id);
        if (best[x.id] !== x.price) continue;
        if (s.produce === cargo && s.stock && N.rail.connected(s.id,city)) {
          found.push(x);
          continue;
        }
        s.neighbors.forEach(function (idx) {
          var to = N.real[idx];
          if (to.owner || !rules.canExpand(s,to,st.cities.length + x.path.length - 1)) return;
          push(to.id,x.path,x.price + rules.cityPrice(s.neighborKm[to.id],'player',to.tier));
        });
      }
      return found;
    }
    function suggest(d,now,current) {
      if (!d || st.finished || !N.rail || !outstanding(d)) return null;
      var single = {orderIds:[d.id],stops:[]};
      if (current && current.profit > 0 && now.owner === 'player') return null;
      var found = expansionSources(d.cargo,d.city,8).filter(function (x) {
        var e = rules.plan(single,G.station(x.id),true);
        if (!e.route || (current && (e.route.km >= current.route.km || e.profit <= current.profit))) return false;
        x.profit = e.profit; x.km = e.km; x.units = e.units;
        x.arrival = st.day + e.etaDays - 1;
        x.late = x.arrival > d.due || x.arrival > st.dayLimit;
        x.orderId = d.id; x.cargo = d.cargo;
        x.before = current ? current.profit : null;
        return true;
      });
      found.sort(function (a,b) {
        return Number(a.late)-Number(b.late) || Number(a.profit <= 0)-Number(b.profit <= 0) ||
          (d.guaranteed ? Number(b.id===st.base.firstSource)-Number(a.id===st.base.firstSource) : 0) ||
          (d.id === 'D1' ? a.path.length-b.path.length : 0) ||
          (a.price-a.profit)-(b.price-b.profit) || a.km-b.km;
      });
      return found[0] || null;
    }

    // 单笔订单按实际派车规则预览。只保留展示用的数字，不在需求板里保留整条轨道几何。
    function orderHint(d,idle) {
      var left = outstanding(d);
      if (!left) return {kind:'moving',left:0};
      var source = rules.source(d.cargo,d.city);
      var plan = source && rules.plan({orderIds:[d.id],stops:[]},source,true);
      var guide = suggest(d,source,plan);
      var hint = {left:left,source:source && source.id,guide:guide,profit:plan && plan.profit,
        units:plan && plan.units,reason:plan && plan.reason};
      if (plan && plan.valid && !plan.lateLoad) {
        hint.kind = idle ? 'ready' : st.fleet.length ? 'busy' : 'train';
      } else if (plan && plan.profit > 0 && !plan.valid && !plan.lateLoad) {
        hint.kind = 'blocked';
      } else if (guide && !guide.late && guide.profit > 0) {
        hint.kind = 'expand';
      } else if ((plan && plan.lateLoad) || (guide && guide.late)) {
        hint.kind = 'late';
      } else if (plan) {
        hint.kind = 'loss';
      } else {
        hint.kind = 'missing';
      }
      // 待命线路的专用车不计入空闲车，需求板仍应给玩家接续入口。
      st.lines.some(function (line) {
        if (!line.waiting || line.to !== d.city || line.cargo !== d.cargo) return false;
        var e = linePlan(line,d.id,true);
        if (!e.valid) return false;
        hint.resume = {lineId:line.id,from:line.from,units:e.units,profit:e.profit};
        return true;
      });
      return hint;
    }
    // 首单还留有空车厢时，只建议能同时按期交付、且不减少首单装载量的拼单。
    function extraLoad(hints) {
      var draft = st.draft;
      if (draft.orderIds.length !== 1 || draft.orderIds[0] !== 'D1' || draft.stops.length ||
          !hints.D1 || hints.D1.kind !== 'ready' || !draft.trainId) return null;
      var best = null;
      if (hints.D1.units >= G.train(st.train).haul) return null;
      Object.keys(hints).forEach(function (id) {
        if (id === 'D1' || hints[id].kind !== 'ready') return;
        var combined = rules.plan({trainId:draft.trainId,orderIds:['D1',id],stops:[]});
        if (!combined.valid || combined.lateLoad || combined.profit <= (best ? best.profit : hints.D1.profit)) return;
        var first = combined.load.filter(function (l) { return l.orders[0] === 'D1'; })[0];
        if (!first || first.units < hints.D1.units || combined.units <= first.units) return;
        best = {id:id,units:combined.units-first.units,profit:combined.profit};
      });
      return best;
    }
    function refreshOrders() {
      var hints = {}, idle = st.fleet.some(available);
      if (N.rail && !st.finished) {
        st.cities.forEach(function (id) {
          G.station(id).demands.forEach(function (d) { hints[d.id] = orderHint(d,idle); });
        });
        // 对手站点可能有数百座，只在玩家选中订单时做详细规划。
        var selected = G.demandById(st.selectedOrder);
        if (selected && !hints[selected.id]) hints[selected.id] = orderHint(selected,idle);
      }
      st.orderHints = hints;
      st.extraLoad = extraLoad(hints);
      st.suggestion = hints[st.selectedOrder] && hints[st.selectedOrder].guide || null;
    }

    function available(t) { return !!t && t.status === 'idle' && !t.lineId; }
    function failure(msg) { rules.notify(msg,true); return false; }
    function lineOrders(line) {
      var from = G.station(line.from), to = G.station(line.to);
      if (!from || !to) return [];
      return to.demands.filter(function (d) {
        return d.cargo === from.produce && d.due >= st.day && outstanding(d)>0;
      }).sort(function (a,b) { return a.due-b.due; });
    }
    function linePlan(line,orderId,preview,trainId) {
      return rules.plan({trainId:trainId,orderIds:[orderId],stops:line.via || [],roundTrip:true},
        G.station(line.from),preview);
    }
    function bindOrder(line,orderId) {
      line.orderId = orderId;
      line.waiting = !orderId; line.paused = !orderId; line.waitStock = false;
      if (!orderId) { line.status = '待接单 · 保留配车'; return; }
      st.draft.orderIds = st.draft.orderIds.filter(function (id) { return id !== orderId; });
      if (!st.draft.orderIds.length) st.draft.stops = [];
      if (st.selectedOrder === orderId) st.selectedOrder = st.draft.orderIds[0] || null;
    }
    function checkOrders() {
      st.lines.forEach(function (line) {
        if (line.waiting || G.demandById(line.orderId)) return;
        bindOrder(line,null);
        line.status = '订单已结束 · 待接单';
      });
    }
    function saveLine(config) {
      if (st.finished || !config || !N.rail) return false;
      var from = G.station(config.from), to = G.station(config.to), ids = config.trainIds || [];
      var via = (config.via || []).slice();
      if (!from || !to || !from.owner || !to.owner || from === to || !from.produce ||
          !N.rail.route([from.id].concat(via,to.id))) return failure('请选择铁路连通的不同装卸站');
      if (from.produce === to.produce) return failure('两站产出相同，目的站不会产生这种需求');
      if (!ids.length || ids.some(function (id,i) {
        return ids.indexOf(id) !== i || !available(G.fleetById(id));
      })) return failure('请选择未分配的空闲列车');
      var matches = lineOrders(config);
      var order = matches.filter(function (d) {
        return config.orderId ? d.id === config.orderId : st.draft.orderIds.indexOf(d.id) < 0;
      })[0];
      if (config.orderId && !order) return failure('该需求已失效或已全部在途');
      var line = {id:'L' + (++lineUid),from:from.id,to:to.id,cargo:from.produce,via:via,trainIds:ids.slice(),
        departures:0,profit:0,last:0};
      st.lines.push(line);
      ids.forEach(function (id) { G.fleetById(id).lineId = line.id; });
      if (ids.indexOf(st.draft.trainId) >= 0) st.draft.trainId = null;
      bindOrder(line,order && order.id);
      if (!st.draft.trainId && st.draft.orderIds.length) {
        var idle = st.fleet.filter(available)[0];
        st.draft.trainId = idle ? idle.id : null;
      }
      runLines();
      rules.emit();
      return line.id;
    }
    function manageLine(id,action,orderId) {
      var line = st.lines.filter(function (l) { return l.id === id; })[0];
      if (st.finished || !line) return false;
      if (action === 'remove') {
        if (st.trips.some(function (t) { return t.lineId === id; })) return failure('请先暂停，等在途列车到站后再解散');
        line.trainIds.forEach(function (tid) { G.fleetById(tid).lineId = null; });
        st.lines.splice(st.lines.indexOf(line),1);
      } else if (action === 'assign') {
        if (!line.waiting || !lineOrders(line).some(function (d) { return d.id === orderId; })) {
          return failure('请选择线路目的站仍需运送的同种货物');
        }
        bindOrder(line,orderId);
        runLines();
      } else if (action === 'toggle' && !line.waiting) {
        line.paused = !line.paused;
        if (line.paused) line.status = '暂停发车 · 保留配车';
        else runLines();
      } else return false;
      rules.emit();
      return true;
    }
    function runLines() {
      checkOrders();
      st.lines.forEach(function (line) {
        if (line.paused) return;
        var from = G.station(line.from), d = G.demandById(line.orderId);
        var reason = '运行中';
        line.waitStock = false;
        line.trainIds.forEach(function (id) {
          var t = G.fleetById(id);
          if (t.status !== 'idle' || !outstanding(d)) return;
          if (!from.stock) { line.waitStock = true; reason = '等待次日补货'; return; }
          var e = linePlan(line,d.id,false,id);
          if (!e.valid) { reason = e.reason; return; }
          rules.launch(e,t,line.id);
          line.departures++;
        });
        if (line.waitStock && !st.trips.length) st.running = true;
        line.status = d.id + ' · ' + (outstanding(d) ? reason+' · 待运 '+outstanding(d)+' 节' : '全部在途');
      });
    }

    // 发车成本在出发时已经扣现，结算只汇总。买车和站点交易单列现金流。
    function closeDay() {
      var unit = G.trainMaintenance();
      var maintain = G.maintenance();
      var stations = maintain - st.fleet.length * unit;
      record('maintain','站点维护 ×' + st.cities.length,-stations);
      if (st.fleet.length) record('maintain','列车维护 ×' + st.fleet.length,-st.fleet.length * unit);
      st.cash -= maintain;
      var totals = {}, total = 0;
      journal.forEach(function (x) {
        totals[x.type] = (totals[x.type] || 0) + x.value;
        if (x.type !== 'capital') total += x.value;
      });
      st.lines.concat(st.freight).forEach(function (line) {
        line.last = journal.reduce(function (sum,x) { return sum + (x.lineId === line.id ? x.value : 0); },
          -(line.trainIds ? line.trainIds.length : 1) * unit);
        line.profit = (line.profit || 0) + line.last;
      });
      st.profit += total;
      var ledger = {day:st.day,items:journal,gross:(totals.delivery || 0)+(totals.sale || 0),sales:totals.sale || 0,total:total,
        maintain:maintain,dispatch:Math.abs(totals.dispatch || 0),rent:Math.abs((totals.toll || 0)+(totals.share || 0)),
        capital:totals.capital || 0,opening:opening,closing:st.cash,change:st.cash-opening};
      journal = []; opening = st.cash;
      return ledger;
    }
    return {refreshOrders:refreshOrders,outstanding:outstanding,available:available,saveLine:saveLine,manageLine:manageLine,
      expansionSource:function (cargo,city) { return expansionSources(cargo,city,1)[0] || null; },
      runLines:runLines,checkOrders:checkOrders,lineOrders:lineOrders,linePlan:linePlan,items:function () { return journal; },record:record,invest:invest,closeDay:closeDay};
  };
})(window);
