/* 开局选择与随经营状态更新的运输、建厂教学 */
(function (global) {
  'use strict';
  var G = global.Game, N = global.NETWORK;
  function el(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"]/g, ''); }

  var selected = null, active = false, current = null, initialLedger = null, focusEl = null;
  var ipTried = false, userPicked = false, legendShown = false;
  var industry = null;
  var STEPS = ['建站','通车','买车','接单','发车','结算','备料','建厂','生产','卖出'];

  // 统一开局入口：预设小城 id、IP 推荐 / 搜索到的真实站点 id 都可传入
  function begin(id) {
    el('start-screen').classList.add('hidden');
    G.init(id,el('difficulty').value);
    global.GameMap.focusHome();
    if (global.UI && global.UI.resetPanels) global.UI.resetPanels();
    start();
    if (!legendShown) {
      legendShown = true;
      var lt = el('legend-toggle'), lg = el('legend');
      if (lt && lg && !lg.classList.contains('open')) lt.click();
    }
    global.UI.toast('基地已选定：' + G.state.base.name + ' · ' + G.state.base.title);
  }
  // IP 定位 → 附近单线小站；失败时退回搜索 / 预设小城
  function initIpBase() {
    if (ipTried) return;
    if (!N.real.length) { G.onChange(function () { if (N.real.length) initIpBase(); }); return; }
    ipTried = true;
    var box = el('ip-base'), ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 3500);
    fetch('https://ipwho.is/', ctrl ? { signal:ctrl.signal } : undefined)
      .then(function (r) { return r.json(); })
      .then(function (j) {
        clearTimeout(timer);
        if (!j || !isFinite(j.latitude) || !isFinite(j.longitude)) throw new Error('bad ip');
        var st = G.nearestSingleStation(j.longitude, j.latitude);
        if (!st) throw new Error('no station');
        var place = j.city || j.region || '当前网络';
        box.innerHTML = '<div class="ip-card" data-ip-base="' + esc(st.id) + '">' +
          '<div class="bc-top"><span class="bc-icon">⌖</span>' + esc(st.name) + '</div>' +
          '<div class="bc-title">IP 所在地周边 · 单线小站</div>' +
          '<div class="bc-desc">' + esc(place) + ' 附近，车次停靠 ≤2 的小站；点此以它为基地开局。</div></div>';
        if (!userPicked) select(st.id);
      })
      .catch(function () {
        clearTimeout(timer);
        box.innerHTML = '<span class="dim">IP 定位不可用，可搜索站点或选预设小城</span>';
      });
  }
  function initSearch() {
    var input = el('base-search'), out = el('base-results');
    function render() {
      var k = input.value.trim();
      if (!k) { out.innerHTML = '<span class="dim">输入站名即可选择基地</span>'; return; }
      if (!N.real.length) { out.innerHTML = '<span class="dim">站点数据加载中…</span>'; return; }
      var list = G.searchStations(k, 8);
      out.innerHTML = list.length ? list.map(function (s) {
        if (!s.onRail) return '<div class="dim">' + esc(s.name) + ' · 暂无可用轨道</div>';
        if (!s.canStart) return '<div class="dim">' + esc(s.name) + ' · 暂无可解锁的邻站</div>';
        return '<div class="search-hit" data-station="' + esc(s.id) + '">' + esc(s.name) +
          (s.singleLine ? '<span class="dim"> 单线小站</span>' : '') + '</div>';
      }).join('') : '<span class="dim">没有匹配的站点</span>';
    }
    input.oninput = render;
    out.onclick = function (e) {
      var c = e.target.closest('[data-station]');
      if (c) begin(c.getAttribute('data-station'));
    };
  }

  function select(id) {
    selected = id;
    var real = N.realById[id];
    var b = real ? { name:real.name, title:'自选小站', lines:['', '无额外加成', '按距离逐站解锁'] } : G.base(id);
    Array.prototype.forEach.call(el('base-cards').children, function (c) {
      c.classList.toggle('on', c.getAttribute('data-base') === id);
    });
    el('start-info').textContent = '基地 ' + b.name + ' · ' + b.title + ' · ' + b.lines[1] + ' / ' + b.lines[2];
    el('start-btn').disabled = false;
    el('start-btn').textContent = '以 ' + b.name + ' 为基地开始 ▶';
  }
  function renderBaseCards() {
    el('base-cards').innerHTML = N.bases.map(function (b) {
      return '<div class="base-card" data-base="' + b.id + '">' +
        '<div class="bc-top"><span class="bc-icon">' + b.icon + '</span>' + b.name + '</div>' +
        '<div class="bc-title">' + b.title + '</div>' +
        '<div class="bc-desc">' + b.lines[1] + '</div>' +
        '</div>';
    }).join('');
    el('base-cards').onclick = function (e) {
      var card = e.target.closest('[data-base]');
      if (!card) return;
      userPicked = true;
      select(card.getAttribute('data-base'));
    };
    var ip = el('ip-base').querySelector('[data-ip-base]');
    select(ip ? ip.getAttribute('data-ip-base') : N.bases[0].id);
  }

  function amount(n) { return n.toLocaleString('zh-CN'); }
  function name(id) { return G.station(id).name; }
  function lesson(step,title,body,button,target,run) {
    return {step:step,title:title,body:body,button:button,target:target,run:run};
  }
  // 首单结算后继续本局。此后推进月份、返回地图或接新订单都不会回退到首单教学。
  function factoryLesson(st) {
    var t = industry;
    if (st.cities.indexOf(t.id) < 0) t.id = st.cities[0];
    if (!t.sale) {
      Object.keys(st.yards).some(function (id) {
        var receipts = st.yards[id].receipts;
        return Object.keys(receipts).some(function (k) {
          var r = receipts[k];
          if (r.month <= t.delivery.month) return false;
          t.sale = {product:N.products[k].name,amount:r.amount,units:r.units,month:r.month};
          return true;
        });
      });
    }
    if (t.sale) return lesson(STEPS.length,'首批成品已卖出，收入 ' + amount(t.sale.amount),
      '已学会接单、调度、加工和销售。' + (st.freight.length ? '可在货场释放列车后继续接单。' : '可以继续接单或扩大生产。'),
      '完成教学，继续经营','#ledger',close);
    function enter() { el('open-yard').click(); }
    if (!t.entered) {
      var plan = G.industry.recommend(t.id), c = N.facilities[plan.type];
      var inputs = plan.inputs.map(function (a) { return N.cargo[a.cargo].name; }).join('和');
      return lesson(6,'首单交付，收入 ' + amount(t.delivery.gross-t.delivery.sales),
        '当月净利 ' + amount(t.delivery.total) + '。接着在' + name(t.id) + '把' + inputs + '加工成' +
        N.products[c.output].name + '，本站每件可卖 ' + amount(plan.local) + '。',
        '下一步 · 进入体素货场','#open-yard',enter);
    }
    var y = G.industry.yard(t.id), plants = y.buildings.filter(function (b) { return N.facilities[b.type].output; });
    var selling = Object.keys(y.bins).some(function (k) { return N.products[k] && y.bins[k]>0; });
    var step = selling ? 9 : plants.length ? 8 : G.industry.recommend(t.id).missing.length ? 6 : 7;
    return lesson(step,'继续' + name(t.id) + '的工厂教学',selling ?
      '已有成品入库。到货场出售一件，就能看到第一笔加工收入。' :
      '跟着货场的提示备料、建厂。每月原料到齐后自动生产，卖出成品即可完成教学。',
      '继续工厂教学','#open-yard',enter);
  }
  function visitYard(id) {
    if (!industry || industry.sale || (industry.entered && id===industry.id)) return;
    industry.id = id;
    industry.entered = true;
    checkProgress(G.state);
  }

  // 教程只提出下一项操作。允许玩家直接用侧栏或快捷键操作。
  function nextLesson(st) {
    var ledger = st.ledger;
    if (!industry && ledger && ledger !== initialLedger && ledger.gross > ledger.sales) {
      industry = {id:st.home,delivery:ledger,entered:false,sale:null};
    }
    if (industry) return factoryLesson(st);
    var e = G.estimate();
    if (e.valid) {
      var late = e.lateLoad;
      if (late) return lesson(3,'这趟赶不上交期',name(late.city) + '的' + N.cargo[late.cargo].name +
        '无法按期送达。可以先移出这单，再选其他需求。','移出这单','#draft-orders',
        function () { G.removeOrder(late.orders[0]); });
      var notice = '装载 ' + e.units + '/' + e.cars + ' 节，' + e.km + ' km，单趟预计 +' + amount(e.profit) + '。';
      if (st.extraLoad) notice += '可再装 ' + st.extraLoad.units + ' 节，拼单后预计 +' + amount(st.extraLoad.profit) + '。';
      return lesson(4,e.stops.map(name).join(' → '),notice + '月末另扣维护费。','确认发车','#launch-btn',G.dispatch);
    }
    if (st.trips.length && (!st.draft.orderIds.length || !st.fleet.some(G.available))) {
      var t = st.trips[0];
      return lesson(5,'列车正开往' + name(t.stops[t.stops.length-1]),
        '点下方在途列车可以跟车。推进月份才会结算运费，货物到站后收到报酬。',
        '推进一月结算','#advance',G.advance);
    }
    if (!st.draft.orderIds.length && st.lines.length && !st.fleet.some(G.available)) {
      var paused = st.lines.every(function (l) { return l.paused; });
      if (paused) return lesson(4,'固定线路已暂停','恢复发车后，每月按订单自动装货。暂停期间仍需支付列车维护费。',
        '查看固定线路','#service-shortcut',function () { el('service-shortcut').click(); });
      return lesson(5,'已交给固定线路','推进一月，列车会自动匹配订单。没发车时，在固定线路里看原因。',
        '推进一月结算','#advance',G.advance);
    }
    var order = G.demandById(st.selectedOrder) || G.demandById(st.draft.orderIds[0]);
    var first = st.orderHints.D1;
    if (!order && first && ['ready','train','building','expand'].indexOf(first.kind) >= 0) {
      order = G.demandById('D1');
    }
    if (!order) {
      // 首单失效或已送完时仍可从本月能运的订单继续。
      var choices = G.allDemands().filter(function (d) { return G.stationAvailable(d.city); });
      ['ready','train','building','expand','busy'].some(function (kind) {
        order = choices.filter(function (d) {
          var h = st.orderHints[d.id];
          return h && h.kind === kind;
        })[0];
        return !!order;
      });
    }
    if (!order || !st.orderHints[order.id]) {
      return lesson(3,'等待可接的订单','每月会补货并刷新需求。优先选择标有「可发车」的订单。',
        '推进一月','#advance',G.advance);
    }
    var h = st.orderHints[order.id], g = h.guide;
    var cargo = N.cargo[order.cargo].name, destination = name(order.city);
    var orderText = destination + '需要 ' + h.left + ' 节' + cargo + '。';
    var inDraft = st.draft.orderIds.indexOf(order.id) >= 0;
    var localStart = order.id === 'D1' && g && !g.late && g.profit > 0 && g.path.length === 2 &&
      st.cities.length === 1 && !st.fleet.length;
    if (h.kind === 'building' || ((h.kind === 'expand' || localStart) && st.building[g.path[1]])) {
      var job = st.building[g.path[1]], last = job.id === g.id;
      return lesson(1,name(job.id) + '正在施工，第 ' + job.opens + ' 月通车',
        orderText + (last ? '建站费已付，通车后才能装货。' : '先等这一站通车，再向' + name(g.id) + '扩建。') +
        (st.fleet.length ? '已有列车，无需再买。' : ''),
        '推进一月，等通车','#advance',G.advance);
    }
    if (h.kind === 'expand' || localStart) {
      var c = G.cityCandidates().filter(function (x) { return x.id === g.path[1]; })[0];
      if (c && c.price <= st.cash) {
        var note = c.id === g.id ? c.name + '出产' + cargo + '，开工后下月通车。' :
          '沿 ' + g.path.map(name).join(' → ') + ' 建到货源，预计花费 ' + amount(g.price) + '。';
        return lesson(0,c.id === g.id ? '先建货源站' : '逐站接通货源',orderText + note,
          '建设' + c.name + ' · ' + amount(c.price),'#city-shop [data-city="' + c.id + '"]',
          function () { G.buyCity(c.id); });
      }
    }
    if (h.kind === 'train') {
      var f = G.facilityList().filter(function (x) { return x.key === 'locomotive'; })[0];
      if (f && st.cash >= f.price) {
        var tr = G.train(st.train);
        return lesson(2,name(h.source) + '已有' + cargo,
          '买一列' + tr.name + '就够了。每趟最多装 ' + tr.haul + ' 节，每月维护费 ' + amount(G.trainMaintenance()) + '。',
          '购入' + tr.name + ' · ' + amount(f.price),'#buy-fleet-panel [data-locomotive]:not(:disabled), #buy-fleet-panel [data-facility="locomotive"]',
          function () { G.buyFacility('locomotive'); });
      }
    }
    if (h.kind === 'ready' && !inDraft) {
      return lesson(3,'从' + name(h.source) + '运到' + destination,
        orderText + '点需求就会自动配车。整单报酬 ' + amount(order.reward) + '，发车前可看费用。',
        '接单 · ' + cargo + ' ×' + h.left,'#demand-board [data-order="' + order.id + '"]',
        function () { G.acceptOrder(order.id); });
    }
    if (h.kind === 'ready' && !st.draft.trainId) {
      var idle = st.fleet.filter(G.available)[0];
      return lesson(4,'选择空闲列车','货源和订单都已就绪，先给这趟运输配车。',
        '选择' + idle.name,'[data-loco="' + idle.id + '"]',function () { G.setDraftTrain(idle.id); });
    }
    if (h.kind === 'busy' && st.freight.length && !st.fleet.some(G.available)) {
      return lesson(5,'班列占用了列车','在货场的班列页可释放已返站的车辆，或者再买一列车。','查看体素货场','#open-yard',
        function () { el('open-yard').click(); });
    }
    if (h.kind === 'busy' || h.kind === 'moving') {
      return lesson(5,h.kind === 'moving' ? '货物已在途' : '暂无空闲列车',
        '等列车到站后再接单。固定线路占用的列车需要先解散线路才能手动派车。',
        '推进一月','#advance',G.advance);
    }
    if (inDraft) {
      return lesson(3,'这单可以先放一放',h.kind === 'late' ? '按当前路线赶不上交期，先选其他订单。' :
        (e.reason || '暂时无法发车') + '。移出派车计划不会取消需求。',
        '移出这单','#draft-orders',function () { G.removeOrder(order.id); });
    }
    return lesson(3,'先看看其他订单','当前资金或运力不足，点需求查看货源和费用。',
      '查看需求','#demand-board',function () {
        global.UI.revealTarget('#demand-board'); el('demand-board').scrollIntoView({block:'nearest'});
      });
  }

  function highlight(selector,scroll) {
    if (focusEl) focusEl.classList.remove('tut-focus');
    focusEl = selector ? document.querySelector(selector) : null;
    if (!focusEl) return;
    global.UI.revealTarget(selector);
    focusEl.classList.add('tut-focus');
    if (scroll) focusEl.scrollIntoView({block:'nearest'});
  }
  function checkProgress(st) {
    if (!active || !st || st.finished) return;
    var next = nextLesson(st), changed = !current || next.target !== current.target;
    current = next;
    el('tut-chapter').textContent = industry ? '新手教学 · 2/2 加工销售' : '新手教学 · 1/2 首单运输';
    el('tut-step').innerHTML = STEPS.map(function (text,i) {
      return '<span class="' + (i === next.step ? 'now' : i < next.step ? 'done' : '') +
        '"' + (i === next.step ? ' aria-current="step"' : '') + '>' +
        (i < next.step ? '✓' : i + 1) + ' ' + text + '</span>';
    }).join('<i>›</i>');
    el('tut-title').textContent = next.title;
    el('tut-body').textContent = next.body;
    el('tut-next').textContent = next.button;
    var extra = next.target === '#launch-btn' && st.extraLoad;
    var showExtra = industry && !industry.sale;
    el('tut-extra').classList.toggle('hidden',!extra && !showExtra);
    el('tut-ledger').classList.toggle('hidden',!industry);
    if (showExtra) el('tut-extra').textContent = '了解 AI 竞争';
    if (extra) {
      var add = G.demandById(extra.id);
      el('tut-extra').textContent = '拼单 · ' + N.cargo[add.cargo].name + '到' + name(add.city);
    }
    el('tut-skip').textContent = industry && industry.sale ? '关闭' : '跳过教程';
    highlight(next.target,changed);
  }
  function start() {
    var st = G.state;
    if (!st || st.finished) return;
    active = true; current = null; initialLedger = st.ledger; industry = null;
    el('tutorial').classList.remove('hidden');
    el('app').classList.add('learning');
    checkProgress(st);
  }
  function close() {
    active = false; current = null; initialLedger = null; industry = null;
    el('tutorial').classList.add('hidden');
    el('app').classList.remove('learning');
    highlight(null);
  }
  function next() {
    if (active && current && G.state && !G.state.finished) current.run();
  }

  function init() {
    renderBaseCards();
    initIpBase();
    initSearch();
    el('ip-base').onclick = function (e) {
      var c = e.target.closest('[data-ip-base]');
      if (c) begin(c.getAttribute('data-ip-base'));
    };
    el('start-btn').onclick = function () { if (selected) begin(selected); };
    el('tut-next').onclick = next;
    el('tut-ledger').onclick = function () {
      global.UI.revealTarget('#ledger'); el('ledger').scrollIntoView({block:'nearest'});
    };
    el('tut-extra').onclick = function () {
      if (!active) return;
      if (industry) {
        el('tut-title').textContent = '关注对手的下月目标';
        el('tut-body').textContent = '点目标站可定位并抢先建站。途经对手站要交过路费，送到对手站还要分成。';
        el('tut-extra').classList.add('hidden');
        if (el('rival-list').classList.contains('hidden')) el('rivals-toggle').click();
        highlight('#rivals',true);
      } else if (G.state.extraLoad) G.acceptOrder(G.state.extraLoad.id);
    };
    el('tut-skip').onclick = close;
    el('tutorial-btn').onclick = function () { start(); };
    G.onChange(checkProgress);
    // 调试/分享入口：?base=east 直接以该基地开局
    var params = new URLSearchParams(global.location.search), auto = params.get('base');
    var modes = {standard:'起步间距约 1,500 km',close:'起步间距约 600 km',intense:'起步间距约 230 km'};
    var difficulty = el('difficulty');
    if (Object.prototype.hasOwnProperty.call(modes,params.get('difficulty'))) difficulty.value = params.get('difficulty');
    difficulty.onchange = function () { el('difficulty-note').textContent = modes[this.value]; };
    difficulty.onchange();
    if (auto && (N.bases.some(function (b) { return b.id === auto; }) || N.realById[auto])) {
      selected = auto;
      begin(auto);
      var z = parseFloat(params.get('z')), lng = parseFloat(params.get('lng')), lat = parseFloat(params.get('lat'));
      if (isFinite(z) && isFinite(lng) && isFinite(lat)) global.GameMap.debugView(z, lng, lat);
    }
  }

  // 重置回基地选择页：清空开局浮层之外的临时界面状态
  function resetToStart() {
    close();
    el('start-screen').classList.remove('hidden');
    var lg = el('legend');
    if (lg && lg.classList.contains('open')) el('legend-toggle').click();
    var ms = el('more-stats');
    if (ms) ms.classList.add('hidden');
    renderBaseCards();
  }

  global.Tutorial = { init: init, start: start, close: close, resetToStart: resetToStart,
    visitYard:visitYard, get industry() { return industry; } };
  init();
})(window);
