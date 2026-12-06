/* 原项目同款地图：MapLibre GL + OpenFreeMap + 全国 GTFS 线网/3250 站点
   经营层（通行权、行程、体素列车与货物）叠在透明 overlay canvas 上 */
(function (global) {
  'use strict';
  var N = global.NETWORK, G = global.Game, ml = global.maplibregl;
  var map, cv, ctx, W = 0, H = 0, ready = false;
  var hover = null, trainPos = [], last = 0, realStations = [], importance = null;
  var netFeatures = null, grid = null, routeGeomCache = {}, gameLinesSig = '';
  var cityCand = {}, cityCandSig = '';
  var CELL_DEG = 0.2;
  var CARGO_VOX = {
    coal:        { base:'#6d6352', light:'#948872', dark:'#3f3930' },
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

  function stations(st, dim) {
    N.stations.forEach(function (s) {
      var t = sp(s.id), avail = G.stationAvailable(s.id);
      var r = s.tier === 1 ? 6 : (s.tier === 2 ? 5 : 4);
      var core = !avail ? '#55677d' : (s.tier === 1 ? '#ffd27a' : '#7fe9d0');
      pixelDot(t.x, t.y, r + 4, core, dim ? .06 : .15);
      pixelDot(t.x, t.y, r + 2, core, dim ? .12 : .34);
      pixelDot(t.x, t.y, r, core, dim ? .45 : 1);
      if (avail && !dim) pixelDot(t.x - 1, t.y - 1, 1, '#ffffff', .85);
      if ((s.tier === 1 || map.getZoom() > 6) && avail && !dim) {
        ctx.fillStyle = '#f2e6c9'; ctx.font = '10px monospace'; ctx.textAlign = 'center';
        ctx.fillText(s.name, t.x, t.y - r - 6);
      }
      if (cityCand[s.id] && !dim) {
        ctx.save();
        ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(232,163,61,.8)'; ctx.lineWidth = 1;
        ctx.strokeRect(Math.round(t.x) - 10.5, Math.round(t.y) - 10.5, 21, 21);
        ctx.restore();
      }
    });
    if (st.base) {
      var b = sp(st.base.id);
      ctx.strokeStyle = '#e8a33d'; ctx.lineWidth = 1;
      ctx.strokeRect(b.x - 11.5, b.y - 11.5, 23, 23);
      ctx.fillStyle = '#e8a33d'; ctx.font = 'bold 10px monospace'; ctx.textAlign = 'center';
      ctx.fillText('★ 基地', b.x, b.y + 22);
    }
    if (hover && !dim) {
      var t2 = sp(hover);
      ctx.strokeStyle = '#f2e6c9'; ctx.lineWidth = 1;
      ctx.strokeRect(t2.x - 12.5, t2.y - 12.5, 25, 25);
      var s2 = G.station(hover);
      ctx.fillStyle = '#f2e6c9'; ctx.font = '11px monospace'; ctx.textAlign = 'left';
      var tag = G.stationAvailable(hover) ? '' : (cityCand[hover] ? ' · 可解锁 ' + cityCand[hover].price : ' · 未解锁');
      ctx.fillText(s2.name + ' · 产' + N.cargo[s2.produce].short + ' 需' + N.cargo[s2.demand].short + tag, t2.x + 12, t2.y - 10);
    }
  }
  // 拉近后显示真实车站名：只处理视口内站点，用网格做简单标签避让
  function realStationLabels() {
    var z = map.getZoom();
    if (z < 9 || !realStations.length) return;
    var minImp = z >= 11 ? 0 : (z >= 10 ? 2 : 8); // Z9 大站、Z10 中等站、Z11 全部
    var cellW = 72;
    var b = map.getBounds(), west = b.getWest(), east = b.getEast(), south = b.getSouth(), north = b.getNorth();
    var used = {}, size = 12;
    ctx.font = size + 'px monospace'; ctx.textAlign = 'left'; ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(8,20,32,.92)'; ctx.fillStyle = '#d8fff2';
    for (var i = 0; i < realStations.length; i++) {
      if (importance && importance[i] < minImp) continue;
      var s = realStations[i], lon = s[1], lat = s[2];
      if (lon < west || lon > east || lat < south || lat > north) continue;
      var p = map.project([lon, lat]);
      if (p.x < 8 || p.x > W - 60 || p.y < 12 || p.y > H - 8) continue;
      var key = Math.floor(p.x / cellW) + '|' + Math.floor(p.y / 20);
      if (used[key]) continue;
      used[key] = 1;
      var x = Math.round(p.x) + 8, y = Math.round(p.y) - 6;
      ctx.strokeText(s[0], x, y); ctx.fillText(s[0], x, y);
    }
  }
  function draft(st) {
    var d = st.draft;
    d.stops.forEach(function (id, i) {
      var t = sp(id);
      box(t.x - 5, t.y - 5, 10, 10, '#e8a33d', '#0a1422');
      ctx.fillStyle = '#1a1206'; ctx.font = 'bold 9px monospace'; ctx.textAlign = 'center';
      ctx.fillText(String(i + 1), t.x + .5, t.y + 3);
    });
  }
  function highlight(st) {
    var r = st.fleet.filter(function (x) { return x.id === st.selectedRoute; })[0];
    if (!r) return;
    r.stops.forEach(function (id, i) {
      var t = sp(id);
      box(t.x - 5, t.y - 5, 10, 10, '#e8a33d', '#0a1422');
      ctx.fillStyle = '#1a1206'; ctx.font = 'bold 9px monospace'; ctx.textAlign = 'center';
      ctx.fillText(String(i + 1), t.x + .5, t.y + 3);
      ctx.fillStyle = '#f2e6c9'; ctx.font = 'bold 11px monospace'; ctx.textAlign = 'center';
      ctx.fillText(G.station(id).name, t.x, t.y - 10);
    });
  }
  // 沿行程折线按累计里程插值，去程/回程循环
  function positionOn(stops, t, r) {
    var pts = r && netFeatures ? pathFor(stops, r.id) : null;
    if (!pts || pts.length < 2) pts = stops.map(function (id) { var s = G.station(id); return [s.lon, s.lat]; });
    var segs = [], total = 0;
    for (var i = 0; i < pts.length - 1; i++) {
      var d = Math.hypot((pts[i + 1][0] - pts[i][0]) * 0.82, pts[i + 1][1] - pts[i][1]);
      segs.push({ a:pts[i], b:pts[i + 1], d:d }); total += d;
    }
    if (!total) return null;
    var u = t < .5 ? t * 2 : (1 - t) * 2, target = u * total, acc = 0;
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
  function trains(st, now) {
    trainPos = [];
    st.fleet.forEach(function (r, idx) {
      var phase = (r.phase + now / 1000 * 0.035 * G.train(st.train).speed + idx * 0.11) % 1;
      var pos = positionOn(r.stops, phase, r);
      if (!pos) return;
      var sel = st.selectedRoute === r.id;
      trainPos.push({ id:r.id, x:pos.x, y:pos.y });
      var len = Math.sqrt(pos.dx * pos.dx + pos.dy * pos.dy) || 1;
      var ux = pos.dx / len, uy = pos.dy / len;
      var tr = G.train(st.train), cvox = CARGO_VOX[r.cargo], step = 11;
      for (var k = 0; k <= r.cars; k++) {
        var x = pos.x - ux * k * step - 4.5, y = pos.y - uy * k * step - 4.5;
        if (k === 0) {
          voxel(x - 1, y - 1, 11, tr.color, shade(tr.color, 55), shade(tr.color, -65), sel ? '#f2e6c9' : null);
          ctx.fillStyle = shade(tr.color, -80); ctx.fillRect(Math.round(x + 2), Math.round(y - 4), 3, 3);
        } else {
          voxel(x, y, 9, cvox.base, cvox.light, cvox.dark, sel ? '#f2e6c9' : null);
          var gx = Math.round(x + 2), gy = Math.round(y - 3);
          if (r.cargo === 'coal') {
            ctx.fillStyle = cvox.light; ctx.fillRect(gx, gy, 3, 3); ctx.fillRect(gx + 4, gy - 1, 3, 3);
            ctx.fillStyle = cvox.dark; ctx.fillRect(gx + 1, gy + 1, 2, 2);
          } else {
            ctx.fillStyle = '#8ff0dc'; ctx.fillRect(gx, gy, 4, 3);
            ctx.fillStyle = '#215d57'; ctx.fillRect(gx, gy + 2, 4, 1);
          }
        }
      }
      if (sel) { ctx.strokeStyle = '#f2e6c9'; ctx.lineWidth = 1; ctx.strokeRect(Math.round(pos.x) - 9.5, Math.round(pos.y) - 9.5, 19, 19); }
    });
  }

  function pickStation(m) {
    var best = null, bd = 13;
    N.stations.forEach(function (s) {
      var t = sp(s.id), d = Math.hypot(t.x - m.x, t.y - m.y);
      if (d < bd) { bd = d; best = s.id; }
    });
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
      var dim = !!st.selectedRoute;
      syncCityCandidates(st);
      syncGameLines(st);
      realStationLabels(); stations(st, dim); draft(st); highlight(st); trains(st, now);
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
  // 把演示通道/行程匹配到 network.json 的真实线路几何
  function gkey(lon, lat) { return Math.floor(lon / CELL_DEG) + '|' + Math.floor(lat / CELL_DEG); }
  function buildIndex(geo) {
    netFeatures = geo.features; grid = {}; routeGeomCache = {}; gameLinesSig = '';
    netFeatures.forEach(function (f, idx) {
      f.properties = { id: idx };
      var seen = {};
      f.geometry.coordinates.forEach(function (c) {
        var k = gkey(c[0], c[1]);
        if (seen[k]) return; seen[k] = 1;
        (grid[k] || (grid[k] = [])).push(idx);
      });
    });
  }
  function sampleStops(stops) {
    var pts = [];
    for (var i = 0; i < stops.length - 1; i++) {
      var a = G.station(stops[i]), b = G.station(stops[i + 1]);
      var d = Math.hypot(b.lon - a.lon, b.lat - a.lat), n = Math.max(2, Math.ceil(d / 0.12));
      for (var k = 0; k <= n; k++) pts.push([a.lon + (b.lon - a.lon) * k / n, a.lat + (b.lat - a.lat) * k / n]);
    }
    return pts;
  }
  function matchGeometry(stops) {
    if (!grid) return [];
    var pts = sampleStops(stops), candidates = {};
    pts.forEach(function (p) {
      var gi = Math.floor(p[0] / CELL_DEG), gj = Math.floor(p[1] / CELL_DEG);
      for (var di = -1; di <= 1; di++) for (var dj = -1; dj <= 1; dj++) {
        (grid[(gi + di) + '|' + (gj + dj)] || []).forEach(function (id) { candidates[id] = 1; });
      }
    });
    var ranked = [];
    Object.keys(candidates).forEach(function (key) {
      var id = +key, coords = netFeatures[id].geometry.coordinates, count = 0;
      var step = Math.max(1, Math.floor(coords.length / 80));
      for (var i = 0; i < coords.length; i += step) {
        var c = coords[i];
        for (var j = 0; j < pts.length; j += 2) {
          if (Math.abs(c[0] - pts[j][0]) < 0.06 && Math.abs(c[1] - pts[j][1]) < 0.06) { count++; break; }
        }
      }
      if (count >= 3) ranked.push({ id:id, n:count });
    });
    return ranked.sort(function (a, b) { return b.n - a.n; }).slice(0, 60);
  }
  function pathFor(stops, routeId) {
    if (routeGeomCache[routeId]) return routeGeomCache[routeId];
    var m = matchGeometry(stops);
    var coords = m.length ? netFeatures[m[0].id].geometry.coordinates : null;
    routeGeomCache[routeId] = coords;
    return coords;
  }
  // 缓存可解锁候选，供地图上的虚线标记使用
  function syncCityCandidates(st) {
    var sig = st.cities.join(',');
    if (sig === cityCandSig) return;
    cityCandSig = sig;
    cityCand = {};
    G.cityCandidates().forEach(function (c) { cityCand[c.id] = c; });
  }
  // 可经营区间 = 已解锁城市之间的连边；选中车次时高亮其经过的区间
  function syncGameLines(st) {
    var src = map.getSource('game-lines');
    if (!src) return;
    var sig = st.cities.join(',') + '|' + st.selectedRoute;
    if (sig === gameLinesSig) return;
    gameLinesSig = sig;
    var selected = {}, sel = st.fleet.filter(function (r) { return r.id === st.selectedRoute; })[0];
    if (sel) G.intervalsOf(sel.stops).forEach(function (k) { selected[k] = 1; });
    var g = G.graph(), seen = {}, features = [];
    st.cities.forEach(function (a) {
      (g.adj[a] || []).forEach(function (b) {
        var k = a < b ? a + '|' + b : b + '|' + a;
        if (seen[k]) return;
        seen[k] = 1;
        var sa = G.station(a), sb = G.station(b);
        features.push({ type:'Feature', properties:{ kind:selected[k] ? 'selected' : 'owned' },
          geometry:{ type:'LineString', coordinates:[[sa.lon, sa.lat], [sb.lon, sb.lat]] } });
      });
    });
    src.setData(collection(features));
  }
  function loadNational() {
    map.addSource('national-network', { type:'geojson', data:collection([]), maxzoom:9 });
    map.addLayer({ id:'national-network', type:'line', source:'national-network', maxzoom:11,
      layout:{ 'line-cap':'round','line-join':'round' },
      paint:{ 'line-color':'#91c4df',
        'line-opacity':['interpolate',['linear'],['zoom'],3,0.67,6,0.88,8,0.6,9.5,0],
        'line-width':['interpolate',['linear'],['zoom'],3,0.8,6,1.35,9,2] } });
    map.addSource('national-stations', { type:'geojson', data:collection([]) });
    map.addLayer({ id:'national-stations', type:'circle', source:'national-stations', minzoom:5,
      paint:{ 'circle-color':'#8bedda','circle-opacity':0.9,'circle-stroke-color':'#153448','circle-stroke-width':0.8,
        'circle-radius':['interpolate',['linear'],['zoom'],6,1.6,12,4.2] } });
    map.addSource('game-lines', { type:'geojson', data:collection([]) });
    map.addLayer({ id:'game-lines-glow', type:'line', source:'game-lines',
      filter:['==',['get','kind'],'owned'], layout:{ 'line-cap':'round','line-join':'round' },
      paint:{ 'line-color':'#47e3c4','line-blur':5,'line-width':10,'line-opacity':0.32 } });
    map.addLayer({ id:'game-lines-owned', type:'line', source:'game-lines',
      filter:['==',['get','kind'],'owned'], layout:{ 'line-cap':'round','line-join':'round' },
      paint:{ 'line-color':'#47e3c4','line-opacity':0.95,
        'line-width':['interpolate',['linear'],['zoom'],3,2,10,3.5] } });
    map.addLayer({ id:'game-lines-selected', type:'line', source:'game-lines',
      filter:['==',['get','kind'],'selected'], layout:{ 'line-cap':'round','line-join':'round' },
      paint:{ 'line-color':'#f2e6c9','line-opacity':1,
        'line-width':['interpolate',['linear'],['zoom'],3,3,10,5] } });
    fetch('data/national/network.json').then(function (r) { return r.json(); }).then(function (geo) {
      var smoothed = smoothNetwork(geo);
      buildIndex(smoothed);
      map.getSource('national-network')?.setData(smoothed);
    }).catch(function () { if (global.UI) global.UI.toast('全国线网数据加载失败', true); });
    fetch('data/national/index.json').then(function (r) { return r.json(); }).then(function (feed) {
      realStations = feed.stations;
      // 用 GTFS 车次停靠次数给站点分级：低缩放先显示大站，拉近后显示全部
      importance = new Float32Array(feed.stations.length);
      feed.trips.forEach(function (t) {
        (t[4] || []).forEach(function (r) { if (r && r[0] < importance.length) importance[r[0]]++; });
      });
      var features = feed.stations.map(function (s) {
        return { type:'Feature', geometry:{ type:'Point', coordinates:[s[1], s[2]] }, properties:{ name:s[0] } };
      });
      map.getSource('national-stations')?.setData(collection(features));
      N.meta.snapshot = 'GTFS ' + feed.version;
      N.meta.realStations = feed.stations.length;
      N.meta.realTrips = feed.trips.length;
      G.emit();
      if (global.UI) global.UI.toast('已载入全国铁路：' + feed.stations.length + ' 站 / ' + feed.trips.length + ' 车次');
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
      if (!G.state) return;
      var sid = pickStation(e.point);
      if (sid) { G.addStop(sid); return; }
      var rid = pickTrain(e.point);
      if (rid) { G.selectRoute(rid); return; }
      G.selectRoute(null);
    });
    map.on('mousemove', function (e) {
      hover = pickStation(e.point);
      map.getCanvas().style.cursor = hover || pickTrain(e.point) ? 'pointer' : '';
    });
    map.on('mouseout', function () { hover = null; });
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
    global.requestAnimationFrame(frame);
  }

  // 不能用 window.Map 作模块名：会覆盖原生 Map，导致 MapLibre 内部 new Map() 失败
  global.GameMap = {
    init:init,
    zoomBy:function (f) { map.zoomTo(map.getZoom() + (f > 1 ? 1 : -1), { duration:220 }); },
    resetView:function () { map.fitBounds(new ml.LngLatBounds(BOUNDS[0], BOUNDS[1]), { padding:OVERVIEW_PADDING, duration:650 }); },
    zoom:function () { return map.getZoom(); },
    debugView:function (z, lng, lat) { map.jumpTo({ center:[lng, lat], zoom:z }); }
  };
})(window);
