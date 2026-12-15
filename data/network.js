/*
 * 全国铁路示意数据层
 * ------------------------------------------------------------------
 * 当前为原型内置的「演示快照」：真实城市站点 + 近似经纬度 + 主要通道走向，
 * 用于先验证玩法。正式版请用 ITrainRoute 的全国 GTFS 快照替换：
 *   1. 下载 chinese-railway-gtfs 的 output_gtfs.zip，用 tools/Import-NationalGtfs.ps1
 *      导入到 WebContent/public/national/（Git 忽略，构建时复制）
 *   2. 用 stops.txt 的 stop_id / stop_name / stop_lon / stop_lat 替换 stations
 *   3. 用 trips.txt + stop_times.txt 合并出车次线路（README 称「客运铁路概览」），
 *      按走廊聚类替换 corridors；站间耗时直接取 stop_times
 *   4. 快照无几何时（README 明确「缺少可用几何时仍可查时刻表」），
 *      保留下面的像素示意折线，仅用坐标估算里程
 * 底部 NETWORK.buildFromGtfs 是对应的结构转换入口。
 */
(function (global) {
  'use strict';

  // 粗略国界轮廓，仅作像素风底图，不用于任何地理计算
  var OUTLINE = [
    [73,39],[76,41],[80,45],[85,47],[91,45],[96,43],[103,42],[110,45],[117,50],
    [123,53],[127,49],[131,48],[134,47],[131,43],[128,42],[124,40],[121,37],
    [122,31],[120,27],[117,24],[113,22],[109,21],[106,22],[101,21],[98,24],
    [95,28],[92,28],[88,27],[85,28],[81,30],[78,33],[74,37],[73,39]
  ];

  // s(id, 名称, 经度, 纬度, 等级 1枢纽/2一般/3小站, 产出, 需求)
  function s(id, name, lon, lat, tier, produce) {
    var rate = rateForTier(tier);
    return { id: id, sourceName: name, lon: lon, lat: lat, tier: tier, produce: produce,
      rate: rate, stock: rate * 3, stockCap: rate * 3, demands: [] };
  }
  var CO = 'coal', EL = 'electronics';

  var STATIONS = [
    // 东北
    s('harbin','哈尔滨',126.53,45.80,1,CO,EL), s('changchun','长春',125.32,43.90,2,CO,EL),
    s('shenyang','沈阳',123.43,41.80,1,CO,EL), s('dalian','大连',121.62,38.92,2,EL,CO),
    // 华北
    s('beijing','北京',116.40,39.90,1,EL,CO), s('tianjin','天津',117.20,39.13,1,EL,CO),
    s('shijiazhuang','石家庄',114.50,38.05,1,CO,EL), s('jinan','济南',117.00,36.65,1,EL,CO),
    s('qingdao','青岛',120.38,36.07,2,EL,CO), s('taiyuan','太原',112.55,37.87,2,CO,EL),
    s('hohhot','呼和浩特',111.75,40.84,2,CO,EL),
    // 华东
    s('xuzhou','徐州',117.18,34.26,1,CO,EL), s('bengbu','蚌埠',117.39,32.92,3,CO,EL),
    s('nanjing','南京',118.80,32.06,1,CO,EL), s('zhenjiang','镇江',119.45,32.20,3,CO,EL),
    s('changzhou','常州',119.97,31.81,3,CO,EL), s('wuxi','无锡',120.31,31.49,3,EL,CO),
    s('suzhou','苏州',120.58,31.30,2,EL,CO), s('shanghai','上海',121.47,31.23,1,EL,CO),
    s('hangzhou','杭州',120.15,30.27,1,EL,CO), s('hefei','合肥',117.23,31.82,2,EL,CO),
    s('jiujiang','九江',115.99,29.71,3,CO,EL), s('nanchang','南昌',115.86,28.68,1,EL,CO),
    s('fuzhou','福州',119.30,26.08,2,EL,CO), s('xiamen','厦门',118.08,24.48,2,EL,CO),
    s('lianyungang','连云港',119.22,34.60,3,CO,EL),
    // 华中 / 华南
    s('zhengzhou','郑州',113.62,34.75,1,CO,EL), s('luoyang','洛阳',112.45,34.62,2,CO,EL),
    s('wuhan','武汉',114.30,30.60,1,EL,CO), s('changsha','长沙',112.94,28.23,1,EL,CO),
    s('zhuzhou','株洲',113.13,27.83,2,CO,EL), s('hengyang','衡阳',112.57,26.89,3,CO,EL),
    s('guangzhou','广州',113.26,23.13,1,EL,CO), s('shenzhen','深圳',114.06,22.55,1,EL,CO),
    s('nanning','南宁',108.37,22.82,2,CO,EL),
    // 西北 / 西南
    s('xian','西安',108.94,34.34,1,EL,CO), s('baoji','宝鸡',107.24,34.36,3,CO,EL),
    s('lanzhou','兰州',103.83,36.06,1,CO,EL), s('xining','西宁',101.78,36.62,2,CO,EL),
    s('golmud','格尔木',94.90,36.40,3,CO,EL), s('urumqi','乌鲁木齐',87.62,43.82,1,CO,EL),
    s('yinchuan','银川',106.23,38.49,3,CO,EL), s('chengdu','成都',104.07,30.67,1,EL,CO),
    s('chongqing','重庆',106.55,29.56,1,EL,CO), s('guiyang','贵阳',106.63,26.65,2,CO,EL),
    s('kunming','昆明',102.71,25.04,1,CO,EL), s('lhasa','拉萨',91.13,29.65,2,CO,EL)
  ];

  // c(id, 名称, 站点序列, 通行权价格, 是否电气化, 所属基地)
  // home 通道是基地专属起始线：未选中该基地时不绘制、不售卖
  function c(id, name, stops, price, electric, home) {
    return { id: id, name: name, stops: stops, price: price, electric: !!electric, home: home || null, hidden: !!home };
  }
  var CORRIDORS = [
    c('jinghu_north','京沪北段',['beijing','tianjin','jinan','xuzhou','bengbu'],0,true,'beijing'),
    c('home_shanghai','沪宁段',['shanghai','suzhou','wuxi','changzhou','zhenjiang','nanjing'],0,true,'shanghai'),
    c('home_zhengzhou','中原西段',['zhengzhou','luoyang','xian','baoji'],0,true,'zhengzhou'),
    c('home_chengdu','成渝段',['chengdu','chongqing','guiyang'],0,true,'chengdu'),
    c('jiaoji','胶济通道',['jinan','qingdao'],1200,false),
    c('jinghu_south','京沪南段',['bengbu','nanjing','zhenjiang','changzhou','wuxi','suzhou','shanghai'],1800,true),
    c('taizhong','晋蒙通道',['shijiazhuang','taiyuan','hohhot','yinchuan'],3000,false),
    c('hukun','沪昆通道',['shanghai','hangzhou','nanchang','zhuzhou','guiyang','kunming'],3400,true),
    c('jingha','京哈通道',['beijing','shenyang','changchun','harbin','dalian'],3600,false),
    c('longhai','陇海通道',['lianyungang','xuzhou','zhengzhou','luoyang','xian','baoji','lanzhou'],3800,true),
    c('jingguang','京广通道',['beijing','shijiazhuang','zhengzhou','wuhan','changsha','zhuzhou','hengyang','guangzhou','shenzhen'],4200,true),
    c('jingjiu','京九通道',['beijing','hefei','jiujiang','nanchang','shenzhen'],4600,false),
    c('yanhai','沿海通道',['shanghai','hangzhou','fuzhou','xiamen','shenzhen'],4800,true),
    c('chengyu','宝成·成渝通道',['xian','chengdu','chongqing','guiyang'],5200,true),
    c('lanxin','兰新通道',['lanzhou','xining','golmud','urumqi'],5600,false),
    c('qingzang','青藏通道',['xining','golmud','lhasa'],7200,false)
  ];

  var CARGO = {
    coal:        { id:'coal',        name:'煤炭',     short:'煤', icon:'煤', price:14, color:'#a08a68', desc:'大宗低值 · 冶炼与发电' },
    ore:         { id:'ore',         name:'矿石',     short:'矿', icon:'矿', price:20, color:'#b07d57', desc:'冶炼原料 · 中值中量' },
    cotton:      { id:'cotton',      name:'棉花',     short:'棉', icon:'棉', price:26, color:'#d8d2c0', desc:'轻纺原料 · 轻抛货' },
    grain:       { id:'grain',       name:'粮食',     short:'粮', icon:'粮', price:18, color:'#d6b45e', desc:'民生大宗 · 稳定需求' },
    electronics: { id:'electronics', name:'电子产品', short:'电', icon:'电', price:34, color:'#4fb6a5', desc:'高值轻量 · 高价订单' }
  };
  var CARGO_IDS = Object.keys(CARGO);
  function rateForTier(tier) { return tier === 1 ? 6 : (tier === 2 ? 4 : 2); }

  // kmh 为设计时速（公里/小时），haul 为该车型允许的最大编组，costKm 为每公里基础牵引成本
  var TRAINS = [
    { id:'diesel',   name:'内燃机车', kmh:80, haul:4, costKm:1.00, price:0,    color:'#e8a33d', electricOnly:false },
    { id:'electric', name:'电力机车', kmh:108, haul:5, costKm:1.15, price:2600, color:'#7fa9d8', electricOnly:false },
    { id:'emu',      name:'动车组',   kmh:148, haul:6, costKm:1.45, price:9000, color:'#f2e6c9', electricOnly:true }
  ];

  // 开局基地：东 / 南 / 西 / 北 四座小城，单站起步，按基地提供经营加成
  var BASES = [
    {
      id:'east', sourceName:'镇江', name:'星帆渡', title:'东部小城', icon:'▣', lon:119.43, lat:32.20,
      desc:'从东部水乡起步，周边市镇密集、短途订单多。区间容量宽裕，适合多单并行。',
      buff:{ capacity:2, corridorDiscount:0.90 },
      lines:['开局仅有一站','区间容量 +2','站点解锁 9 折']
    },
    {
      id:'south', sourceName:'衡阳', name:'萤灯湾', title:'南部小城', icon:'▤', lon:112.63, lat:26.89,
      desc:'从南部起步，电子产业集中，短途高值订单最容易起步。',
      buff:{ cargo:{ electronics:1.30 }, cash:1500 },
      lines:['开局仅有一站','电子产品收益 +30%','初始资金 +1,500']
    },
    {
      id:'west', sourceName:'宝鸡', name:'铜羽关', title:'西部小城', icon:'▥', lon:107.15, lat:34.37,
      desc:'从西部起步，牵引成本更低且启动资金充裕，适合向外围长线扩张。',
      buff:{ cost:0.85, cash:1200 },
      lines:['开局仅有一站','里程牵引成本 −15%','初始资金 +1,200']
    },
    {
      id:'north', sourceName:'齐齐哈尔', name:'霜鲸岭', title:'北部小城', icon:'▦', lon:123.99, lat:47.34,
      desc:'从北部起步，扩张成本更低，煤炭货流有加成，适合大宗慢线。',
      buff:{ corridorDiscount:0.80, cargo:{ coal:1.20 } },
      lines:['开局仅有一站','站点解锁 8 折','煤炭收益 +20%']
    }
  ];

  // 对手按快照原名匹配，铁路公司以本局基地的虚构站名命名。
  var AI_BASES = [
    ['liao','锦州',121.14,41.12], ['song','双城堡',126.29,45.39],
    ['hexi','武威',102.62,37.90], ['shu','遂宁',105.54,30.55],
    ['yue','韶关东',113.60,24.80], ['gan','赣州',114.96,25.82],
    ['jin','大同',113.30,40.12], ['gui','贵港',109.61,23.10],
    ['lu','胶州北',120.05,36.40], ['min','三明北',117.80,26.38],
    ['dian','玉溪',102.51,24.34], ['jiang','盐城',120.18,33.37],
    ['meng','包头东',110.02,40.57], ['mu','牡丹江',129.61,44.59],
    ['long','天水南',105.85,34.55], ['xiang','襄阳',112.15,32.06],
    ['qihe','齐河',116.86,36.84]
  ].map(function (r) { return { id:r[0], sourceName:r[1], lon:r[2], lat:r[3] }; });

  // name 只用于显示和搜索。用电报码分配三字站名，避开快照原名及已分配的名字。
  function nameStations(stations) {
    var first = '星霜暮晨云雾雪风月晓晴夜霞雨岚墨幻碧绯银铜紫青苍赤白金浅玉蓝虹烟寒暖玄瑶锦幽灵流夕';
    var middle = '帆鲸铃羽灯鹿鹤萤鸢鸥雀狐燕蝶鲤鹭桐杉松梨枫槐竹藤苔麦泉砂笛弦钟舟螺贝鹰雁樱棠葵叶梅杏鹊';
    var last = '渡湾关岭港驿谷岗原川桥溪浦坡台坪寨堡亭坞津洲潭湖滩屿岬崖峰隘丘涧';
    var count = first.length * middle.length * last.length;
    var taken = Object.create(null), preset = Object.create(null);
    stations.forEach(function (s) { taken[s.sourceName] = true; });
    BASES.forEach(function (b) {
      preset[b.sourceName] = b.name;
      taken[b.name] = true;
    });
    stations.forEach(function (s) {
      // 同名的多条记录中，只有开局匹配的第一站使用预设名。
      if (preset[s.sourceName]) {
        s.name = preset[s.sourceName];
        delete preset[s.sourceName];
        return;
      }
      var key = s.code || s.id, hash = 0;
      for (var i = 0; i < key.length; i++) hash = Math.imul(hash, 31) + key.charCodeAt(i);
      var start = (Math.imul(hash, 2654435761) >>> 0) % count;
      for (var n = 0; n < count; n++) {
        var k = (start + n) % count;
        var name = first[k % first.length] + middle[Math.floor(k / first.length) % middle.length] +
          last[Math.floor(k / (first.length * middle.length))];
        if (taken[name] || taken[name.slice(0,2)] || taken[name.slice(1)]) continue;
        taken[name] = true;
        s.name = name;
        return;
      }
      throw new Error('可用虚构站名不足');
    });
  }
  nameStations(STATIONS);

  // 全国 GTFS 真实站点：作为按距离解锁/经营的小站点
  // 货流按最近枢纽继承并交错翻转，让同一圈小站点之间也能形成顺向货流
  var REAL = [], realById = {};
  function registerNational(feed, geo) {
    REAL.length = 0;
    Object.keys(realById).forEach(function (k) { delete realById[k]; });
    // 停靠 1–2 次的站标为「单线小站」，供开局抽选和搜索使用。
    var stops = feed.stations || [], trips = new Float32Array(stops.length);
    var rail = global.NETWORK.rail = geo ? global.NETWORK.createRailGraph(geo, stops) : null;
    // 时刻表只用于统计停站次数。可扩张的邻站由实际轨道和道岔决定。
    (feed.trips || []).forEach(function (t) {
      (t[4] || []).forEach(function (r) { if (r && r[0] < trips.length) trips[r[0]]++; });
    });
    // 按重要度分位数定级：importance 降序 + idx 升序后按位置索引切分，
    // 前 5% 枢纽 / 之后 15% 一般站 / 其余小站，同快照一致且并列不漂移
    var order = [], tierOf = new Uint8Array(stops.length);
    for (var oi = 0; oi < stops.length; oi++) order.push(oi);
    order.sort(function (a, b) { return trips[b] - trips[a] || a - b; });
    var n1 = Math.floor(stops.length * 0.05), n2 = Math.floor(stops.length * 0.20);
    order.forEach(function (idx, rank) { tierOf[idx] = rank < n1 ? 1 : (rank < n2 ? 2 : 3); });
    stops.forEach(function (r, i) {
      var point = rail && rail.point('g' + i);
      var lon = point ? point[0] : Number(r[1]), lat = point ? point[1] : Number(r[2]);
      var best = STATIONS[0], bestIdx = 0, bd = Infinity;
      STATIONS.forEach(function (h, hi) {
        var dx = (h.lon - lon) * Math.cos((h.lat + lat) * Math.PI / 360) * 111;
        var dy = (h.lat - lat) * 111;
        var d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = h; bestIdx = hi; }
      });
      var tier = tierOf[i], rate = rateForTier(tier);
      var neighborKm = rail ? rail.nextStations('g' + i) : {};
      var st = { id:'g' + i, code:String(r[3] || ''), sourceName:String(r[0]), lon:lon, lat:lat, tier:tier,
        produce:CARGO_IDS[(i + bestIdx) % CARGO_IDS.length],
        rate:rate, stock:rate * 3, stockCap:rate * 3, demands:[],
        hub:best.id, idx:i, real:true, importance:trips[i], owner:null,
        singleLine:trips[i] > 0 && trips[i] <= 2,
        neighborKm:neighborKm,
        neighbors:Object.keys(neighborKm).map(function (id) { return Number(id.slice(1)); }) };
      st.defaultProduce = st.produce;
      REAL.push(st); realById[st.id] = st;
    });
    nameStations(REAL);
    return REAL;
  }

  // GTFS 快照 → 本原型数据结构（正式接入点）
  // parsed: { stops:[{stop_id,stop_name,stop_lon,stop_lat}], trips:[{id,stop_ids:[...]}] }
  function buildFromGtfs(parsed) {
    var stations = (parsed.stops || []).map(function (r, i) {
      var rate = rateForTier(2);
      return {
        id: String(r.stop_id), sourceName: String(r.stop_name),
        lon: Number(r.stop_lon), lat: Number(r.stop_lat),
        tier: 2, produce: CARGO_IDS[i % CARGO_IDS.length],
        rate: rate, stock: rate * 3, stockCap: rate * 3, demands: []
      };
    });
    nameStations(stations);
    var corridors = (parsed.trips || []).map(function (t, i) {
      return { id: 'trip_' + i, name: String(t.id), stops: t.stop_ids.map(String), price: 0, electric: false };
    });
    return {
      meta: { source: 'GTFS snapshot', note: '需按走廊聚类合并车次线路、补站间耗时与货种供需' },
      bounds: { lonMin:73, lonMax:135, latMin:18, latMax:54 },
      stations: stations, corridors: corridors, cargo: CARGO, trains: TRAINS, outline: OUTLINE
    };
  }

  global.NETWORK = {
    meta: { source:'内置演示快照', snapshot:'demo-2026.12', note:'非正式数据，待替换为全国 GTFS 快照' },
    bounds: { lonMin:73, lonMax:135, latMin:18, latMax:54 },
    stations: STATIONS,
    corridors: CORRIDORS,
    cargo: CARGO,
    trains: TRAINS,
    bases: BASES,
    AI_BASES: AI_BASES,
    factionColors: ['#47e3c4','#ff8878','#75baff','#ffcf56'],
    real: REAL, realById: realById, registerNational: registerNational,
    outline: OUTLINE,
    buildFromGtfs: buildFromGtfs
  };
})(window);
