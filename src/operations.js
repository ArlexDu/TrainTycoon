/* 订单找货、固定线路与月度账本。派车统一复用 Game 的配载、区间与租费规则。 */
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

    // 用建设费作边权，从所有可开工的邻站同时搜索，正在建设的第一段已付款。
    function suggest(d) {
      if (!d || st.finished || !N.rail || !outstanding(d)) return null;
      var single = {orderIds:[d.id],stops:[]};
      var now = rules.source(d.cargo,d.city);
      var current = now && rules.plan(single,now,true);
      if (current && current.profit > 0 && now.owner === 'player') return null;
      var queue = [], best = {}, found = [], examined = 0;
      function push(id,path,price,paid) {
        if (best[id] !== undefined && best[id] <= price) return;
        best[id] = price;
        queue.push({id:id,path:path.concat(id),price:price,paid:paid});
      }
      Object.keys(st.building).forEach(function (id) {
        var b = st.building[id];
        push(id,[b.fromId],0,b.price);
      });
      G.cityCandidates().forEach(function (c) {
        if (c.type === 'buy') push(c.id,[c.fromId],c.price,0);
      });
      // 只比较建设成本最低的几处货源，每个预估均按实际轨道里程与车厢数计算。
      while (queue.length && examined < 8) {
        queue.sort(function (a,b) { return b.price-a.price || (a.id < b.id ? 1 : -1); });
        var x = queue.pop(), s = G.station(x.id);
        if (best[x.id] !== x.price) continue;
        if (s.produce === d.cargo && s.stock && N.rail.connected(s.id,d.city)) {
          examined++;
          var e = rules.plan(single,s,true);
          if (e.route && (!current || (e.route.km < current.route.km && e.profit > current.profit))) {
            x.profit = e.profit; x.km = e.km; x.units = e.units;
            x.arrival = st.month + x.path.length - 1 + e.etaMonth - 1;
            x.late = x.arrival > d.due || x.arrival > st.monthLimit;
            x.orderId = d.id; x.cargo = d.cargo;
            x.before = current ? current.profit : null;
            found.push(x);
          }
          continue;
        }
        s.neighbors.forEach(function (idx) {
          var to = N.real[idx];
          if (to.owner || st.building[to.id] || !rules.canExpand(s,to,st.cities.length + x.path.length - 1)) return;
          push(to.id,x.path,x.price + rules.cityPrice(s.neighborKm[to.id],'player',to.tier),x.paid);
        });
      }
      found.sort(function (a,b) {
        return Number(a.late)-Number(b.late) || Number(a.profit <= 0)-Number(b.profit <= 0) ||
          (a.price-a.profit)-(b.price-b.profit) || a.km-b.km;
      });
      return found[0] || null;
    }

    function available(t) { return !!t && t.status === 'idle' && !t.lineId; }
    function failure(msg) { rules.notify(msg,true); return false; }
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
      var line = {id:'L' + (++lineUid),from:from.id,to:to.id,cargo:from.produce,via:via,trainIds:ids.slice(),
        paused:false,departures:0,profit:0,last:0,status:'下次推进时检查订单'};
      st.lines.push(line);
      ids.forEach(function (id) { G.fleetById(id).lineId = line.id; });
      if (ids.indexOf(st.draft.trainId) >= 0) st.draft.trainId = null;
      // 从派车草稿创建线路时只交接对应订单，保留其他手动订单及途经站。
      if (config.orderId) {
        var order = G.demandById(config.orderId);
        if (order && order.city === line.to && order.cargo === line.cargo) {
          st.draft.orderIds = st.draft.orderIds.filter(function (id) { return id !== order.id; });
          if (!st.draft.orderIds.length) st.draft.stops = [];
          if (st.selectedOrder === order.id) st.selectedOrder = st.draft.orderIds[0] || null;
        }
      }
      if (!st.draft.trainId && st.draft.orderIds.length) {
        var idle = st.fleet.filter(available)[0];
        st.draft.trainId = idle ? idle.id : null;
      }
      rules.emit();
      return line.id;
    }
    function manageLine(id,action) {
      var line = st.lines.filter(function (l) { return l.id === id; })[0];
      if (st.finished || !line) return false;
      if (action === 'remove') {
        if (st.trips.some(function (t) { return t.lineId === id; })) return failure('请先暂停，等在途列车到站后再解散');
        line.trainIds.forEach(function (tid) { G.fleetById(tid).lineId = null; });
        st.lines.splice(st.lines.indexOf(line),1);
      } else if (action === 'toggle') {
        line.paused = !line.paused;
        line.status = line.paused ? '暂停发车 · 保留配车' : '下次推进时检查订单';
      } else return false;
      rules.emit();
      return true;
    }
    function runLines() {
      st.lines.forEach(function (line) {
        if (line.paused) return;
        var from = G.station(line.from), dest = G.station(line.to), sent = 0;
        var orders = dest.demands.filter(function (d) {
          return d.cargo === line.cargo && d.due >= st.month && st.draft.orderIds.indexOf(d.id) < 0;
        }).sort(function (a,b) { return a.due-b.due; });
        var reason = '列车在途';
        line.trainIds.forEach(function (id) {
          var t = G.fleetById(id);
          if (t.status !== 'idle') return;
          if (!from.stock) { reason = '等待补货'; return; }
          reason = '等待匹配订单';
          orders.some(function (d) {
            if (!outstanding(d)) return false;
            var e = rules.plan({trainId:id,orderIds:[d.id],stops:line.via},from);
            if (!e.valid) { reason = e.reason; return false; }
            if (st.month + e.etaMonth - 1 > Math.min(d.due,st.monthLimit)) {
              reason = '无法按期送达'; return false;
            }
            rules.launch(e,t,line.id);
            sent++; line.departures++;
            return true;
          });
        });
        line.status = sent ? '本期发车 ' + sent + ' 列' : reason;
      });
    }

    // 发车成本在出发时已经扣现，结算只汇总。买车和站点交易单列现金流。
    function closeMonth() {
      var unit = G.trainMaintenance();
      var maintain = st.cities.length * 15 + st.fleet.length * unit;
      record('maintain','站点维护 ×' + st.cities.length,-st.cities.length * 15);
      if (st.fleet.length) record('maintain','列车维护 ×' + st.fleet.length,-st.fleet.length * unit);
      st.cash -= maintain;
      var totals = {}, total = 0;
      journal.forEach(function (x) {
        totals[x.type] = (totals[x.type] || 0) + x.value;
        if (x.type !== 'capital') total += x.value;
      });
      st.lines.forEach(function (line) {
        line.last = journal.reduce(function (sum,x) { return sum + (x.lineId === line.id ? x.value : 0); },
          -line.trainIds.length * unit);
        line.profit += line.last;
      });
      st.profit += total;
      var ledger = {month:st.month,items:journal,gross:totals.delivery || 0,total:total,
        maintain:maintain,dispatch:Math.abs(totals.dispatch || 0),rent:Math.abs((totals.toll || 0)+(totals.share || 0)),
        capital:totals.capital || 0,opening:opening,closing:st.cash,change:st.cash-opening};
      journal = []; opening = st.cash;
      return ledger;
    }
    return {suggest:suggest,outstanding:outstanding,available:available,saveLine:saveLine,manageLine:manageLine,
      runLines:runLines,items:function () { return journal; },record:record,invest:invest,closeMonth:closeMonth};
  };
})(window);
