/* 四方经营。每局持有独立的归属、预告和租费记录，推进与刷新由 Game 统一调度。 */
(function (N) {
  'use strict';
  var SHARE = [0, 0.30, 0.20, 0.10], TOLL = [0, 120, 70, 30], PREMIUM = [0, 2, 1.4, 1];
  function byId(a, b) { return a.id < b.id ? -1 : (a.id === b.id ? 0 : 1); }

  function chooseBases(home, rules, mode) {
    var pool = [], best = [], score = -Infinity;
    // 近距离局优先用同一连通铁路上的小站，沿线分散，避免在同一城扎堆。
    if (mode !== 'standard') {
      var span = mode === 'close' ? 600 : 230;
      var local = [];
      N.real.forEach(function (s) {
        if (s.tier === 1 || !N.rail.connected(home.id,s.id)) return;
        var km = rules.geoKm(home,s);
        if (km >= span && rules.canStart(s)) local.push({ s:s, km:km, base:{title:s.name + '铁路'} });
      });
      local.sort(function (x,y) { return x.km-y.km || byId(x.s,y.s); });
      local.some(function (x) {
        if (best.every(function (b) { return rules.geoKm(b.s,x.s) >= span * 0.85; })) best.push(x);
        return best.length === 3;
      });
      if (best.length === 3) return best;
    }
    N.AI_BASES.forEach(function (b) {
      var s = rules.homeStation(b);
      if (!s || s.name !== b.name || s.id === home.id || s.tier === 1 || !rules.canStart(s)) return;
      pool.push({ base:b, s:s, km:rules.geoKm(home, s) });
    });
    // 满足间距时选相对紧凑的组合，让对手中期有机会相遇。否则最大化最小间距。
    for (var i = 0; i < pool.length; i++) {
      for (var j = i + 1; j < pool.length; j++) {
        for (var k = j + 1; k < pool.length; k++) {
          var a = pool[i], b = pool[j], c = pool[k];
          var ab = rules.geoKm(a.s,b.s), ac = rules.geoKm(a.s,c.s), bc = rules.geoKm(b.s,c.s);
          var ratio = Math.min(Math.min(a.km,b.km,c.km) / 1500, Math.min(ab,ac,bc) / 800);
          var value = ratio < 1 ? ratio : 100000 - (a.km + b.km + c.km + Math.min(ab,ac,bc));
          if (value > score) { score = value; best = [a,b,c]; }
        }
      }
    }
    return best;
  }

  N.createContest = function (st, rules) {
    var station = rules.station, actors = { player:st }, basis = {}, cooledUntil = {}, uses = {};
    st.id = 'player'; st.name = '我方'; st.color = N.factionColors[0];
    st.ai = []; st.owner = {}; st.discovered = []; st.links = {}; st.lost = {};
    st.events = []; st.profit = 0; st.revision = 0; st.finished = null;
    st.monthLimit = 60; st.hubGoal = 60;
    function actor(id) { return actors[id]; }
    function owner(id) { return st.owner[id] || null; }
    function log(type, id, message) {
      st.events.unshift({ month:st.month, type:type, city:id, message:message });
      if (st.events.length > 120) st.events.pop();
    }
    function claim(a, id, price, from, prepaid) {
      if (owner(id)) throw new Error('重复占领 ' + id);
      a.cities.push(id);
      st.discovered.push(id);
      st.owner[id] = station(id).owner = a.id;
      basis[id] = price;
      if (from) st.links[id] = from;
      a.citySpent += price;
      if (!prepaid) a.cash -= price;
      st.revision++;
      if (from || a !== st) rules.seedCity(id);
    }
    function validate() {
      var seen = {}, n = 0;
      [st].concat(st.ai).forEach(function (a) {
        a.cities.forEach(function (id) {
          if (seen[id] || owner(id) !== a.id || station(id).owner !== a.id) throw new Error('站点归属冲突 ' + id);
          seen[id] = true; n++;
        });
      });
      if (n !== st.discovered.length || n !== Object.keys(st.owner).length) throw new Error('领土数量不一致');
      st.discovered.forEach(function (id) {
        if (!seen[id]) throw new Error('站点归属缺失 ' + id);
        delete seen[id];
      });
    }
    function quote(s, a, km) {
      return Math.round(rules.cityPrice(km, a.id) * PREMIUM[s.tier] * 2.5);
    }
    // 从所有相邻已占站中取最近者，赎回可跨越已中断的连接。
    function neighbors(a) {
      var near = {};
      a.cities.forEach(function (cid) {
        var from = station(cid);
        (from.neighbors || []).forEach(function (i) {
          var s = N.real[i], o = owner(s.id);
          if (o === a.id || !rules.canExpand(from, s, o ? 40 : a.cities.length)) return;
          var km = from.neighborKm[s.id];
          if (near[s.id] && near[s.id].distance <= km) return;
          near[s.id] = { id:s.id, name:s.name, tier:s.tier, owner:o, produce:s.produce,
            fromId:cid, from:from.name, dir:rules.direction(from,s), km:Math.round(km), distance:km };
        });
      });
      if (a === st) Object.keys(st.lost).forEach(function (id) {
        var s = station(id);
        if (!near[id]) near[id] = { id:id, name:s.name, tier:s.tier, owner:owner(id), produce:s.produce,
          distance:st.lost[id], km:Math.round(st.lost[id]), from:'原有站点' };
      });
      var candidates = Object.keys(near).map(function (id) {
        var c = near[id], s = station(id);
        c.type = !c.owner ? 'buy' : (a === st && st.lost[id] !== undefined ? 'redeem' : 'takeover');
        c.price = !c.owner ? rules.cityPrice(c.distance,a.id,s.tier) : quote(s,a,c.distance);
        c.cooldown = c.type === 'takeover' ? Math.max(0, (cooledUntil[id] || 0) - st.month) : 0;
        c.stock = s.stock; c.stockCap = s.stockCap; c.rate = s.rate;
        c.demand = s.demands[0] || rules.candidateDemand(s);
        c.lineNeighbor = !!c.fromId;
        return c;
      });
      // 单站起步先经营周边的非枢纽。线路稀疏时保留最近一站，避免无路可走。
      if (a.cities.length === 1) {
        var neutral = candidates.filter(function (c) { return !c.owner; });
        var local = neutral.filter(function (c) { return c.tier !== 1 && c.distance <= 60; });
        if (!local.length && neutral.length) {
          local.push(neutral.sort(function (x,y) { return x.distance - y.distance || byId(x,y); })[0]);
        }
        candidates = local.concat(candidates.filter(function (c) { return c.owner; }));
      }
      return candidates.filter(function (c) { return !st.building[c.id]; });
    }
    function price(id, buyer) {
      var a = actor(buyer || 'player');
      var c = a && neighbors(a).filter(function (x) { return x.id === id && x.owner; })[0];
      return c ? c.price : null;
    }
    function transfer(a, c) {
      var seller = actor(c.owner);
      if (!seller || c.cooldown || a.cash < c.price || owner(c.id) !== seller.id || a === seller) return false;
      seller.cities.splice(seller.cities.indexOf(c.id), 1);
      seller.cash += c.price; seller.citySpent -= basis[c.id];
      seller.profit += c.price - basis[c.id];
      a.cities.push(c.id); a.cash -= c.price; a.citySpent += c.price;
      basis[c.id] = c.price;
      st.owner[c.id] = station(c.id).owner = a.id;
      if (c.fromId) st.links[c.id] = c.fromId;
      else delete st.links[c.id];
      cooledUntil[c.id] = st.month + 3;
      if (seller === st) {
        rules.invest('出售 ' + c.name,c.price);
        st.lost[c.id] = c.distance;
        a.takeoverCooldown = st.month + 2;
      }
      if (a === st) delete st.lost[c.id];
      st.revision++;
      log(c.type, c.id, a.name + (c.type === 'redeem' ? '赎回' : '买断') + c.name +
        ' · ' + seller.name + ' 收到 ' + c.price);
      return true;
    }
    function buy(c) {
      if (!c || st.finished || c.cooldown || owner(c.id) !== c.owner || st.cash < c.price) return false;
      if (c.owner) return transfer(st, c);
      if (st.building[c.id]) return false;
      st.cash -= c.price;
      st.building[c.id] = { id:c.id, fromId:c.fromId, price:c.price, opens:st.month+1 };
      st.revision++;
      return true;
    }
    function complete() {
      Object.keys(st.building).forEach(function (id) {
        var job = st.building[id];
        claim(st,id,job.price,job.fromId,true);
        delete st.building[id];
        log('open',id,station(id).name + ' 建成通车');
      });
    }
    function budget(a) { return Math.min(Math.floor(a.cash * 0.35), 3000); }
    // 从玩家领地反向标出沿铁路还差几次扩张。
    function frontier() {
      var hops = {}, queue = st.cities.slice();
      queue.forEach(function (id) { hops[id] = 0; });
      for (var i = 0; i < queue.length; i++) {
        var from = station(queue[i]);
        (from.neighbors || []).forEach(function (j) {
          var s = N.real[j];
          if (hops[s.id] !== undefined || !rules.canExpand(from,s,40)) return;
          hops[s.id] = hops[from.id] + 1;
          queue.push(s.id);
        });
      }
      return hops;
    }
    function forecast(a, hops) {
      var goods = {}, left = budget(a);
      a.cities.forEach(function (id) { goods[station(id).produce] = true; });
      var options = neighbors(a).filter(function (c) {
        return !c.cooldown && c.price <= left && (c.owner !== 'player' ||
          (a.takeoverCooldown <= st.month && st.cities.length > 1));
      });
      function compare(x,y) {
        return Number(!!x.owner) - Number(!!y.owner) ||
          Number(!!goods[x.produce]) - Number(!!goods[y.produce]) ||
          x.tier - y.tier || x.distance - y.distance || byId(x,y);
      }
      // 能买断的站必须与己方轨道相邻且里程不超过 150km，已满足 300km 接触条件。
      var available = rules.byDirection(options.filter(function (c) { return !c.owner; }).sort(compare), 2).sort(compare);
      var contested = options.filter(function (c) { return c.owner; }).sort(compare);
      function plan(c) {
        if (!c) return null;
        left -= c.price;
        return { targetId:c.id, price:c.price, owner:c.owner, type:c.type };
      }
      // 遇到昂贵的换乘站时优先为向市场延伸的线路保留预算。
      var forward = hops && options.filter(function (c) {
        return !c.owner && hops[c.id] !== undefined;
      }).sort(function (x,y) { return hops[x.id]-hops[y.id] || compare(x,y); })[0];
      var first = forward || available[0] || contested.shift();
      available = available.filter(function (c) { return c !== first; });
      a.intent = plan(first);
      var second = contested.filter(function (c) {
        return first && !first.owner && c.price <= left;
      })[0] || available.filter(function (c) { return c.dir !== first.dir && c.price <= left; })[0] || available[0];
      a.second = second && second.price <= left ? plan(second) : null;
      [a.intent,a.second].forEach(function (p) {
        if (p && p.type === 'takeover') log('intent',p.targetId,
          '预告 · ' + a.name + ' 将出价 ' + p.price + ' 买断' + station(p.targetId).name);
      });
    }
    function turn() {
      st.ai.forEach(function (a) {
        var current = {}, left = a.budget, spent = 0;
        neighbors(a).forEach(function (c) { current[c.id] = c; });
        a.gained = 0;
        [a.intent,a.second].forEach(function (p) {
          if (!p) return;
          var c = current[p.targetId];
          if (!c || c.owner !== p.owner || c.price !== p.price || c.type !== p.type ||
              c.cooldown || c.price > left || (c.owner === 'player' &&
                (a.takeoverCooldown > st.month || st.cities.length <= 1))) {
            log('cancel', p.targetId, a.name + ' 放弃' + station(p.targetId).name + ' · 目标已变化');
            return;
          }
          if (c.owner) {
            if (!transfer(a,c)) return;
          } else {
            claim(a,c.id,c.price,c.fromId);
            log('buy',c.id,a.name + ' 新增' + c.name + ' · 花费 ' + c.price);
          }
          a.gained++; spent += c.price; left -= c.price;
        });
        a.lastBudget = a.budget; a.lastSpend = spent;
        // 轻量经营以各站月产能折算净收入，不生成 AI 订单或占用区间。
        var production = a.cities.reduce(function (sum,id) { return sum + station(id).rate; }, 0);
        a.income = Math.min(1250, production * 25);
        a.cash += a.income; a.profit += a.income;
      });
    }
    function preview() {
      var hops = st.month > 7 ? frontier() : null;
      st.ai.forEach(function (a) { a.budget = budget(a); forecast(a,hops); });
    }
    function hubs(a) {
      return a.cities.filter(function (id) { return station(id).tier === 1; }).length;
    }
    function ranking() {
      return [st].concat(st.ai).map(function (a) {
        return { id:a.id, name:a.name, color:a.color, cash:a.cash, count:a.cities.length,
          profit:a.profit, hubs:hubs(a), worth:Math.round(rules.netWorth(a)) };
      }).sort(function (x,y) {
        return y.worth - x.worth || y.count - x.count || y.profit - x.profit || byId(x,y);
      });
    }
    function endMonth() {
      var leader = [st].concat(st.ai).filter(function (a) { return hubs(a) >= st.hubGoal; })[0];
      if (!leader && st.month <= st.monthLimit) { preview(); return; }
      st.finished = { month:st.month - 1, ranking:ranking(),
        reason:leader ? leader.name + ' 控制 ' + st.hubGoal + ' 座枢纽' : '赛期结束' };
      st.ai.forEach(function (a) { a.intent = a.second = null; });
    }
    function rentFor(id, reward, count) {
      var o = owner(id), tier = station(id).tier, scale = count > 2 ? 0.5 : 1;
      if (!o || o === 'player') return { owner:o, toll:0, share:0 };
      return { owner:o, toll:TOLL[tier] * scale, share:Math.round((reward || 0) * SHARE[tier] * scale) };
    }
    function beginMonth() {
      st.ai.forEach(function (a) { a.rentMonth = 0; });
    }
    function visit(id) {
      uses[id] = (uses[id] || 0) + 1;
      return uses[id];
    }
    function pay(o, id, amount, type, items, lineId) {
      if (!amount) return;
      var a = actor(o), cap = 2000 + 200 * a.cities.length;
      var credit = Math.max(0,Math.min(amount,cap - a.rentMonth));
      a.rentMonth += credit; a.cash += credit; a.profit += credit;
      st.cash -= amount;
      var label = (type === 'toll' ? '过路费' : '交付分成') + ' · ' + station(id).name + ' → ' + a.name;
      items.push({ type:type, owner:o, city:id, label:label, value:-amount, lineId:lineId });
      log('rent',id,label + ' −' + amount);
    }

    st.cities = [];
    claim(st,st.home,0,null);
    if (N.rail && station(st.home).real) {
      chooseBases(station(st.home),rules,st.difficulty).forEach(function (b,i) {
        var a = { id:'ai' + (i+1), name:b.base.title, color:N.factionColors[i+1], home:b.s.id,
          cities:[], fleet:[], cash:10000, citySpent:0, profit:0, takeoverCooldown:0,
          gained:0, income:0, rentMonth:0, intent:null, second:null };
        actors[a.id] = a; st.ai.push(a);
        claim(a,a.home,0,null);
      });
      preview();
    }
    return { actor:actor, owner:owner, validate:validate, neighbors:neighbors, buy:buy, price:price,
      turn:turn, complete:complete, endMonth:endMonth, ranking:ranking, rentFor:rentFor, pay:pay,
      beginMonth:beginMonth, visit:visit, uses:function () { return uses; },
      clearUses:function () { uses = {}; } };
  };
})(window.NETWORK);
