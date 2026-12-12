/* 独立的货场沙盘。每格 60px，所有积木和堆货位置都由站点数据重建。 */
(function (global) {
  'use strict';
  var N = global.NETWORK, U = 60;
  function px(n) { return Math.round(n*U*10)/10+'px'; }
  function pos(x,y,z) { return 'translate3d('+px(x)+','+px(y)+','+px(z)+')'; }
  var iron = '#485970', sand = '#ffe8af', slate = '#283b50', sky = '#7ecfe2', amber = '#ffb431';
  function goods(k) { return ({coal:'#38465b',ore:'#c1744a'})[k] || (N.cargo[k] || N.products[k]).color; }
  function model(s,yard,angle) {
    var html = '', a = angle * Math.PI / 180, east = Math.sin(a)>0, south = Math.cos(a)>0;
    function start(x,y,z,cls,attrs) {
      html += '<div class="yv-group '+(cls || '')+'" style="transform:'+pos(x,y,z)+'" '+(attrs || '')+'>';
    }
    function end() { html += '</div>'; }
    // 正交投影下仅发出朝向镜头的三个面。表面的阴影随世界方向固定。
    function box(x,y,z,w,d,h,color) {
      html += '<div class="yv-box" style="--w:'+px(w)+';--d:'+px(d)+';--h:'+px(h)+';--ink3d:'+color+
        ';transform:'+pos(x,y,z)+'"><i></i>' + (h ? '<i class="yv-y"></i><i class="yv-x"></i>' : '') + '</div>';
    }
    function cargo(x,y,z,c,k) {
      box(x,y,z,k,k,k,c);
      box(x+k*.36,y-.005,z+.005,k*.22,k+.01,k+.007,'#ead9b3');
    }
    function tree(x,y,k) {
      box(x-.08,y-.08,0,.16,.16,k*.52,'#936143');
      for (var i=0;i<3;i++) {
        var r = (.39-.085*i)*k;
        box(x-r,y-r,(.26+i*.28)*k,r*2,r*2,.4*k,['#27765d','#3a9972','#70b76e'][i]);
      }
    }
    function landscape() {
      var i;
      box(-1.2,-1.35,-.88,10.4,12.05,.58,'#956548');
      box(-1.22,-1.37,-.33,10.44,12.09,.21,'#aa8554');
      box(-1.23,-1.38,-.14,10.46,12.11,.14,'#83b863');
      for (i=0;i<10;i++) {
        box(-.98+i,10.701,-.77+(i%3)*.11,.43,.02,.18,i%2 ? '#83604c' : '#c19260');
        box(9.201,.1+i,-.78+(i%3)*.12,.02,.46,.19,i%2 ? '#745044' : '#bd8f54');
        if (i%2) box(-.98+i,10.23,.01,.44,.27,.08,'#669951');
      }
      [[-.66,-.53,1.33],[-.62,.55,.9],[.46,-.77,.98],[7.5,-.65,1.1],[8.54,.25,1.47],
        [8.55,1.32,.91],[8.59,5.21,1.12],[8.63,6.11,.74],[-.65,4.96,1.14],[-.61,5.8,.73]].forEach(function (p) { tree(p[0],p[1],p[2]); });
      for (i=0;i<7;i++) {
        var x=i%2 ? 8.33 : -.92, y=1.54+i*.87;
        box(x,y,0,.32,.3,.16,'#648950');
        box(x+.3,y+.27,0,.21,.24,.32,'#9dd05d');
      }
      box(-.12,-.12,.006,8.24,8.24,.075,'#7f939f');
      for (i=0;i<64;i++) {
        box(i%8+.014,Math.floor(i/8)+.014,.085,.973,.973,0,['#b7c5c7','#b0c2c5','#b2c3c8'][i%3]);
      }
      box(-.81,8.12,.02,9.62,.62,.15,'#798e9f');
      for (i=0;i<17;i++) box(-.69+i*.54,8.6,.175,.37,.11,0,'#ffda68');
      box(-1.22,8.82,0,10.44,1.29,.035,'#64707a');
      for (i=0;i<29;i++) box(-1.15+i*.36,8.94,.04,.17,1.06,.075,'#78533e');
      for (i=0;i<2;i++) box(-1.225,9.09+i*.74,.12,10.45,.08,.08,'#e7eef6');
      // 装卸线旁的信号灯和限界柱。
      [-.63,8.59].forEach(function (x) {
        box(x,8.22,.18,.12,.12,1.28,sand);
        box(x-.11,8.14,1.16,.34,.25,.66,slate);
        box(x-.04,8.396,1.55,.2,.02,.19,'#eb6746');
        box(x-.04,8.396,1.26,.2,.02,.19,'#70ffc7');
      });
    }
    function rollingStock() {
      var batch = yard.unloaded.length ? yard.unloaded : yard.shipped;
      if (!batch.length) return;
      var cars = [], i, q, n = global.Game.train(global.Game.state.train).haul;
      batch.forEach(function (l) {
        if (l.train === batch[0].train) for (var j=0;j<l.units;j++) cars.push(l.cargo);
      });
      start(0,0,0,'yv-arrival');
      // 车头沿 x 轴，四至六节平车按编组均分余下站台。
      var width = 7.6/n;
      for (i=0;i<=n;i++) {
        var x = i<n ? -.92+i*width : 6.68, w = (i<n ? width : 2.35)-.08;
        start(x,9.01,.206);
        for (q=0;q<2;q++) {
          box(q ? w-.45 : .09,.03,0,.38,.89,.29,slate);
          box(q ? w-.36 : .18,.01,.07,.18,.94,.14,iron);
        }
        box(0,0,.28,w,.94,.18,slate);
        box(.015,-.025,.418,w-.03,.99,.085,i===n ? sand : '#598db0');
        if (i<n) {
          if (cars[i]) {
            for (q=0;q<3;q++) box(.08+(w-.16)*q/3,.09,.51,(w-.2)/3,.76,.34+(q%2)*.14,goods(cars[i]));
          }
          for (q=0;q<3;q++) box(.08+(w-.23)*q/2,-.015,.5,.08,.97,.21,'#6a9ec3');
        } else {
          box(.04,.04,.51,w-.08,.86,.56,'#dc5330');
          box(.04,.027,.73,w-.07,.89,.105,sand);
          box(1.37,.02,1,.73,.92,.56,'#eb643c');
          box(1.47,.005,1.12,.65,.95,.34,'#23465c');
          box(1.32,-.03,1.55,.85,1.01,.108,sand);
          box(.12,.06,1.08,1.24,.82,.106,'#ef7336');
          box(.39,.3,1.19,.23,.29,.22,slate);
          for (q=0;q<5;q++) box(.2+q*.18,.028,.858,.093,.884,.18,slate);
          for (q=0;q<2;q++) box(w-.026,.1+q*.54,.88,.04,.16,.13,'#fff592');
          box(w-.13,-.04,.28,.17,1,.19,'#b63626');
        }
        end();
      }
      end();
    }
    function crane(on) {
      box(.07,.07,0,.86,.86,.33,iron);
      box(.28,.3,.33,.44,.4,2.42,amber);
      for (var i=0;i<5;i++) box(.26,.28,.43+i*.43,.48,.44,.075,'#cc7219');
      box(.12,-.58,2.76,.76,3.32,.27,amber);
      box(.08,-.58,2.42,.84,.59,.56,slate);
      box(.02,.63,2.19,.88,.73,.58,amber);
      box(.01,.68,2.31,.91,.69,.34,'#437788');
      box(.17,2.15,2.62,.64,.45,.16,slate);
      start(0,0,0,on ? 'yv-lift' : '');
      box(.47,2.32,1.21,.06,.06,1.43,slate);
      box(.34,2.19,1.13,.32,.32,.18,amber);
      if (on) cargo(.19,2.05,.53,goods(yard.unloaded[0].cargo),.6);
      end();
    }
    function shed(b,c) {
      var w=b.w, d=b.h, factory=!!c.output, hot=b.last && !b.paused;
      var paint=({furnace:'#bf5638',mill:'#dfa341',loom:'#9e73bb',assembly:'#338987',railworks:'#5080a4'})[b.type] || '#55799d';
      var h=(factory ? 1.48 : 1.12)+.26*(b.level-1), i;
      box(.06,.06,0,w-.12,d-.12,.21,iron);
      box(.15,.15,.21,w-.3,d-.34,h-.18,paint);
      box(.119,.12,h-.32,w-.24,d-.27,.065,sand);
      box(.074,.09,h+.04,w-.15,d-.18,.14,slate);
      for (i=0;i<w*2;i++) box(.16+i*.45,.14,h+.19,.35,d-.28,.065, factory ? '#7894a4' : '#86a4c0');
      for (i=0;i<d*2-1;i++) box(.136,.31+i*.46,h-.77,w-.27,.3,.35,hot ? '#ffcc60' : '#33516c');
      box(.26,d-.24,.21,.86,.16,.9,slate);
      for (i=0;i<4;i++) box(.32,d-.066,.26+i*.18,.74,.03,.127,'#acc2cb');
      box(.21,d-.32,1.1,1,.34,.096,amber);
      for (i=0;i<w-1;i++) box(1.28+i*.62,d-.178,.52,.47,.05,.44,hot ? '#ffb64d' : sky);
      if (!factory) {
        for (i=0;i<2;i++) box(.13+i*(w-.53),.1,.2,.22,d-.228,h-.17,sand);
        return;
      }
      box(.28,.32,h+.26,w-.56,.91,.34,iron);
      if (b.type==='furnace') {
        for (i=0;i<2;i++) {
          var top = h+2.44-i*.51;
          box(.48+i,.49,h+.61,.5,.54,top-h-.61,'#d15d40');
          box(.468+i,.478,top-.61,.524,.563,.31,sand);
          box(.43+i,.44,top,.6,.64,.18,slate);
          box(.51+i,.52,top+.19,.44,.48,0,hot ? '#ff9931' : iron);
          if (hot) {
            start(.58+i,.6,top+.32,'yv-steam');
            box(0,0,0,.29,.3,.27,'#a5bbc4');
            box(-.32,.04,.36,.41,.41,.36,'#d3dfdc');
            box(-.64,.19,.85,.3,.3,.28,'#eef6eb');
            end();
          }
        }
        box(1.99,1.53,h+.26,.51,.79,.54,'#8e4d37');
        box(1.95,1.49,h+.81,.59,.87,.12,amber);
      } else {
        for (i=0;i<w-1;i++) {
          box(.42+i,.49,h+.61,.69,.58,b.type==='mill' ? 1 : .3,sand);
          box(.51+i,.58,h+(b.type==='mill' ? 1.62 : .92),.51,.4,.14,paint);
        }
      }
    }
    function building(b) {
      var c=N.facilities[b.type];
      start(b.x,b.y,.09,'yv-building','data-building="'+b.id+'" title="'+c.name+' · Lv.'+b.level+'"');
      box(.15,.2,-.002,b.w,b.h,0,'#81949e');
      if (b.type==='crane') crane(yard.unloaded.length);
      else if (b.type==='platform') {
        box(.03,.03,0,b.w-.06,b.h-.06,.37,iron);
        box(.04,.04,.38,b.w-.08,b.h-.08,.09,sand);
        box(.08,.08,.475,b.w-.16,.14,0,amber);
        box(.08,.08,.475,.14,b.h-.16,0,amber);
      } else shed(b,c);
      end();
    }
    // 每一格库存放一个货箱。过多时优先展示每个品种，面板保留精确读数。
    function stock() {
      var stacks=[{k:s.produce,n:s.stock}];
      Object.keys(yard.bins).forEach(function (k) {
        if (yard.bins[k]) stacks.push({k:k,n:yard.bins[k]});
      });
      var count=0;
      stacks.forEach(function (g) {
        var col=count++, n=Math.min(4,g.n);
        for (var i=0;i<n;i++) cargo(1.19+col*.54,-.86,.018+.508*i,goods(g.k),.49);
      });
    }
    landscape(); stock();
    yard.buildings.forEach(building);
    rollingStock();
    return '<div class="yv-world '+(east?'yv-east ':'')+(south?'yv-south':'')+'">'+html+'</div>';
  }
  function fit(stage,angle,zoom) {
    var w=stage.querySelector('.yv-world');
    if (!w) return;
    var scale=Math.min(stage.clientWidth/(U*16.5),stage.clientHeight/(U*12.28))*zoom;
    w.style.transform='scale('+scale+') rotateX(55deg) rotateZ('+angle+'deg) '+pos(-4,-4.62,-.45);
  }
  global.VoxelYard={model:model,fit:fit};
})(window);
