/* 原项目同款地图：MapLibre GL + OpenFreeMap + 全国 GTFS 线网/3250 站点
   经营层（通行权、行程、体素列车与货物）叠在透明 overlay canvas 上 */
(function (global) {
  'use strict';
  var N = global.NETWORK, G = global.Game, ml = global.maplibregl;
  var map, cv, ctx, W = 0, H = 0, ready = false;
  var hover = null, trainPos = [], last = 0, realStations = [], importance = null;
  var netFeatures = null, railAdj = null, railCoord = null, nodeGrid = null, nodeFeatures = null;
  var railPathCache = {}, railFeatureCache = {}, routeGeomCache = {}, gameLinesSig = '';
  var featureKind = {};
  var cityCand = {}, cityCandSig = '';
  var filterMode = 'all', filterCargo = '', focusedOrder = null;
  var followTripId = null, followProgress = -1;
  var CELL_DEG = 0.2, Q = 0.005;
  var CARGO_VOX = {
    coal:        { base:'#6d6352', light:'#948872', dark:'#3f3930' },
    ore:         { base:'#8a6244', light:'#bd8e66', dark:'#4b3424' },
    cotton:      { base:'#c6c2b2', light:'#f2eee0', dark:'#85816f' },
    grain:       { base:'#b8973f', light:'#ecd479', dark:'#6f5922' },
    electronics: { base:'#3f9c90', light:'#8ff0dc', dark:'#215d57' }
  };
  var BOUNDS = [[73, 18], [135, 54]];
  var OVERVIEW_PADDING = { top: 70, bottom: 58, left: 55, right: 55 };

  // 与 ITrainRoute/WebContent/route-app/rail-map.js 相同的 style
  function mapStyle() {
    var baseLayer = function (id, type, sourceLayer, paint, extra) {
      var o = { id: id, type: type, source: 'basemap', 'source-layer': sourceLayer, paint: paint };
      if (extra) Object.keys(extra).forEach(function (k) { o[k] = extra[k]; });
      return o;
    };
    return {
      version: 8,
      glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sources: {
        basemap: {
          type: 'vector', url: 'https://tiles.openfreemap.org/planet',
          attribution: '<a href="https://openfreemap.org/">OpenFreeMap</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        },
        relief: {
          type: 'raster', tileSize: 256, maxzoom: 6,
          tiles: ['https://tiles.openfreemap.org/natural_earth/ne2sr/{z}/{x}/{y}.png']
        }
      },
      layers: [
        { id:'background', type:'background', paint:{ 'background-color':'#1c3042' } },
        { id:'relief', type:'raster', source:'relief', paint:{
          'raster-opacity':0.47, 'raster-saturation':-0.87, 'raster-brightness-max':0.59 } },
        baseLayer('water','fill','water',{ 'fill-color':'#0c1b32','fill-opacity':0.94 }),
        baseLayer('nature','fill','landcover',{ 'fill-color':'#223843','fill-opacity':0.35 },{ minzoom:7 }),
        baseLayer('urban','fill','landuse',{ 'fill-color':'#334352','fill-opacity':0.45 },{ minzoom:8 }),
        baseLayer('waterways','line','waterway',{ 'line-color':'#42677d','line-opacity':0.5 },{ minzoom:6 }),
        baseLayer('roads','line','transportation',{
          'line-color':'#5b6673','line-opacity':0.4,
          'line-width':['interpolate',['linear'],['zoom'],6,0.45,15,1.7]
        },{ filter:['match',['get','class'],['motorway','trunk','primary','secondary'],true,false] }),
        baseLayer('basemap-rail','line','transportation',{
          'line-color':'#8297ab','line-opacity':0.65,
          'line-width':['interpolate',['linear'],['zoom'],5,0.6,14,1.8]
        },{ filter:['==',['get','class'],'rail'] })
      ]
    };
  }
  function collection(features) { return { type:'FeatureCollection', features:features || [] }; }
  function project(lon, lat) { return map.project([lon, lat]); }
  function sp(id) { var s = G.station(id); return project(s.lon, s.lat); }

  function syncSize() {
    var w = cv.clientWidth, h = cv.clientHeight;
    if (w !== W || h !== H) { W = w; H = h; cv.width = w; cv.height = h; }
  }
  function line(a, b, color, width, dash) {
    ctx.save();
    ctx.strokeStyle = color; ctx.lineWidth = width || 2;
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath(); ctx.moveTo(Math.round(a.x), Math.round(a.y)); ctx.lineTo(Math.round(b.x), Math.round(b.y)); ctx.stroke();
    ctx.restore();
  }
  function box(x, y, w, h, fill, stroke) {
    ctx.fillStyle = fill; ctx.fillRect(Math.round(x), Math.round(y), w, h);
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.strokeRect(Math.round(x) + .5, Math.round(y) + .5, w - 1, h - 1); }
  }
  function pixelDot(x, y, r, color, alpha) {
    var X = Math.round(x), Y = Math.round(y);
    ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = color;
    ctx.fillRect(X - r, Y - r + 1, 2 * r, 2 * r - 2);
    ctx.fillRect(X - r + 1, Y - r, 2 * r - 2, 2 * r);
    ctx.restore();
  }
  function shade(hex, amt) {
    var n = parseInt(hex.slice(1), 16);
    function c(v) { return Math.min(255, Math.max(0, v + amt)); }
    return 'rgb(' + c(n >> 16) + ',' + c((n >> 8) & 255) + ',' + c(n & 255) + ')';
  }
  function voxel(x, y, size, base, light, dark, outline) {
    var X = Math.round(x), Y = Math.round(y), s = size;
    ctx.fillStyle = 'rgba(4,10,18,.55)'; ctx.fillRect(X + 2, Y + 2, s, s);
    ctx.fillStyle = base; ctx.fillRect(X, Y, s, s);
    ctx.fillStyle = light; ctx.fillRect(X, Y, s, 2); ctx.fillRect(X, Y, 2, s);
    ctx.fillStyle = dark; ctx.fillRect(X + s - 2, Y + 2, 2, s - 2); ctx.fillRect(X + 2, Y + s - 2, s - 2, 2);
    if (outline) { ctx.strokeStyle = outline; ctx.lineWidth = 1; ctx.strokeRect(X + .5, Y + .5, s - 1, s - 1); }
  }

  function filterHit(s) {
    var demands = s.demands || [];
    if (filterCargo) {
      var hit = s.produce === filterCargo || demands.some(function (d) { return d.cargo === filterCargo; });
      if (!hit) return false;
    }
    if (filterMode === 'demand' && !demands.length) return false;
    if (filterMode === 'stock' && !s.stock) return false;
    return true;
  }
  // 徽标只画产出色块与需求圆点；站名由地图 symbol 图层显示
  function badge(st, s, t) {
    var cargo = N.cargo[s.produce], demands = s.demands || [];
    if (cargo) {
      var X = Math.round(t.x), Y = Math.round(t.y);
      ctx.fillStyle = cargo.color; ctx.fillRect(X + 6, Y + 4, 5, 5);
      ctx.strokeStyle = 'rgba(8,20,32,.9)'; ctx.lineWidth = 1;
      ctx.strokeRect(X + 5.5, Y + 3.5, 6, 6);
    }
    demands.slice(0, 2).forEach(function (d, i) {
      var c = N.cargo[d.cargo]; if (!c) return;
      var x = Math.round(t.x) + 7 + i * 7, y = Math.round(t.y) - 9;
      ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = c.color; ctx.fill();
      if (d.due - st.month <= 2) { ctx.strokeStyle = '#d9645c'; ctx.lineWidth = 1; ctx.stroke(); }
    });
  }
  function stations(st) {
    st.cities.forEach(function (id) {
      var s = G.station(id); if (!s) return;
      var t = sp(id);
      if (t.x < -30 || t.x > W + 30 || t.y < -30 || t.y > H + 30) return;
      var home = id === st.home;
      var r = home ? 6 : 4, core = home ? '#ffd27a' : '#7fe9d0';
      pixelDot(t.x, t.y, r + 4, core, .15);
      pixelDot(t.x, t.y, r + 2, core, .34);
      pixelDot(t.x, t.y, r, core, 1);
      pixelDot(t.x - 1, t.y - 1, 1, '#ffffff', .85);
      if (filterHit(s)) badge(st, s, t);
    });
    ctx.save();
    ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(232,163,61,.8)'; ctx.lineWidth = 1;
    Object.keys(cityCand).forEach(function (id) {
      var s = G.station(id); if (!s || !filterHit(s)) return;
      var t = sp(id);
      ctx.strokeRect(Math.round(t.x) - 7.5, Math.round(t.y) - 7.5, 15, 15);
    });
    ctx.restore();
    if (st.home) {
      var b = sp(st.home);
      ctx.strokeStyle = '#e8a33d'; ctx.lineWidth = 1;
      ctx.strokeRect(b.x - 11.5, b.y - 11.5, 23, 23);
      ctx.fillStyle = '#e8a33d'; ctx.font = 'bold 10px monospace'; ctx.textAlign = 'center';
      ctx.fillText('★ 基地', b.x, b.y + 22);
    }
    if (hover) {
      var t2 = sp(hover);
      ctx.strokeStyle = '#f2e6c9'; ctx.lineWidth = 1;
      ctx.strokeRect(t2.x - 12.5, t2.y - 12.5, 25, 25);
    }
  }
  // 沿行程折线按累计里程做单向进度插值
  function positionOn(stops, t, tripId) {
    var pts = tripId && netFeatures ? pathFor(stops, tripId) : null;
    if (!pts || pts.length < 2) pts = stops.map(function (id) { var s = G.station(id); return [s.lon, s.lat]; });
    var segs = [], total = 0;
    for (var i = 0; i < pts.length - 1; i++) {
      var d = Math.hypot((pts[i + 1][0] - pts[i][0]) * 0.82, pts[i + 1][1] - pts[i][1]);
      segs.push({ a:pts[i], b:pts[i + 1], d:d }); total += d;
    }
    if (!total) return null;
    var target = Math.max(0, Math.min(1, t)) * total, acc = 0;
    for (var j = 0; j < segs.length; j++) {
      if (acc + segs[j].d >= target) {
        var f = (target - acc) / segs[j].d;
        var a = project(segs[j].a[0], segs[j].a[1]), b = project(segs[j].b[0], segs[j].b[1]);
        return { x:a.x + (b.x - a.x) * f, y:a.y + (b.y - a.y) * f, dx:b.x - a.x, dy:b.y - a.y };
      }
      acc += segs[j].d;
    }
    return null;
  }
  // 表现层视觉进度：发车后沿真实线路平滑走行；月度交付仍由 Game.advance() 的 trip.progress 决定
  var tripBorn = {}, TRIP_MS = 9000;
  function visualProgress(trip, now) {
    if (tripBorn[trip.id] === undefined) tripBorn[trip.id] = now;
    return Math.max(0, Math.min(1, (now - tripBorn[trip.id]) / TRIP_MS));
  }
  function drawLoco(tr, sel) {
    var c = tr.color;
    ctx.fillStyle = 'rgba(4,10,18,.55)'; ctx.fillRect(-1, -3, 17, 12);
    ctx.fillStyle = c; ctx.fillRect(-2, -5, 14, 10);
    ctx.fillStyle = shade(c, 55); ctx.fillRect(6, -6, 6, 8); ctx.fillRect(-2, -5, 14, 2);
    ctx.fillStyle = shade(c, -65); ctx.fillRect(-2, 4, 14, 2); ctx.fillRect(11, -5, 1, 9);
    ctx.fillStyle = '#d8f5ee'; ctx.fillRect(8, -4, 3, 3);
    ctx.fillStyle = shade(c, -80); ctx.fillRect(0, -8, 3, 3);
    if (tr.electricOnly) { ctx.fillStyle = '#d8f5ee'; ctx.fillRect(1, -9, 7, 1); ctx.fillRect(4, -8, 1, 2); }
    ctx.fillStyle = '#1a2738'; ctx.fillRect(-1, 5, 3, 2); ctx.fillRect(8, 5, 3, 2);
    ctx.fillStyle = '#ffe9a8'; ctx.fillRect(12, -1, 2, 2);
    if (sel) { ctx.strokeStyle = '#f2e6c9'; ctx.lineWidth = 1; ctx.strokeRect(-3.5, -10.5, 19, 19); }
  }
  function drawCar(cvox, x, sel) {
    ctx.fillStyle = 'rgba(4,10,18,.55)'; ctx.fillRect(x + 1, -2, 12, 11);
    ctx.fillStyle = cvox.dark; ctx.fillRect(x, -4, 12, 9);
    ctx.fillStyle = cvox.base; ctx.fillRect(x, -4, 11, 7);
    ctx.fillStyle = cvox.light; ctx.fillRect(x, -4, 11, 2); ctx.fillRect(x, -4, 2, 7);
    ctx.fillStyle = cvox.light; ctx.fillRect(x + 3, -2, 3, 3); ctx.fillRect(x + 7, -2, 3, 2);
    ctx.fillStyle = cvox.dark; ctx.fillRect(x + 3, 2, 9, 1);
    ctx.fillStyle = '#1a2738'; ctx.fillRect(x + 1, 5, 2, 2); ctx.fillRect(x + 8, 5, 2, 2);
    if (sel) { ctx.strokeStyle = '#f2e6c9'; ctx.lineWidth = 1; ctx.strokeRect(x - .5, -5.5, 13, 12); }
  }
  function trains(st, now) {
    trainPos = [];
    var tr = G.train(st.train), step = 12;
    st.trips.forEach(function (trip) {
      var v = visualProgress(trip, now);
      var pos = positionOn(trip.stops, v, trip.id);
      if (!pos) return;
      trainPos.push({ id:trip.id, x:pos.x, y:pos.y });
      var sel = followTripId === trip.id;
      var cargoByCar = [];
      trip.load.forEach(function (l) {
        for (var q = 0; q < l.units; q++) cargoByCar.push(l.cargo);
      });
      ctx.save();
      ctx.translate(Math.round(pos.x), Math.round(pos.y));
      ctx.rotate(Math.atan2(pos.dy, pos.dx));
      drawLoco(tr, sel);
      for (var k = 1; k <= tr.haul; k++) {
        drawCar(CARGO_VOX[cargoByCar[k - 1]] || CARGO_VOX.coal, -step * k - 4, sel);
      }
      ctx.restore();
    });
    Object.keys(tripBorn).forEach(function (id) {
      if (!st.trips.some(function (t) { return t.id === id; })) delete tripBorn[id];
    });
  }

  function pickStation(m) {
    var st = G.state;
    if (!st) return null;
    var ids = st.cities.concat(Object.keys(cityCand)), best = null, bd = 13;
    for (var i = 0; i < ids.length; i++) {
      var s = G.station(ids[i]); if (!s) continue;
      var t = project(s.lon, s.lat), d = Math.hypot(t.x - m.x, t.y - m.y);
      if (d < bd) { bd = d; best = ids[i]; }
    }
    return best;
  }
  function pickTrain(m) {
    var best = null, bd = 14;
    trainPos.forEach(function (t) {
      var d = Math.hypot(t.x - m.x, t.y - m.y);
      if (d < bd) { bd = d; best = t.id; }
    });
    return best;
  }

  // 一次完整重绘：底图由 MapLibre 自己的 RAF 绘制，这里按当前相机重投影 overlay
  function draw(now) {
    last = now;
    syncSize();
    ctx.clearRect(0, 0, W, H);
    var st = G.state;
    if (ready && st) {
      syncCityCandidates(st);
      syncOwnedStations(st);
      syncGameLines(st);
      stations(st); trains(st, now); followNow(st, now);
    } else { trainPos = []; }
  }
  // 静止时维持列车动画；相机变化的帧交给 map 'render' 事件立即重绘
  function frame(now) {
    if (now - last > 33) draw(now);
    global.requestAnimationFrame(frame);
  }

  // network.json 的几何被导入脚本量化到 0.015° 网格，呈直角阶梯；
  // 两遍 1:2:1 加权平滑把阶梯变成圆滑走向，仅用于全国概略显示
  function smoothNetwork(geo) {
    geo.features.forEach(function (f) {
      var cur = f.geometry.coordinates;
      if (cur.length < 4) return;
      for (var pass = 0; pass < 2; pass++) {
        var out = [cur[0]];
        for (var i = 1; i < cur.length - 1; i++) {
          out.push([(cur[i - 1][0] + 2 * cur[i][0] + cur[i + 1][0]) / 4,
                    (cur[i - 1][1] + 2 * cur[i][1] + cur[i + 1][1]) / 4]);
        }
        out.push(cur[cur.length - 1]);
        cur = out;
      }
      f.geometry.coordinates = cur;
    });
    return geo;
  }
  // 全国线网由 5420 条量化短线拼成：把端点接成真实线路图，用于沿线高亮与列车走行
  function gkey(lon, lat) { return Math.floor(lon / CELL_DEG) + '|' + Math.floor(lat / CELL_DEG); }
  function nkey(c) { return Math.round(c[0] / Q) + '|' + Math.round(c[1] / Q); }
  function buildRailGraph(geo) {
    netFeatures = geo.features;
    railAdj = {}; railCoord = {}; nodeGrid = {}; nodeFeatures = {};
    railPathCache = {}; railFeatureCache = {}; routeGeomCache = {}; gameLinesSig = ''; featureKind = {};
    netFeatures.forEach(function (f, idx) {
      f.properties = { id: idx };
      var coords = f.geometry.coordinates;
      for (var i = 0; i < coords.length; i++) {
        var c = coords[i], k = nkey(c);
        if (!railAdj[k]) {
          railAdj[k] = []; railCoord[k] = c;
          var gk = gkey(c[0], c[1]);
          (nodeGrid[gk] || (nodeGrid[gk] = [])).push(k);
        }
        var owners = nodeFeatures[k] || (nodeFeatures[k] = []);
        if (owners.indexOf(idx) < 0) owners.push(idx);
        if (i > 0) {
          var p = nkey(coords[i - 1]);
          if (p !== k && railAdj[k].indexOf(p) < 0) {
            railAdj[k].push(p); railAdj[p].push(k);
          }
        }
      }
    });
  }
  function nearestNode(s) {
    if (!nodeGrid) return null;
    var gi = Math.floor(s.lon / CELL_DEG), gj = Math.floor(s.lat / CELL_DEG), best = null, bd = Infinity;
    for (var di = -1; di <= 1; di++) for (var dj = -1; dj <= 1; dj++) {
      (nodeGrid[(gi + di) + '|' + (gj + dj)] || []).forEach(function (k) {
        var c = railCoord[k], dx = c[0] - s.lon, dy = c[1] - s.lat, d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = k; }
      });
    }
    return best;
  }
  // Chaikin 角切割：把量化网格留下的 90° 直角折线变成圆滑走向
  function smoothPolyline(coords, passes) {
    for (var p = 0; p < passes; p++) {
      if (coords.length < 3) break;
      var out = [coords[0]];
      for (var i = 0; i < coords.length - 1; i++) {
        var a = coords[i], b = coords[i + 1];
        out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
        out.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
      }
      out.push(coords[coords.length - 1]);
      coords = out;
    }
    return coords;
  }
  // 沿真实线路点做 BFS，把两站之间的铁路折线拼出来（不再是直线）
  function railPath(sa, sb) {
    if (!railAdj) return null;
    var key = sa.id < sb.id ? sa.id + '|' + sb.id : sb.id + '|' + sa.id;
    if (key in railPathCache) return railPathCache[key];
    var start = nearestNode(sa), end = nearestNode(sb);
    if (!start || !end) { railPathCache[key] = null; railFeatureCache[key] = []; return null; }
    var prev = {}, q = [start], head = 0, seen = {};
    seen[start] = 1;
    while (head < q.length && head < 60000) {
      var cur = q[head++];
      if (cur === end) break;
      var nxs = railAdj[cur] || [];
      for (var i = 0; i < nxs.length; i++) {
        if (seen[nxs[i]]) continue;
        seen[nxs[i]] = 1; prev[nxs[i]] = cur; q.push(nxs[i]);
      }
    }
    if (!seen[end]) { railPathCache[key] = null; railFeatureCache[key] = []; return null; }
    var keys = [end];
    while (keys[0] !== start) keys.unshift(prev[keys[0]]);
    var fids = {};
    keys.forEach(function (k) {
      (nodeFeatures[k] || []).forEach(function (id) { fids[id] = 1; });
    });
    railFeatureCache[key] = Object.keys(fids);
    var coords = [[sa.lon, sa.lat]];
    keys.forEach(function (k) { coords.push(railCoord[k]); });
    coords.push([sb.lon, sb.lat]);
    coords = smoothPolyline(coords, coords.length < 400 ? 2 : 1);
    railPathCache[key] = coords;
    return coords;
  }
  // 该区间沿已有线网走过哪些要素，用于 feature-state 着色
  function railFeatureIds(sa, sb) {
    var key = sa.id < sb.id ? sa.id + '|' + sb.id : sb.id + '|' + sa.id;
    if (key in railFeatureCache) return railFeatureCache[key];
    railPath(sa, sb);
    return railFeatureCache[key] || [];
  }
  function pathFor(stops, routeId) {
    if (routeId in routeGeomCache) return routeGeomCache[routeId];
    if (!netFeatures) return null; // 线网未就绪时不缓存失败结果
    var coords = [];
    for (var i = 0; i < stops.length - 1; i++) {
      var seg = railPath(G.station(stops[i]), G.station(stops[i + 1]));
      if (!seg) { coords = null; break; }
      coords = coords.concat(i > 0 ? seg.slice(1) : seg);
    }
    routeGeomCache[routeId] = coords && coords.length > 1 ? coords : null;
    return routeGeomCache[routeId];
  }
  // 已解锁站点名交给 owned-stations 图层，并让通用站名图层避开它们
  var ownedFeatureState = {};
  function syncOwnedStations(st) {
    if (!map.isSourceLoaded('national-stations')) return;
    var next = {};
    st.cities.forEach(function (id) {
      var s = G.station(id);
      if (s && s.real) next[s.idx] = 1;
    });
    Object.keys(ownedFeatureState).forEach(function (k) {
      if (next[k]) return;
      map.setFeatureState({ source:'national-stations', id:+k }, { owned:null });
      delete ownedFeatureState[k];
    });
    Object.keys(next).forEach(function (k) {
      if (ownedFeatureState[k]) return;
      map.setFeatureState({ source:'national-stations', id:+k }, { owned:true });
      ownedFeatureState[k] = 1;
    });
  }
  // 缓存可解锁候选，供地图上的虚线标记使用
  function syncCityCandidates(st) {
    var sig = st.cities.join(',');
    if (sig === cityCandSig) return;
    cityCandSig = sig;
    cityCand = {};
    G.cityCandidates().forEach(function (c) { cityCand[c.id] = c; });
  }
  // 发车时 pathFor() 已为这趟车定下唯一一条线路（stops[0] 起点 → stops[last] 终点）。
  // 选中列车时直接绘制这一条；positionOn() 用同一份几何，列车与亮线完全重合。
  function syncGameLines(st) {
    var src = map.getSource('selected-rail-geo');
    if (!src) return;
    var trip = followTripId ? st.trips.filter(function (t) { return t.id === followTripId; })[0] : null;
    var sig = trip ? trip.id + ':' + trip.stops.join(',') : '';
    if (sig === gameLinesSig) return;
    gameLinesSig = sig;
    if (!trip) { src.setData(collection([])); return; }
    var pts = pathFor(trip.stops, trip.id) || trip.stops.map(function (id) {
      var s = G.station(id); return [s.lon, s.lat];
    });
    src.setData(collection(pts.length > 1 ? [
      { type:'Feature', geometry:{ type:'LineString', coordinates:pts }, properties:{} }
    ] : []));
  }
  // 镜头：选基地以基地为中心 Z8；选需求只跳到该需求站点（不进入线路演示）
  function focusStation(id, zoom) {
    var s = G.station(id);
    if (!s || !map) return;
    map.easeTo({ center:[s.lon, s.lat], zoom:zoom || Math.max(map.getZoom(), 9), duration:600 });
  }
  function focusHome() {
    var st = G.state;
    if (st && st.home) focusStation(st.home, 8);
  }
  // 选中在途列车：镜头跟随其进度，并标注起点 / 终点
  function followTrip(id) {
    followTripId = id; followProgress = -1;
    if (G.state) { draw(global.performance.now()); G.emit(); }
  }
  function followNow(st, now) {
    if (!followTripId) return;
    var trip = st.trips.filter(function (t) { return t.id === followTripId; })[0];
    if (!trip) { followTripId = null; followProgress = -1; return; }
    var v = visualProgress(trip, now);
    if (Math.abs(v - followProgress) < 0.004) return;
    followProgress = v;
    var pos = positionOn(trip.stops, v, trip.id);
    if (pos) map.jumpTo({ center:map.unproject([pos.x, pos.y]) });
  }
  function tripEnds(st) {
    var trip = st.trips.filter(function (t) { return t.id === followTripId; })[0];
    if (!trip) return;
    [[trip.stops[0], '起点', '#47e3c4'],
     [trip.stops[trip.stops.length - 1], '终点', '#f2e6c9']].forEach(function (e) {
      var s = G.station(e[0]); if (!s) return;
      var t = sp(e[0]);
      ctx.save();
      ctx.strokeStyle = e[2]; ctx.lineWidth = 2;
      ctx.strokeRect(Math.round(t.x) - 11.5, Math.round(t.y) - 11.5, 23, 23);
      ctx.font = 'bold 11px monospace'; ctx.textAlign = 'center';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(8,20,32,.92)'; ctx.fillStyle = '#f2e6c9';
      ctx.strokeText(e[1] + ' ' + s.name, t.x, t.y - 18);
      ctx.fillText(e[1] + ' ' + s.name, t.x, t.y - 18);
      ctx.restore();
    });
  }
  function loadNational() {
    map.addSource('national-network', { type:'geojson', data:collection([]), maxzoom:9, promoteId:'id' });
    // 线网数据就绪后重算一次选中线路（发车可能早于 network.json 加载）
    map.on('sourcedata', function (e) {
      if (e.sourceId === 'national-network' && e.isSourceLoaded) gameLinesSig = '';
    });
    map.addSource('selected-rail-geo', { type:'geojson', data:collection([]) });
    map.addLayer({ id:'selected-rail-glow', type:'line', source:'selected-rail-geo',
      layout:{ 'line-cap':'round','line-join':'round' },
      paint:{ 'line-color':'#f2e6c9','line-opacity':0.28,
        'line-width':['interpolate',['linear'],['zoom'],5,6,14,12] } });
    map.addLayer({ id:'selected-rail-line', type:'line', source:'selected-rail-geo',
      layout:{ 'line-cap':'round','line-join':'round' },
      paint:{ 'line-color':'#f2e6c9','line-opacity':0.95,
        'line-width':['interpolate',['linear'],['zoom'],5,2,14,3.6] } });
    map.addLayer({ id:'national-network', type:'line', source:'national-network', maxzoom:14,
      layout:{ 'line-cap':'round','line-join':'round' },
      paint:{
        'line-color':['case',
          ['==',['feature-state','kind'],'selected'],'#f2e6c9',
          ['==',['feature-state','kind'],'owned'],'#47e3c4',
          '#91c4df'],
        // zoom 只能作顶层 interpolate 的输入，状态分叉放在每一档的输出里
        'line-opacity':['interpolate',['linear'],['zoom'],
          3,['case',['==',['feature-state','kind'],'selected'],0.95,['==',['feature-state','kind'],'owned'],0.85,0.67],
          6,['case',['==',['feature-state','kind'],'selected'],0.95,['==',['feature-state','kind'],'owned'],0.85,0.88],
          8,['case',['==',['feature-state','kind'],'selected'],0.95,['==',['feature-state','kind'],'owned'],0.85,0.6],
          9.5,['case',['==',['feature-state','kind'],'selected'],0.95,['==',['feature-state','kind'],'owned'],0.85,0]],
        'line-width':['interpolate',['linear'],['zoom'],
          3,['case',['==',['feature-state','kind'],'selected'],1.6,['==',['feature-state','kind'],'owned'],0.9,0.8],
          6,['case',['==',['feature-state','kind'],'selected'],1.9,['==',['feature-state','kind'],'owned'],1.1,1.35],
          9,['case',['==',['feature-state','kind'],'selected'],2.4,['==',['feature-state','kind'],'owned'],1.6,2],
          10,['case',['==',['feature-state','kind'],'selected'],2.6,['==',['feature-state','kind'],'owned'],1.8,2]]
      } });
    map.addSource('national-stations', { type:'geojson', data:collection([]), promoteId:'id' });
    map.addLayer({ id:'national-stations', type:'circle', source:'national-stations', minzoom:5,
      paint:{ 'circle-color':'#8bedda','circle-opacity':0.9,'circle-stroke-color':'#153448','circle-stroke-width':0.8,
        'circle-radius':['interpolate',['linear'],['zoom'],6,1.6,12,4.2] } });
    // 站名统一由一个 symbol 图层显示：已解锁站点常亮，其它站点 Z9+ 且车次停靠较多才显示
    map.addLayer({ id:'national-station-labels', type:'symbol', source:'national-stations', minzoom:6,
      layout:{ 'text-field':['get','name'], 'text-font':['Noto Sans Regular'],
        'text-size':['interpolate',['linear'],['zoom'],6,11,12,14],
        'text-offset':[0.8,-0.9], 'text-anchor':'left', 'text-allow-overlap':false, 'text-padding':4 },
      paint:{
        'text-color':['case',['==',['feature-state','owned'],true],'#f2e6c9','#a9c9d4'],
        'text-halo-color':'rgba(8,20,32,.95)', 'text-halo-width':2,
        // zoom 只能作顶层插值的输入，分级判断放在每一档输出里
        'text-opacity':['interpolate',['linear'],['zoom'],
          6,['case',['==',['feature-state','owned'],true],1,0],
          9,['case',['==',['feature-state','owned'],true],1,['>=',['get','imp'],4],1,0],
          12,['case',['==',['feature-state','owned'],true],1,['>=',['get','imp'],4],1,0]]
      } });
    fetch('data/national/network.json').then(function (r) { return r.json(); }).then(function (geo) {
      var smoothed = smoothNetwork(geo);
      buildRailGraph(smoothed);
      map.getSource('national-network')?.setData(smoothed);
    }).catch(function () { if (global.UI) global.UI.toast('全国线网数据加载失败', true); });
    fetch('data/national/index.json').then(function (r) { return r.json();     }).then(function (feed) {
      realStations = feed.stations;
      N.registerNational(feed);
      G.ensureNational();
      // 用 GTFS 车次停靠次数给站点分级：低缩放先显示大站，拉近后显示全部
      importance = new Float32Array(feed.stations.length);
      feed.trips.forEach(function (t) {
        (t[4] || []).forEach(function (r) { if (r && r[0] < importance.length) importance[r[0]]++; });
      });
      var features = feed.stations.map(function (s, i) {
        return { type:'Feature', id:i, geometry:{ type:'Point', coordinates:[s[1], s[2]] },
          properties:{ name:s[0], imp:importance[i] } };
      });
      map.getSource('national-stations')?.setData(collection(features));
      N.meta.snapshot = 'GTFS ' + feed.version;
      N.meta.realStations = feed.stations.length;
      N.meta.realTrips = feed.trips.length;
      G.emit();
      focusHome();
    }).catch(function () { if (global.UI) global.UI.toast('全国站点数据加载失败', true); });
  }

  function init() {
    cv = document.getElementById('overlay'); ctx = cv.getContext('2d');
    map = new ml.Map({
      container:'map', style:mapStyle(), attributionControl:{ compact:true },
      dragRotate:false, pitchWithRotate:false, touchPitch:false,
      minZoom:3, maxZoom:18, renderWorldCopies:false,
      bounds:new ml.LngLatBounds(BOUNDS[0], BOUNDS[1]),
      fitBoundsOptions:{ padding:OVERVIEW_PADDING }
    });
    map.touchZoomRotate.disableRotation();
    map.once('style.load', function () { ready = true; loadNational(); });
    map.on('click', function (e) {
      var st = G.state;
      if (!st) return;
      if (pickStation(e.point)) return; // 站点信息由悬停浮层展示，不在地图上直接购买
      var rid = pickTrain(e.point);
      if (rid) { followTrip(rid); return; }
      followTrip(null);
      G.selectOrder(null);
      if (global.UI && global.UI.hideStationTip) global.UI.hideStationTip();
    });
    map.on('mousemove', function (e) {
      hover = pickStation(e.point);
      map.getCanvas().style.cursor = hover || pickTrain(e.point) ? 'pointer' : '';
      if (!global.UI) return;
      if (hover && global.UI.showStationTip) {
        var oe = e.originalEvent || e;
        global.UI.showStationTip(hover, oe.clientX, oe.clientY);
      } else if (global.UI.hideStationTip) global.UI.hideStationTip();
    });
    map.on('mouseout', function () {
      hover = null;
      if (global.UI && global.UI.hideStationTip) global.UI.hideStationTip();
    });
    global.addEventListener('resize', function () { map.resize(); });
    // render 事件在 MapLibre 绘制完底图的同一帧触发：此时重投影 overlay，
    // 站名/站点与底图同帧合成。只靠 RAF + 33ms 节流会落后 1~2 帧，滑动时显得粘滞
    var camKey = '';
    map.on('render', function () {
      if (!ready) return;
      var c = map.getCenter();
      var key = map.getZoom().toFixed(4) + '|' + c.lng.toFixed(5) + '|' + c.lat.toFixed(5) + '|' + cv.clientWidth + 'x' + cv.clientHeight;
      if (key === camKey) return;
      camKey = key;
      draw(global.performance.now());
    });
    G.onChange(function (st) {
      if (!st || !st.selectedOrder) { focusedOrder = null; return; }
      if (st.selectedOrder === focusedOrder) return;
      focusedOrder = st.selectedOrder;
      var d = G.demandById(st.selectedOrder);
      if (d) focusStation(d.city);
    });
    global.requestAnimationFrame(frame);
  }

  // 不能用 window.Map 作模块名：会覆盖原生 Map，导致 MapLibre 内部 new Map() 失败
  global.GameMap = {
    init:init,
    zoomBy:function (f) { map.zoomTo(map.getZoom() + (f > 1 ? 1 : -1), { duration:220 }); },
    resetView:function () { map.fitBounds(new ml.LngLatBounds(BOUNDS[0], BOUNDS[1]), { padding:OVERVIEW_PADDING, duration:650 }); },
    zoom:function () { return map.getZoom(); },
    debugView:function (z, lng, lat) { map.jumpTo({ center:[lng, lat], zoom:z }); },
    setFilter:function (mode, cargo) {
      filterMode = mode || 'all'; filterCargo = cargo || '';
      if (G.state) draw(global.performance.now());
    },
    focusHome:focusHome, focusStation:focusStation, followTrip:followTrip,
    get followingTrip() { return followTripId; }
  };
})(window);
