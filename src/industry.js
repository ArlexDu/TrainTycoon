/* 体素货场。原产货物沿用站点库存，调入物料和工业品独立入库。 */
(function (global) {
  'use strict';
  var N = global.NETWORK;
  var products = {
    steel:{name:'钢材',color:'#90afce',price:920},
    food:{name:'食品',color:'#ef9950',price:760},
    cloth:{name:'布匹',color:'#ba97dc',price:620},
    machine:{name:'工业设备',color:'#47bfb2',price:1760},
    parts:{name:'铁路构件',color:'#e1c37b',price:2150}
  };
  var catalog = {
    furnace:{name:'炼钢厂',w:3,h:3,cost:850,inputs:{ore:2,coal:1},output:'steel'},
    mill:{name:'食品厂',w:2,h:3,cost:550,inputs:{grain:2,coal:1},output:'food'},
    loom:{name:'纺织厂',w:2,h:3,cost:500,inputs:{cotton:2},output:'cloth'},
    assembly:{name:'机械厂',w:3,h:3,cost:950,inputs:{steel:1,electronics:1},output:'machine'},
    railworks:{name:'构件厂',w:3,h:3,cost:800,inputs:{steel:2},output:'parts'},
    store:{name:'小型仓库',w:2,h:2,cost:300,capacity:8},
    depot:{name:'大型仓库',w:3,h:3,cost:540,capacity:18},
    crane:{name:'起重机',w:1,h:1,cost:450,handling:4},
    platform:{name:'加建站台',w:4,h:1,cost:800,materials:{steel:3,machine:1},handling:8}
  };
  N.products = products;
  N.facilities = catalog;
  var basics = ['furnace','mill','loom'];
  function localPrice(k) { return Math.floor(products[k].price * 0.8); }
  N.starterFactory = function (home,source,freight,maintenance) {
    return basics.some(function (type) {
      var c = catalog[type], inputs = Object.keys(c.inputs);
      return inputs.every(function (k) { return k === home || k === source; }) &&
        localPrice(c.output) > maintenance + (inputs.indexOf(source) < 0 ? 0 : freight);
    });
  };
  function good(id) {
    if (Object.prototype.hasOwnProperty.call(products,id)) return products[id];
    if (Object.prototype.hasOwnProperty.call(N.cargo,id)) return N.cargo[id];
  }
  function sum(obj) { return Object.keys(obj).reduce(function (n,k) { return n + obj[k]; },0); }
  function positive(n) { return typeof n === 'number' && isFinite(n) && n > 0 && n === Math.floor(n); }
  function add(obj,key,n) { obj[key] = (obj[key] || 0) + n; }
  function adjacent(a,b) {
    var x = Math.min(a.x+a.w,b.x+b.w) - Math.max(a.x,b.x);
    var y = Math.min(a.y+a.h,b.y+b.h) - Math.max(a.y,b.y);
    return (x === 0 && y > 0) || (y === 0 && x > 0);
  }
  N.createIndustry = function (st,rules) {
    var G = global.Game, buildingNo = 0, lineNo = 0;
    st.yards = {}; st.freight = []; st.industryLog = [];
    function owned(id) { return !!id && st.cities.indexOf(id) >= 0; }
    function active() { return G.state === st && !st.finished; }
    function fail(reason) { return {ok:false,reason:reason}; }
    function name(id) { return G.station(id).name; }
    function log(id,msg) {
      st.industryLog.unshift({id:id,day:st.day,msg:msg});
      if (st.industryLog.length > 100) st.industryLog.pop();
    }
    function empty() { return {bins:{},reserves:{},buildings:[],spent:0,output:{},sales:0,receipts:{},handled:0,unloaded:[],shipped:[]}; }
    function yard(id) { return st.yards[id] || empty(); }
    function ensure(id) { return st.yards[id] || (st.yards[id] = empty()); }
    function update(id,msg) {
      log(id,msg); rules.emit();
      return {ok:true,message:msg};
    }
    function quantity(id,cargo) {
      var s = G.station(id);
      return (yard(id).bins[cargo] || 0) + (s.produce === cargo ? s.stock : 0);
    }
    function take(id,cargo,n) {
      var y = ensure(id), bins = Math.min(y.bins[cargo] || 0,n);
      if (bins) y.bins[cargo] -= bins;
      if (n > bins) G.station(id).stock -= n-bins;
    }
    function capacity(id) {
      var y = yard(id), cap = 8, handling = 4;
      y.buildings.forEach(function (b) {
        var c = catalog[b.type];
        cap += (c.capacity || 0) * b.level;
        handling += c.handling || 0;
      });
      var transit = {};
      st.trips.forEach(function (trip) {
        if (!trip.industry) return;
        trip.load.forEach(function (l,i) {
          if (!trip.delivered[i] && l.city === id && !l.sale) add(transit,l.cargo,l.units);
        });
      });
      var used = sum(y.bins), pending = sum(transit);
      return {total:cap,used:used,pending:pending,transit:transit,free:cap-used-pending,handling:handling};
    }
    function rate(id,b) {
      return b.level + (yard(id).buildings.some(function (other) {
        return other.type === 'crane' && adjacent(b,other);
      }) ? 1 : 0);
    }
    function placement(id,type,x,y,rotate,skip) {
      var c = catalog[type];
      if (!owned(id) || !Object.prototype.hasOwnProperty.call(catalog,type)) return fail('请先选择已开通的我方车站');
      var w = rotate ? c.h : c.w, h = rotate ? c.w : c.h;
      if (typeof x !== 'number' || typeof y !== 'number' || !positive(x+1) || !positive(y+1) || x+w>8 || y+h>8) return fail('建筑超出 8 × 8 地块');
      if (yard(id).buildings.some(function (b) {
        return b.id !== skip && b.x < x+w && x < b.x+b.w && b.y < y+h && y < b.y+b.h;
      })) return fail('这块地上已有建筑');
      return {ok:true,w:w,h:h};
    }
    function pay(id,label,cost,materials) {
      if (st.cash < cost) return fail('资金不足，缺 '+(cost-st.cash));
      var missing = [];
      Object.keys(materials || {}).forEach(function (k) {
        var need = materials[k]-quantity(id,k);
        if (need>0) missing.push(good(k).name+' ×'+need);
      });
      if (missing.length) return fail('本站缺少'+missing.join('、'));
      Object.keys(materials || {}).forEach(function (k) { take(id,k,materials[k]); });
      st.cash -= cost; ensure(id).spent += cost;
      rules.invest(name(id)+' · '+label,-cost);
      return {ok:true};
    }
    function build(id,type,x,y,rotate) {
      if (!active()) return fail('本局已结束');
      var loc = placement(id,type,x,y,rotate);
      if (!loc.ok) return loc;
      var c = catalog[type], paid = pay(id,'建造'+c.name,c.cost,c.materials);
      if (!paid.ok) return paid;
      var b = {id:'B'+(++buildingNo),type:type,x:x,y:y,w:loc.w,h:loc.h,level:1,paused:false,last:0};
      ensure(id).buildings.push(b);
      return update(id,c.name+'已建成');
    }
    function manage(id,bid,action,loc) {
      if (!active() || !owned(id)) return fail('此站不可操作');
      var y = yard(id), b = y.buildings.filter(function (item) { return item.id === bid; })[0];
      if (!b) return fail('没有选中建筑');
      var c = catalog[b.type];
      if (action === 'move') {
        if (!loc) return fail('请选择新位置');
        var p = placement(id,b.type,loc.x,loc.y,loc.rotate,bid);
        if (!p.ok) return p;
        b.x = loc.x; b.y = loc.y; b.w = p.w; b.h = p.h;
      } else if (action === 'remove') {
        if (capacity(id).free < (c.capacity || 0)*b.level) return fail('库存和在途货物仍需要这座仓库');
        y.buildings.splice(y.buildings.indexOf(b),1);
        y.spent -= c.cost + (b.level-1)*300;
      } else if (action === 'pause' && c.output) {
        b.paused = !b.paused;
      } else if (action === 'upgrade' && (c.capacity || c.output) && b.level<3) {
        var paid = pay(id,'升级'+c.name,300,c.capacity ? {parts:1} : {machine:1});
        if (!paid.ok) return paid;
        b.level++;
      } else return fail('不能执行此操作');
      return update(id,c.name+({move:'已移动',remove:'已拆除',pause:b.paused?'已停产':'已复工',upgrade:'已升级'})[action]);
    }
    function shortage(id,b) {
      var inputs = catalog[b.type].inputs, needs = [], used = 0;
      Object.keys(inputs).forEach(function (k) {
        var need = inputs[k] - quantity(id,k);
        if (need > 0) needs.push(good(k).name+' ×'+need);
        used += Math.min(yard(id).bins[k] || 0, inputs[k]);
      });
      if (needs.length) return '缺'+needs.join('、');
      return capacity(id).free + used < 1 ? '成品仓已满' : '';
    }
    function setReserve(id,k,keep) {
      if (!active() || !owned(id) || !Object.prototype.hasOwnProperty.call(products,k)) return fail('请选择我方站点和成品');
      if (keep !== null && keep !== 0 && (!positive(keep) || keep > capacity(id).total)) return fail('保留数量须为仓容以内的整数');
      var reserves = ensure(id).reserves;
      if (keep === null) delete reserves[k];
      else reserves[k] = keep;
      return update(id,products[k].name + (keep === null ? '改为手动出售' : '每日保留 '+keep+' 件，超出部分自动出售'));
    }
    function produce() {
      Object.keys(st.yards).forEach(function (id) {
        if (!owned(id)) return;
        var y = yard(id);
        y.buildings.forEach(function (b) {
          var c = catalog[b.type];
          b.last = 0;
          if (!c.output || b.paused) return;
          var n = rate(id,b);
          while (b.last<n && !shortage(id,b)) {
            Object.keys(c.inputs).forEach(function (k) { take(id,k,c.inputs[k]); });
            add(y.bins,c.output,1); add(y.output,c.output,1); b.last++;
          }
          if (b.last) log(id,c.name+'产出 '+good(c.output).name+' ×'+b.last);
        });
        // 上游制品先供全部下游工厂使用。在途和外销班列已锁定的货物不在 bins 内。
        Object.keys(y.reserves).forEach(function (k) {
          var n = (y.bins[k] || 0) - y.reserves[k];
          if (n > 0) {
            take(id,k,n);
            credit(id,k,n,localPrice(k),null);
          }
        });
      });
    }
    // 只读的配方预览。分别判断当前库存、后续货源、在途与班列，避免把无关线路当作补给。
    function inputPlan(id,k,need,cap) {
      var item = {cargo:k,need:need,have:quantity(id,k),transit:cap.transit[k] || 0};
      var local = G.station(id);
      if (local.produce === k) { item.native = true; return item; }
      var factories = yard(id).buildings.filter(function (b) { return catalog[b.type].output === k; });
      item.upstream = factories.filter(function (b) { return !b.paused; })[0] || factories[0];
      var routes = st.freight.filter(function (f) {
        if (f.outlet && !f.hold && !f.outlet.sale && f.outlet.to === id && f.outlet.cargo === k) return true;
        return f.to === id && !f.sale && f.loads.some(function (l) { return l.cargo === k; });
      });
      item.line = routes.filter(function (f) { return !f.paused && !f.blocked; })[0] ||
        routes.filter(function (f) { return !f.paused; })[0] || routes[0];
      if (item.upstream || item.line || item.transit) return item;
      var best = Infinity;
      st.cities.forEach(function (from) {
        if (from === id) return;
        var s = G.station(from);
        if (s.produce !== k && !quantity(from,k) && !yard(from).buildings.some(function (b) {
          return !b.paused && catalog[b.type].output === k;
        })) return;
        var distance = G.kmBetween(s,local);
        if (distance < best) { item.from = from; best = distance; }
      });
      if (!item.from && item.have < need) {
        if (products[k]) item.make = Object.keys(catalog).filter(function (t) { return catalog[t].output === k; })[0];
        else item.path = rules.expansionSource(k,id);
      }
      return item;
    }
    function preview(id,type) {
      var c = catalog[type], cap = capacity(id), loads = [], missing = [], price = 0;
      var inputs = Object.keys(c.inputs).map(function (k) {
        var a = inputPlan(id,k,c.inputs[k],cap);
        if (a.from) loads.push({from:a.from,cargo:k,units:a.need});
        if (a.have+a.transit < a.need && !a.native && !a.upstream && !a.from && !a.line) {
          missing.push(a);
          price += a.path ? a.path.price : Infinity;
        }
        return a;
      });
      var config = {to:id,mode:'loop',loads:loads};
      return {type:type,inputs:inputs,missing:missing,price:price,config:config,
        trip:loads.length ? validate(config) : null,local:localPrice(c.output),market:products[c.output].price};
    }
    // 假设新厂每天在本站卖出一件。按实际装货顺序估算往返，多个货源共用的站只算一次。
    function outlook(id,p) {
      var stops = [], extra = [], unknown = false;
      p.inputs.forEach(function (item) {
        if (item.native) return;
        var from = item.from;
        if (item.path) {
          item.path.path.slice(1).forEach(function (s) { if (extra.indexOf(s) < 0) extra.push(s); });
          from = item.path.id;
        }
        if (!from) unknown = true;
        else stops.push(from);
      });
      if (unknown) return null;
      var cost = 0;
      if (stops.length) {
        var route = N.rail.route(stops.concat(id,stops[0]));
        if (!route) return null;
        cost = rules.cost(route.km);
      }
      var daily = G.maintenance(extra.length,stops.length && !st.fleet.length ? 1 : 0);
      return {stations:extra.length,freight:cost,maintenance:daily,net:p.local-cost-daily};
    }
    // 优先能盈利、少扩张的基础配方。复杂工厂由玩家自己选择。
    function recommend(id) {
      return basics.map(function (type) {
        var p = preview(id,type);
        p.outlook = outlook(id,p);
        return p;
      }).sort(function (a,b) {
        function score(p) { return p.price + catalog[p.type].cost + (p.trip && p.trip.ok ? p.trip.cost : 0); }
        function rank(p) { return !isFinite(p.price) ? 3 : !p.outlook ? 1 : p.outlook.net > 0 ? 0 : 2; }
        return rank(a)-rank(b) ||
          (a.outlook && b.outlook && a.outlook.stations-b.outlook.stations) ||
          a.missing.length-b.missing.length ||
          Number(b.inputs.some(function (x) { return x.native; })) - Number(a.inputs.some(function (x) { return x.native; })) ||
          a.config.loads.length-b.config.loads.length ||
          score(a)-score(b);
      })[0];
    }
    function credit(id,k,n,price,lineId,origin) {
      var amount = price*n, msg = '售出'+good(k).name+' ×'+n+'  +'+amount;
      ensure(id).sales += amount;
      // 外销在收货站入账，发货站也可查看最近一笔回款。回执不重复记账。
      ensure(origin || id).receipts[k] = {day:st.day,to:id,units:n,amount:amount,lineId:lineId};
      st.cash += amount; rules.record('sale',name(id)+' · '+msg,amount,lineId);
      log(id,msg);
    }
    function sell(id,k,n) {
      if (!active() || !owned(id) || !Object.prototype.hasOwnProperty.call(products,k) ||
          !positive(n) || quantity(id,k)<n) return fail('可售成品不足');
      take(id,k,n);
      credit(id,k,n,localPrice(k),null); rules.emit();
      return {ok:true,message:'已售出'+good(k).name+' ×'+n+'，资金 +'+n*localPrice(k)};
    }
    function missingSpace(f) {
      if (f.sale) return 0;
      var cap = capacity(f.to);
      if (f.mode === 'refill') {
        var k = f.loads[0].cargo, held = quantity(f.to,k) + (cap.transit[k] || 0);
        return !cap.free && held < (f.replenishing ? f.target : f.low) ? 1 : 0;
      }
      return Math.max(0,f.loads.reduce(function (n,l) { return n+l.units; },0)-cap.free);
    }
    function refreshStorage() {
      st.freight.forEach(function (f) {
        if (f.storageBlock && !f.paused && !missingSpace(f)) {
          f.blocked = f.storageBlock = false;
          f.status = '仓位已腾出 · 待发车';
        }
      });
    }
    // 按当前库存检查下一趟。已送达的日班要等日末加工后再检查。
    function attention(only) {
      var other = null;
      for (var i=0;i<st.freight.length;i++) {
        var f = st.freight[i];
        if ((only && f.to!==only) || f.paused || G.fleetById(f.trainId).status !== 'idle') continue;
        var lost = [f.to].concat(f.loads.map(function (l) { return l.from; }));
        if (f.outlet) lost.push(f.outlet.to);
        lost = lost.filter(function (s) { return !owned(s); })[0];
        if (lost) return {lost:lost};
        if (f.mode==='loop' && f.lastRunDay===st.day) continue;
        var space = missingSpace(f);
        if (space>0) return {line:f,tab:'stock',space:space};
        if (f.blocked && !other) other={line:f,tab:'lines',reason:f.status};
      }
      if (only || other) return other;
      var plant = Object.keys(st.lost).filter(function (s) { return yard(s).buildings.length; })[0];
      if (plant) return {lost:plant};
      if (st.ledger && st.ledger.total<0 && !st.trips.length) {
        var ids = Object.keys(st.yards);
        for (var j=0;j<ids.length;j++) {
          var id = ids[j], y = yard(id);
          if (!owned(id)) continue;
          var product = Object.keys(products).filter(function (k) {
            return y.bins[k]>0 && y.reserves[k]===undefined &&
              !st.freight.some(function (line) {
                return !line.paused && !line.hold && line.to===id && line.outlet && line.outlet.cargo===k;
              });
          })[0];
          if (product) return {station:id,product:product,amount:y.bins[product]*localPrice(product)};
        }
      }
      return null;
    }
    function validate(config) {
      if (!config || !owned(config.to) || !N.rail) return fail('请选择已开通的我方收货站');
      if (['loop','continuous','once','refill'].indexOf(config.mode)<0) return fail('请选择发车方式');
      var loads = config.loads, haul = G.train(st.train).haul;
      if (!Array.isArray(loads) || !loads.length || loads.length > haul) return fail('请添加装货站');
      if (config.mode === 'refill' && (loads.length !== 1 || !positive(config.low) ||
          !positive(config.target) || config.low > config.target || config.target > capacity(config.to).total)) {
        return fail('自动补货限一种物料，起补线不能超过目标，目标不能超过总仓容');
      }
      var stops = [], count = 0;
      for (var i=0;i<loads.length;i++) {
        var l = loads[i];
        if (!l || !owned(l.from) || l.from === config.to) return fail('各装货站须与收货站不同，且都在我方运营');
        if (!positive(l.units) || !good(l.cargo) || !good(l.cargo).name ||
            (config.sale && !products[l.cargo])) return fail('请检查装载量，只有成品能外销');
        if (stops[stops.length-1] !== l.from) stops.push(l.from);
        count += l.units;
      }
      if (count > haul) return fail('合计 '+count+' 节，当前列车限载 '+haul+' 节');
      if (config.sale && config.mode === 'refill') return fail('自动补货只支持入库');
      if (config.outlet && (!owned(config.outlet.to) || config.outlet.to === config.to ||
          !Object.prototype.hasOwnProperty.call(products,config.outlet.cargo))) return fail('请选择不同的我方成品接收站');
      stops.push(config.to);
      var outletRoute = config.outlet && N.rail.route(stops.concat(config.outlet.to,
        config.outlet.to === stops[0] ? [] : [stops[0]]));
      if (config.outlet && !outletRoute) return fail('续运站与收货站没有连通的铁路');
      var route = N.rail.route(stops.concat(stops[0]));
      if (!route || !route.km) return fail('所选车站没有连通的铁路');
      return {ok:true,stops:stops,route:route,units:count,cost:rules.cost(route.km),
        outletRoute:outletRoute,outletCost:outletRoute ? rules.cost(outletRoute.km) : 0};
    }
    function createLine(config) {
      if (!active()) return fail('本局已结束');
      var v = validate(config);
      if (!v.ok) return v;
      var t = G.fleetById(config.trainId);
      if (!G.available(t) || (st.draft.orderIds.length && st.draft.trainId === t.id)) {
        return fail('请选择空闲列车，已排入手动订单的车辆需要先撤单');
      }
      var f = {id:'F'+(++lineNo),to:config.to,trainId:t.id,mode:config.mode,low:config.low,target:config.target,
        loads:config.loads.map(function (l) { return {from:l.from,cargo:l.cargo,units:l.units}; }),
        sale:!!config.sale,outlet:config.outlet ? {to:config.outlet.to,cargo:config.outlet.cargo,sale:!!config.outlet.sale} : null,
        status:'待发车',paused:false,runs:0,replenishing:false,km:0,last:0};
      t.lineId = f.id;
      if (st.draft.trainId === t.id) st.draft.trainId = null;
      st.freight.push(f);
      rules.beginDay(); runLines();
      return update(f.to,f.id+' 已排班 · '+v.stops.map(name).join(' → '));
    }
    function manageLine(fid,action) {
      var f = st.freight.filter(function (x) { return x.id === fid; })[0];
      if (!active() || !f) return fail('找不到班列');
      if (action === 'outlet' && f.outlet) {
        f.hold = !f.hold;
        return update(f.to,fid+' '+(f.hold ? '成品改为留存' : '已恢复续运'));
      }
      if (action === 'remove') {
        if (G.fleetById(f.trainId).status !== 'idle') return fail('等列车返站后再解散');
        G.fleetById(f.trainId).lineId = null;
        st.freight.splice(st.freight.indexOf(f),1);
      } else if (action === 'toggle') {
        f.paused = !f.paused; f.blocked = f.storageBlock = false;
        f.status = f.paused ? '已暂停' : '待发车';
        if (!f.paused) { rules.beginDay(); runLines(); }
      } else return fail('未知指令');
      return update(f.to,fid+' '+(action === 'remove' ? '已释放列车' : f.status));
    }
    function dispatch(f) {
      var v = validate(f);
      if (!v.ok) return v.reason;
      var s = v.stops, drop = s.length-1, to = f.to, tr = G.train(st.train);
      var cap = capacity(to), stock = {}, handling = {}, load = [], total = 0, index = 0;
      if (tr.electricOnly && st.cities.length < 12) return '动车组需开通 12 站';
      for (var i=0; i<f.loads.length; i++) {
        var l = f.loads[i], k = l.cargo, n = l.units;
        if (f.mode === 'refill') {
          var held = quantity(to,k) + (cap.transit[k] || 0);
          if (held < f.low) f.replenishing = true;
          if (held >= f.target) f.replenishing = false;
          if (!f.replenishing) { f.stocked = true; return '库存充足 · 低于 '+f.low+' 补货'; }
          n = Math.min(n,f.target-held,quantity(l.from,k),cap.free);
          if (!cap.free) { f.storageBlock = true; return '仓库已满'; }
        }
        var key = l.from+'/'+k;
        add(stock,key,n);
        if (!n || stock[key]>quantity(l.from,k)) return name(l.from)+'等待'+good(k).name;
        if (l.from !== s[index]) index++;
        load.push({from:l.from,city:to,cargo:k,units:n,pickup:index,dropIndex:drop,sale:f.sale});
        add(handling,l.from,n); total += n;
      }
      if (!f.sale && total > cap.free) {
        f.storageBlock = true;
        return '仓容不足 · 还需 '+(total-cap.free)+' 格';
      }
      add(handling,to,total);
      // 续运只装发车时已有的成品。新加工的产品留到下一班，不能预支。
      var out = !f.hold && f.outlet;
      if (out && quantity(to,out.cargo)>0 && (out.sale || capacity(out.to).free>=1) &&
          yard(to).handled+total+1<=cap.handling &&
          yard(out.to).handled+(handling[out.to]||0)+1<=capacity(out.to).handling) {
        s.push(out.to);
        load.push({from:to,city:out.to,cargo:out.cargo,units:1,pickup:drop,dropIndex:drop+1,sale:out.sale});
        add(handling,to,1); add(handling,out.to,1);
      }
      var busy = Object.keys(handling).filter(function (id) {
        return yard(id).handled+handling[id]>capacity(id).handling;
      })[0];
      if (busy) return name(busy)+'装卸量已满，增建起重机';
      if (s[s.length-1] !== s[0]) s.push(s[0]);
      var r = load.length>f.loads.length ? v.outletRoute : v.route;
      if (!r || !r.km) return '无法沿铁路返站';
      if (r.intervals.some(function (key) { return G.usedCapacity(key)>=st.capacity; })) return '等待空闲区间';
      var cost = rules.cost(r.km);
      if (cost > st.cash) return '运费不足 · 需要 '+cost;
      var schedule = N.timetable.schedule(st,tr,s,r,load);
      var eta = N.timetable.dueDay(schedule.end)-st.day+1;
      if (st.day+eta-1 > st.dayLimit) return '赛期内无法返站';
      // 发车时锁定车厢、各站原料与当日装卸额度。跨日列车占用仓容直到卸货。
      Object.keys(handling).forEach(function (id) { ensure(id).handled += handling[id]; });
      load.forEach(function (l) {
        take(l.from,l.cargo,l.units); l.orders = [];
        ensure(l.from).shipped.push({cargo:l.cargo,units:l.units,train:f.trainId});
      });
      rules.launch({industry:true,stops:s,load:load,route:r,intervals:r.intervals,km:Math.round(r.km),
        schedule:schedule,etaDays:eta,cost:cost,revenue:0},G.fleetById(f.trainId),f.id);
      f.runs++; f.lastRunDay = st.day; f.km = Math.round(r.km); f.stops = s;
      log(to,f.id+' 发车 · '+total+' 节 · 往返 '+f.km+' km');
      return '运行中 · '+f.km+' km';
    }
    function beginDay() {
      Object.keys(st.yards).forEach(function (id) {
        var y = yard(id);
        y.handled = 0; y.unloaded = []; y.shipped = [];
      });
    }
    function runLines() {
      st.freight.forEach(function (f) {
        if (f.mode === 'loop' && f.lastRunDay === st.day) return;
        if (!f.paused && G.fleetById(f.trainId).status === 'idle') {
          var before = f.runs;
          f.stocked = false; f.storageBlock = false;
          f.status = dispatch(f);
          f.blocked = f.runs === before && !f.stocked;
        }
      });
    }
    function unload(t,l) {
      var y = ensure(l.city);
      y.unloaded.push({cargo:l.cargo,units:l.units,train:t.trainId});
      if (l.sale) credit(l.city,l.cargo,l.units,products[l.cargo].price,t.lineId,l.from);
      else {
        add(y.bins,l.cargo,l.units);
        log(l.city,t.lineId+' 入库 '+good(l.cargo).name+' ×'+l.units);
      }
    }
    function returned(t) {
      var f = st.freight.filter(function (line) { return line.id === t.lineId; })[0];
      if (f.mode === 'once') f.paused = true;
      f.status = f.paused ? '已返站 · 暂停' : '已返站 · '+t.km+' km';
    }
    function worth() {
      return Object.keys(st.yards).reduce(function (n,id) {
        return n + (owned(id) ? yard(id).spent * 0.8 : 0);
      },0);
    }
    return {yard:yard,quantity:quantity,capacity:capacity,rate:rate,shortage:shortage,placement:placement,build:build,
      preview:preview,recommend:recommend,localPrice:localPrice,outlook:outlook,attention:attention,setReserve:setReserve,
      refreshStorage:refreshStorage,
      manage:manage,sell:sell,validate:validate,createLine:createLine,manageLine:manageLine,worth:worth,
      beginDay:beginDay,runLines:runLines,unload:unload,returned:returned,produce:produce};
  };
  // 逐站购买，只有首单交付和第一趟工业班列各结算一天。
  N.startIndustryDemo = function () {
    var G = global.Game, ids = {};
    if (!N.rail || G.state) return;
    G.init('north','standard');
    function buy(label) {
      var c = G.cityCandidates().filter(function (x) { return G.station(x.id).sourceName === label; })[0];
      if (!c || !G.buyCity(c.id)) throw new Error('工业试玩路线缺少可购邻站');
      ids[label] = c.id;
    }
    G.buyFacility('locomotive');
    buy('高头'); buy('齐齐哈尔南');
    G.acceptOrder('D1');
    G.dispatch();
    G.advance();
    ['榆树屯','汤池','大兴','江桥'].forEach(buy);
    var id = ids['榆树屯'], I = G.industry;
    I.build(id,'furnace',1,2);
    I.build(id,'store',5,1);
    I.build(id,'crane',3,5);
    I.createLine({to:id,trainId:G.state.fleet[0].id,mode:'loop',
      loads:[{from:ids['江桥'],cargo:'ore',units:2},{from:ids['汤池'],cargo:'coal',units:1}],
      outlet:{to:ids['齐齐哈尔南'],cargo:'steel',sale:true}});
    G.advance();
    return id;
  };
})(window);
