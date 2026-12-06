/* 面板交互与渲染：需求板 → 派车 → 交付 → 升级 */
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
    var items = [
      ['资金', num(st.cash), 'gold'],
      ['月份', '第 ' + st.month + ' 月', ''],
      ['待满足需求', String(G.allDemands().length), ''],
      ['在途列车', st.trips.length + '/' + st.fleet.length, ''],
      ['已解锁站点', st.cities.length + '/' + (N.real.length || N.stations.length), ''],
      ['净资产', num(G.netWorth()), '']
    ];
    el('stats').innerHTML = items.map(function (x) {
      return '<div class="stat"><span class="k">' + x[0] + '</span><span class="v ' + x[2] + '">' + x[1] + '</span></div>';
    }).join('');
    el('clock').textContent = '第 ' + st.month + ' 月 · 基地 ' + st.base.name + '（' + st.base.title + '）· ' +
      G.train(st.train).name + ' · 车队 ' + st.fleet.length + ' 列';
    el('map-sub').textContent = '（' + N.meta.snapshot +
      (N.meta.realStations ? ' · 真实站点 ' + N.meta.realStations : '') +
      ' · 已解锁 ' + st.cities.length + '/' + (N.real.length || N.stations.length) + ' 真实站点）';
  }

  function renderDemandBoard(st) {
    var list = G.allDemands();
    el('demand-count').textContent = list.length + ' 条 · 按截止月排序';
    el('demand-board').innerHTML = list.length ? list.map(function (d) {
      var c = N.cargo[d.cargo];
      var cls = 'order-item' + (st.selectedOrder === d.id ? ' sel' : '') +
        (st.draft.orderIds.indexOf(d.id) >= 0 ? ' on' : '') +
        (d.due - st.month <= 2 ? ' urgent' : '');
      return '<div class="' + cls + '" data-order="' + d.id + '" title="点击接入派车">' +
        '<span class="oi-dot" style="background:' + c.color + '"></span>' +
        '<span class="oi-name">' + esc(c.short) + ' ×' + d.qty + ' <span class="dim">' + esc(d.cityName) + '</span></span>' +
        '<span class="oi-meta">M' + d.due + ' · ' + num(d.reward) + '</span></div>';
    }).join('') : '<span class="empty">暂无需求，推进一月刷新订单池</span>';
  }

  function renderDispatch(st) {
    var e = G.estimate(), d = st.draft;
    el('draft-orders').innerHTML = d.orderIds.length ? d.orderIds.map(function (id) {
      var o = G.demandById(id);
      return o ? '<span class="chip end" data-drop="' + id + '" title="点击移除">' +
        esc(N.cargo[o.cargo].short) + ' ×' + o.qty + ' @' + esc(G.station(o.city).name) + ' ✕</span>' : '';
    }).join('') : '<span class="empty">尚未选择订单</span>';
    el('train-choice').innerHTML = st.fleet.map(function (t) {
      var idle = t.status === 'idle';
      return '<button data-loco="' + t.id + '" class="' + (d.trainId === t.id ? 'on' : '') + '"' +
        (idle ? '' : ' disabled') + '>' + esc(t.name) + (idle ? '' : ' 在途') + '</button>';
    }).join('');
    el('load-list').innerHTML = e.load.length ? e.load.map(function (l) {
      var c = N.cargo[l.cargo], o = G.demandById(l.orders[0]);
      return '<div class="load-item"><span class="li-dot" style="background:' + c.color + '"></span>' +
        '<span>' + esc(c.short) + ' ×' + l.units + ' · ' + esc(G.station(l.from).name) + ' → ' +
        esc(o ? G.station(o.city).name : '') + '</span><span class="dim">欠 ' + (o ? o.qty : '—') + '</span></div>';
    }).join('') : '<span class="empty">选择订单后自动分配车厢</span>';

    var html = '';
    if (e.stops.length) {
      html += '<div class="line"><span>行程</span><b>' + e.stops.length + ' 站 / ' + e.km + ' km</b></div>';
      html += '<div class="line"><span>装载</span><b>' + e.units + ' / ' + e.cars + ' 节</b></div>';
      html += '<div class="line"><span>区间容量</span><b class="' + (e.capOk ? 'pos' : 'neg') + '">' + (e.capOk ? '可用' : '已满') + '</b></div>';
      html += '<div class="line"><span>预计走行</span><b>' + e.etaMonth + ' 月 · ' + e.duration + ' h</b></div>';
      html += '<div class="line"><span>交付收入 / 发车成本</span><b>' + num(e.revenue) + ' / ' + num(e.cost) + '</b></div>';
      html += '<div class="line profit"><span>预计净收益</span><b class="' + (e.profit >= 0 ? 'pos' : 'neg') + '">' + fmt(e.profit) + '</b></div>';
    } else html = '<div class="dim">接单后在此预览装载与收益</div>';
    if (e.stops.length && !e.valid && e.reason) html += '<div class="neg" style="margin-top:5px">✕ ' + esc(e.reason) + '</div>';
    el('estimate').innerHTML = html;
    el('launch-btn').disabled = !e.valid;
    el('launch-btn').textContent = '确认发车' + (e.valid ? '（成本 ' + num(e.cost) + '）' : '');

    el('fleet-count').textContent = st.trips.length + ' 在途 / ' + st.fleet.length + ' 列';
    el('fleet').innerHTML = st.trips.length ? st.trips.map(function (t) {
      var loco = G.fleetById(t.trainId);
      var following = global.GameMap.followingTrip === t.id;
      return '<div class="fleet-item' + (following ? ' sel' : '') + '" data-follow="' + t.id + '" title="点击跟随列车">' +
        '<div class="name">' + esc(loco ? loco.name : t.id) +
        '<span class="sub">' + t.stops.length + ' 站 · ' + t.km + ' km · ETA ' + t.etaMonth + ' 月</span></div>' +
        '<button class="del" data-cancel="' + t.id + '" title="取消并丢弃货物">×</button></div>';
    }).join('') : '<span class="empty">暂无在途列车</span>';
  }

  function renderOwnedStations(st) {
    el('owned-stations-list').innerHTML = st.cities.map(function (id) {
      var s = G.station(id), c = N.cargo[s.produce];
      var needs = s.demands.map(function (d) { return N.cargo[d.cargo].short + d.qty; }).join(' · ');
      return '<div class="shop-item station-row" data-station-id="' + id + '" title="点击查看详情并定位">' +
        '<span class="oi-dot" style="background:' + (c ? c.color : '#51627c') + '"></span>' +
        '<div class="name">' + esc(s.name) + '<span class="sub">' + (c ? esc(c.short) : '—') + ' ' +
        s.stock + '/' + s.stockCap + ' · 每月 +' + s.rate + (needs ? ' · 需 ' + esc(needs) : '') +
        '</span></div>' + (id === st.home ? '<span class="dim">基地</span>' : '') + '</div>';
    }).join('');
  }

  function renderShop(st) {
    var list = G.byDirection(G.cityCandidates(), 2);
    el('city-shop').innerHTML = list.length ? list.map(function (c) {
      var cargo = N.cargo[c.produce];
      return '<div class="shop-item"><div class="name">' + esc(c.name) +
        '<span class="sub">' + esc(c.dir) + ' · 与 ' + esc(c.from) + ' 线路相邻 ' + c.km + ' km · 产 ' +
        (cargo ? cargo.short : '—') + ' ' + c.stock + '</span></div>' +
        '<button class="buy" data-city="' + c.id + '"' + (st.cash >= c.price ? '' : ' disabled') + '>' +
        num(c.price) + '</button></div>';
    }).join('') : '<span class="empty">暂无线路相邻的可购买站点</span>';

    var ti = G.trainIndex(st.train);
    el('train-shop').innerHTML = N.trains.map(function (t, i) {
      var cur = i === ti, old = i < ti, can = i > ti && st.cash >= t.price;
      return '<div class="shop-item' + (cur ? ' owned' : '') + '"><div class="name">' + esc(t.name) +
        '<span class="sub">' + t.haul + ' 节 / 列 · 速度 ×' + t.speed + (t.electricOnly ? ' · 需 12 个已解锁站点' : '') + '</span></div>' +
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
    el('timeline-rows').innerHTML = st.trips.length ? st.trips.map(function (t) {
      var loco = G.fleetById(t.trainId), pct = Math.round(t.progress * 100);
      return '<div class="tr" data-trip="' + t.id + '"><div class="lbl">' +
        esc((loco ? loco.name : t.id) + ' · ' + t.stops.length + ' 站 / ETA ' + t.etaMonth + ' 月') + '</div>' +
        '<div class="bar"><div class="fill" style="width:' + pct + '%"></div><div class="tick" style="left:' + pct + '%"></div></div>' +
        '<div class="val">' + pct + '%</div></div>';
    }).join('') : '<span class="empty">暂无在途列车 · 接单派车后显示进度与 ETA</span>';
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

  // 站点详情放在左侧 tab 面板下方，不再用地图浮层
  function showStationDetail(id) {
    var st = G.state, s = G.station(id), box = el('station-detail');
    if (!st || !s) return;
    var cargo = N.cargo[s.produce];
    var html = '<div class="sc-head">' + esc(s.name) + '<span class="dim">TIER ' + s.tier + '</span>' +
      '<button id="sc-close" title="关闭">×</button></div>';
    html += '<div class="sc-row">产出 <b>' + (cargo ? esc(cargo.name) : '无') + '</b> · 库存 ' +
      s.stock + '/' + s.stockCap + ' · 每月 +' + s.rate + '</div>';
    html += '<div class="sc-label">需求条目</div>';
    html += s.demands.length ? s.demands.map(function (d) {
      var c = N.cargo[d.cargo];
      return '<div class="sc-row"><span class="oi-dot" style="background:' + c.color + '"></span>' +
        esc(c.name) + ' ×' + d.qty + ' · 截止 M' + d.due + ' · ' + num(d.reward) + '</div>';
    }).join('') : '<div class="dim">暂无需求</div>';
    html += '<div class="sc-actions"><button class="mini" data-sc-order="' +
      (s.demands[0] ? s.demands[0].id : '') + '"' + (s.demands.length ? '' : ' disabled') + '>接该站需求</button>' +
      '<button class="mini" data-sc-source="' + esc(id) + '"' + (cargo && s.stock ? '' : ' disabled') + '>从该站装货</button></div>';
    box.innerHTML = html;
    box.classList.remove('hidden');
    el('sc-close').onclick = hideStationDetail;
    box.onclick = function (ev) {
      var o = ev.target.closest('[data-sc-order]');
      if (o && o.getAttribute('data-sc-order')) { G.acceptOrder(o.getAttribute('data-sc-order')); hideStationDetail(); return; }
      var src = ev.target.closest('[data-sc-source]');
      if (!src) return;
      var target = G.allDemands().filter(function (d) { return d.cargo === s.produce; })[0];
      if (target) { G.acceptOrder(target.id); hideStationDetail(); }
      else toast('当前没有需要 ' + (cargo ? cargo.name : '该货') + ' 的订单', true);
    };
  }
  function hideStationDetail() { el('station-detail').classList.add('hidden'); }
  var showStationCard = showStationDetail, hideStationCard = hideStationDetail;

  function renderAll(st) {
    if (!st) return;
    renderStats(st); renderDemandBoard(st); renderDispatch(st);
    renderOwnedStations(st); renderShop(st); renderLedger(st); renderTimeline(st);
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
    el('train-choice').onclick = function (e) {
      var b = e.target.closest('[data-loco]');
      if (b) G.setDraftTrain(b.getAttribute('data-loco'));
    };
    el('launch-btn').onclick = function () { G.dispatch(); };
    el('advance').onclick = function () { G.advance(); };
    el('reset').onclick = function () {
      if (autoTimer) { clearInterval(autoTimer); autoTimer = null; el('auto').textContent = '自动运行'; }
      G.reset(); hideStationCard(); toast('已重置到第 1 月');
    };
    el('auto').onclick = function () {
      if (autoTimer) { clearInterval(autoTimer); autoTimer = null; el('auto').textContent = '自动运行'; }
      else { autoTimer = setInterval(function () { G.advance(); }, 1600); el('auto').textContent = '停止自动'; }
    };
    el('fleet').onclick = function (e) {
      var b = e.target.closest('[data-cancel]');
      if (b) { G.cancelTrip(b.getAttribute('data-cancel')); return; }
      var f = e.target.closest('[data-follow]');
      if (f && global.GameMap.followTrip) global.GameMap.followTrip(f.getAttribute('data-follow'));
    };
    el('timeline-rows').onclick = function (e) {
      var r = e.target.closest('[data-trip]');
      if (r && global.GameMap.followTrip) global.GameMap.followTrip(r.getAttribute('data-trip'));
    };
    el('city-shop').onclick = function (e) {
      var b = e.target.closest('[data-city]'); if (b) G.buyCity(b.getAttribute('data-city'));
    };
    document.querySelector('.tabs').onclick = function (e) {
      var b = e.target.closest('[data-tab]'); if (!b) return;
      var which = b.getAttribute('data-tab');
      Array.prototype.forEach.call(document.querySelectorAll('.tabs .tab'), function (t) {
        t.classList.toggle('on', t.getAttribute('data-tab') === which);
      });
      el('owned-stations-list').classList.toggle('hidden', which !== 'owned');
      el('city-shop').classList.toggle('hidden', which !== 'buy');
    };
    el('owned-stations-list').onclick = function (e) {
      var b = e.target.closest('[data-station-id]'); if (!b) return;
      var id = b.getAttribute('data-station-id');
      if (global.GameMap.focusStation) global.GameMap.focusStation(id);
      showStationDetail(id);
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
    el('filter-cargo').innerHTML = '<option value="">全货种</option>' + Object.keys(N.cargo).map(function (k) {
      return '<option value="' + k + '">' + esc(N.cargo[k].name) + '</option>';
    }).join('');
    function applyFilter() {
      if (global.GameMap.setFilter) global.GameMap.setFilter(el('filter-mode').value, el('filter-cargo').value);
    }
    el('filter-mode').onchange = applyFilter;
    el('filter-cargo').onchange = applyFilter;
  }

  function init() {
    bind();
    G.onChange(renderAll);
    global.GameMap.init();
    setInterval(updateTicks, 90);
  }

  global.UI = { init: init, toast: toast,
    showStationCard: showStationCard, hideStationCard: hideStationCard,
    showStationDetail: showStationDetail, hideStationDetail: hideStationDetail };
  init();
})(window);
