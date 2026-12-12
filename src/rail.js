/* 线网中的一条边是两座车站或道岔间的整段轨道。双向共用同一条折线。 */
(function (N) {
  'use strict';
  var RAD = Math.PI / 180;
  function km(a, b) {
    var x = Math.sin((b[0] - a[0]) * RAD / 2), y = Math.sin((b[1] - a[1]) * RAD / 2);
    return 12742 * Math.asin(Math.sqrt(y * y + x * x * Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD)));
  }

  function createRailGraph(geo, stops) {
    var nodes = {}, stationNodes = {}, cache = new Map();
    function node(p) {
      var key = p.join(',');
      return nodes[key] || (nodes[key] = { key:key, point:p, edges:[], stations:[] });
    }
    geo.features.forEach(function (f, id) {
      var pts = f.geometry.coordinates, a = node(pts[0]), b = node(pts[pts.length - 1]);
      var length = 0;
      for (var i = 1; i < pts.length; i++) length += km(pts[i - 1], pts[i]);
      if (!length || a === b) return;
      a.edges.push({ id:id, to:b, km:length, points:pts, reverse:false });
      b.edges.push({ id:id, to:a, km:length, points:pts, reverse:true });
    });
    stops.forEach(function (s, i) {
      var p = geo.stations[s[3]], v = p && nodes[p.join(',')];
      if (!v) return;
      stationNodes['g' + i] = v;
      v.stations.push('g' + i);
    });
    // 预标连通分量，候选城与途经站无需反复搜索整张图。
    Object.keys(nodes).forEach(function (key) {
      var root = nodes[key], stack = [root];
      if (root.component) return;
      root.component = key;
      while (stack.length) {
        stack.pop().edges.forEach(function (e) {
          if (e.to.component) return;
          e.to.component = key;
          stack.push(e.to);
        });
      }
    });
    function connected(a, b) {
      var u = stationNodes[a], v = stationNodes[b];
      return !!(u && v && u !== v && u.component === v.component);
    }
    // A* 的权重为轨道累计公里数，球面直线距离只作启发值。
    function leg(from, to) {
      if (!connected(from, to)) return null;
      var key = from + '>' + to;
      if (cache.has(key)) return cache.get(key);
      var a = stationNodes[from], b = stationNodes[to], open = [], best = {};
      function offer(v, d, parent, edge) {
        if (best[v.key] && best[v.key].distance <= d) return;
        var item = { v:v, distance:d, score:d + km(v.point, b.point), parent:parent, edge:edge };
        best[v.key] = item;
        // 按估计总里程降序插入，pop 取最小值。
        var low = 0, high = open.length;
        while (low < high) {
          var mid = (low + high) >> 1;
          if (open[mid].score > item.score) low = mid + 1;
          else high = mid;
        }
        open.splice(low, 0, item);
      }
      offer(a, 0, null, null);
      while (open.length) {
        var cur = open.pop();
        if (best[cur.v.key] !== cur) continue;
        if (cur.v === b) {
          var path = { km:cur.distance, edges:[] };
          for (; cur.edge; cur = cur.parent) path.edges.push(cur.edge);
          path.edges.reverse();
          if (cache.size >= 512) cache.delete(cache.keys().next().value);
          cache.set(key, path);
          return path;
        }
        cur.v.edges.forEach(function (e) { offer(e.to, cur.distance + e.km, cur, e); });
      }
      return null;
    }
    function distance(a, b) {
      var path = leg(a, b);
      return path ? path.km : Infinity;
    }
    // 开站只走到各条支线上的第一站。道岔可分叉，环线不可重复搜，快车跳停不影响邻接。
    function nextStations(id) {
      var root = stationNodes[id], result = {};
      if (!root) return result;
      var stack = [root], seen = {};
      seen[root.key] = true;
      while (stack.length) {
        stack.pop().edges.forEach(function (e) {
          var v = e.to;
          if (seen[v.key]) return;
          seen[v.key] = true;
          if (!v.stations.length) { stack.push(v); return; }
          // 可能另有绕行线连到远站。以列车实际使用的最短路径为准，不能越过沿途站。
          var path = leg(id, v.stations[0]);
          if (!path || path.edges.some(function (edge) {
            return edge.to !== v && edge.to.stations.length;
          })) return;
          v.stations.forEach(function (to) { result[to] = path.km; });
        });
      }
      return result;
    }
    // 逐段经过指定站。只从原边取点，反向倒读，在接缝处跳过重合端点。
    function route(ids) {
      if (ids.length < 2 || !stationNodes[ids[0]]) return null;
      var pts = [stationNodes[ids[0]].point], cumulative = [0], stopKm = [0], total = 0;
      var intervals = {}, passed = [ids[0]], passedKm = [0], stopVisit = [0];
      for (var i = 1; i < ids.length; i++) {
        var path = leg(ids[i - 1], ids[i]);
        if (!path) return null;
        path.edges.forEach(function (e) {
          var line = e.points;
          intervals[e.id] = true;
          for (var j = 1; j < line.length; j++) {
            var p = line[e.reverse ? line.length - 1 - j : j];
            var d = km(pts[pts.length - 1], p);
            if (!d) continue;
            total += d;
            pts.push(p);
            cumulative.push(total);
          }
          if (e.to.stations.length) {
            passed.push(e.to.stations[0]);
            passedKm.push(total);
          }
        });
        passed[passed.length - 1] = ids[i];
        stopVisit.push(passed.length - 1);
        stopKm.push(total);
      }
      return { points:pts, cumulative:cumulative, km:total, stopKm:stopKm,
        intervals:Object.keys(intervals), passed:passed, passedKm:passedKm, stopVisit:stopVisit };
    }
    return { point:function (id) { return stationNodes[id] && stationNodes[id].point; },
      connected:connected, distance:distance, nextStations:nextStations, route:route };
  }
  // 按里程二分定位当前轨段。与 MapLibre 一样，在墨卡托投影下沿这段轨道取点。
  function sample(route, progress) {
    var pts = route.points, cum = route.cumulative;
    if (progress <= 0) return pts[0];
    if (progress >= 1) return pts[pts.length - 1];
    var target = progress * route.km, lo = 0, hi = pts.length - 1;
    while (lo + 1 < hi) {
      var mid = (lo + hi) >> 1;
      if (cum[mid] < target) lo = mid;
      else hi = mid;
    }
    var a = pts[lo], b = pts[hi], t = (target - cum[lo]) / (cum[hi] - cum[lo]);
    var y0 = Math.asinh(Math.tan(a[1] * RAD)), y1 = Math.asinh(Math.tan(b[1] * RAD));
    return [a[0] + (b[0] - a[0]) * t, Math.atan(Math.sinh(y0 + (y1 - y0) * t)) / RAD];
  }
  N.createRailGraph = createRailGraph;
  N.railPosition = sample;
})(window.NETWORK);
