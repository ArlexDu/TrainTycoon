/* 面板交互与渲染：主任务条 → 需求 → 派车 → 结算（只读 Game.state） */
(function (global) {
  'use strict';
  var G = global.Game, N = global.NETWORK;
  var toastTimer = null;
  function hhmm(m) {
    m = Math.floor(m);
    function pad(n) { return (n<10 ? '0' : '') + n; }
    return pad(Math.floor(m/60))+':'+pad(m%60);
  }
  function eta(time) {
    var day = N.timetable.dueDay(time);
    return '第'+day+'日 '+hhmm(time-(day-1)*1440+1e-7);
  }
  function clock(st) {
    var value = '第 '+dayOf(st)+' 天  '+(st.finished ? '已结算' : hhmm(st.minute));
    if (el('clock').textContent !== value) el('clock').textContent = value;
    var yardClock = el('yd-clock');
    if (yardClock && yardClock.textContent !== value) yardClock.textContent = value;
  }
  var pinned = {}, legendOpen = false, lastDay = null, lastCash = null, lastStage = null;
  var tipId = null, estDetailOpen = false, fleetOpen = false, tempLedger = false;

  function el(id) { return document.getElementById(id); }
  function fmt(n) {
    var value = Math.round(n);
    return value === 0 ? '0' : (value > 0 ? '+' : '') + value.toLocaleString('zh-CN');
  }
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
  function termText(due, day) {
    var n = due - day;
    return n <= 0 ? '今日到期' : '剩 ' + n + ' 日';
  }
  function cargoIcon(id) {
    var c = N.cargo[id] || N.products[id];
    if (!c) return '';
    return '<img class="cargo-icon" src="assets/art/icons/' + id + '.png' +
      '" alt="' + esc(c.short || c.name) + '" title="' + esc(c.name) + '" style="border-color:' + c.color + '">';
  }
  function trainIcon(id) {
    return '<img class="train-icon" src="assets/art/trains/' + id + '-engine.png" alt="" title="' + esc(G.train(id).name) + '">';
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
    buyCity: { step:1, title:'开通第一个邻站',   hint:'购买首单货源站，立即可用', targetSel:'#city-shop', actionId:'focus-action', actionText:'去建站', tone:'normal' },
    buyTrain:{ step:1, title:'买第一台列车',     hint:'购买车辆里选一列',       targetSel:'#train-buy-list', actionId:'focus-action', actionText:'去买车 ↑',       tone:'normal' },
    accept:  { step:1, title:'接一条需求',       hint:'先选标有「可发车」的订单',     targetSel:'#demand-board',  actionId:'focus-action', actionText:'去接单 ↑',       tone:'normal' },
    train:   { step:2, title:'选一列空闲列车',   hint:'列车等级决定车厢数',     targetSel:'#train-choice',  actionId:'focus-action', actionText:'去选车 ↑',       tone:'normal' },
    fix:     { step:2, title:'先解决卡点',       hint:'按提示修正派车计划',     targetSel:'#estimate',      actionId:'focus-action', actionText:'去修正 ↑',       tone:'warn' },
    launch:  { step:2, title:'确认发车',         hint:'装载与收益已就绪',       targetSel:'#launch-btn',    actionId:'launch-btn',   actionText:'',        tone:'good' },
    advance: { step:3, title:'列车自动运行',    hint:'点下方跟车 · 卸完到账 · 可快进至次日',     targetSel:'#advance',       actionId:'advance',      actionText:'',        tone:'normal' }
  };
  function focusTask(st, e) {
    var stage, hint = '', sel = null;
    if (st.finished) return { stage:'finished', step:3, title:'赛期结束', hint:st.finished.reason,
      actionId:'focus-action', actionText:'查看排名', tone:'good' };
    var order = st.orderHints[st.selectedOrder];
    if (order && order.resume && st.draft.orderIds.length === 1) {
      return {stage:'launch',step:2,title:order.resume.lineId+' 可以接这单',hint:'沿用原线路和配车，运完后自动返站',
        actionId:'focus-action',targetSel:'#supply-guide',actionText:'查看续单',tone:'good'};
    }
    if (!e.valid && order && order.kind === 'expand') {
      return {stage:'fix',step:2,title:'先接通货源',hint:orderInfo(order).note,
        actionId:'focus-action',targetSel:'#supply-guide',actionText:'看建站路线',tone:'normal'};
    }
    var alert = !st.draft.orderIds.length && G.industry.attention();
    if (alert && alert.lost) {
      return {stage:'buyCity',step:3,title:G.station(alert.lost).name+' 已被买断',
        hint:'赎回站点可恢复生产和运输',actionId:'focus-action',actionText:'查看赎回',
        targetSel:'#city-shop [data-city="'+alert.lost+'"]',tone:'warn'};
    }
    if (alert && alert.product) {
      return {stage:'lines',step:3,title:'昨日净利 '+fmt(st.ledger.total),
        hint:G.station(alert.station).name+'的'+N.products[alert.product].name+'可售 '+num(alert.amount),
        yardId:alert.station,yardTab:'stock',actionId:'focus-action',actionText:'管理库存',tone:'warn'};
    }
    if (alert) {
      var f = alert.line, station = G.station(f.to).name;
      return {stage:'lines',step:3,title:f.id+' · '+station+(alert.space?' 缺 '+alert.space+' 格仓位':' 未发车'),
        hint:alert.space?'出售成品、调走库存或扩建仓库':alert.reason, tone:'warn',
        yardId:f.to, yardTab:alert.tab, actionId:'focus-action', actionText:alert.space?'整理仓库':'检查班列'};
    }
    if (st.lines.some(function (l) { return l.waiting; }) && !st.trips.length && !st.draft.orderIds.length) {
      return {stage:'lines',step:3,title:'固定线路待接单',hint:'选择下一单继续跑，或解散线路释放列车',
        actionId:'focus-action',actionText:'查看线路',targetSel:'#service-list',tone:'normal'};
    }
    if (st.freight.length && !st.trips.length && !st.draft.orderIds.length && !st.fleet.some(G.available)) {
      return {stage:'lines',step:3,title:'工业班列 · ' + st.freight.length + ' 条',hint:'推进一天运料加工 · 在体素货场调整排班或释放车辆',actionId:'advance',targetSel:'#advance',tone:'normal'};
    }
    if (st.lines.length && !st.trips.length && !st.draft.orderIds.length && !st.fleet.some(G.available)) {
      return {stage:'lines',step:3,title:'固定线路经营',hint:'在固定线路中检查库存、交期和发车状态',actionId:'advance',targetSel:'#advance',tone:'normal'};
    }
    if (st.cities.length === 1 && !st.trips.length && !st.draft.orderIds.length) stage = 'buyCity';
    else if (!st.fleet.length && !st.trips.length && !st.draft.orderIds.length) stage = 'buyTrain';
    else if (st.draft.orderIds.length) {
      if (e.valid) stage = 'launch';
      else if (e.reason === '需要一列空闲列车') stage = 'train';
      else {
        stage = 'fix'; hint = e.reason || '';
        if (st.suggestion) sel = '#supply-guide';
        else if (hint.indexOf('库存') >= 0) sel = '#advance';
        else if (hint.indexOf('列车') >= 0) sel = '#train-choice';
        else if (hint.indexOf('资金') >= 0) sel = '#train-buy-list';
      }
    } else if (st.trips.length) {
      stage = 'advance';
      if (!st.running) return {stage:stage,step:3,title:'已暂停',hint:'继续走时，或快进至次日结算',
        actionId:'focus-action',actionText:'继续运行',targetSel:'#auto',tone:'normal'};
    }
    else if (G.allDemands().length) {
      stage = 'accept';
      if (!Object.keys(st.orderHints).some(function (id) { return st.orderHints[id].kind === 'ready'; })) {
        hint = '点需求查看货源，或推进一天等补货';
      }
    }
    else { stage = 'advance'; hint = '推进一天刷新订单池'; }
    if (stage === 'train' && !st.fleet.some(G.available)) {
      sel = '#train-buy-list';
      if (st.freight.length) hint = '可购车或在体素货场释放班列';
      else if (st.lines.length) hint = '可购车或从固定线路释放列车';
    }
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
    if (st.finished) { openRank(); return; }
    var t = focusTask(st, G.estimate());
    if (t.targetSel === '#service-list') return openLines();
    if (t.targetSel === '#auto') return G.setRunning(true);
    pulse(t.targetSel);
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
    if (task.yardId) {
      fa.dataset.openYard = task.yardId;
      fa.dataset.yardTab = task.yardTab;
    } else {
      delete fa.dataset.openYard;
      delete fa.dataset.yardTab;
    }
    fa.style.display = task.actionId === 'focus-action' ? '' : 'none';
    fa.textContent = task.actionText || '去处理 ↑';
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
    if (task.stage === 'lines') { main = 'lines'; second = 'ledger'; }
    else if (task.stage === 'buyCity') { main = 'stations'; second = 'orders'; }
    else if (task.stage === 'buyTrain') { main = 'upgrade'; second = 'orders'; }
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
    pinned = {}; tempLedger = false; lastDay = null; lastCash = null;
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

  // ===== 四方经营 =====
  var activeGame, selectedCity, lastEvent, rivalOrders = false;
  var tradeLabel = { buy:'买站', takeover:'买断', redeem:'赎回' };
  function dayOf(st) { return st.finished ? st.finished.day : st.day; }
  function marker(a) {
    return '<i class="team-ring" style="color:' + a.color + '"></i>';
  }
  function teamName(id) {
    var a = G.actor(id);
    return a ? '<b style="color:' + a.color + '">' + marker(a) + esc(a.name) + '</b>' : '未占领';
  }
  function tradeButton(c) {
    var disabled = G.state.finished || c.cooldown || G.state.cash < c.price;
    return '<button class="buy" data-city="' + c.id + '" data-trade="' + c.type + '"' +
      (disabled ? ' disabled' : '') + '>' + (c.cooldown ? '冷却 ' + c.cooldown + ' 日' :
        (c.type === 'buy' ? '' : tradeLabel[c.type] + ' ') + num(c.price)) + '</button>';
  }
  function connectionText(c) {
    return c.fromId ? '从' + esc(c.from) + '出发 · 沿轨 ' + c.km + ' km' : '原有站点 · 可直接赎回';
  }
  function stationFees(s) {
    if (!s.owner || s.owner === 'player') return '';
    var fee = G.rentFor(s.id,100);
    return '<div class="sc-row">过路费 ' + fee.toll + ' / 次 · 交付分成 ' + fee.share + '%</div>';
  }
  function promises(st, id) {
    var result = [];
    st.ai.forEach(function (a) {
      [a.intent, a.second].forEach(function (p) {
        if (p && p.targetId === id && p.owner === G.ownerOf(id)) {
          result.push(esc(a.name) + ' 次日' + tradeLabel[p.type] + ' · ' + num(p.price));
        }
      });
    });
    return result.join('<br>');
  }
  function factorySummary(id) {
    var y = G.industry.yard(id), labels = [];
    y.buildings.forEach(function (b) {
      var c = N.facilities[b.type];
      if (!c.output) return;
      labels.push(esc(c.name + ' · ' + (b.paused ? '停产' : b.last ? '昨日产出 ' + b.last + ' 件' : G.industry.shortage(id,b) || '待加工')));
    });
    var products = Object.keys(y.bins).filter(function (k) { return N.products[k] && y.bins[k]; });
    if (products.length) labels.push('可出售 · ' + products.map(function (k) {
      return cargoIcon(k) + esc(N.products[k].name) + ' ×' + y.bins[k];
    }).join('、'));
    return labels.length ? '<div class="sc-label">' + labels.join(' / ') + '</div>' : '';
  }
  function renderCard() {
    if (!selectedCity) return;
    var s = G.station(selectedCity), st = G.state, a = G.actor(s.owner);
    var c = G.cityCandidates().filter(function (x) { return x.id === s.id; })[0];
    var plan = promises(st,s.id);
    el('station-card').innerHTML = '<div class="sc-head">' + esc(s.name) + tierBadge(s.tier) +
      '<button class="dim" data-close-card aria-label="关闭站点详情">×</button></div>' +
      '<div class="sc-row">' + teamName(s.owner) + (a && a.home === s.id ? ' · 基地' : '') + '</div>' +
      stationFees(s) + '<div class="sc-row">' + cargoIcon(s.produce) + esc(N.cargo[s.produce].name) +
      ' ' + s.stock + '/' + s.stockCap + ' · 日产 ' + s.rate + '</div>' +
      (st.cities.indexOf(s.id) >= 0 ? factorySummary(s.id) + '<button class="mini sc-order" data-open-yard="' + s.id + '">▦ 进入体素货场</button>' : '') +
      s.demands.map(function (d) {
        return '<button class="mini sc-order" data-order="' + d.id + '"' + (st.finished ? ' disabled' : '') + '>接单 · ' +
          esc(N.cargo[d.cargo].name) + ' ×' + d.qty + '　+' + num(d.reward) + '</button>';
      }).join('') + (plan ? '<div class="sc-label">' + plan + '</div>' : '') +
      (c ? '<div class="sc-label">' + connectionText(c) + '</div><div class="sc-actions"><span>' + (c.type === 'buy' ? '购买价' : c.cooldown ?
        '买断价 ' + num(c.price) : st.cash < c.price ? '资金不足' : '付给' + esc(a.name)) + '</span>' + tradeButton(c) + '</div>' :
        (s.owner === 'player' ? '' : '<div class="sc-label">超出我方当前交易范围</div>'));
  }
  function showStationCard(id, locate) {
    selectedCity = id;
    hideStationTip();
    global.GameMap.highlightCity(id, locate);
    el('station-card').classList.toggle('hidden', !id);
    renderCard();
  }
  function target(p) {
    if (!p) return '';
    var stale = G.ownerOf(p.targetId) !== p.owner;
    return '<button class="bid' + (p.owner === 'player' && !stale ? ' threatened' : '') +
      '" data-locate="' + p.targetId + '" title="定位 ' + esc(G.station(p.targetId).name) + '">' +
      (stale ? '失效 ' : p.owner ? '买断 ' : '') + esc(G.station(p.targetId).name) +
      (stale ? '' : ' ' + num(p.price)) + '</button>';
  }
  function renderRank(st) {
    var rank = st.finished ? st.finished.ranking : G.ranking();
    var place = 0;
    el('standings-title').textContent = (st.finished ? '最终排名 · ' + st.finished.reason : '经营排名') +
      '　' + dayOf(st) + ' / ' + st.dayLimit + ' 日';
    el('ranking-table').innerHTML = '<table><thead><tr><th>名次</th><th>铁路公司</th><th>净资产</th>' +
      '<th>城数</th><th>枢纽</th><th>累计利润</th></tr></thead><tbody>' +
      rank.map(function (r,i) {
        var prev = rank[i-1];
        if (!prev || r.worth !== prev.worth || r.count !== prev.count || r.profit !== prev.profit) place = i + 1;
        return '<tr' + (r.id === 'player' ? ' class="me"' : '') + '><td>' + place + '</td><td>' +
          teamName(r.id) + '</td><td>' + num(r.worth) + '</td><td>' + r.count + '</td><td>' +
          r.hubs + '</td><td>' + fmt(r.profit) + '</td></tr>';
      }).join('') + '</tbody></table><p>第 ' + st.dayLimit + ' 日结算后结束。任一方控制 ' +
      st.hubGoal + ' 座枢纽可提前结束。<br>按净资产排名，同分依次比较城数、累计利润。</p>';
    el('ranking-reset').classList.toggle('hidden', !st.finished);
  }
  function openRank() {
    if (G.state.running) G.setRunning(false);
    renderRank(G.state);
    el('standings').classList.remove('hidden');
    el('ranking-close').focus();
  }
  function showEvents(st) {
    el('rival-events').innerHTML = st.events.slice(0,30).map(function (e) {
      return '<button data-locate="' + e.city + '"><span class="dim">' + e.day + '日 </span>' +
        esc(e.message) + '</button>';
    }).join('') || '<span class="dim">推进一天后在此查看扩张与交易记录</span>';
    var end = st.events.indexOf(lastEvent);
    if (end === 0) return;
    var recent = st.events.slice(0, end < 0 ? st.events.length : end);
    lastEvent = st.events[0];
    var focus = recent.filter(function (e) {
      return e.type === 'intent' && G.ownerOf(e.city) === 'player' ||
        e.type === 'takeover' && st.lost[e.city] !== undefined;
    })[0] || recent.filter(function (e) { return e.type === 'rent' || e.type === 'redeem'; })[0] ||
      recent.filter(function (e) { return e.type === 'takeover' || e.type === 'intent'; })[0];
    if (!focus) return;
    var t = el('toast');
    t.textContent = focus.message;
    t.className = 'toast show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast'; }, 3400);
  }
  function renderRivals(st) {
    var all = [st].concat(st.ai);
    el('rivals').classList.toggle('hidden', !st.ai.length);
    el('contest-score').classList.toggle('hidden', !st.ai.length);
    el('contest-score').innerHTML = '城数　' + all.map(function (a) {
      return '<b title="' + esc(a.name) + '" style="color:' + a.color + '">' + marker(a) + a.cities.length + '</b>';
    }).join('') + '排名 ↗';
    el('rival-list').innerHTML = st.ai.map(function (a) {
      var home = a.cities.indexOf(a.home) >= 0 ? a.home : a.cities[0];
      return '<div class="rival"><div class="rival-stats"><button data-locate="' + (home || a.home) +
        '" title="定位 ' + esc(G.station(home || a.home).name) + '">' + teamName(a.id) + '</button>' +
        '<b>' + a.cities.length + '城' + (a.gained ? '<small> +' + a.gained + '</small>' : '') +
        '</b><span title="资金 · 昨日经营收入 +' + a.income + '，按站点产能折算">¥' + num(a.cash) +
        '</span><span>收租 ' + num(a.rentDay) + '</span></div>' +
        (st.finished ? '' : '<div class="rival-bids"><span class="dim">次日</span>' +
          (a.intent ? target(a.intent) + target(a.second) : '暂缓扩张') + '</div>') + '</div>';
    }).join('');
    el('team-key').innerHTML = all.map(function (a) { return teamName(a.id); }).join('') +
      '<span>虚线 · 争夺区</span>';
    el('map-hint').textContent = st.suggestion ? '黄虚线标示建议建设路径 · 实际运费按轨道里程计算' : '彩环标示归属 · 点站看租费 · 点列车看线路';
    showEvents(st);
    renderCard();
    if (st.finished && lastDay !== st.day) {
      openRank();
      el('tut-skip').click();
    } else if (!el('standings').classList.contains('hidden')) renderRank(st);
    el('advance').disabled = el('auto').disabled = !!st.finished;
  }

  // ===== 顶栏 / 信息折叠 =====
  function renderStats(st) {
    var last = st.ledger ? st.ledger.total : 0;
    var core = [
      ['资金', num(st.cash), 'gold'],
      ['经营日', dayOf(st) + ' / ' + st.dayLimit + ' 天', ''],
      ['昨日经营净利', fmt(last), last >= 0 ? 'good' : 'bad']
    ];
    el('stats').innerHTML = core.map(function (x) {
      return '<div class="stat"><span class="k">' + x[0] + '</span><span class="v ' + x[2] + '">' + x[1] + '</span></div>';
    }).join('');
    var more = [
      ['竞争强度', {standard:'标准',close:'近邻',intense:'激烈'}[st.difficulty]],
      ['待满足需求', String(G.allDemands().length)],
      ['在途列车', st.trips.length + '/' + st.fleet.length],
      ['已解锁站点', st.cities.length + '/' + (N.real.length || N.stations.length)],
      ['净资产', num(G.netWorth())]
    ];
    var html = more.map(function (x) {
      return '<div class="ms-row"><span>' + x[0] + '</span><b>' + x[1] + '</b></div>';
    }).join('');
    html += '<div class="ms-note">第 ' + dayOf(st) + ' 日 · 基地 ' + esc(st.base.name) + '（' + esc(st.base.title) +
      '）· ' + esc(G.train(st.train).name) + ' · 车队 ' + st.fleet.length + ' 列</div>';
    html += '<div class="ms-note">' + esc(N.meta.snapshot) +
      (N.meta.realStations ? ' · 真实站点 ' + N.meta.realStations : '') +
      ' · 已解锁 ' + st.cities.length + '/' + (N.real.length || N.stations.length) + ' 真实站点</div>';
    el('more-stats').innerHTML = html;
    clock(st);
    el('auto').textContent = st.running ? 'Ⅱ 暂停' : '▶ 继续';
    el('auto').classList.toggle('running',st.running);
    el('speed').textContent = st.speed+'×';
    el('speed').disabled = !!st.finished;
  }

  // ===== 需求板 =====
  function orderInfo(h) {
    if (!h) return {label:'对手站',note:'点选查看租费和分成'};
    if (h.resume) return {label:'可续单',note:h.resume.lineId+' · 首趟 '+h.resume.units+' 节 '+fmt(h.resume.profit)};
    var g = h.guide, src = h.source && G.station(h.source);
    var place = src ? (src.owner === 'player' ? '' : '借用') + src.name + '装货' : '';
    switch (h.kind) {
      case 'moving': return {label:'已在途',note:'无需重复派车'};
      case 'ready': return {label:'可发车',note:place + ' · ' + (h.units < h.left ? h.units + ' 节' : '单趟') + fmt(h.profit)};
      case 'train': return {label:'待购车',note:place + ' · 先买一列车'};
      case 'busy': return {label:'等空车',note:place};
      case 'expand':
        return {label:h.source ? '附近缺货' : '缺货源',
          note:G.station(g.id).name + ' · 还需购入 ' + (g.path.length-1) + ' 站 / ' + num(g.price)};
      case 'late': return {label:'赶不及',note:'单趟无法按期送达'};
      case 'blocked': return {label:'暂缓',note:h.reason};
      case 'loss': return {label:'单趟亏损',note:place + ' · ' + fmt(h.profit)};
      default: return {label:'缺货源',note:'缺少可达货源或库存'};
    }
  }
  function renderDemandBoard(st) {
    var all = G.allDemands();
    var ours = all.filter(function (d) { return G.ownerOf(d.city) === 'player'; });
    var list = rivalOrders ? all.filter(function (d) { return G.ownerOf(d.city) !== 'player'; }) : ours;
    el('demand-scope').innerHTML = '<button class="tab' + (rivalOrders ? '' : ' on') +
      '" data-scope="me">我方 ' + ours.length + '</button><button class="tab' + (rivalOrders ? ' on' : '') +
      '" data-scope="ai">对手 ' + (all.length - ours.length) + '</button>';
    var priority = {ready:0,train:1,busy:2,expand:3,blocked:4,missing:5,loss:6,late:7,moving:8};
    function rank(d) {
      var h = st.orderHints[d.id];
      return h ? (h.resume ? 0 : priority[h.kind]) : 10;
    }
    if (!rivalOrders) list.sort(function (a,b) { return rank(a)-rank(b) || a.due-b.due; });
    var ready = list.filter(function (d) { return rank(d) === 0; }).length;
    el('demand-count').textContent = list.length + ' 条 · ' + (rivalOrders ? '按截止日排序' : '当前可发 ' + ready + ' 条');
    el('orders-head').innerHTML = '<span>货物与目的地</span><span>整单报酬 / 期限</span>';
    el('demand-board').innerHTML = list.length ? list.map(function (d) {
      var c = N.cargo[d.cargo], h = st.orderHints[d.id], info = orderInfo(h);
      var on = st.draft.orderIds.indexOf(d.id) >= 0;
      var cls = 'order-item' + (st.selectedOrder === d.id ? ' sel' : '') +
        (on ? ' on' : '') + (d.due - st.day <= 2 ? ' urgent' : '');
      var note = st.finished ? '本局已结算' : esc(info.note);
      return '<button class="' + cls + '" data-order="' + d.id + '" aria-pressed="' + on + '"' +
        (st.finished || (h && !h.left) ? ' disabled' : '') +
        ' title="' + esc(c.name) + ' ×' + d.qty + ' → ' + esc(d.cityName) + ' · ' + note + '">' +
        '<span class="oi-line">' + cargoIcon(d.cargo) + '<span class="oi-name">' +
        (rivalOrders ? marker(G.actor(G.ownerOf(d.city))) : '') + esc(c.name) + ' ×' + d.qty + ' → ' +
        esc(d.cityName) + '</span><b>+' + num(d.reward) + '</b></span>' +
        '<span class="oi-line"><span class="oi-status ' + (h ? h.kind : '') + '">' +
        (st.finished ? '结束' : (on ? '✓ ' : '') + info.label) +
        '</span><span class="oi-note">' + note + '</span><span class="oi-meta">' +
        termText(d.due, st.day) + '</span></span></button>';
    }).join('') : '<span class="focus-guide" data-focus-target="#advance">暂无需求 · 推进一天刷新 ↑</span>';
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
      var idle = G.available(t);
      return '<button data-loco="' + t.id + '" class="' + (d.trainId === t.id ? 'on' : '') + '"' +
        (idle ? '' : ' disabled') + '>' + trainIcon(st.train) + esc(t.name) + (idle ? '' : t.lineId ? ' · ' + t.lineId : ' 在途') + '</button>';
    }).join('');
    el('load-list').innerHTML = e.load.length ? loadPreview(e.load) + e.load.map(function (l) {
      var o = G.demandById(l.orders[0]);
      return '<div class="load-item">' + cargoIcon(l.cargo) +
        '<span>×' + l.units + ' · ' + esc(G.station(l.from).name) + ' → ' +
        esc(o ? G.station(o.city).name : '') + '</span><span class="dim">欠 ' + (o ? o.qty : '—') + '</span></div>';
    }).join('') : '<span class="empty">选择订单后自动分配车厢</span>';

    var hint = st.orderHints[st.selectedOrder];
    var useLine = !e.valid && hint && hint.resume && d.orderIds.length === 1;
    var verdict = useLine ? '可用上方固定线路接单，手动派车需另配空车' : e.valid ? '✓ 可发车 · 单趟预计 ' + fmt(e.profit)
      : !d.orderIds.length ? '点选需求，查看装货站和预计收益'
      : hint && hint.kind === 'expand' ? '先按上方路线开通货源站'
      : '✕ ' + e.reason;
    var tone = e.valid ? 'ok' : useLine || !d.orderIds.length || st.suggestion ? 'pending' : 'bad';
    var html = '<div class="est-verdict ' + tone + '">' + esc(verdict) + '</div>' +
      (e.valid ? '<div class="est-day">'+(e.dayProfit === undefined ? '跨日交付，收入按卸货日入账' :
        '预计今日净利 <b class="'+(e.dayProfit<0?'neg':'pos')+'">'+fmt(e.dayProfit)+'</b>'+
        (e.dayProfit<0?' · 保本还差 '+num(-e.dayProfit):''))+
        '<div class="dim">今日维护 −'+num(e.maintenance)+(e.dayProfit === undefined?'':' · 仅含已入账收支和本趟')+'</div></div>' : '') +
      '<button class="est-toggle" id="est-toggle">明细 ' + (estDetailOpen ? '⌃' : '⌄') + '</button>' +
      '<div class="est-detail' + (estDetailOpen ? '' : ' hidden') + '" id="est-detail">';
    if (e.stops.length) {
      html += '<div class="line"><span>行程</span><b>' + e.stops.length + ' 站 / ' + e.km + ' km</b></div>';
      html += '<div class="dim">沿线车站　' + stationNames(e.route.passed) + '</div>';
      html += '<div class="line"><span>装载</span><b>' + e.units + ' / ' + e.cars + ' 节</b></div>';
      html += '<div class="line"><span>区间容量</span><b class="' + (e.capOk ? 'pos' : 'neg') + '">' + (e.capOk ? '可用' : '已满') + '</b></div>';
      html += '<div class="line"><span>预计卸完</span><b>' + eta(e.schedule.end) + '</b></div>' +
        '<div class="dim">' + e.schedule.kmh + ' km/h · 行驶 ' + Math.ceil(e.schedule.travel) +
        ' 分 · 装卸 ' + e.schedule.dwell + ' 分 · 排队 ' + Math.ceil(e.schedule.wait) + ' 分</div>';
      html += '<div class="line"><span>交付收入 / 发车成本</span><b>' + num(e.revenue) + ' / ' + num(e.cost) + '</b></div>';
      html += '<div class="line profit"><span>单趟利润（未扣维护）</span><b class="' + (e.profit >= 0 ? 'pos' : 'neg') + '">' + fmt(e.profit) + '</b></div>';
    } else html += '<div class="dim">接单后在此预览装载与收益</div>';
    html += '</div>';
    if (e.route) {
      var payees = Object.keys(e.payees).map(function (id) {
        return teamName(id) + ' ' + num(e.payees[id]);
      }).join(' · ');
      html += '<div class="rent-estimate">预计过路费 ' + num(e.toll) + ' · 交付分成 ' + num(e.share) +
        (payees ? '<br>收款方　' + payees : '') + '</div>';
    }
    if (!d.orderIds.length) html += '<div class="focus-guide" data-focus-target="#demand-board">先在需求板接一条需求 ↑</div>';
    el('estimate').innerHTML = html;

    var reason = (!e.valid && e.reason && d.orderIds.length) ? e.reason : '';
    el('launch-reason').textContent = e.lateLoad ? G.station(e.lateLoad.city).name + '这单赶不上交期，建议移出' : '';
    el('launch-btn').title = reason;
    el('launch-btn').disabled = !!st.finished || !e.valid;
    el('launch-btn').textContent = '确认发车' + (e.valid ? '（成本 ' + num(e.cost) + '）' : '');

    el('fleet-count').textContent = st.trips.length + ' 在途 / ' + st.fleet.length + ' 列';
    el('fleet-toggle').textContent = '在途 ' + st.trips.length + ' 列 · 管理 ' + (fleetOpen ? '⌃' : '⌄');
    el('fleet').classList.toggle('hidden', !fleetOpen);
    el('fleet').innerHTML = st.trips.length ? st.trips.map(function (t) {
      var loco = G.fleetById(t.trainId);
      var following = global.GameMap.followingTrip === t.id;
      return '<div class="fleet-item' + (following ? ' sel' : '') + '" data-follow="' + t.id + '" title="点击跟随列车">' +
        trainIcon(t.schedule.model) + '<div class="name">' + esc(loco ? loco.name : t.id) +
        '<span class="sub">' + t.stops.length + ' 站 · ' + t.km + ' km · ' + eta(t.schedule.end) + '</span></div>' +
        (t.lineId && !t.industry ? '<span class="dim">'+t.lineId+'</span>' : t.industry ? '<button class="mini" data-open-yard="' + t.load[0].city + '">' + t.lineId + '</button>' :
          '<button class="del" data-cancel="' + t.id + '" title="取消并丢弃货物">×</button>') + '</div>';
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
        s.stock + '/' + s.stockCap + ' · 每日 +' + s.rate + (needs ? ' · 需 ' + esc(needs) : '') +
        '</span></div>' + tierBar(tier) + tierBadge(tier) +
        (id === st.home ? '<span class="dim">基地</span>' : '') +
        '<button class="mini" data-open-yard="' + id + '">货场</button></div>';
    }).join('');
  }

  // 已有车辆列表：开局为空时引导去购买 tab
  function renderFleetOwned(st) {
    var tr = G.train(st.train);
    el('owned-fleet-list').innerHTML = st.fleet.length ? st.fleet.map(function (t) {
      var trip = st.trips.filter(function (x) { return x.trainId === t.id; })[0];
      var model = trip ? trip.schedule : tr;
      return '<div class="shop-item' + (trip ? ' owned' : '') + '" data-follow="' + (trip ? trip.id : '') + '">' +
        trainIcon(model.model || st.train) + '<div class="name">' + esc(t.name) +
        '<span class="sub">' + model.haul + ' 节 · ' + model.kmh + ' km/h' + ' · ' +
        (trip ? '在途 · ' + eta(trip.schedule.end) : '空闲') + '</span></div>' +
        '<span class="dim">' + (t.lineId || (trip ? '在途' : '可派车')) + '</span></div>';
    }).join('') : '<span class="focus-guide" data-buy-tab="1">还没有列车 · 去购买 ↑</span>';
  }

  function renderShop(st) {
    var first = G.demandById('D1');
    var list = G.cityCandidates().sort(function (a,b) {
      return Number(b.type === 'redeem') - Number(a.type === 'redeem') ||
        Number(!!b.owner) - Number(!!a.owner);
    });
    el('city-shop').innerHTML = list.length ? list.map(function (c) {
      var info = c.owner ? teamName(c.owner) + ' · 过路费 ' + G.rentFor(c.id).toll :
        '产 ' + esc(N.cargo[c.produce].name) + ' ' + c.stock + '/' + c.stockCap +
        ' · 需 ' + cargoIcon(c.demand.cargo) + esc(N.cargo[c.demand.cargo].name) + ' ×' + c.demand.qty;
      return '<div class="shop-item" data-focus-city="' + c.id + '" title="点击在地图上定位">' +
        cargoIcon(c.produce) + '<div class="name">' + esc(c.name) +
        (first && first.cargo === c.produce && st.cities.length === 1 ? ' <b class="pos">首单货源</b>' : '') +
        '<span class="sub">' + connectionText(c) +
        '</span><span class="sub">' + info +
        '</span></div>' + tierBar(c.tier) + tierBadge(c.tier) + tradeButton(c) + '</div>';
    }).join('') : '<span class="empty">暂无线路相邻的可购买站点</span>';

    // 购车增加车辆数。换代一次作用于全队，在途车辆返站后切换。
    var f = G.facilityList().filter(function (x) { return x.key === 'locomotive'; })[0];
    var ti = G.trainIndex(st.train), price = f ? f.price : 0;
    el('train-buy-list').innerHTML = N.trains.map(function (t, i) {
      var cur = i === ti, reason = i > ti ? G.upgradeReason(t.id) : '';
      var action = cur ? '<button class="buy" data-locomotive="1"' +
        (st.finished || st.cash < price ? ' disabled' : '')+'>购入 '+num(price)+'</button>' :
        i < ti ? '<span class="dim">已淘汰</span>' :
        '<button class="buy" data-upgrade-train="'+t.id+'"'+(reason?' disabled':'')+'>换代 '+num(t.price)+'</button>';
      return '<div class="shop-item">' + trainIcon(t.id) + '<div class="name">' + esc(t.name) +
        (cur?' · 现役':'')+'<span class="sub">' + t.haul + ' 节 · ' + t.kmh + ' km/h · 维护 '+G.trainMaintenance(t.id)+'/天</span>'+
        (reason?'<span class="sub upgrade-lock">'+reason+'</span>':'')+'</div>'+action+'</div>';
    }).join('') + (ti < N.trains.length-1 ? '<div class="dim">换代全队生效，在途列车返站后切换。</div>' : '');
  }

  function renderGuide(st,e) {
    var box = el('supply-guide'), g = st.suggestion;
    el('save-service').classList.toggle('hidden', !!st.finished || !e.route || e.load.length !== 1);
    var hint = st.orderHints[st.selectedOrder], resume = hint && hint.resume;
    if (!st.finished && resume && st.draft.orderIds.length === 1) {
      box.classList.remove('hidden');
      box.innerHTML = '<div><b>'+resume.lineId+'</b> · '+esc(G.station(resume.from).name)+'装货 · 首趟预计 '+
        fmt(resume.profit)+'</div><button class="mini guide-build" data-continue="'+resume.lineId+
        '">接续 '+st.selectedOrder+' · 沿用线路和配车</button>';
      return;
    }
    box.classList.toggle('hidden',!g);
    if (!g) { box.innerHTML = ''; return; }
    var first = g.path[1], cost = G.cityCandidates().filter(function (c) { return c.id === first; })[0];
    var leg = g.path.length - 1;
    box.innerHTML = '<div class="guide-top"><b>' + cargoIcon(g.cargo) + esc(N.cargo[g.cargo].name) +
      '货源 · ' + esc(G.station(g.id).name) + '</b><button class="mini" data-show-path>地图定位</button></div>' +
      '<div class="guide-path">' + stationNames(g.path) + '</div>' +
      '<div>逐站开通 ' + leg + ' 站 · 即买即用 · 总投资 ' + num(g.price) + '</div>' +
      '<div>单趟 ' + g.km + ' km · ' + g.units + ' 节 · 预计 ' +
      (g.before === null ? '' : fmt(g.before) + ' → ') + '<b class="' + (g.profit>0?'pos':'neg') + '">' +
      fmt(g.profit) + '</b></div>' +
      '<div class="' + (g.late ? 'neg' : 'dim') + '">最快第 ' + g.arrival + ' 日送达' +
      (g.late ? ' · 赶不上本单，仅供后续布局' : ' · 未扣建站和维护费') + '</div>' +
      (cost ? '<button class="mini guide-build" data-build="' + first + '"' +
        (st.cash < cost.price ? ' disabled' : '') + '>开通 ' + esc(cost.name) + ' · ' + num(cost.price) +
        (st.cash < cost.price ? ' · 资金不足' : '') + '</button>' : '');
  }

  var editor = null;
  function lineEditor(st) {
    var box = el('service-editor');
    box.classList.toggle('hidden', !editor);
    el('new-service').classList.toggle('hidden', !!editor || !!st.finished);
    if (!editor) return;
    var ids = st.cities.concat(st.discovered.filter(function (id) { return !G.stationAvailable(id); }));
    function options(selected,from) {
      return ids.map(function (id) {
        var s = G.station(id);
        return '<option value="' + id + '"' + (id === selected ? ' selected' : '') + '>' + esc(s.name) +
          (from ? ' · ' + esc(N.cargo[s.produce].name) : '') +
          (G.stationAvailable(id) ? '' : ' · 对手站') + '</option>';
      }).join('');
    }
    el('line-from').innerHTML = options(editor.from,true);
    el('line-to').innerHTML = options(editor.to,false);
    var from = G.station(editor.from), to = G.station(editor.to);
    var route = N.rail && from !== to && N.rail.route([from.id].concat(editor.via,to.id));
    var orders = G.lineOrders(editor);
    if (!orders.some(function (d) { return d.id === editor.orderId; })) editor.orderId = orders.length ? orders[0].id : null;
    el('line-order').innerHTML = orders.map(function (d) {
      return '<option value="'+d.id+'"'+(editor.orderId === d.id ? ' selected' : '')+'>'+d.id+' · '+G.outstanding(d)+
        ' 节 · '+termText(d.due,st.day)+'</option>';
    }).join('') || '<option value="">暂无匹配需求 · 保留配车</option>';
    var plan = editor.orderId && G.linePlan(editor,editor.orderId);
    editor.ids = editor.ids.filter(function (id) { return G.available(G.fleetById(id)); });
    el('line-summary').innerHTML = route ?
      '<div>' + (editor.via.length ? '途经 ' + stationNames(editor.via) + ' · ' : '') +
      '往返约 ' + Math.round(route.km*2) + ' km</div>' +
      (plan && plan.valid ? '<div class="pos">首趟 ' + plan.units + ' 节 · 预计净收 ' + fmt(plan.profit) +
        '</div><div>' + eta(plan.schedule.drops[0]) + ' 卸完 · ' + eta(plan.schedule.end) + ' 返站</div>' :
        '<div class="dim">' + esc(plan ? plan.reason : '暂无需求，开通后请手动接单') + '</div>') +
      '<div>配车维护 ' + num(editor.ids.length * G.trainMaintenance()) + ' / 日 · 停发照付</div>' +
      '<div class="dim">同一单自动往返，卸完才收款。完单后返站待命，由你选下一单。</div>' :
      '<span class="neg">请选择铁路连通的不同站点</span>';
    if (route && from.produce === to.produce) el('line-summary').innerHTML = '<span class="neg">两站产出相同，目的站不会收这种货。</span>';
    var idle = st.fleet.filter(G.available);
    el('line-trains').innerHTML = idle.map(function (t) {
      return '<label><input type="checkbox" data-assign="' + t.id + '"' +
        (editor.ids.indexOf(t.id) >= 0 ? ' checked' : '') + '> ' + esc(t.name) + '</label>';
    }).join('') || '<span class="dim">暂无空闲列车，可购车或解散其他线路。</span>';
    el('line-save').textContent = plan && plan.valid ? '开通并发车' : '开通待命';
    el('line-save').disabled = !route || from.produce === to.produce || !editor.ids.length;
  }
  function openLines(preset) {
    var st = G.state;
    pinned.lines = true; setPanelOpen('lines',true);
    if (preset && !st.finished) {
      var idle = st.fleet.filter(G.available)[0];
      editor = {from:preset.from || st.cities[0],to:preset.to || st.cities[1] || st.discovered[1] || st.home,
        ids:preset.trainId ? [preset.trainId] : idle ? [idle.id] : [],via:preset.via || [],orderId:preset.orderId};
    }
    lineEditor(st);
    pulse(editor ? '#service-editor' : '#service-list');
  }
  function renderServices(st) {
    if (st.finished) editor = null;
    el('service-shortcut').textContent = '固定线路 ' + st.lines.length;
    el('service-count').textContent = st.lines.length + ' 条' + (st.freight.length ? ' · 工业 ' + st.freight.length : '');
    el('service-list').innerHTML = st.lines.map(function (l) {
      var name = stationNames([l.from,l.to]);
      var next = l.waiting && G.lineOrders(l)[0];
      var button = l.waiting ? (next ? '<button class="mini" data-service="'+l.id+'" data-act="assign" data-job="'+next.id+
        '">接 '+next.id+' · '+G.outstanding(next)+' 节 · '+termText(next.due,st.day)+'</button>' :
        '<span class="dim">暂无同站同货种新单</span>') :
        '<button class="mini" data-service="'+l.id+'" data-act="toggle">'+(l.paused ? '恢复发车' : '暂停发车')+'</button>';
      return '<div class="service"><div class="guide-top"><b>' + esc(l.id) + ' · ' + name + '</b>' +
        '<button class="mini" data-service="' + l.id + '" data-act="map">定位</button></div>' +
        '<div>' + cargoIcon(l.cargo) + esc(N.cargo[l.cargo].name) + ' · ' + l.trainIds.length + ' 列 · ' +
        esc(l.status) + '</div>' + (l.via.length ? '<div class="dim">途经 ' + stationNames(l.via) + '</div>' : '') +
        '<div title="收入扣除发车、租费及配车维护，不分摊站点维护">昨日净利 ' + fmt(l.last) +
        ' · 累计 ' + fmt(l.profit) + ' · ' + l.departures + ' 趟</div>' +
        (st.finished ? '' : '<div class="line-buttons">' + button + '<button class="mini" data-service="' +
          l.id + '" data-act="remove">解散并释放列车</button></div>') + '</div>';
    }).join('') + st.freight.map(function (f) {
      return '<div class="service"><div class="guide-top"><b>' + f.id + ' · ' + stationNames(f.loads.map(function (l) {
        return l.from;
      }).concat(f.to)) + '</b><button class="mini" data-open-yard="' + f.to + '">货场</button></div>' +
        '<div>工业班列 · ' + esc(f.status) + ' · ' + f.runs + ' 趟</div></div>';
    }).join('') || '<div class="dim">把空闲列车分配给固定货源和目的站，自动往返运完一单。也可从单笔派车计划创建线路。</div>';
    lineEditor(st);
  }
  function bindServices() {
    el('supply-guide').onclick = function (e) {
      var next = e.target.closest('[data-continue]');
      if (next) return G.manageLine(next.getAttribute('data-continue'),'assign',G.state.selectedOrder);
      var b = e.target.closest('[data-build]');
      if (b) G.buyCity(b.getAttribute('data-build'));
      else if (e.target.closest('[data-show-path]')) global.GameMap.showSupply(G.state.suggestion.path);
    };
    el('service-shortcut').onclick = function () { openLines(); };
    el('new-service').onclick = function () { openLines({}); };
    el('save-service').onclick = function () {
      var e = G.estimate(), l = e.load[0];
      if (l) openLines({from:l.from,to:l.city,via:G.state.draft.stops.slice(),
        trainId:G.state.draft.trainId,orderId:l.orders[0]});
    };
    el('line-from').onchange = el('line-to').onchange = function () {
      editor.from = el('line-from').value; editor.to = el('line-to').value;
      editor.via = []; editor.orderId = null; lineEditor(G.state);
    };
    el('line-order').onchange = function () { editor.orderId = this.value; lineEditor(G.state); };
    el('line-trains').onchange = function () {
      editor.ids = Array.prototype.map.call(this.querySelectorAll(':checked'),function (t) { return t.getAttribute('data-assign'); });
      lineEditor(G.state);
    };
    el('line-save').onclick = function () {
      if (!editor) return;
      var config = editor;
      editor = null;
      if (!G.saveLine({from:config.from,to:config.to,trainIds:config.ids,via:config.via,orderId:config.orderId})) {
        editor = config; lineEditor(G.state); return;
      }
      pulse('#service-list');
    };
    el('line-cancel').onclick = function () { editor = null; lineEditor(G.state); };
    el('service-list').onclick = function (e) {
      var b = e.target.closest('[data-service]');
      if (!b) return;
      var id = b.getAttribute('data-service'), act = b.getAttribute('data-act');
      if (act === 'map') {
        var l = G.state.lines.filter(function (x) { return x.id === id; })[0];
        global.GameMap.reviewService([l.from].concat(l.via,l.to),false);
      } else G.manageLine(id,act,b.getAttribute('data-job'));
    };
  }

  function renderLedger(st,day) {
    var L = st.ledgers[day-1] || st.ledger;
    if (!L) { el('ledger').innerHTML = '<span class="empty">推进一天后查看经营损益和资金变动。</span>'; return; }
    function row(label,value) {
      return '<div class="l"><span>' + esc(label) + '</span><span class="' + (value < 0 ? 'neg' : 'pos') +
        '">' + fmt(value) + '</span></div>';
    }
    var html = '<div class="hl guide-top">经营损益<select class="mini" aria-label="查看每日账本" id="ledger-day">' +
      st.ledgers.slice().reverse().map(function (x) {
        return '<option value="' + x.day + '"' + (x === L ? ' selected' : '') + '>第 ' + x.day + ' 日 · ' + fmt(x.total) + '</option>';
      }).join('') + '</select></div>' +
      row('交付收入',L.gross-L.sales) + (L.sales ? row('工业品销售',L.sales) : '') + row('发车费用',-L.dispatch) + row('过路费和分成',-L.rent) +
      row('站点和列车维护',-L.maintain) + '<div class="sep"></div>' + row('经营净利',L.total) +
      '<div class="hl">资金变动</div>' + row('购站、建厂、购车与交易净额',L.capital) + row('现金净变动',L.change) +
      '<div class="dim">日初 ' + num(L.opening) + ' → 日末 ' + num(L.closing) + '</div>' +
      '<details><summary>查看全部 ' + L.items.length + ' 笔明细</summary>' +
      L.items.map(function (i) { return row((i.lineId ? i.lineId + ' · ' : '') + i.label,i.value); }).join('') + '</details>';
    el('ledger').innerHTML = html;
  }

  // 状态与车厢货物直接取 GameMap 的行程时间线：装货/在途/到站卸货三段
  function tripStage(t, tl) {
    var byCargo = {}, cars = tl.cars;
    cars.forEach(function (c) { byCargo[c] = (byCargo[c] || 0)+1; });
    var at = G.station(t.stops[tl.index]).name;
    var stage = {waiting:'等站台',loading:'装货',unloading:'卸货',moving:tl.returning ? '空车返站' : '开往',done:'到达'}[tl.phase];
    var left = Math.max(0,t.route.stopKm[tl.index]-t.progress*t.route.km);
    return { remaining:tl.remaining,left:left.toFixed(1),kmh:tl.phase === 'moving' ? t.schedule.kmh : 0, byCargo:byCargo, stage:stage, at:at };
  }
  function carsHtml(cargo, haul) {
    var out = '';
    for (var k = 0; k < haul; k++) {
      var c = cargo[k], label = c ? esc((N.cargo[c] || N.products[c]).name) + ' ×1' : '空车厢';
      out += '<span class="car' + (c ? '' : ' empty') + '" role="img" aria-label="' + label +
        '" title="' + label + '">' + (c ? cargoIcon(c) : '') + '</span>';
    }
    return out + '<b class="car-count">' + cargo.length + '/' + haul + '</b>';
  }
  function consist(model, cargo, haul) {
    return '<span class="consist">' + trainIcon(model) + '<span class="cars" data-load="' + cargo.join(',') + '">' +
      carsHtml(cargo,haul) + '</span></span>';
  }
  // 计划只展示去程编组。在途和返程逐节取时刻表的实际装卸结果。
  function loadPreview(loads, trip) {
    if (trip) {
      return '<div class="load-preview" id="yard-load-' + trip.id + '"><span>当前装载</span>' +
        consist(trip.schedule.model,G.tripTimeline(trip).cars,trip.schedule.haul) + '</div>';
    }
    var cargo = [], model = G.state.train;
    loads.forEach(function (l) {
      for (var i=0; i<l.units; i++) cargo.push(l.cargo);
    });
    return '<div class="load-preview"><span>计划装载</span>' + consist(model,cargo,G.train(model).haul) + '</div>';
  }
  function updateCars(row, cargo, haul) {
    var cars = row.querySelector('.cars'), key = cargo.join(',');
    if (cars.getAttribute('data-load') === key) return;
    cars.innerHTML = carsHtml(cargo,haul);
    cars.setAttribute('data-load',key);
  }
  function stateHtml(s) {
    var cls = s.stage === '装货' ? 'loading' : (s.stage === '卸货' ? 'unloading' : '');
    var extra = Object.keys(s.byCargo).map(function (c) {
      return esc((N.cargo[c] || N.products[c]).name) + '×' + s.byCargo[c];
    }).join(' ');
    return '<span class="' + cls + '">' + s.stage + (s.at ? ' · ' + esc(s.at) : '') + '</span>' +
      '<span class="cargo-sum">' + (s.kmh ? s.kmh+' km/h · 余 '+s.left+' km' : '剩 '+s.remaining+' 分') + (extra ? ' · '+extra : '') + '</span>';
  }
  function operationMarks(t) {
    var plan = t.schedule, span = plan.end-plan.start;
    return plan.phases.map(function (p) {
      if (p.phase === 'moving') return '';
      var title = G.station(t.stops[p.index]).name+' '+{waiting:'等站台',loading:'装货',unloading:'卸货'}[p.phase];
      return '<span class="op '+p.phase+'" style="left:'+100*(p.start-plan.start)/span+'%;width:'+
        100*(p.end-p.start)/span+'%" title="'+esc(title)+' '+Math.ceil(p.end-p.start)+' 分钟"></span>';
    }).join('');
  }
  function recentRuns(st) {
    return st.completed.length ? st.completed : st.ledger ? st.ledger.completed : [];
  }
  function renderTimeline(st) {
    var completed = recentRuns(st);
    el('timetable-hint').textContent = st.trips.length ?
      (st.todayGross ? '今日已交付 +'+num(st.todayGross)+' · ' : '') + '点击跟车 · 黄段装货 · 青段卸货 · 灰段等站台' :
      st.todayGross ? '今日已交付 +'+num(st.todayGross)+' · 日末结算维护' : '发车自动运行 · 卸货到账 · 固定线路往返';
    el('timeline-rows').innerHTML = st.trips.length ? st.trips.map(function (t) {
      var loco = G.fleetById(t.trainId), tl = G.tripTimeline(t), pct = Math.floor(tl.overall * 100);
      var s = tripStage(t, tl), haul = t.schedule.haul;
      return '<div class="tr" data-trip="' + t.id + '" title="' + stationNames(t.stops) + '">' +
        '<div class="lbl">' + esc((loco ? loco.name : t.id) + (t.lineId ? ' · '+t.lineId : '')) +
        '<div>' + (t.lineId ? '返站 ' : '卸完 ') + eta(t.schedule.end) + '</div></div>' +
        consist(t.schedule.model,tl.cars,haul) +
        '<div class="state">' + stateHtml(s) + '</div>' +
        '<div class="bar">' + operationMarks(t) + '<div class="fill" style="width:' + pct + '%"></div><div class="tick" style="left:' + pct + '%"></div></div>' +
        '<div class="val">' + pct + '%</div></div>';
    }).join('') : completed.length ? '' : '<span class="focus-guide" data-focus-target="#demand-board">暂无在途列车 · 看需求 ↑</span>';
    if (completed.length) el('timeline-rows').insertAdjacentHTML('beforeend',completed.map(function (run,i) {
      return '<button class="mini run-replay" data-replay="' + i + '">▶ 回放 · 第 ' + (st.completed.length ? st.day : st.ledger.day) +
        ' 日 ' + hhmm(run.minute+1e-7) + (run.lineId ? ' 返站　'+run.lineId+' · ' : ' 交付　') + esc(G.fleetById(run.trainId).name) + '　' + stationNames(run.stops) +
        ' · ' + run.km + ' km</button>';
    }).join(''));
  }

  function updateTicks() {
    var st = G.state;
    if (!st) return;
    clock(st);
    el('zoom-label').textContent = 'Z' + global.GameMap.zoom().toFixed(1);
    var rows = document.querySelectorAll('#timeline-rows .tr');
    st.trips.forEach(function (t) {
      for (var j = 0; j < rows.length; j++) {
        var row = rows[j];
        if (row.getAttribute('data-trip') !== t.id) continue;
        var tl = G.tripTimeline(t), pct = Math.floor(tl.overall * 100) + '%';
        row.querySelector('.tick').style.left = pct;
        row.querySelector('.fill').style.width = pct;
        row.querySelector('.val').textContent = pct;
        var s = tripStage(t, tl);
        updateCars(row,tl.cars,t.schedule.haul);
        var yardLoad = t.industry && el('yard-load-' + t.id);
        if (yardLoad) updateCars(yardLoad,tl.cars,t.schedule.haul);
        var state = row.querySelector('.state'), shtml = stateHtml(s);
        if (state.innerHTML !== shtml) state.innerHTML = shtml;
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
        teamName(s.owner) + stationFees(s) + '<div class="tip-tier-note">' + TIER_NOTES[tier] + '</div>';
      html += '<div class="tip-row">' + cargoIcon(s.produce) + (cargo ? esc(cargo.name) : '无产出') +
        ' · 库存 ' + s.stock + '/' + s.stockCap + ' · 每日 +' + s.rate + '</div>';
      var preview = cand && !s.owner ? cand.demand : null;
      html += '<div class="tip-label">需求 ' + (s.demands.length || (preview ? 1 : 0)) + '/2</div>';
      html += s.demands.length ? s.demands.map(function (d) {
        return '<div class="tip-row">' + cargoIcon(d.cargo) + '需 ' + esc(N.cargo[d.cargo].name) + ' ×' + d.qty +
          ' · ' + termText(d.due, st.day) + ' · +' + num(d.reward) + '</div>';
      }).join('') : (preview ?
        '<div class="tip-row">' + cargoIcon(preview.cargo) + '需 ' + esc(N.cargo[preview.cargo].name) +
          ' ×' + preview.qty + ' · 买下后生效</div>' : '<div class="dim">暂无需求</div>');
      if (cand) html += '<div class="tip-foot">' + tradeLabel[cand.type] + ' · ' + num(cand.price) + '<br>' + connectionText(cand) + '</div>';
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
    if (activeGame !== st) {
      activeGame = st; editor = null; rivalOrders = false; selectedCity = null; lastEvent = null;
      lastDay = null; lastCash = null;
      el('standings').classList.add('hidden');
      el('station-card').classList.add('hidden');
    }
    hideStationTip();
    var e = G.estimate();
    var task = focusTask(st, e);
    if (lastStage !== null && lastStage !== task.stage) tempLedger = false;
    if (lastDay !== null && st.day !== lastDay && st.ledger) {
      var L = st.ledger;
      var deliveries = L.items.filter(function (x) { return x.type === 'delivery'; }).length;
      el('fb-last').textContent = '昨日净利 ' + fmt(L.total) + (L.sales ? ' · 工业销售 ' + num(L.sales) : ' · 交付 ' + deliveries + ' 笔') + ' · 维护 ' + num(L.maintain);
      tempLedger = true;
    }
    renderStats(st); renderDemandBoard(st); renderDispatch(st, e);
    renderGuide(st,e); renderServices(st);
    renderOwnedStations(st); renderFleetOwned(st); renderShop(st); renderLedger(st); renderTimeline(st);
    renderFocus(st, task); syncPanels(task); renderRivals(st);
    if (lastCash !== null && st.cash !== lastCash) cashFloat(st.cash - lastCash);
    lastDay = st.day; lastCash = st.cash; lastStage = task.stage;
  }

  function bind() {
    bindServices();
    el('ledger').onchange = function (e) {
      if (e.target.id === 'ledger-day') renderLedger(G.state,+e.target.value);
    };
    var key = document.createElement('div');
    key.id = 'team-key';
    el('legend').appendChild(key);
    el('contest-score').onclick = el('contest-rank').onclick = openRank;
    el('ranking-close').onclick = function () { el('standings').classList.add('hidden'); };
    el('ranking-reset').onclick = function () { el('reset').click(); };
    el('rivals-toggle').onclick = function () {
      var hidden = el('rival-list').classList.toggle('hidden');
      this.setAttribute('aria-expanded', String(!hidden));
      this.textContent = 'AI 对手 ' + (hidden ? '▸' : '▾');
    };
    el('contest-view').onclick = function () { showStationCard(null); global.GameMap.resetView(); };
    el('contest-log').onclick = function () {
      var hidden = el('rival-events').classList.toggle('hidden');
      this.setAttribute('aria-expanded', String(!hidden));
    };
    el('rivals').addEventListener('click', function (e) {
      var b = e.target.closest('[data-locate]');
      if (b) showStationCard(b.getAttribute('data-locate'), true);
    });
    el('demand-scope').onclick = function (e) {
      var b = e.target.closest('[data-scope]');
      if (!b) return;
      rivalOrders = b.getAttribute('data-scope') === 'ai';
      renderDemandBoard(G.state);
    };
    el('demand-board').onclick = function (e) {
      var b = e.target.closest('[data-order]');
      if (b) {
        G.acceptOrder(b.getAttribute('data-order'));
        if (G.state.suggestion) pulse('#supply-guide');
      }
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
      if (!global.confirm('重置会清空全部进度并回到基地选择页，确定继续？')) return;
      showStationCard(null); el('ranking-close').click();
      G.clear(); hideStationTip(); resetPanels(); activeGame = null;
      if (global.Tutorial && global.Tutorial.resetToStart) global.Tutorial.resetToStart();
    };
    el('auto').onclick = function () { if (G.state) G.setRunning(!G.state.running); };
    el('speed').onclick = G.changeSpeed;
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
      var replay = e.target.closest('[data-replay]');
      if (replay) {
        if (G.state.running) G.setRunning(false);
        global.GameMap.reviewService(recentRuns(G.state)[+replay.getAttribute('data-replay')].stops,true);
        return;
      }
      var r = e.target.closest('[data-trip]');
      if (r && global.GameMap.followTrip) global.GameMap.followTrip(r.getAttribute('data-trip'));
    };
    el('city-shop').onclick = el('station-card').onclick = function (e) {
      var b = e.target.closest('[data-trade]'), order = e.target.closest('[data-order]');
      if (b) {
        var trade = b.getAttribute('data-trade'), id = b.getAttribute('data-city');
        if (trade === 'buy') G.buyCity(id);
        else if (trade === 'takeover') G.takeover(id);
        else if (trade === 'redeem') G.redeem(id);
        return;
      }
      if (order) {
        showStationCard(null);
        G.acceptOrder(order.getAttribute('data-order'));
        pulse('#draft-orders');
        return;
      }
      if (e.target.closest('[data-close-card]')) showStationCard(null);
      var f = e.target.closest('[data-focus-city]');
      if (f) showStationCard(f.getAttribute('data-focus-city'), true);
    };
    Array.prototype.forEach.call(document.querySelectorAll('.tabs[data-tabs]'), function (box) {
      box.onclick = function (e) {
        var b = e.target.closest('[data-tab]'); if (!b) return;
        switchTab(box.getAttribute('data-tabs'), b.getAttribute('data-tab'));
      };
    });
    el('owned-fleet-list').onclick = function (e) {
      var buy = e.target.closest('[data-buy-tab]');
      if (buy) { switchTab('fleet', 'buy'); pulse('#train-buy-list'); return; }
      var f = e.target.closest('[data-follow]');
      if (f && f.getAttribute('data-follow') && global.GameMap.followTrip) {
        global.GameMap.followTrip(f.getAttribute('data-follow'));
      }
    };
    el('owned-stations-list').onclick = function (e) {
      var b = e.target.closest('[data-station-id]'); if (!b) return;
      var id = b.getAttribute('data-station-id');
      showStationCard(id,true);
    };
    el('train-buy-list').onclick = function (e) {
      var upgrade = e.target.closest('[data-upgrade-train]');
      if (upgrade) return G.buyTrain(upgrade.dataset.upgradeTrain);
      var b = e.target.closest('[data-locomotive]');
      if (b) G.buyFacility('locomotive');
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
      if (!el('yard').classList.contains('hidden')) return;
      var ae = document.activeElement || {};
      var tag = (ae.tagName || '').toLowerCase();
      var blocked = tag === 'input' || tag === 'select' || tag === 'textarea' || tag === 'button' ||
        (ae.classList && (ae.classList.contains('panel-head') || ae.classList.contains('tabs')));
      if (!el('standings').classList.contains('hidden')) {
        if (e.key === 'Escape') el('ranking-close').click();
        return;
      }
      if (e.key === 'Escape' && selectedCity) { showStationCard(null); return; }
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
    // 浏览器仅提供经过的秒数。暂停、切后台和重置都不累积补跑时间。
    var last = null, lastUI = 0;
    function frame(time) {
      if (!document.hidden && !global.ZaohuaPaused && last !== null && G.state && G.state.running) {
        G.tick(Math.min(0.25,(time-last)/1000));
      }
      last = document.hidden ? null : time;
      if (time-lastUI >= 90) { updateTicks(); lastUI = time; }
      global.requestAnimationFrame(frame);
    }
    document.addEventListener('visibilitychange',function () { last = null; });
    global.requestAnimationFrame(frame);
  }

  global.UI = { init: init, toast: toast, cargoIcon:cargoIcon, loadPreview:loadPreview,
    showStationCard:showStationCard, showStationTip: showStationTip, hideStationTip: hideStationTip,
    focusAction: focusAction, revealTarget: revealTarget, resetPanels: resetPanels, focusTask: focusTask, syncPanels: syncPanels };
  init();
})(window);
