// 将 OSM 主线提取文件导入为可寻路的 GeoJSON。输入格式和来源见 data/national/README.md。
import { readFileSync, writeFileSync } from 'node:fs';

const input = process.argv[2];
if (!input) throw new Error('用法：node scripts/import-rails.mjs <national-rails.jsonl>');
const dir = new URL('../data/national/', import.meta.url);
const feed = JSON.parse(readFileSync(new URL('index.json', dir)));
const nodes = new Map();
function vertex(p) {
  const key = p.join(',');
  if (!nodes.has(key)) nodes.set(key, { p, links: new Set() });
  return nodes.get(key);
}
function link(a, b) {
  if (a === b) return;
  a.links.add(b);
  b.links.add(a);
}
// 只认原始数据中的共用节点。先做拓扑，再简化折线，避免把立交和并行线连起来。
for (const line of readFileSync(input, 'utf8').trim().split('\n')) {
  let last;
  for (const p of JSON.parse(line)) {
    const v = vertex(p);
    if (last) link(last, v);
    last = v;
  }
}
// 车站坐标通常是站房，投影到 1.5 km 内的正线。按站点网格筛选候选线段。
const grid = new Map();
function cell(x) { return Math.floor(x * 20); }
const stops = feed.stations.map(([, x, y, code]) => {
  const s = { p:[x,y], code, hits:[] };
  const k = cell(x) * 10000 + cell(y);
  if (!grid.has(k)) grid.set(k, []);
  grid.get(k).push(s);
  return s;
});
function project(p, a, b) {
  const scale = Math.cos(p[1] * Math.PI / 180);
  const x = (p[0] - a[0]) * scale, y = p[1] - a[1];
  const dx = (b[0] - a[0]) * scale, dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy) || 0));
  return { t, metres:111000 * Math.hypot(x - t * dx, y - t * dy) };
}
for (const a of nodes.values()) {
  for (const b of a.links) {
    if (a.p[0] > b.p[0] || (a.p[0] === b.p[0] && a.p[1] > b.p[1])) continue;
    const y0 = Math.min(a.p[1], b.p[1]), y1 = Math.max(a.p[1], b.p[1]);
    for (let i = cell(a.p[0] - .025); i <= cell(b.p[0] + .025); i++) {
      for (let j = cell(y0 - .015); j <= cell(y1 + .015); j++) {
        const bucket = grid.get(i * 10000 + j);
        if (!bucket) continue;
        for (const s of bucket) {
          const hit = project(s.p, a.p, b.p);
          if (hit.metres <= 1500) s.hits.push({ a, b, ...hit });
        }
      }
    }
  }
}
const cuts = new Map();
for (const s of stops) {
  if (!s.hits.length) continue;
  const { a, b, t } = s.hits.sort((a,b) => a.metres - b.metres)[0];
  const v = vertex(a.p.map((x,i) => +(x + t * (b.p[i] - x)).toFixed(6)));
  s.vertex = v;
  if (v.stop) continue;
  v.stop = true;
  // 主线提取文件不含站内渡线。每条正线在站场内只取最近投影，合为同一个车站节点。
  // 只在车站投影的 120 米范围内合并，不沿途吸附相邻线路。
  for (const { a, b } of s.hits) {
    if (v === a || v === b) continue;
    const hit = project(v.p, a.p, b.p);
    if (hit.metres > 120) continue;
    if (hit.t === 0 || hit.t === 1) {
      const end = hit.t === 0 ? a : b;
      if ([...end.links].some(n => project(v.p, end.p, n.p).t > 0)) continue;
    }
    const k = a.p + '|' + b.p;
    if (!cuts.has(k)) cuts.set(k, []);
    cuts.get(k).push({ a, b, t:hit.t, v });
  }
}
for (const list of cuts.values()) {
  const { a, b } = list[0];
  a.links.delete(b);
  b.links.delete(a);
  let prev = a;
  for (const { v } of list.sort((u,v) => u.t - v.t)) {
    link(prev, v);
    prev = v;
  }
  link(prev, b);
}

for (const node of nodes.values()) {
  if (node.group) continue;
  const group = { stops: 0 };
  const stack = [node];
  node.group = group;
  while (stack.length) {
    const v = stack.pop();
    if (v.stop) group.stops++;
    for (const n of v.links) {
      if (!n.group) { n.group = group; stack.push(n); }
    }
  }
}

// 剪去不通向车站的尽头线，合并车站和道岔之间的连续线段。
for (let v of nodes.values()) {
  while (!v.stop && v.links.size === 1) {
    const [n] = v.links;
    v.links.clear();
    n.links.delete(v);
    v = n;
  }
}
function junction(v) { return v.stop || v.links.size !== 2; }
function simplify(points, start, end, out) {
  let max = 8, split = -1; // Douglas–Peucker 最大偏差 8 米
  for (let i = start + 1; i < end; i++) {
    const d = project(points[i], points[start], points[end]).metres;
    if (d > max) { max = d; split = i; }
  }
  if (split < 0) { out.push(points[end]); return; }
  simplify(points, start, split, out);
  simplify(points, split, end, out);
}
const features = [], stations = {};
for (const a of nodes.values()) {
  if (a.group.stops < 2 || !junction(a)) continue;
  a.seen = true;
  for (const b of a.links) {
    const points = [a.p, b.p];
    let prev = a, v = b;
    while (!junction(v)) {
      const [x,y] = v.links, next = x === prev ? y : x;
      prev = v;
      v = next;
      points.push(v.p);
    }
    if (v.seen) continue;
    const coords = [a.p];
    simplify(points, 0, points.length - 1, coords);
    features.push({ type:'Feature', properties:{}, geometry:{ type:'LineString', coordinates:coords } });
  }
}
for (const s of stops) {
  if (s.vertex && s.vertex.group.stops >= 2) stations[s.code] = s.vertex.p;
}
const data = { type:'FeatureCollection', stations, features };
writeFileSync(new URL('network.json', dir), JSON.stringify(data) + '\n');
console.log(Object.keys(stations).length, 'stations,', features.length, 'links');
