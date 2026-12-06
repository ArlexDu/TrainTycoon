/* 开局基地选择 + 分步骤新手教程（步骤可要求实际操作才放行） */
(function (global) {
  'use strict';
  var G = global.Game, N = global.NETWORK;
  function el(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"]/g, ''); }

  var selected = null, step = -1, marks = {}, snapshot = null, focusEl = null, ipTried = false;

  var STEPS = [
    {
      title: '欢迎来到全国铁路运行图',
      body: '地图上的产出色块表示该站库存、需求圆点表示该站缺货；亮色连线是已解锁站点间沿真实铁路的高亮，橙色虚线框是下一步可解锁的小站点。',
      focus: '#map', goal: '这一步先认识地图，点「下一步」继续。'
    },
    {
      title: '你的小城与一圈小站点',
      body: '基地可以是 IP 推荐的单线小站、搜索到的任意站点，或东 / 南 / 西 / 北 四座预设小城；开局免费开放它周围四个方向的一圈小站点。每个站只产一种货，每月按产量补库存；一个站最多同时挂 2 条需求。点站点可看详情卡。',
      focus: '#stats', goal: '顶栏显示资金、月份、待满足需求、在途列车与已解锁站点。'
    },
    {
      title: '① 看地图供需，接一条需求',
      body: '需求不绑定源站：右侧需求板按截止月列出所有欠量，点一条即可接入派车。地图徽标与需求板数据一致，工具栏还能按「只看有需求 / 只看有库存 / 货种」筛选。',
      focus: '#demand-board', goal: '目标：在需求板点一条需求',
      check: function (st) { return st.draft.orderIds.length >= 1; }
    },
    {
      title: '② 选择列车，看装载分配',
      body: '车厢数由列车等级唯一决定（内燃 4 / 电力 5 / 动车 6 节），系统自动从有库存的站点把 N 节车厢分配给若干货种与订单，并用真实线路补全站点顺序。可多选订单实现中途卸货。',
      focus: '#train-choice', goal: '目标：查看派车面板里的装载分配与预计净收益',
      check: function () { return G.estimate().load.length >= 1; }
    },
    {
      title: '③ 确认发车',
      body: '确认发车会扣装货站库存、锁住列车并生成一趟在途行程；在途列车不可改派，可取消但货物会丢弃。底部节拍条显示进度与 ETA。',
      focus: '#launch-btn', goal: '目标：发出第一趟车',
      check: function (st) { return st.trips.length >= 1 || st.month > 1; }
    },
    {
      title: '④ 推进一月，交付结算',
      body: '每月顺序固定：各站产出 → 在途列车按 600×速度 km 前进并在卸货站交付入账 → 需求到期与确定性补单 → 扣维护费结算。交付支持部分欠量递减。',
      focus: '#advance', goal: '目标：至少结算一个月（也可以开「自动运行」）',
      check: function (st) { return st.month > 1; }
    },
    {
      title: '⑤ 用财富升级',
      body: '钱有三个去处：解锁站点（扩大订单池）、车辆换代（所有列车节数与速度同步提升）、购入新列车（增加并行接单数）或复线扩容（区间同时在途列车数）。',
      focus: '#facility-shop', goal: '目标：完成任意一次升级（解锁站点、换代、买车或复线）',
      check: function (st) {
        return snapshot && (st.cities.length > snapshot.cities || st.train !== 'diesel' ||
          st.fleet.length > snapshot.fleet || st.capacity > snapshot.capacity);
      }
    },
    {
      title: '教程完成，开始接单吧',
      body: '接下来是确定性优化：看地图配对「这边有库存、那边缺货」→ 接单 → 分配车厢 → 发车交付 → 攒钱扩张。滚轮缩放、拖拽平移；点站点看详情卡，点列车高亮行程，点空白处取消。',
      focus: null, goal: '小提示：底部「重置」保留当前基地重开，「教程」可随时重看。'
    }
  ];

  // 统一开局入口：预设小城 id、IP 推荐 / 搜索到的真实站点 id 都可传入
  function begin(id) {
    el('start-screen').classList.add('hidden');
    G.init(id);
    global.GameMap.focusHome();
    start();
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

  function renderBaseCards() {
    el('base-cards').innerHTML = N.bases.map(function (b) {
      return '<div class="base-card" data-base="' + b.id + '">' +
        '<div class="bc-top"><span class="bc-icon">' + b.icon + '</span>' + b.name + '</div>' +
        '<div class="bc-title">' + b.title + '</div>' +
        '<div class="bc-desc">' + b.desc + '</div>' +
        '<ul>' + b.lines.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>' +
        '<div class="dim" style="margin-top:6px">开局：' + b.name + ' 周围一圈小站点免费开放</div>' +
        '</div>';
    }).join('');
    el('base-cards').onclick = function (e) {
      var card = e.target.closest('[data-base]');
      if (!card) return;
      selected = card.getAttribute('data-base');
      var b = G.base(selected);
      Array.prototype.forEach.call(el('base-cards').children, function (c) {
        c.classList.toggle('on', c.getAttribute('data-base') === selected);
      });
      el('start-info').textContent = '基地 ' + b.name + ' · ' + b.title + ' · ' + b.lines[1] + ' / ' + b.lines[2];
      el('start-btn').disabled = false;
      el('start-btn').textContent = '以 ' + b.name + ' 为基地开始 ▶';
    };
  }

  function setFocus(sel) {
    if (focusEl) focusEl.classList.remove('tut-focus');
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
