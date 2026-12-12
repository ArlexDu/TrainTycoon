/* 开局基地选择 + 分步骤新手教程（步骤可要求实际操作才放行） */
(function (global) {
  'use strict';
  var G = global.Game, N = global.NETWORK;
  function el(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"]/g, ''); }

  var selected = null, step = -1, marks = {}, snapshot = null, focusEl = null;
  var ipTried = false, userPicked = false, legendShown = false;

  var STEPS = [
    {
      title: '① 买第一座城',
      body: '优先建设标有「首单货源」的邻站。建设需要一个月，点「推进一月」后通车。',
      focus: '#city-shop', goal: '建成第一个邻站，再买车发货',
      check: function (st) { return st.cities.length >= 2; }
    },
    {
      title: '② 买第一台车',
      body: '在车辆面板的「购买车辆」里购入列车，车厢数由车型决定。',
      focus: '#facility-shop', goal: '买车后即可接单发车'
    },
    {
      title: '③ 接单发车',
      body: '点订单查看装载与预计收益。缺货时可按沿线建议建站。单程运输还可以保存为固定线路。',
      focus: '#demand-board', goal: '跟着主任务条继续推进结算'
    },
    {
      title: '④ 看领地与租费',
      body: '彩环表示站点归属。点 AI 的下月目标可定位和抢先购买。对手站也能接单，经过要付过路费，交付还需分成。',
      focus: '#rivals', goal: '失去的站可以赎回。点排名查看四方净资产。'
    }
  ];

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

  function setFocus(sel) {
    if (focusEl) focusEl.classList.remove('tut-focus');
    if (sel) global.UI.revealTarget(sel);
    focusEl = sel ? document.querySelector(sel) : null;
    if (focusEl) focusEl.classList.add('tut-focus');
  }

  function render() {
    if (step < 0 || step >= STEPS.length) return;
    var s = STEPS[step], done = !!marks['s' + step];
    el('tutorial').classList.remove('hidden');
    el('tut-step').textContent = ('0' + (step + 1)).slice(-2) + ' / ' + ('0' + STEPS.length).slice(-2);
    el('tut-title').textContent = s.title;
    el('tut-body').textContent = s.body;
    el('tut-goal').textContent = (s.check ? (done ? '✓ 完成 · ' : '◻ ') : '') + s.goal;
    el('tut-goal').className = 'tut-goal' + (done ? ' done' : '');
    el('tut-next').disabled = !!s.check && !done;
    el('tut-next').textContent = step === STEPS.length - 1 ? '完成教程 ▶' : '下一步 ▶';
    setFocus(s.focus);
  }

  function snapshotState() {
    var st = G.state;
    snapshot = { cities: st.cities.length, fleet: st.fleet.length, capacity: st.capacity };
  }
  function checkProgress(st) {
    if (step < 0 || step >= STEPS.length) return;
    var s = STEPS[step];
    if (s.check && !marks['s' + step] && s.check(st)) {
      marks['s' + step] = true;
      render();
    }
  }

  function start() {
    step = 0; marks = {};
    snapshotState();
    render();
  }
  function close() {
    step = -1;
    el('tutorial').classList.add('hidden');
    el('focus-bar').classList.remove('is-muted');
    setFocus(null);
  }
  function next() {
    if (step < 0) return;
    if (step === STEPS.length - 1) { close(); return; }
    step++;
    render();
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

  global.Tutorial = { init: init, start: start, close: close };
  init();
})(window);
