/* 面板交互与渲染：主任务条 → 需求 → 派车 → 结算（只读 Game.state） */
(function (global) {
  'use strict';
  var G = global.Game, N = global.NETWORK;
  var autoTimer = null, toastTimer = null;
  var pinned = {}, legendOpen = false, lastMonth = null, lastCash = null, lastStage = null;
  var tipId = null, estDetailOpen = false, fleetOpen = false, tempLedger = false;

  function el(id) { return document.getElementById(id); }
  function fmt(n) { return (n >= 0 ? '+' : '') + Math.round(n).toLocaleString('zh-CN'); }
  function num(n) { return Math.round(n).toLocaleString('zh-CN'); }
  function esc(s) { return String(s).replace(/[&<>"]/g, ''); }
  var TIER_NAMES = { 1:'枢纽', 2:'一般站', 3:'小站' };
  var TIER_NOTES = { 1:'枢纽：产量高、库存上限大', 2:'一般站：产量中等', 3:'小站：产量较低' };
  function tierOf(s) { return TIER_NAMES[s && s.tier] ? s.tier : 3; }
  function tierBadge(tier) {
    var t = TIER_NAMES[tier] ? tier : 3;
    return '<span class="tier-badge tier-' + t + '">' + TIER_NAMES[t] + '</span>';
  }
  function tierBar(tier) {
    var t = TIER_NAMES[tier] ? tier : 3;
    return '<span class="tier-bar tier-' + t + '" aria-hidden="true"></span>';
  }
  function termText(due, month) {
    var n = due - month;
    return n <= 0 ? '本月到期' : '剩 ' + n + ' 月';
  }
  function cargoIcon(id) {
    var c = N.cargo[id];
    if (!c) return '';
    return '<img class="cargo-icon" src="assets/art/icons/' + id + '.png' +
      '" alt="' + esc(c.short) + '" title="' + esc(c.name) + '" style="border-color:' + c.color + '">';
  }
  function trainIcon(id) {
    return '<img class="train-icon" src="assets/art/trains/' + id + '-side.png" alt="列车" title="列车">';
  }
  function cashFloat(delta) {
    var c = el('cash-float');
    if (!c) return;
    c.textContent = fmt(delta);
    c.classList.remove('on'); void c.offsetWidth; c.classList.add('on');
  }
  function toast(msg, isErr) {
    if (isErr) {
      var t = el('toast');
      t.textContent = msg;
      t.className = 'toast show err';
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { t.className = 'toast'; }, 2200);
    } else {
      var fb = el('fb-last');
      if (fb) fb.textContent = msg;
    }
  }

  // ===== 当前主任务：由状态纯派生 =====
  var STAGES = {
    buyCity: { step:1, title:'买下第一座城',     hint:'站点面板里选相邻站点',   targetSel:'#city-shop',     actionId:'focus-action', actionText:'去买城 ↑',       tone:'normal' },
    buyTrain:{ step:1, title:'买第一台列车',     hint:'财富与升级里购入列车',   targetSel:'#facility-shop', actionId:'focus-action', actionText:'去买车 ↑',       tone:'normal' },
    accept:  { step:1, title:'接一条需求',       hint:'需求板按截止月排序',     targetSel:'#demand-board',  actionId:'focus-action', actionText:'去接单 ↑',       tone:'normal' },
    train:   { step:2, title:'选一列空闲列车',   hint:'列车等级决定车厢数',     targetSel:'#train-choice',  actionId:'focus-action', actionText:'去选车 ↑',       tone:'normal' },
    fix:     { step:2, title:'先解决卡点',       hint:'按提示修正派车计划',     targetSel:'#estimate',      actionId:'focus-action', actionText:'去修正 ↑',       tone:'warn' },
    launch:  { step:2, title:'确认发车',         hint:'装载与收益已就绪',       targetSel:'#launch-btn',    actionId:'launch-btn',   actionText:'',        tone:'good' },
    advance: { step:3, title:'推进一月看结算',   hint:'列车在途，按月交付',     targetSel:'#advance',       actionId:'advance',      actionText:'',        tone:'normal' }
  };
  function focusTask(st, e) {
    var stage, hint = '', sel = null;
    if (st.cities.length === 1 && !st.trips.length && !st.draft.orderIds.length) stage = 'buyCity';
    else if (!st.fleet.length && !st.trips.length && !st.draft.orderIds.length) stage = 'buyTrain';
    else if (st.draft.orderIds.length) {
      if (e.valid) stage = 'launch';
      else if (e.reason === '需要一列空闲列车') stage = 'train';
      else {
        stage = 'fix'; hint = e.reason || '';
        if (hint.indexOf('库存') >= 0) sel = '#advance';
        else if (hint.indexOf('列车') >= 0) sel = '#train-choice';
        else if (hint.indexOf('资金') >= 0) sel = '#facility-shop';
      }
    } else if (st.trips.length) stage = 'advance';
    else if (G.allDemands().length) stage = 'accept';
    else { stage = 'advance'; hint = '推进一月刷新订单池'; }
    if (stage === 'train' && !st.fleet.length) sel = '#facility-shop';
    var b = STAGES[stage];
    return { stage:stage, step:b.step, title:b.title, hint:hint || b.hint,
      targetSel:sel || b.targetSel, actionId:b.actionId, actionText:b.actionText, tone:b.tone };
  }
  function pulse(sel) {
    revealTarget(sel);
    var node = document.querySelector(sel);
    if (!node) return;
    if (node.scrollIntoView) node.scrollIntoView({ block:'nearest' });
    node.classList.remove('fb-pulse'); void node.offsetWidth; node.classList.add('fb-pulse');
    setTimeout(function () { node.classList.remove('fb-pulse'); }, 1200);
  }
  function focusAction() {
    var st = G.state;
    if (!st) return;
    var t = focusTask(st, G.estimate());
    pulse(t.targetSel);
    if (t.stage === 'train') pulse('#train-choice');
  }
  function renderFocus(st, task) {
    var steps = ['① 接单', '② 发车', '③ 结算'];
    el('fb-steps').innerHTML = steps.map(function (s, i) {
      return '<span class="' + (i + 1 === task.step ? 'on' : (i + 1 < task.step ? 'done' : '')) + '">' + s + '</span>';
    }).join(' → ');
    el('fb-title').textContent = task.title;
    el('fb-title').className = 'fb-title' + (task.tone === 'good' ? ' good' : (task.tone === 'warn' ? ' warn' : ''));
    el('fb-hint').textContent = task.hint.length > 30 ? task.hint.slice(0, 29) + '…' : task.hint;
    ['focus-action', 'launch-btn', 'advance'].forEach(function (id) {
      var b = el(id);
      if (!b || id === task.actionId) return;
      b.classList.remove('primary');
      if (!b.classList.contains('mini')) b.classList.add('btn-soft');
    });
    var main = el(task.actionId);
    if (main) { main.classList.remove('btn-soft', 'mini'); main.classList.add('primary'); }
    var fa = el('focus-action');
    fa.style.display = task.actionId === 'focus-action' ? '' : 'none';
    fa.textContent = task.actionText || '去处理 ↑';
    var tut = el('tutorial');
    el('focus-bar').classList.toggle('is-muted', !!(tut && !tut.classList.contains('hidden')));
  }

  // ===== 阶段式侧栏（只切 class，不重建节点） =====
  function setPanelOpen(key, open) {
    var p = document.querySelector('.panel[data-panel="' + key + '"]');
    if (!p) return;
    var head = p.querySelector('.panel-head'), body = p.querySelector('.panel-body');
    p.classList.toggle('collapsed', !open);
    if (body) body.classList.toggle('hidden', !open);
    if (head) head.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  // 站点 / 车辆两组 tab 共用切换协议
  function switchTab(group, which) {
    var box = document.querySelector('.tabs[data-tabs="' + group + '"]');
    if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll('.tab'), function (t) {
      t.classList.toggle('on', t.getAttribute('data-tab') === which);
    });
    if (group === 'stations') {
      el('owned-stations-list').classList.toggle('hidden', which !== 'owned');
      el('city-shop').classList.toggle('hidden', which !== 'buy');
    } else {
      el('owned-fleet-list').classList.toggle('hidden', which !== 'owned');
      el('buy-fleet-panel').classList.toggle('hidden', which !== 'buy');
    }
  }
  // 主任务条与空态引导指向隐藏 tab 时，先把它切出来
  function revealTarget(sel) {
    var node = document.querySelector(sel);
    if (!node) return;
    var panel = node.closest ? node.closest('.panel') : null;
    if (panel) setPanelOpen(panel.getAttribute('data-panel'), true);
    var buy = el('buy-fleet-panel');
    if (buy && buy.contains(node)) switchTab('fleet', 'buy');
    var shop = el('city-shop');
    if (shop && shop.contains(node)) switchTab('stations', 'buy');
  }
  function syncPanels(task) {
    var main, second;
    if (task.stage === 'buyCity') { main = 'stations'; second = 'upgrade'; }
    else if (task.stage === 'buyTrain') { main = 'upgrade'; second = 'stations'; }
    else {
      main = task.step === 1 ? 'orders' : (task.step === 2 ? 'dispatch' : 'ledger');
      second = task.step === 1 ? 'dispatch' : (task.step === 2 ? 'orders' : 'stations');
    }
    var panels = document.querySelectorAll('.panel[data-panel]');
    Array.prototype.forEach.call(panels, function (p) {
      var key = p.getAttribute('data-panel');
      if (pinned[key] !== undefined) return;
      var open = key === main || key === second || (tempLedger && key === 'ledger');
      setPanelOpen(key, open);
      var head = p.querySelector('.panel-head');
      if (head) head.classList.toggle('current', key === main);
    });
  }
  function resetPanels() {
    pinned = {}; tempLedger = false; lastMonth = null; lastCash = null;
    if (G.state) syncPanels(focusTask(G.state, G.estimate()));
  }
  function togglePanel(head) {
    var p = head.closest ? head.closest('.panel') : null;
    if (!p) return;
    var key = p.getAttribute('data-panel');
    var open = p.classList.contains('collapsed');
    pinned[key] = open;
    setPanelOpen(key, open);
  }

  // ===== 顶栏 / 信息折叠 =====
  function renderStats(st) {
    var last = st.ledger ? st.ledger.total : 0;
    var core = [
      ['资金', num(st.cash), 'gold'],
      ['月份', '第 ' + st.month + ' 月', ''],
      ['本月净利', fmt(last), last >= 0 ? 'good' : 'bad']
    ];
    el('stats').innerHTML = core.map(function (x) {
      return '<div class="stat"><span class="k">' + x[0] + '</span><span class="v ' + x[2] + '">' + x[1] + '</span></div>';
    }).join('');
    var more = [
      ['待满足需求', String(G.allDemands().length)],
      ['在途列车', st.trips.length + '/' + st.fleet.length],
      ['已解锁站点', st.cities.length + '/' + (N.real.length || N.stations.length)],
      ['净资产', num(G.netWorth())]
    ];
    var html = more.map(function (x) {
      return '<div class="ms-row"><span>' + x[0] + '</span><b>' + x[1] + '</b></div>';
    }).join('');
    html += '<div class="ms-note">第 ' + st.month + ' 月 · 基地 ' + esc(st.base.name) + '（' + esc(st.base.title) +
      '）· ' + esc(G.train(st.train).name) + ' · 车队 ' + st.fleet.length + ' 列</div>';
    html += '<div class="ms-note">' + esc(N.meta.snapshot) +
      (N.meta.realStations ? ' · 真实站点 ' + N.meta.realStations : '') +
      ' · 已解锁 ' + st.cities.length + '/' + (N.real.length || N.stations.length) + ' 真实站点</div>';
    el('more-stats').innerHTML = html;
    var clock = el('clock');
    if (clock) clock.textContent = '';
  }

  // ===== 需求板 =====
  function renderDemandBoard(st) {
    var list = G.allDemands();
    el('demand-count').textContent = list.length + ' 条 · 按截止月排序';
    el('orders-head').innerHTML = '<span>货</span><span>目的地</span><span>期限</span><span>报酬</span>';
    el('demand-board').innerHTML = list.length ? list.map(function (d) {
      var c = N.cargo[d.cargo];
      var cls = 'order-item' + (st.selectedOrder === d.id ? ' sel' : '') +
        (st.draft.orderIds.indexOf(d.id) >= 0 ? ' on' : '') +
        (d.due - st.month <= 2 ? ' urgent' : '');
      return '<div class="' + cls + '" data-order="' + d.id + '" title="' + esc(c.name) + ' ×' + d.qty +
        ' → ' + esc(d.cityName) + ' · ' + termText(d.due, st.month) + '">' +
        cargoIcon(d.cargo) +
        '<span class="oi-name">×' + d.qty + ' <span class="dim">' + esc(d.cityName) + '</span></span>' +
        '<span class="oi-meta">' + termText(d.due, st.month) + ' · +' + num(d.reward) + '</span></div>';
    }).join('') : '<span class="focus-guide" data-focus-target="#advance">暂无需求 · 推进一月刷新 ↑</span>';
  }

  // ===== 派车面板 =====
  function stationNames(ids) {
    return ids.map(function (id) { return esc(G.station(id).name); }).join(' → ');
  }
  function searchVia() {
    var query = el('via-search').value.trim();
    var hits = query ? G.searchStations(query, 8) : [];
    el('via-results').innerHTML = hits.map(function (s) {
      return '<button class="mini" data-via="' + s.id + '"' + (s.onRail ? '' : ' disabled') + '>' +
        esc(s.name) + (s.onRail ? ' ＋' : ' · 无轨道') + '</button>';
    }).join('') || (query ? '<span class="dim">未找到车站</span>' : '');
  }
  function renderVia(d, e) {
    el('via-editor').classList.toggle('hidden', !d.orderIds.length);
    if (!d.orderIds.length) {
      el('via-search').value = '';
      el('via-results').innerHTML = '';
    }
    el('via-stops').innerHTML = d.stops.map(function (id, i) {
      return '<button class="chip" data-remove-via="' + i + '" title="移除此途经站">' +
        (i + 1) + ' ' + esc(G.station(id).name) + ' ×</button>';
    }).join('');
    el('route-summary').innerHTML = e.route ? stationNames(e.stops) + ' · <b>' + e.km + ' km</b>' : '';
  }
  function renderDispatch(st, e) {
    var d = st.draft;
    renderVia(d, e);
    el('draft-orders').innerHTML = d.orderIds.length ? d.orderIds.map(function (id) {
      var o = G.demandById(id);
      return o ? '<span class="chip end" data-drop="' + id + '" title="点击移除">' +
        cargoIcon(o.cargo) + ' ×' + o.qty + ' @' + esc(G.station(o.city).name) + ' ✕</span>' : '';
    }).join('') : '<span class="focus-guide" data-focus-target="#demand-board">去接单 ↑</span>';
    el('train-choice').innerHTML = st.fleet.map(function (t) {
      var idle = t.status === 'idle';
      return '<button data-loco="' + t.id + '" class="' + (d.trainId === t.id ? 'on' : '') + '"' +
        (idle ? '' : ' disabled') + '>' + trainIcon(st.train) + esc(t.name) + (idle ? '' : ' 在途') + '</button>';
    }).join('');
    el('load-list').innerHTML = e.load.length ? e.load.map(function (l) {
      var o = G.demandById(l.orders[0]);
      return '<div class="load-item">' + cargoIcon(l.cargo) +
        '<span>×' + l.units + ' · ' + esc(G.station(l.from).name) + ' → ' +
        esc(o ? G.station(o.city).name : '') + '</span><span class="dim">欠 ' + (o ? o.qty : '—') + '</span></div>';
    }).join('') : '<span class="empty">选择订单后自动分配车厢</span>';

    var verdict = e.valid ? '✓ 可发车 · 预计净收益 ' + fmt(e.profit)
      : '✕ ' + (e.reason || '接单后在此预览装载与收益');
    var html = '<div class="est-verdict ' + (e.valid ? 'ok' : 'bad') + '">' + esc(verdict) + '</div>' +
      '<button class="est-toggle" id="est-toggle">明细 ' + (estDetailOpen ? '⌃' : '⌄') + '</button>' +
      '<div class="est-detail' + (estDetailOpen ? '' : ' hidden') + '" id="est-detail">';
    if (e.stops.length) {
      html += '<div class="line"><span>行程</span><b>' + e.stops.length + ' 站 / ' + e.km + ' km</b></div>';
      html += '<div class="dim">沿线车站　' + stationNames(e.route.passed) + '</div>';
      html += '<div class="line"><span>装载</span><b>' + e.units + ' / ' + e.cars + ' 节</b></div>';
      html += '<div class="line"><span>区间容量</span><b class="' + (e.capOk ? 'pos' : 'neg') + '">' + (e.capOk ? '可用' : '已满') + '</b></div>';
      html += '<div class="line"><span>预计走行</span><b>' + e.etaMonth + ' 月 · ' + e.duration + ' h</b></div>';
      html += '<div class="line"><span>交付收入 / 发车成本</span><b>' + num(e.revenue) + ' / ' + num(e.cost) + '</b></div>';
      html += '<div class="line profit"><span>预计净收益</span><b class="' + (e.profit >= 0 ? 'pos' : 'neg') + '">' + fmt(e.profit) + '</b></div>';
    } else html += '<div class="dim">接单后在此预览装载与收益</div>';
    html += '</div>';
    if (!d.orderIds.length) html += '<div class="focus-guide" data-focus-target="#demand-board">先在需求板接一条需求 ↑</div>';
    el('estimate').innerHTML = html;

    var reason = (!e.valid && e.reason && d.orderIds.length) ? e.reason : '';
    el('launch-reason').textContent = reason ? '✕ ' + reason : '';
    el('launch-btn').title = reason;
    el('launch-btn').disabled = !e.valid;
    el('launch-btn').textContent = '确认发车' + (e.valid ? '（成本 ' + num(e.cost) + '）' : '');

    el('fleet-count').textContent = st.trips.length + ' 在途 / ' + st.fleet.length + ' 列';
    el('fleet-toggle').textContent = '在途 ' + st.trips.length + ' 列 · 管理 ' + (fleetOpen ? '⌃' : '⌄');
    el('fleet').classList.toggle('hidden', !fleetOpen);
    el('fleet').innerHTML = st.trips.length ? st.trips.map(function (t) {
      var loco = G.fleetById(t.trainId);
      var following = global.GameMap.followingTrip === t.id;
      return '<div class="fleet-item' + (following ? ' sel' : '') + '" data-follow="' + t.id + '" title="点击跟随列车">' +
        trainIcon(st.train) + '<div class="name">' + esc(loco ? loco.name : t.id) +
        '<span class="sub">' + t.stops.length + ' 站 · ' + t.km + ' km · ETA ' + t.etaMonth + ' 月</span></div>' +
        '<button class="del" data-cancel="' + t.id + '" title="取消并丢弃货物">×</button></div>';
    }).join('') : '<span class="empty">暂无在途列车</span>';
  }

  function renderOwnedStations(st) {
    el('owned-stations-list').innerHTML = st.cities.map(function (id) {
      var s = G.station(id);
      var needs = s.demands.map(function (d) { return N.cargo[d.cargo].short + d.qty; }).join(' · ');
      var tier = tierOf(s);
      return '<div class="shop-item station-row" data-station-id="' + id + '" title="点击查看详情并定位">' +
        cargoIcon(s.produce) +
        '<div class="name">' + esc(s.name) + '<span class="sub">' +
        s.stock + '/' + s.stockCap + ' · 每月 +' + s.rate + (needs ? ' · 需 ' + esc(needs) : '') +
        '</span></div>' + tierBar(tier) + tierBadge(tier) +
        (id === st.home ? '<span class="dim">基地</span>' : '') + '</div>';
    }).join('');
  }

  // 已有车辆列表：开局为空时引导去购买 tab
  function renderFleetOwned(st) {
    var tr = G.train(st.train);
    el('owned-fleet-list').innerHTML = st.fleet.length ? st.fleet.map(function (t) {
      var trip = st.trips.filter(function (x) { return x.trainId === t.id; })[0];
      return '<div class="shop-item' + (trip ? ' owned' : '') + '" data-follow="' + (trip ? trip.id : '') + '">' +
        trainIcon(st.train) + '<div class="name">' + esc(t.name) +
        '<span class="sub">' + tr.haul + ' 节 · 速度 ×' + tr.speed + ' · ' +
        (trip ? '在途 · ETA ' + trip.etaMonth + ' 月' : '空闲') + '</span></div>' +
        '<span class="dim">' + (trip ? '在途' : '可派车') + '</span></div>';
    }).join('') : '<span class="focus-guide" data-buy-tab="1">还没有列车 · 去购买 ↑</span>';
  }

  function renderShop(st) {
    var list = G.cityCandidates(); // 已按方位收敛且配对城优先，不再二次排序
    el('city-shop').innerHTML = list.length ? list.map(function (c) {
      return '<div class="shop-item" data-focus-city="' + c.id + '" title="点击在地图上定位">' +
        cargoIcon(c.produce) + '<div class="name">' + esc(c.name) +
        '<span class="sub">产 ' + esc(N.cargo[c.produce].name) + ' ' + c.stock + '/' + c.stockCap +
        ' · 需 ' + cargoIcon(c.demand.cargo) + esc(N.cargo[c.demand.cargo].name) + ' ×' + c.demand.qty +
        '</span></div>' + tierBar(c.tier) + tierBadge(c.tier) +
        '<button class="buy" data-city="' + c.id + '"' + (st.cash >= c.price ? '' : ' disabled') + '>' +
        num(c.price) + '</button></div>';
    }).join('') : '<span class="empty">暂无线路相邻的可购买站点</span>';

    var ti = G.trainIndex(st.train);
    el('train-shop').innerHTML = N.trains.map(function (t, i) {
      var cur = i === ti, old = i < ti, can = i > ti && st.cash >= t.price;
      return '<div class="shop-item' + (cur ? ' owned' : '') + '">' + trainIcon(t.id) + '<div class="name">' + esc(t.name) +
        '<span class="sub">' + t.haul + ' 节 / 列 · 速度 ×' + t.speed + (t.electricOnly ? ' · 需 12 个已解锁站点' : '') + '</span></div>' +
        '<button class="buy" data-train="' + t.id + '"' + (cur || old || !can ? ' disabled' : '') + '>' +
        (cur ? (st.fleet.length ? '当前等级' : '待购车') : (old ? '已淘汰' : num(t.price))) + '</button></div>';
    }).join('');

    el('facility-shop').innerHTML = G.facilityList().map(function (f) {
      var can = f.enabled && st.cash >= f.price;
      return '<div class="shop-item"><div class="name">' + esc(f.name) + '<span class="sub">' + esc(f.desc) + '</span></div>' +
        '<button class="buy" data-facility="' + f.key + '"' + (can ? '' : ' disabled') + '>' + (f.enabled ? num(f.price) : '已满级') + '</button></div>';
    }).join('');
  }

  function renderLedger(st) {
    if (!st.ledger) { el('ledger').innerHTML = '<span class="empty">尚未结算，点击底部「推进一月」。</span>'; return; }
    var L = st.ledger;
    var html = '<div class="hl">第 ' + L.month + ' 月结算</div>';
    L.items.forEach(function (i) {
      html += '<div class="l"><span>' + esc(i.label) + '</span><span class="' + (i.value >= 0 ? 'pos' : 'neg') + '">' + fmt(i.value) + '</span></div>';
    });
    html += '<div class="sep"></div><div class="l"><span>本月净利</span><span class="' + (L.total >= 0 ? 'pos' : 'neg') + '"><b>' + fmt(L.total) + '</b></span></div>';
    html += '<div class="dim" style="margin-top:6px">资金 ' + num(st.cash) + ' · 净资产 ' + num(G.netWorth()) + '</div>';
    el('ledger').innerHTML = html;
  }

  function renderTimeline(st) {
    el('timeline-rows').innerHTML = st.trips.length ? st.trips.map(function (t) {
      var loco = G.fleetById(t.trainId), pct = Math.round(t.progress * 100);
      return '<div class="tr" data-trip="' + t.id + '" title="' + stationNames(t.stops) + '">' + trainIcon(st.train) + '<div class="lbl">' +
        esc((loco ? loco.name : t.id) + ' · ' + t.stops.length + ' 站 / ETA ' + t.etaMonth + ' 月') + '</div>' +
        '<div class="bar"><div class="fill" style="width:' + pct + '%"></div><div class="tick" style="left:' + pct + '%"></div></div>' +
        '<div class="val">' + pct + '%</div></div>';
    }).join('') : '<span class="focus-guide" data-focus-target="#demand-board">暂无在途列车 · 看需求 ↑</span>';
  }

  function updateTicks() {
    var st = G.state;
    if (!st) return;
    el('zoom-label').textContent = 'Z' + global.GameMap.zoom().toFixed(1);
    var rows = document.querySelectorAll('#timeline-rows .tr');
    st.trips.forEach(function (t) {
      for (var j = 0; j < rows.length; j++) {
        if (rows[j].getAttribute('data-trip') !== t.id) continue;
        var pct = Math.round(t.progress * 100) + '%';
        rows[j].querySelector('.tick').style.left = pct;
        rows[j].querySelector('.fill').style.width = pct;
        rows[j].querySelector('.val').textContent = pct;
      }
    });
  }

  // ===== 鼠标旁信息浮层（自然语言，不依赖图例） =====
  function showStationTip(id, x, y) {
    var st = G.state, s = G.station(id), box = el('station-tip');
    if (!st || !s || !box) return;
    if (tipId !== id) {
      tipId = id;
      var cargo = N.cargo[s.produce];
      var unlocked = G.stationAvailable(id);
      var cand = unlocked ? null : G.cityCandidates().filter(function (c) { return c.id === id; })[0];
      var tier = tierOf(s);
      var html = '<div class="tip-head"><span class="tip-name">' + esc(s.name) + '</span>' + tierBadge(tier) + '</div>' +
        '<div class="tip-tier-note">' + TIER_NOTES[tier] + '</div>';
      html += '<div class="tip-row">' + cargoIcon(s.produce) + (cargo ? esc(cargo.name) : '无产出') +
        ' · 库存 ' + s.stock + '/' + s.stockCap + ' · 每月 +' + s.rate + '</div>';
      var preview = cand ? cand.demand : null;
      html += '<div class="tip-label">需求 ' + (s.demands.length || (preview ? 1 : 0)) + '/2</div>';
      html += s.demands.length ? s.demands.map(function (d) {
        return '<div class="tip-row">' + cargoIcon(d.cargo) + '需 ' + esc(N.cargo[d.cargo].name) + ' ×' + d.qty +
          ' · ' + termText(d.due, st.month) + ' · +' + num(d.reward) + '</div>';
      }).join('') : (preview ?
        '<div class="tip-row">' + cargoIcon(preview.cargo) + '需 ' + esc(N.cargo[preview.cargo].name) +
          ' ×' + preview.qty + ' · 买下后生效</div>' : '<div class="dim">暂无需求</div>');
      if (cand) html += '<div class="tip-foot">可解锁 · ' + num(cand.price) + ' · 与 ' + esc(cand.from) + ' 线路相邻</div>';
      box.innerHTML = html;
      box.classList.remove('hidden');
    }
    var w = 226, h = box.offsetHeight || 130;
    box.style.left = Math.max(8, Math.min(x + 14, global.innerWidth - w - 8)) + 'px';
    box.style.top = Math.max(8, Math.min(y + 12, global.innerHeight - h - 8)) + 'px';
  }
  function hideStationTip() {
    tipId = null;
    var box = el('station-tip');
    if (box) box.classList.add('hidden');
  }

  // ===== 渲染总入口 =====
  function renderAll(st) {
    if (!st) return;
    var e = G.estimate();
    var task = focusTask(st, e);
    if (lastStage !== null && lastStage !== task.stage) tempLedger = false;
    if (lastMonth !== null && st.month !== lastMonth && st.ledger) {
      var L = st.ledger;
      var deliveries = L.items.filter(function (x) { return x.value > 0; }).length;
      el('fb-last').textContent = '上月净利 ' + fmt(L.total) + ' · 交付 ' + deliveries + ' 笔 · 维护 ' + num(-L.maintain);
      tempLedger = true;
    }
    renderStats(st); renderDemandBoard(st); renderDispatch(st, e);
    renderOwnedStations(st); renderFleetOwned(st); renderShop(st); renderLedger(st); renderTimeline(st);
    renderFocus(st, task); syncPanels(task);
    if (lastCash !== null && st.cash !== lastCash) cashFloat(st.cash - lastCash);
    lastMonth = st.month; lastCash = st.cash; lastStage = task.stage;
  }

  function bind() {
    el('demand-board').onclick = function (e) {
      var b = e.target.closest('[data-order]');
      if (b) G.acceptOrder(b.getAttribute('data-order'));
    };
    el('draft-orders').onclick = function (e) {
      var b = e.target.closest('[data-drop]');
      if (b) G.removeOrder(b.getAttribute('data-drop'));
    };
    el('via-search').oninput = searchVia;
    el('via-search').onkeydown = function (e) {
      if (e.key !== 'Enter' || e.isComposing) return;
      var first = el('via-results').querySelector('[data-via]:not(:disabled)');
      if (first) first.click();
    };
    el('via-editor').onclick = function (e) {
      var b = e.target.closest('[data-via]'), remove = e.target.closest('[data-remove-via]');
      if (b) {
        G.addVia(b.getAttribute('data-via'));
        el('via-search').value = '';
        searchVia();
        el('via-search').focus();
      } else if (remove) G.removeVia(+remove.getAttribute('data-remove-via'));
    };
    el('train-choice').onclick = function (e) {
      var b = e.target.closest('[data-loco]');
      if (b) G.setDraftTrain(b.getAttribute('data-loco'));
    };
    el('launch-btn').onclick = function () { G.dispatch(); };
    el('advance').onclick = function () { G.advance(); };
    el('focus-action').onclick = focusAction;
    el('info-toggle').onclick = function () { el('more-stats').classList.toggle('hidden'); };
    el('legend-toggle').onclick = function () {
      legendOpen = !legendOpen;
      el('legend').classList.toggle('open', legendOpen);
    };
    el('estimate').onclick = function (e) {
      if (!e.target.closest('#est-toggle')) return;
      estDetailOpen = !estDetailOpen;
      var d = el('est-detail'), b = el('est-toggle');
      if (d) d.classList.toggle('hidden', !estDetailOpen);
      if (b) b.textContent = '明细 ' + (estDetailOpen ? '⌃' : '⌄');
    };
    el('fleet-toggle').onclick = function () {
      fleetOpen = !fleetOpen;
      el('fleet').classList.toggle('hidden', !fleetOpen);
      el('fleet-toggle').textContent = '在途 ' + G.state.trips.length + ' 列 · 管理 ' + (fleetOpen ? '⌃' : '⌄');
    };
    el('reset').onclick = function () {
      if (!global.confirm('重置会清空当前进度并回到第 1 月，确定继续？')) return;
      if (autoTimer) { clearInterval(autoTimer); autoTimer = null; el('auto').textContent = '自动运行'; el('auto').classList.remove('running'); }
      G.reset(); hideStationTip(); resetPanels(); toast('已重置到第 1 月');
    };
    el('auto').onclick = function () {
      if (autoTimer) {
        clearInterval(autoTimer); autoTimer = null;
        el('auto').textContent = '自动运行'; el('auto').classList.remove('running');
      } else {
        autoTimer = setInterval(function () { G.advance(); }, 1600);
        el('auto').textContent = '■ 停止自动'; el('auto').classList.add('running');
      }
    };
    el('fleet').onclick = function (e) {
      var b = e.target.closest('[data-cancel]');
      if (b) {
        if (!global.confirm('取消出车会丢弃已装货物，确定继续？')) return;
        G.cancelTrip(b.getAttribute('data-cancel'));
        return;
      }
      var f = e.target.closest('[data-follow]');
      if (f && global.GameMap.followTrip) global.GameMap.followTrip(f.getAttribute('data-follow'));
    };
    el('timeline-rows').onclick = function (e) {
      var r = e.target.closest('[data-trip]');
      if (r && global.GameMap.followTrip) global.GameMap.followTrip(r.getAttribute('data-trip'));
    };
    el('city-shop').onclick = function (e) {
      var b = e.target.closest('[data-city]');
      if (b) { G.buyCity(b.getAttribute('data-city')); return; }
      var f = e.target.closest('[data-focus-city]');
      if (!f || !global.GameMap.focusStation) return;
      var id = f.getAttribute('data-focus-city');
      global.GameMap.focusStation(id);
      toast('已定位到 ' + G.station(id).name + ' · 看地图上的橙色虚线框');
    };
    Array.prototype.forEach.call(document.querySelectorAll('.tabs'), function (box) {
      box.onclick = function (e) {
        var b = e.target.closest('[data-tab]'); if (!b) return;
        switchTab(box.getAttribute('data-tabs'), b.getAttribute('data-tab'));
      };
    });
    el('upgrade-toggle').onclick = function () {
      var s = el('train-shop');
      s.classList.toggle('hidden');
      el('upgrade-toggle').textContent = '车型换代 ' + (s.classList.contains('hidden') ? '⌄' : '⌃');
    };
    el('owned-fleet-list').onclick = function (e) {
      var buy = e.target.closest('[data-buy-tab]');
      if (buy) { switchTab('fleet', 'buy'); pulse('#facility-shop'); return; }
      var f = e.target.closest('[data-follow]');
      if (f && f.getAttribute('data-follow') && global.GameMap.followTrip) {
        global.GameMap.followTrip(f.getAttribute('data-follow'));
      }
    };
    el('owned-stations-list').onclick = function (e) {
      var b = e.target.closest('[data-station-id]'); if (!b) return;
      var id = b.getAttribute('data-station-id');
      if (global.GameMap.focusStation) global.GameMap.focusStation(id);
    };
    el('train-shop').onclick = function (e) {
      var b = e.target.closest('[data-train]'); if (b) G.buyTrain(b.getAttribute('data-train'));
    };
    el('facility-shop').onclick = function (e) {
      var b = e.target.closest('[data-facility]'); if (b) G.buyFacility(b.getAttribute('data-facility'));
    };
    el('zoom-in').onclick = function () { global.GameMap.zoomBy(1.25); };
    el('zoom-out').onclick = function () { global.GameMap.zoomBy(1 / 1.25); };
    el('zoom-reset').onclick = function () { global.GameMap.resetView(); };
    el('start-help-toggle').onclick = function () { el('start-help').classList.toggle('hidden'); };
    el('filter-cargo').innerHTML = '<option value="">全货种</option>' + Object.keys(N.cargo).map(function (k) {
      return '<option value="' + k + '">' + esc(N.cargo[k].name) + '</option>';
    }).join('');
    function applyFilter() {
      if (global.GameMap.setFilter) global.GameMap.setFilter(el('filter-mode').value, el('filter-cargo').value);
    }
    el('filter-mode').onchange = applyFilter;
    el('filter-cargo').onchange = applyFilter;

    // 面板折叠：点击 / 键盘
    Array.prototype.forEach.call(document.querySelectorAll('.panel-head'), function (head) {
      head.onclick = function () { togglePanel(head); };
      head.onkeydown = function (ev) {
        if (ev.key !== 'Enter' && ev.key !== ' ') return;
        ev.preventDefault(); ev.stopPropagation();
        togglePanel(head);
      };
    });
    // 空态与主任务引导：只滚动 + 高亮，不改状态
    document.addEventListener('click', function (e) {
      var b = e.target.closest('[data-focus-target]');
      if (!b) return;
      pulse(b.getAttribute('data-focus-target'));
    });
    // 快捷键
    document.addEventListener('keydown', function (e) {
      var ae = document.activeElement || {};
      var tag = (ae.tagName || '').toLowerCase();
      var blocked = tag === 'input' || tag === 'select' || tag === 'textarea' || tag === 'button' ||
        (ae.classList && (ae.classList.contains('panel-head') || ae.classList.contains('tabs')));
      var modal = el('start-screen') && !el('start-screen').classList.contains('hidden');
      if (e.key === ' ' && !blocked && !modal) {
        e.preventDefault(); G.advance(); return;
      }
      if (e.key !== 'Escape') return;
      if (legendOpen) { el('legend-toggle').click(); e.preventDefault(); return; }
      if (!el('more-stats').classList.contains('hidden')) { el('more-stats').classList.add('hidden'); e.preventDefault(); return; }
      var tut = el('tutorial');
      if (tut && !tut.classList.contains('hidden')) { el('tut-skip').click(); e.preventDefault(); }
    });
    global.addEventListener('resize', function () {
      el('viewport-hint').classList.toggle('hidden', global.innerWidth >= 1000);
    });
    el('viewport-hint').classList.toggle('hidden', global.innerWidth >= 1000);
  }

  function init() {
    bind();
    // 开局屏遮挡主界面时 DOM 里也只保留一个主按钮
    ['launch-btn', 'advance'].forEach(function (id) {
      var b = el(id);
      b.classList.remove('primary'); b.classList.add('btn-soft');
    });
    G.onChange(renderAll);
    global.GameMap.init();
    setInterval(updateTicks, 90);
  }

  global.UI = { init: init, toast: toast, showStationTip: showStationTip, hideStationTip: hideStationTip,
    focusAction: focusAction, resetPanels: resetPanels, focusTask: focusTask, syncPanels: syncPanels };
  init();
})(window);
