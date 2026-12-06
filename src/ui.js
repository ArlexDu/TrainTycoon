/* 面板交互与渲染 */
(function (global) {
  'use strict';
  var G = global.Game, N = global.NETWORK;
  var autoTimer = null, toastTimer = null;

  function el(id) { return document.getElementById(id); }
  function fmt(n) { return (n >= 0 ? '+' : '') + Math.round(n).toLocaleString('zh-CN'); }
  function num(n) { return Math.round(n).toLocaleString('zh-CN'); }
  function esc(s) { return String(s).replace(/[&<>"]/g, ''); }

  function toast(msg, isErr) {
    var t = el('toast');
    t.textContent = msg;
    t.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast'; }, 2200);
  }

  function renderStats(st) {
    var last = st.ledger ? st.ledger.total : 0;
    var gross = st.fleet.reduce(function (a, r) { return a + r.profit; }, 0);
    var items = [
      ['资金', num(st.cash), 'gold'],
      ['月份', '第 ' + st.month + ' 月', ''],
      ['在营月毛利', fmt(gross), gross >= 0 ? 'good' : 'bad'],
      ['上月净利', fmt(last), last >= 0 ? 'good' : 'bad'],
      ['已解锁站点', st.cities.length + '/' + (N.real.length || N.stations.length), ''],
      ['净资产', num(G.netWorth()), '']
    ];
    el('stats').innerHTML = items.map(function (x) {
      return '<div class="stat"><span class="k">' + x[0] + '</span><span class="v ' + x[2] + '">' + x[1] + '</span></div>';
    }).join('');
    el('clock').textContent = '第 ' + st.month + ' 月 · 基地 ' + st.base.name + '（' + st.base.title + '）· ' + G.train(st.train).name + ' · 车底 ' + st.cars + ' 节';
    el('map-sub').textContent = '（' + N.meta.snapshot +
      (N.meta.realStations ? ' · 真实站点 ' + N.meta.realStations : '') +
      ' · 已解锁 ' + st.cities.length + '/' + (N.real.length || N.stations.length) + ' 真实站点）';
  }

  function renderDraft(st) {
    var d = st.draft, e = G.estimate();
    el('route-chips').innerHTML = d.stops.length
      ? d.stops.map(function (id, i) { return '<span class="chip' + (i === 0 || i === d.stops.length - 1 ? ' end' : '') + '">' + esc(G.station(id).name) + '</span>'; }).join('')
      : '<span class="empty">尚未选择站点</span>';

    el('cargo-seg').innerHTML = Object.keys(N.cargo).map(function (k) {
      var c = N.cargo[k];
      return '<button data-cargo="' + k + '" class="' + (d.cargo === k ? 'on' : '') + '" title="' + esc(c.desc) + '"><i class="dot" style="background:' + c.color + '"></i>' + c.name + '</button>';
    }).join('');

    var mc = Math.max(1, G.maxCars()), mf = G.maxFreq(d.cars);
    var cr = el('cars-range'), fr = el('freq-range');
    cr.max = Math.max(2, mc); cr.value = d.cars; fr.max = mf; fr.value = d.freq;
    el('cars-val').textContent = d.cars;
    el('freq-val').textContent = d.freq;
    el('cars-cap').textContent = '上限 ' + mc + ' 节（到发线 ' + G.platformMaxCars() + ' / 牵引 ' + G.train(st.train).haul + ' / 空闲 ' + (st.cars - G.allocatedCars()) + '）';
    el('freq-cap').textContent = '上限 ' + mf + ' 次（编组越短、车辆越快，班次越密）';

    var html = '';
    if (e.valid || e.km) {
      html += '<div class="line"><span>行程里程</span><b>' + e.km + ' km</b></div>';
      html += '<div class="line"><span>单趟运力</span><b>' + e.capacity + ' 单位</b></div>';
      html += '<div class="line"><span>供需匹配</span><b>产地 ' + e.supply + ' / 需求 ' + e.demand + ' · ×' + e.fit.toFixed(2) + '</b></div>';
      html += '<div class="line"><span>货流方向</span><b class="' + (e.forward ? 'pos' : 'neg') + '">' + (e.forward ? '✓ 顺向（产地在前）' : '↩ 逆向 / 单侧，收益打折') + '</b></div>';
      html += '<div class="line"><span>预计单程</span><b>' + e.duration + ' h</b></div>';
      if (e.bonus > 1) html += '<div class="line"><span>基地加成</span><b class="pos">' + st.base.title + ' ×' + e.bonus.toFixed(2) + '</b></div>';
      html += '<div class="line"><span>单趟 收 / 支</span><b>' + e.revenue + ' / ' + e.cost + '</b></div>';
      html += '<div class="line profit"><span>月净利 ×' + d.freq + ' 班</span><b class="' + (e.monthlyProfit >= 0 ? 'pos' : 'neg') + '">' + fmt(e.monthlyProfit) + '</b></div>';
      html += '<div class="dim">开行启动费 ' + G.LAUNCH_FEE + ' · 站点区间容量 ' + st.capacity + '/区间/月</div>';
    } else {
      html = '<div class="dim">选择站点后可预览该行程的收益结构</div>';
    }
    if (!e.valid && e.reason) html += '<div class="neg" style="margin-top:5px">✕ ' + esc(e.reason) + '</div>';
    el('estimate').innerHTML = html;
    el('launch-btn').disabled = !e.valid;
    el('launch-btn').textContent = '开行班列（' + G.LAUNCH_FEE + '）';

    el('fleet-count').textContent = st.fleet.length + ' 列 · 已分配 ' + G.allocatedCars() + '/' + st.cars + ' 节';
    el('fleet').innerHTML = st.fleet.length ? st.fleet.map(function (r) {
      return '<div class="fleet-item' + (st.selectedRoute === r.id ? ' sel' : '') + '" data-sel="' + r.id + '" title="点击高亮全程线路"><div class="name">' + esc(r.id + ' ' + r.name) +
        '<span class="sub">' + N.cargo[r.cargo].name + ' · ' + r.cars + '节 × ' + r.freq + '班 · ' + r.km + 'km</span></div>' +
        '<span class="' + (r.profit >= 0 ? 'pos' : 'neg') + '">' + fmt(r.profit) + '</span>' +
        '<button class="del" data-del="' + r.id + '" title="停运并释放编组">×</button></div>';
    }).join('') : '<span class="empty">尚未开行班列</span>';
  }

  function renderShop(st) {
    var list = G.byDirection(G.cityCandidates(), 2);
    el('city-shop').innerHTML = list.length ? list.map(function (c) {
      var goods = (N.cargo[c.produce] ? N.cargo[c.produce].short : '—') + '→' + (N.cargo[c.demand] ? N.cargo[c.demand].short : '—');
      return '<div class="shop-item"><div class="name">' + esc(c.name) +
        '<span class="sub">' + esc(c.dir) + ' · 距 ' + esc(c.from) + ' ' + c.km + ' km · 产/需 ' + goods + '</span></div>' +
        '<button class="buy" data-city="' + c.id + '"' + (st.cash >= c.price ? '' : ' disabled') + '>' +
        num(c.price) + '</button></div>';
    }).join('') : '<span class="empty">周边已全部解锁，继续向远处扩张</span>';

    var ti = G.trainIndex(st.train);
    el('train-shop').innerHTML = N.trains.map(function (t, i) {
      var cur = i === ti, old = i < ti, can = i > ti && st.cash >= t.price;
      return '<div class="shop-item' + (cur ? ' owned' : '') + '"><div class="name">' + esc(t.name) +
        '<span class="sub">速度 ×' + t.speed + ' · 最大编组 ' + t.haul + ' 节' + (t.electricOnly ? ' · 需 12 个已解锁站点' : '') + '</span></div>' +
        '<button class="buy" data-train="' + t.id + '"' + (cur || old || !can ? ' disabled' : '') + '>' +
        (cur ? '使用中' : (old ? '已淘汰' : num(t.price))) + '</button></div>';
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
    el('timeline-rows').innerHTML = st.fleet.length ? st.fleet.map(function (r, i) {
      var pct = Math.min(100, r.freq / st.capacity * 100);
      return '<div class="tr' + (st.selectedRoute === r.id ? ' sel' : '') + '" data-sel="' + r.id + '" data-phase="' + r.phase + '" data-speed="' + G.train(st.train).speed + '" data-i="' + i + '" title="点击高亮全程线路">' +
        '<div class="lbl">' + esc(r.id + ' ' + r.name) + ' ×' + r.freq + ' · ' + r.cars + '节</div>' +
        '<div class="bar"><div class="fill" style="width:' + pct + '%"></div><div class="tick" style="left:0%"></div></div>' +
        '<div class="val">0%</div></div>';
    }).join('') : '<span class="empty">在营班列为空，开行后此处显示循环运行图</span>';
    var sel = st.fleet.filter(function (r) { return r.id === st.selectedRoute; })[0];
    el('timetable-hint').textContent = sel
      ? '已高亮 ' + sel.id + ' ' + sel.name + ' · 点击地图空白处取消'
      : '容量条 = 站点区间班次占用 · 光标 = 循环位置 · 点车次高亮全程线路';
  }

  function updateTicks() {
    var t = performance.now() / 1000;
    el('zoom-label').textContent = 'Z' + global.GameMap.zoom().toFixed(1);
    var rows = document.querySelectorAll('#timeline-rows .tr');
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var phase = (parseFloat(row.getAttribute('data-phase')) + t * 0.035 * parseFloat(row.getAttribute('data-speed')) + parseInt(row.getAttribute('data-i'), 10) * 0.11) % 1;
      row.querySelector('.tick').style.left = (phase * 100) + '%';
      row.querySelector('.val').textContent = Math.round(phase * 100) + '%';
    }
  }

  function renderAll(st) {
    if (!st) return;
    renderStats(st); renderDraft(st); renderShop(st); renderLedger(st); renderTimeline(st);
  }

  function bind() {
    el('route-undo').onclick = function () { G.undoStop(); };
    el('route-clear').onclick = function () { G.clearDraft(); };
    el('launch-btn').onclick = function () { G.launch(); };
    el('advance').onclick = function () { G.advance(); };
    el('reset').onclick = function () {
      if (autoTimer) { clearInterval(autoTimer); autoTimer = null; el('auto').textContent = '自动运行'; }
      G.reset(); toast('已重置到第 1 月');
    };
    el('auto').onclick = function () {
      if (autoTimer) { clearInterval(autoTimer); autoTimer = null; el('auto').textContent = '自动运行'; }
      else { autoTimer = setInterval(function () { G.advance(); }, 1600); el('auto').textContent = '停止自动'; }
    };
    el('cargo-seg').onclick = function (e) {
      var b = e.target.closest('[data-cargo]'); if (b) G.setCargo(b.getAttribute('data-cargo'));
    };
    el('cars-range').oninput = function () { G.setCars(parseInt(this.value, 10)); };
    el('freq-range').oninput = function () { G.setFreq(parseInt(this.value, 10)); };
    el('fleet').onclick = function (e) {
      var b = e.target.closest('[data-del]');
      if (b) { G.removeRoute(b.getAttribute('data-del')); return; }
      var row = e.target.closest('[data-sel]');
      if (row) G.selectRoute(row.getAttribute('data-sel'));
    };
    el('city-shop').onclick = function (e) {
      var b = e.target.closest('[data-city]'); if (b) G.buyCity(b.getAttribute('data-city'));
    };
    el('train-shop').onclick = function (e) {
      var b = e.target.closest('[data-train]'); if (b) G.buyTrain(b.getAttribute('data-train'));
    };
    el('facility-shop').onclick = function (e) {
      var b = e.target.closest('[data-facility]'); if (b) G.buyFacility(b.getAttribute('data-facility'));
    };
    el('timeline-rows').onclick = function (e) {
      var row = e.target.closest('[data-sel]');
      if (row) G.selectRoute(row.getAttribute('data-sel'));
    };
    el('zoom-in').onclick = function () { global.GameMap.zoomBy(1.25); };
    el('zoom-out').onclick = function () { global.GameMap.zoomBy(1 / 1.25); };
    el('zoom-reset').onclick = function () { global.GameMap.resetView(); };
  }

  function init() {
    bind();
    G.onChange(renderAll);
    global.GameMap.init();
    setInterval(updateTicks, 90);
  }

  global.UI = { init: init, toast: toast };
  init();
})(window);
