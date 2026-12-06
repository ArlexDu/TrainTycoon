/* 开局基地选择 + 分步骤新手教程（步骤可要求实际操作才放行） */
(function (global) {
  'use strict';
  var G = global.Game, N = global.NETWORK;
  function el(id) { return document.getElementById(id); }

  var selected = null, step = -1, marks = {}, snapshot = null, focusEl = null;

  var STEPS = [
    {
      title: '欢迎来到全国铁路运行图',
      body: '整张地图就是全国铁路网：亮色连线是已解锁站点之间沿真实铁路的高亮，橙色虚线方框是下一步可解锁的小站点。你不需要自己造铁路，只排行程、配车底、逐站解锁。',
      focus: '#map', goal: '这一步先认识地图，点「下一步」继续。'
    },
    {
      title: '你的基地与一圈小站点',
      body: '开局免费开放基地东、南、西、北四个方向上的一圈小站点（地图上带 ★ 基地 标记的是起始站点），不是远处的大城市或城区大站。基地给了你不同的货流加成和起始资源，之后按方位和距离逐站解锁，直到覆盖全国。',
      focus: '#stats', goal: '顶栏显示资金、月份、已解锁站点与净资产，是判断经营状况的地方。'
    },
    {
      title: '① 编排第一条行程',
      body: '在地图上依次点击两个亮色站点，系统会自动沿已解锁站点补全中间站。点错了可以用「撤销一站」。',
      focus: '#route-chips', goal: '目标：站点序列里至少有 2 个站（去地图上点两下）',
      check: function (st) { return st.draft.stops.length >= 2; }
    },
    {
      title: '② 选货种，看货流方向',
      body: '不同站点产出/需求不同货：悬停站点会标出「产/需」。收益取决于供需匹配，还取决于产地是否排在需求地之前（顺向货流收益更高）。试着切换货种，看右侧预估怎么变。',
      focus: '#estimate', goal: '目标：切换一次货种，观察「供需匹配 / 货流方向 / 月净利」',
      check: function (st) { return snapshot && st.draft.cargo !== snapshot.cargo; }
    },
    {
      title: '③ 编组与班次的取舍',
      body: '这是游戏最核心的抉择：车厢越多单趟运力越大，但成本、装卸时间上升，每月能排的班次反而变少。少车厢高频次 vs 多车厢低频次，两种打法都成立。',
      focus: '#cars-range', goal: '目标：拖动一次编组或班次滑块，对比月净利',
      check: function (st) { return snapshot && (st.draft.cars !== snapshot.draftCars || st.draft.freq !== snapshot.draftFreq); }
    },
    {
      title: '④ 开行班列',
      body: '确认预估为正就可以开行。班列是一张「循环行程卡」：按站点序列往返自动跑，之后你可以随时停运释放车底。',
      focus: '#launch-btn', goal: '目标：开出第一列班列',
      check: function (st) { return st.fleet.length >= 1; }
    },
    {
      title: '⑤ 推进一月，看结算',
      body: '底部「推进一月」结算所有在营班列的月利润，并扣除站点/车底维护费。最下方的运行图节拍条显示每列车的循环位置与班次占用。',
      focus: '#advance', goal: '目标：至少结算一个月（也可以开「自动运行」）',
      check: function (st) { return st.month > 1; }
    },
    {
      title: '⑥ 用财富升级',
      body: '钱有三个去处：解锁站点（只能解锁距已解锁站点足够近的周边小站点，越远越贵）、车辆换代（提速、解锁更长编组与更高频次）、加挂车厢 / 改造到发线与区间容量。每级升级都会打开新的排班可能性。',
      focus: '#city-shop', goal: '目标：完成任意一次升级（解锁站点、车辆、车厢或设施）',
      check: function (st) {
        return snapshot && (st.cities.length > snapshot.cities || st.train !== 'diesel' ||
          st.cars > snapshot.carsTotal || st.platform > 1 || st.capacity > snapshot.capacity);
      }
    },
    {
      title: '教程完成，开始经营吧',
      body: '接下来是纯粹的确定性优化：攒钱 → 跨过阶梯式门槛 → 可行域变大 → 赚更多钱。底图是清晰的瓦片式地图，列车与车厢上的货物是体素方块（煤炭碎块 / 电子货箱）。滚轮缩放、拖拽平移；点击体素列车、右侧班列或底部节拍条会高亮全程线路并标注经停站，点空白处取消。',
      focus: null, goal: '小提示：底部「重置」保留当前基地重开，「教程」可随时重看。'
    }
  ];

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
    snapshot = {
      cargo: st.draft.cargo, draftCars: st.draft.cars, draftFreq: st.draft.freq,
      carsTotal: st.cars, capacity: st.capacity, cities: st.cities.length
    };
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
    el('start-btn').onclick = function () {
      if (!selected) return;
      el('start-screen').classList.add('hidden');
      G.init(selected);
      start();
      global.UI.toast('基地已选定：' + G.state.base.name + ' · ' + G.state.base.title);
    };
    el('tut-next').onclick = next;
    el('tut-skip').onclick = close;
    el('tutorial-btn').onclick = function () { start(); };
    G.onChange(checkProgress);
    // 调试/分享入口：?base=beijing 直接以该基地开局
    var params = new URLSearchParams(global.location.search), auto = params.get('base');
    if (auto && N.bases.some(function (b) { return b.id === auto; })) {
      selected = auto;
      el('start-screen').classList.add('hidden');
      G.init(auto);
      var z = parseFloat(params.get('z')), lng = parseFloat(params.get('lng')), lat = parseFloat(params.get('lat'));
      if (isFinite(z) && isFinite(lng) && isFinite(lat)) global.GameMap.debugView(z, lng, lat);
      start();
    }
  }

  global.Tutorial = { init: init, start: start, close: close };
  init();
})(window);
