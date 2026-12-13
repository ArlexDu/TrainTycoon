/* 车站货场界面。只保存当前视角、草稿与选择，游戏数据由 Game.industry 维护。 */
(function (global) {
  'use strict';
  var G=global.Game, N=global.NETWORK, C=N.facilities, V=global.VoxelYard, P=N.products;
  function el(id) { return document.getElementById(id); }
  var root=el('yard'), demo=el('yard-demo'), st, I, id, tab, selection, plan, draft, angle, zoom, timer;
  var tabs={work:'生产',build:'建造',lines:'班列',stock:'仓库'};
  var modes={loop:'每日一趟',continuous:'连续往返',once:'单次往返',refill:'按库存补货'};
  var goods=Object.keys(N.cargo).concat(Object.keys(P));
  function esc(v) {
    return String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }
  function name(k) { return esc(G.station(k).name); }
  function good(k) { return N.cargo[k] || P[k]; }
  function unit(k,n) {
    return '<span class="yd-unit">'+global.UI.cargoIcon(k)+good(k).name+
      (n===undefined?'':' ×'+n)+'</span>';
  }
  function facilityIcon(type) {
    return '<img class="yd-icon" alt="" src="assets/art/icons/'+type+'.png">';
  }
  function facilityName(type) {
    return '<b class="yd-facility">'+facilityIcon(type)+C[type].name+'</b>';
  }
  function factoryPicker(active) {
    return '<div class="yd-factories" role="group" aria-label="查看工厂配方">'+
      Object.keys(C).filter(function (k) { return C[k].output; }).map(function (k) {
        return '<button type="button" data-yd="learn '+k+'" aria-pressed="'+(active===k)+'">'+
          facilityIcon(k)+C[k].name+'</button>';
      }).join('')+'</div>';
  }
  // 预留的仓位不能重复使用。扩容后合并刻度，填充宽度始终按真实件数计算。
  function capacityBar(cap) {
    var label='已入库 '+cap.used+'，在途预留 '+cap.pending+'，空余 '+cap.free+' 格';
    var segments=Math.min(cap.total,16);
    return '<span class="yd-meter" role="img" aria-label="'+label+'" title="'+label+'" style="--segments:'+segments+'">'+
      '<span class="yd-used" style="width:'+100*cap.used/cap.total+'%"></span>'+
      '<span class="yd-pending" style="width:'+100*cap.pending/cap.total+'%"></span></span>';
  }
  function list(o) { return Object.keys(o).map(function (k) { return unit(k,o[k]); }).join(' ＋ '); }
  function detail(c) {
    if (c.inputs) return list(c.inputs)+' → '+unit(c.output);
    if (c.capacity) return '增加 '+c.capacity+' 格仓容';
    if (c.materials) return '并行站台 +1 · 装卸 +8 节/日 · 消耗 '+list(c.materials);
    return '装卸 +4 节/日 · 缩短装卸 · 相邻工厂产能 +1';
  }
  function number(n) { return n.toLocaleString('zh-CN'); }
  function btn(action,text,cls,off) {
    return '<button type="button" data-yd="'+action+'" class="'+(cls || '')+'"'+(off?' disabled':'')+'>'+text+'</button>';
  }
  function select(key,options,active,label) {
    return '<select name="yard-'+key.replace(' ','-')+'" data-field="'+key+'" aria-label="'+label+'">'+options.map(function (o) {
      return '<option value="'+o[0]+'"'+(String(o[0])===String(active)?' selected':'')+'>'+o[1]+'</option>';
    }).join('')+'</select>';
  }
  function cityOptions(skip) {
    return st.cities.filter(function (i) { return i!==skip; }).map(function (i) {
      var k=G.station(i).produce;
      return [i,name(i)+' · '+good(k).name+(I.yard(i).buildings.length ? ' ▦' : '')];
    });
  }
  function row(left,right) { return '<div class="yd-row"><div>'+left+'</div>'+right+'</div>'; }
  function note(text) { return '<div class="yd-note">'+text+'</div>'; }
  function card(text,selected) { return '<div class="yd-card'+(selected?' chosen':'')+'">'+text+'</div>'; }
  function flash(msg,error) {
    clearTimeout(timer);
    var box=el('yd-alert');
    if (!box) return;
    box.textContent=msg; box.className=error?'err':'';
    timer=setTimeout(function () { box.textContent=''; },3200);
  }
  function report(result) {
    if (result) flash(result.message || result.reason,!result.ok);
    return result && result.ok;
  }
  function stationLines() {
    return st.freight.filter(function (f) {
      return f.to===id || (f.outlet && f.outlet.to===id) || f.loads.some(function (l) { return l.from===id; });
    });
  }
  function produces(i,k) {
    return G.station(i).produce===k || I.yard(i).buildings.some(function (b) { return C[b.type].output===k; });
  }
  function supplies(i,k) { return produces(i,k) || I.quantity(i,k)>0; }
  function sources(k) {
    return st.cities.filter(function (i) { return i!==id && supplies(i,k); }).sort(function (a,b) {
      return G.kmBetween(G.station(a),G.station(id))-G.kmBetween(G.station(b),G.station(id));
    });
  }
  function needed(c) {
    return Object.keys(c.inputs).filter(function (k) { return !produces(id,k); });
  }
  function available() {
    return st.fleet.filter(function (t) { return G.available(t) && !(st.draft.orderIds.length && t.id===st.draft.trainId); });
  }
  // 把留存的钢材引向一个可以实际建成的目标。
  function platformGuide(y,line) {
    var steel=I.quantity(id,'steel'), machines=I.quantity(id,'machine');
    var shop=y.buildings.filter(function (b) { return b.type==='assembly'; })[0];
    var status=note('扩建需要钢材 '+steel+'/3 · 工业设备 '+machines+'/1 · 资金 800');
    var main, tip;
    if (y.buildings.some(function (b) { return b.type==='platform'; })) {
      status=note('扩建完成 · 本站每日可装卸 '+I.capacity(id).handling+' 节车厢');
      tip='可以恢复钢材外销，或在仓库里把工业设备运往其他站。';
      main=btn('outlet '+line.id,'恢复续运','yd-gold');
    } else if (!machines && !shop) {
      tip='钢材加本站的电子产品能造工业设备。将机械厂与起重机贴边建造，每日多加工 1 件。';
      main=btn('build assembly','建机械厂 · 950','yd-gold');
    } else if (!machines) {
      tip='炼钢厂先出钢材，机械厂接着加工。做出设备后，暂停机械厂就能攒下钢材。';
      main=shop.paused?btn('pause '+shop.id,'恢复机械厂','yd-gold'):btn('advance','推进一天','yd-gold');
    } else if (steel>=3 && st.cash>=800) {
      tip='材料齐了。选 4 个连续的空格建站台，每日多装卸 8 节货物。';
      main=btn('build platform','加建站台','yd-gold');
    } else if (shop && !shop.paused) {
      tip='设备已备好。暂停机械厂，继续炼钢，为扩建留出材料。';
      main=btn('pause '+shop.id,'暂停机械厂','yd-gold');
    } else if (machines>1) {
      tip='保留一台设备用于建设，卖出多余的设备可以补充现金。';
      main=btn('sell machine','卖 1 台 · +'+I.localPrice('machine'),'yd-gold');
    } else if (st.cash<800) {
      tip='现金不足，可先恢复外销补充资金，再回来留存钢材。';
      main=btn('outlet '+line.id,'恢复续运','yd-gold');
    } else {
      tip='保持班列运转，再收 '+(3-steel)+' 件钢材即可扩建。留意每日运费和维护费。';
      main=btn('advance','推进一天','yd-gold');
    }
    return card('<b>货场扩建 · 第二站台</b>'+status+note(tip)+row(main,btn('tab lines','班列管理')),true);
  }
  var teaching=true, focusType=null, nextLine=null, seenReceipt=null;
  function focusPlant(y) {
    var plants=y.buildings.filter(function (b) { return C[b.type].output; });
    if (focusType) plants=plants.filter(function (b) { return b.type===focusType; });
    return plants.filter(function (b) { return b.id===selection; })[0] ||
      plants.filter(function (b) { return !b.paused; })[0] || plants[0];
  }
  function benefit(c) {
    return '本站卖 1 件 +'+number(I.localPrice(c.output))+' · 运到他站外销 +'+number(P[c.output].price);
  }
  function economics(p) {
    var o=p.outlook || I.outlook(id,p);
    if (!o) return '';
    return '<div class="yd-economy'+(o.net<=0?' loss':'')+'">日售 1 件，预计净利 <b>'+
      (o.net>0?'+':'')+number(o.net)+'</b><small>售价 '+p.local+' − 运费 '+o.freight+
      ' − 全部维护 '+o.maintenance+'</small>'+(o.net<=0?'可换配方或增加其他收入。':'')+'</div>';
  }
  function material(a) {
    var text=unit(a.cargo,a.need)+'<small>';
    if (a.have>=a.need) text+='已备齐 · 库存 '+a.have;
    else if (a.transit) text+='在途 '+a.transit+' 件';
    else if (a.native) text+='本站日产 '+G.station(id).rate;
    else if (a.upstream) text+=C[a.upstream.type].name+(a.upstream.paused?'已停产':'供应');
    else if (a.line) text+=a.line.id+(a.line.paused?' 已暂停':a.line.blocked?' 未发车':' 已排班');
    else if (a.from) text+=name(a.from)+'待调入';
    else text+='还缺 '+(a.need-a.have)+' 件';
    return '<div>'+text+'</small></div>';
  }
  // 生产页底部展示实际库存和可兑现的价值。其他页面不挤占场景空间。
  function productionFlow(y,p,b) {
    var c=C[p.type], k=c.output, stored=y.bins[k] || 0;
    return '<div class="yd-inputs">'+p.inputs.map(material).join('')+'</div><em>→</em>'+
      '<div>'+facilityName(p.type)+'<small>'+(!b?'建造费 '+c.cost:b.paused?'已停产':'昨日产出 '+b.last+' / 日产能 '+I.rate(id,b))+
      '</small></div><em>→</em><div>'+unit(k,1)+'<small>库存 '+stored+' 件</small></div><em>→</em>'+
      '<div><b>+'+number(p.local)+'</b><small>本站单件售价</small></div>';
  }
  function stepBar(n) {
    return '<div class="yd-steps">'+['备料','建厂','生产','卖出'].map(function (label,i) {
      var done=i<n || (i===1 && !!focusPlant(I.yard(id)));
      return '<span class="'+(done?'past':i===n?'now':'')+'">'+(done?'✓':i+1)+' '+label+'</span>';
    }).join('')+'</div>';
  }
  function instruction(n,title,body,action,extra) {
    return '<div class="yd-teach">'+stepBar(n)+'<strong>'+title+'</strong>'+body+
      '<div class="yd-actions">'+action+(extra || '')+'</div></div>';
  }
  function primary(action,label) { return btn(action,label,'yd-gold'); }
  function buyStep(n,title,body,action,label,price) {
    if (st.cash<price) return instruction(n,title,body+note('还差 '+number(price-st.cash)+'，可先接单赚钱或出售库存。'),
      primary('close','回铁路图接单'),btn('tab stock','查看仓库'));
    return instruction(n,title,body,primary(action,label+' · '+number(price)));
  }
  function expand(p,b,a) {
    var c=C[p.type], title=(b?'已建'+c.name+'，还缺':'先找')+good(a.cargo).name;
    var recipe=note(detail(c))+note(benefit(c));
    if (a.make) return buyStep(0,title,recipe+note('先建'+C[a.make].name+'生产'+good(a.cargo).name+
      '，也可以从其他工厂调入。'),'build '+a.make,'建'+C[a.make].name,C[a.make].cost);
    if (!a.path) {
      var alt=I.recommend(id);
      if (isFinite(alt.price)) return instruction(0,title,recipe+note('当前路线无法备齐原料。可保留计划，或改建'+C[alt.type].name+'。'),
        primary('learn '+alt.type,'改学'+C[alt.type].name),btn('close','查看铁路图'));
      return instruction(0,title,recipe+note('暂时没有能备齐原料的基础配方。可先接单，或改到其他站建厂。'),
        global.Tutorial.industry?primary('graduate','结束教学，继续经营'):primary('close','返回铁路图'),btn('tab build','其他配方'));
    }
    var path=a.path.path, first=path[1], dest=path[path.length-1];
    var source=note(name(dest)+'出产'+good(a.cargo).name+'。'+(path.length>2?'从已开通的邻站逐站扩张。':'买下即可安排班列。'))+
      '<div class="yd-path">'+path.map(name).join(' → ')+'</div>';
    var offer=G.cityCandidates().filter(function (x) { return x.id===first && x.type==='buy'; })[0];
    if (!offer) return instruction(0,title,recipe+source,primary('close','查看铁路图'));
    return buyStep(0,title,recipe+source+note('预计还需购站费 '+number(a.path.price)+'。购站后立即开通。')+economics(p),
      'expand '+first,'开通'+name(first),offer.price);
  }
  function arrange(p) {
    var t=available()[0], trip=p.trip, loads=p.config.loads;
    var route=loads.map(function (l) { return name(l.from)+'装'+unit(l.cargo,l.units); }).join(' → ')+' → '+name(id);
    var detailText=note(route);
    if (!trip.ok) return instruction(2,'调整班列',detailText+note(esc(trip.reason)),primary('recipe '+p.type,'查看配车方案'));
    detailText+=note('往返 '+Math.round(trip.route.km)+' km，过路费另计。')+economics(p);
    if (!t) {
      if (st.trips.some(function (x) { return !x.lineId; })) return instruction(2,'等待空车运料',detailText,primary('advance','推进一天，等车返回'));
      if (st.draft.orderIds.length) return instruction(2,'列车已分配给订单',detailText+note('先发出已接的订单，或另购列车。'),primary('close','处理订单'),btn('tab lines','查看车队'));
      if (st.fleet.length) return instruction(2,'暂无空闲列车',detailText+note('暂停的线路仍占用列车。可释放返站车辆或购车。'),
        primary('tab lines','管理班列'),btn('close','回铁路图'));
      var price=G.facilityList().filter(function (f) { return f.key==='locomotive'; })[0].price;
      return buyStep(2,'买第一列车运原料',detailText+note('每日列车维护费 '+G.trainMaintenance()+'。'),'buy','购买列车',price);
    }
    nextLine={to:id,mode:'loop',trainId:t.id,loads:loads};
    return instruction(2,'让 '+esc(t.name)+' 每日运原料',detailText+
      note('专车排班后不能接普通订单，可在「班列」释放。'),
      primary('schedule','确认每日运料'),btn('recipe '+p.type,'调整配车'));
  }
  function lesson(y,p,b) {
    var c=C[p.type], k=c.output, qty=y.bins[k] || 0, receipt=y.receipts[k];
    var course=global.Tutorial.industry, sale=course && course.sale;
    if (sale) {
      return instruction(4,'新手教学完成',
        '<div class="yd-paid">第 '+sale.day+' 日 · 售出 '+sale.units+' 件'+sale.product+'，到账 +'+number(sale.amount)+'</div>'+
        note('成品默认留在仓库。可设置自动出售，预留升级或外销所需的数量。')+
        (st.freight.length?note('班列将继续运料。要接单，可在「班列」释放已返站的车辆。'):''),
        primary('graduate','完成教学，返回铁路图'),btn('tab stock','设置自动出售')+btn('stay','留在货场'));
    }
    var auto=st.freight.filter(function (f) {
      return !f.paused && f.to===id && f.outlet && f.outlet.cargo===k && f.outlet.sale;
    })[0];
    var held=st.freight.filter(function (f) {
      return f.to===id && f.hold && !f.paused && !f.blocked && f.outlet.cargo==='steel';
    })[0];
    var paid=receipt ? '<div class="yd-paid">第 '+receipt.day+' 日 · '+name(receipt.to)+'售出 '+receipt.units+
      ' 件'+good(k).name+'，到账 +'+number(receipt.amount)+'</div>' : '';
    if (held && b && (k==='steel' || k==='machine') && G.station(id).produce==='electronics' &&
        y.buildings.some(function (x) { return x.type==='furnace' && !x.paused; })) {
      return platformGuide(y,held);
    }
    if (b && qty && auto && !auto.hold && !auto.blocked) {
      return instruction(receipt?4:3,receipt?'外销已到账，班列会继续运行':'已产出'+good(k).name+'，下一趟收款',
        paid+note(detail(c))+note(auto.id+' 每趟把上批的 1 件'+good(k).name+'运到'+name(auto.outlet.to)+
          '，外销 +'+p.market+'。也可留下继续加工或扩建。'),
        primary('advance','推进一天'),btn('outlet '+auto.id,'留存成品'));
    }
    if (b && qty && y.reserves[k]===undefined && (!receipt || receipt.day<st.day || b.paused || I.capacity(id).free===0)) {
      return instruction(3,good(k).name+'已入库，卖出才有收入',note('库存 '+qty+' 件。'+benefit(c)+'，外销需另付运费。')+
        note(({steel:'钢材还能制造设备、铁路构件和站台。',machine:'工业设备可升级工厂或加建站台。',parts:'铁路构件可升级仓库。'})[k] ||
          '可以直接在本站出售，或在仓库选「运往他站」由班列外销。'),primary('sell '+k,'本站卖 1 件 · +'+p.local),btn('tab stock','管理库存'));
    }
    if (b && receipt && receipt!==seenReceipt && receipt.day===st.day && !b.paused) {
      return instruction(4,'完成一笔加工销售',paid+note('资金已增加。日末账本会把销售收入和运费、维护费分开列出。'+
        (qty?'还有 '+qty+' 件可售。':'原料充足时，每日都能继续生产。')),qty?primary('sell '+k,'再卖 1 件 · +'+p.local):
        primary('nextbatch','准备下一批'),btn('tab stock','看库存'));
    }
    if (b && b.paused) return instruction(2,c.name+'已停产',note('复工后，每日结算时自动加工。'),primary('pause '+b.id,'恢复生产'));
    if (p.missing.length) return expand(p,b,p.missing[0]);
    if (!b) return buyStep(1,'建造'+c.name,note(detail(c))+economics(p)+
      note((p.trip?'还要派车调入原料。':'本站原料可以直接加工。')+'建厂费只付一次，过路费另计。'),'build '+p.type,'建'+c.name,c.cost);
    var issue=p.inputs.filter(function (a) {
      return a.have<a.need && !a.transit && a.line && (a.line.paused || a.line.blocked);
    })[0];
    if (issue) {
      var f=issue.line;
      return instruction(2,f.id+' 没有送来'+good(issue.cargo).name,note(esc(f.status)),
        f.paused?primary('toggle '+f.id,'恢复班列'):primary('tab lines','检查班列'),btn('tab stock','查看仓库'));
    }
    var upstream=p.inputs.filter(function (a) { return a.upstream && a.have<a.need && (a.upstream.paused || I.shortage(id,a.upstream)); })[0];
    if (upstream) return instruction(2,'先生产'+good(upstream.cargo).name,note(detail(c))+
      note('本站的'+C[upstream.upstream.type].name+'还需要处理，点击查看上游工厂的指引。'),
      primary('show '+upstream.upstream.id,'查看'+C[upstream.upstream.type].name));
    if (I.shortage(id,b)==='成品仓已满' || (p.trip && p.trip.ok && p.trip.units>I.capacity(id).free && I.shortage(id,b))) {
      return instruction(2,'仓库空间不足',note('成品和运输中的原料会占用仓位。先出售、运走存货，或建仓库。'),primary('tab stock','整理库存'),btn('tab build','建仓库'));
    }
    if (p.trip && p.inputs.some(function (a) { return a.from && a.have<a.need; })) return arrange(p);
    var running=p.inputs.filter(function (a) { return a.line && !a.line.paused; })[0];
    var arrived=p.inputs.some(function (a) { return a.transit; });
    var info=running ? running.line.id+' 卸货后，日末' : '每日结算时，';
    return instruction(2,arrived?'原料正在运来':running?'班列已排好，下一步生产':'工厂已就绪',note(detail(c))+
      note(info+c.name+'自动消耗原料，最多生产 '+I.rate(id,b)+' 件/日。'+
      (y.reserves[k]!==undefined?'日末保留 '+y.reserves[k]+' 件，其余自动出售。':
       b.last && !qty?'昨日生产 '+b.last+' 件，现已出库。':'成品进仓后可在这里出售。')),
      primary('advance',arrived?'推进一天，等待到货':'推进一天，开始生产'),running?btn('tab lines','查看班列'):'');
  }
  function guide(y) {
    var b=focusPlant(y);
    var p=b ? I.preview(id,b.type) : focusType ? I.preview(id,focusType) : I.recommend(id);
    el('yd-flow').innerHTML=productionFlow(y,p,b);
    el('yd-flow').classList.remove('hidden');
    nextLine=null;
    var label=teaching?'收起':'展开';
    return factoryPicker(p.type)+'<div class="yd-coach">'+row('<b>工厂教学 · '+C[p.type].name+'</b>',btn('teach',label))+
      (teaching?(!b?note('建厂后，每日自动把原料加工成成品。卖出才有收入，钢材和设备也能用来扩建站台。'):'')+
        lesson(y,p,b):'')+'</div>';
  }
  function factoryStatus(b) {
    if (b.paused) return '已停产';
    var c=C[b.type], shortage=I.shortage(id,b);
    var prefix=b.last?'昨日产出 '+b.last+' 件 · ':'';
    if (!shortage || shortage==='成品仓已满') return prefix+(shortage || '原料齐备');
    var waiting=Object.keys(c.inputs).every(function (k) {
      if (I.quantity(id,k)>=c.inputs[k] || G.station(id).produce===k) return true;
      if (I.yard(id).buildings.some(function (p) { return !p.paused && C[p.type].output===k && p.last; })) return true;
      return st.freight.some(function (f) {
        if (f.paused || f.to!==id || f.sale || f.blocked) return false;
        return f.loads.some(function (l) { return l.cargo===k; });
      });
    });
    return prefix+(waiting?'等待下批原料':shortage);
  }
  function work(y) {
    var recent=st.industryLog.filter(function (e) { return e.id===id; }).slice(0,5);
    var html=guide(y)+'<h3>站内设施 · '+y.buildings.length+'</h3>';
    y.buildings.forEach(function (b) {
      var c=C[b.type], open=b.id===selection, output=c.output;
      var info=output ? factoryStatus(b) :
        (c.capacity?'仓容 +'+c.capacity*b.level:'装卸 +'+c.handling+' 节/日');
      var content=row(facilityName(b.type)+' <small>Lv.'+b.level+'</small>',btn('pick '+b.id,open?'收起':'管理'))+
        (output?note(detail(c)):'')+note(info);
      if (open) {
        if (output) content+=note('日产能 '+I.rate(id,b)+' 件'+(I.rate(id,b)>b.level?' · 起重机加成 +1':''));
        if (b.type==='crane') content+=note('与工厂共边即可提高产能。同一座工厂只享受一次加成。');
        content+='<div class="yd-actions">'+(output?btn('pause '+b.id,b.paused?'复工':'停产')+
          (needed(c).length?btn('recipe '+b.type,'按配方配车'):''):'')+
          btn('move '+b.id,'移动')+btn('remove '+b.id,'拆除','yd-danger')+'</div>';
        if (b.level<3 && (output || c.capacity)) content+=btn('upgrade '+b.id,'升级 · 300 ＋ '+unit(output?'machine':'parts',1),'yd-wide');
      }
      html+=card(content,open);
    });
    if (recent.length) html+='<h3>作业记录</h3>'+recent.map(function (e) {
      return '<div class="yd-event"><small>D'+e.day+'</small>'+esc(e.msg)+'</div>';
    }).join('');
    return html;
  }
  function build() {
    return note('选择建筑后，在左侧点选地块。仓库和工厂可升级至三级，移位免费。')+
      Object.keys(C).map(function (k) {
        var c=C[k], hint='';
        if (c.inputs) {
          var missing=needed(c).filter(function (p) { return !sources(p).length; });
          hint=missing.length?'缺货源 · '+missing.map(function (p) { return good(p).name; }).join('、'):'已有货源';
        }
        return card(row(facilityName(k)+' <small>'+c.w+'×'+c.h+'</small>',btn('build '+k,'建造 · '+c.cost,plan && plan.type===k?'yd-gold':''))+
          note(detail(c))+(hint?note(benefit(c))+row('<small>'+hint+'</small>',btn('learn '+k,'看建厂步骤')):''),plan && plan.type===k);
      }).join('');
  }
  function salePolicy(y,k,cap) {
    var keep=y.reserves[k], opts=[['off','手动出售'],[0,'自动全卖']];
    for (var n=1;n<=Math.max(cap.total,keep || 0);n++) opts.push([n,'保留 '+n+' 件']);
    return '<div class="yd-policy">'+row('日末自动出售',select('reserve '+k,opts,keep===undefined?'off':keep,good(k).name+'日末自动出售'))+
      (keep===undefined?'':note('加工后超出 '+keep+' 件的部分在本站卖出。外销或升级用料请提前留足。'))+'</div>';
  }
  function stock(y,cap) {
    var s=G.station(id), body=card(row('原产区 · '+unit(s.produce),'<b>'+s.stock+' / '+s.stockCap+'</b>')+
      note('每日补充 '+s.rate+' 件，与普通货运共享。加工优先使用调入库存。'));
    var alert=I.attention(id);
    if (alert && alert.space) body=card('<b>'+alert.line.id+' 还缺 '+alert.space+' 格仓位</b>'+
      note('可立即出售成品、调走库存或扩建仓库。日末自动出售会在加工后执行。')+btn('tab build','扩建仓库'),true);
    body+='<h3>仓容占用 · '+(cap.used+cap.pending)+' / '+cap.total+' 格</h3>'+capacityBar(cap)+
      '<div class="yd-capacity"><span>已入库 '+cap.used+'</span><span>在途预留 '+cap.pending+
      '</span><span>空余 '+cap.free+' 格</span></div>';
    if (!cap.used && !cap.pending) body+=note('仓库空闲。工厂产出和班列调入的货物会显示在这里。');
    goods.forEach(function (k) {
      var n=y.bins[k] || 0, pending=cap.transit[k] || 0;
      if (!n && !pending && !(P[k] && (produces(id,k) || y.reserves[k]!==undefined))) return;
      body+=card(row(unit(k,n),'<small>'+(pending?'在途 +'+pending:'现货')+'</small>')+
        (P[k]?note('本站 '+I.localPrice(k)+' / 件 · 外销 '+P[k].price+' / 件'):'')+
        (n?'<div class="yd-actions">'+(P[k]?btn('sell '+k,'出售 1 件')+btn('all '+k,'全部出售'):'')+
          btn('send '+k,'运往他站')+'</div>':'')+(P[k]?salePolicy(y,k,cap):''));
    });
    return body+'<h3>本站累计销售额　'+number(y.sales)+'</h3>'+note('外销按收货站结算。站内出售即时到账，统一计入当日账本。');
  }
  function lineCard(f) {
    var out=f.outlet, trip=st.trips.filter(function (t) { return t.lineId===f.id; })[0];
    var html=row('<b>'+f.id+'　'+modes[f.mode]+'</b>', '<small>'+esc(G.fleetById(f.trainId).name)+'</small>')+
      global.UI.loadPreview(f.loads,trip)+
      note(f.loads.map(function (l) { return name(l.from)+' '+unit(l.cargo,l.units); }).join(' → ')+' → '+name(f.to)+(f.sale?' 外销':' 入库'))+
      (f.mode==='refill'?note('低于 '+f.low+' 件补到 '+f.target+' 件'):'')+
      (out?note(f.hold?'成品留存中':'续运 '+unit(out.cargo,1)+' → '+name(out.to)+(out.sale?' 外销':' 入库')):'')+
      '<div class="yd-status">'+esc(f.status)+'</div>'+note('已发 '+f.runs+' 趟 · 昨日收支 '+number(f.last)+' · 累计 '+number(f.profit || 0))+
      '<div class="yd-actions">'+btn('toggle '+f.id,f.paused?'恢复发车':'暂停')+
      (out?btn('outlet '+f.id,f.hold?'恢复续运':'留存成品'):'')+btn('release '+f.id,'释放列车','yd-danger')+'</div>';
    return card(html);
  }
  function trainBuy() {
    var f=G.facilityList().filter(function (a) { return a.key==='locomotive'; })[0];
    return note('暂无空车，暂停仍会占用列车。可释放已返站列车或购买新车。')+
      btn('buy','购买列车 · '+number(f.price),'',!f.enabled || st.cash<f.price);
  }
  function lines() {
    if (draft) return editor();
    var own=stationLines(), other=st.freight.filter(function (f) { return own.indexOf(f)<0; });
    return (st.cities.length>1 ? btn('new','＋ 新建工业班列','yd-gold yd-wide') :
      note('至少需要两个已通车的我方站点。请回铁路图购买相邻站点即可。'))+
      note('班列共用铁路和车队。发车时扣除运费，锁定各站物料和装卸额度，列车返站后才能再发车。')+
      '<h3>本站班列 · '+own.length+'</h3>'+own.map(lineCard).join('')+
      (other.length?'<h3>其他班列</h3>'+other.map(lineCard).join(''):'')+
      (!available().length?trainBuy():'');
  }
  function defaultLoad(to) {
    var from=cityOptions(to)[0][0];
    return {from:from,cargo:G.station(from).produce,units:1};
  }
  function edit(type,send) {
    var loads=[], to=id, trains=available(), missing=[];
    if (type) {
      needed(C[type]).forEach(function (k) {
        var src=sources(k)[0];
        if (src) loads.push({from:src,cargo:k,units:C[type].inputs[k]});
        else missing.push(good(k).name);
      });
      if (missing.length) return flash('还缺'+missing.join('、')+'货源，请先开通产地或建造上游工厂',true);
    }
    if (st.cities.length<2) return flash('请先开通第二座车站',true);
    if (send) {
      to=cityOptions(id)[0][0];
      loads.push({from:id,cargo:send,units:1});
    }
    draft={to:to,loads:loads.length?loads:[defaultLoad(to)],mode:send?'once':'loop',sale:!!P[send],
      trainId:trains.length?trains[0].id:'',low:2,target:5,outlet:null};
    plan=null; tab='lines'; draw(true);
  }
  function choices(keys,from) {
    return keys.map(function (k) { return [k,good(k).name+(from?' · '+I.quantity(from,k):'')]; });
  }
  function range(n) {
    var options=[];
    for (var i=1;i<=n;i++) options.push([i,i]);
    return options;
  }
  function editor() {
    var d=draft, haul=G.train(st.train).haul, trains=available(), check=I.validate(d);
    var html=row('<b>新建班列</b>',btn('cancel','取消'))+note('按列表从上往下装车，最后回到首站。货种后数字为当前库存。');
    html+=row('收货站',select('to',cityOptions(),d.to,'收货站'))+
      row('发车方式',select('mode',Object.keys(modes).map(function (m) { return [m,modes[m]]; }),d.mode,'发车方式'));
    d.loads.forEach(function (l,i) {
      var types=goods.filter(function (k) { return supplies(l.from,k) || k===l.cargo; });
      html+=card(row('装车 '+(i+1),select('from '+i,cityOptions(d.to),l.from,'装货站'))+
        row(select('cargo '+i,choices(types,l.from),l.cargo,'货种'),'<div>'+select('units '+i,range(haul),l.units,'车厢数')+
        ' 节 '+(d.loads.length>1?btn('delete '+i,'移除'):'')+'</div>'));
    });
    if (d.mode==='refill') {
      var vals=range(I.capacity(d.to).total);
      html+=row('库存低于 '+select('low',vals,d.low,'起补库存'),'补到 '+select('target',vals,d.target,'目标库存'));
    } else {
      if (d.loads.length<haul) html+=btn('add','＋ 沿途装货');
      html+=row('到站处理',select('sale',[[0,'入库'],[1,'外销成品']],+d.sale,'到站处理'));
    }
    var out=d.outlet;
    html+=row('卸货后续运',select('out', [['','空车返回']].concat(choices(Object.keys(P))),out?out.cargo:'','续运成品'));
    if (out) html+=row(select('outto',cityOptions(d.to),out.to,'续运目的地'),
      select('outsale',[[1,'外销'],[0,'入库']],+out.sale,'续运处理'))+note('只带走发车前已有的 1 件成品，无货或装卸额度不足时直接返站。');
    if (trains.length) html+=row('专用列车',select('trainId',trains.map(function (t) { return [t.id,esc(t.name)]; }),d.trainId,'列车'));
    else html+=trainBuy();
    var summary=check.ok ? check.units+' / '+haul+' 节 · 往返 '+Math.round(check.route.km)+' km · 运费 '+check.cost : esc(check.reason);
    if (check.ok && out) {
      summary+=' · 续运时 '+Math.round(check.outletRoute.km)+' km，运费 '+check.outletCost;
    }
    return html+(check.ok?global.UI.loadPreview(d.loads):'')+note(summary)+
      btn('save','确认排班 · 立即调度','yd-wide yd-gold',!check.ok || !trains.length);
  }
  function changeDraft(key,value) {
    var a=key.split(' '), k=a[0], d=draft, l=d.loads[a[1]];
    if (k==='from') { l.from=value; l.cargo=G.station(value).produce; }
    else if (k==='cargo') l.cargo=value;
    else if (k==='units') l.units=+value;
    else if (k==='sale') d.sale=!!+value;
    else if (k==='out') d.outlet=value?{to:cityOptions(d.to)[0][0],cargo:value,sale:true}:null;
    else if (k==='outto') d.outlet.to=value;
    else if (k==='outsale') d.outlet.sale=!!+value;
    else if (k==='low' || k==='target') d[k]=+value;
    else if (k==='mode') {
      if (value==='refill' && d.loads.length>1) flash('多站班列请先移除多余的货种，补货只支持一种物料',true);
      else { d.mode=value; if (value==='refill') d.sale=false; }
    } else if (k==='to') {
      d.to=value;
      d.loads.forEach(function (item,i) { if (item.from===value) d.loads[i]=defaultLoad(value); });
      if (d.outlet && d.outlet.to===value) d.outlet.to=cityOptions(value)[0][0];
    } else d[k]=value;
    draw();
  }
  function grid(y) {
    var html='<div class="yd-board">';
    for (var i=0;i<64;i++) {
      var x=i%8, z=Math.floor(i/8);
      var b=y.buildings.filter(function (item) {
        return item.id!==plan.bid && x>=item.x && x<item.x+item.w && z>=item.y && z<item.y+item.h;
      })[0];
      html+='<button class="yd-tile'+(b?' used':'')+'" data-cell="'+i+'" aria-label="第'+(z+1)+'行 第'+(x+1)+'列">'+
        (b?(x===b.x && z===b.y?C[b.type].name:'▪'):'')+'</button>';
    }
    return html+'</div>';
  }
  function hover(tile) {
    var i=+tile.dataset.cell,x=i%8,y=Math.floor(i/8),c=C[plan.type];
    var p=I.placement(id,plan.type,x,y,plan.rotate,plan.bid);
    var cells=root.querySelectorAll('[data-cell]');
    for (var n=0;n<cells.length;n++) {
      var dx=n%8-x,dy=Math.floor(n/8)-y;
      var on=dx>=0 && dy>=0 && dx<(plan.rotate?c.h:c.w) && dy<(plan.rotate?c.w:c.h);
      cells[n].classList.toggle('fit',on && p.ok);
      cells[n].classList.toggle('bad',on && !p.ok);
    }
    var benefit=p.ok && c.output && I.rate(id,{x:x,y:y,w:p.w,h:p.h,level:1})>1;
    el('yd-location').textContent=p.ok?'点击放置 · 第 '+(y+1)+' 行，第 '+(x+1)+' 列'+(benefit?' · 起重机加成 +1':''):p.reason;
  }
  function place(n) {
    var p=plan, x=n%8, y=Math.floor(n/8);
    var r=p.bid ? I.manage(id,p.bid,'move',{x:x,y:y,rotate:p.rotate}) : I.build(id,p.type,x,y,p.rotate);
    if (r.ok) {
      selection=p.bid || I.yard(id).buildings.slice(-1)[0].id;
      if (C[p.type].output) { focusType=p.type; global.Tutorial.selectFactory(id,p.type); }
      plan=null; tab='work'; draw(true);
    }
    report(r);
  }
  function fit() { if (st) V.fit(el('yd-stage'),angle,zoom); }
  var sceneKey='';
  function draw(reset) {
    var y=I.yard(id), s=G.station(id), cap=I.capacity(id), side=el('yd-side'), stage=el('yd-stage');
    var auto=st.running;
    var course=global.Tutorial.industry, banner=el('yd-course');
    banner.classList.toggle('hidden',!course);
    if (course) {
      var finish=tab==='work' && teaching && !plan ? '<span>✓ 已完成</span>' : btn('graduate','完成教学');
      banner.innerHTML=row('<b>新手教学 · 2/2 加工销售</b>',course.sale ? finish : btn('skipcourse','跳过教程'));
      if (!course.sale && tab!=='work' && !plan && !draft) banner.innerHTML+=btn('resume','继续工厂教学','yd-wide');
    }
    el('yd-head').innerHTML=btn('close','← 铁路图')+'<strong>▦ 体素货场</strong>'+select('station',cityOptions(),id,'切换车站')+
      '<div class="yd-money">'+number(st.cash)+'</div><b id="yd-clock">'+el('clock').textContent+'</b>'+
      btn('auto',auto?'Ⅱ 暂停':'▶ 继续','',!!plan || !!draft)+btn('speed',st.speed+'×','',!!plan || !!draft)+btn('advance','推进一天 ▶','yd-gold',!!plan || !!draft);
    el('yd-view').innerHTML=plan ? '<b>'+(plan.bid?'移动':'建造')+' · '+C[plan.type].name+'</b>'+btn('flip','旋转占地')+btn('cancel','取消') :
      '<b>'+name(id)+' <small>／ 8 × 8 地块</small></b>'+btn('left','↶ 左转')+btn('right','↷ 右转')+btn('minus','−')+btn('plus','＋')+btn('reset','复位');
    var key=[id,angle,st.day,s.stock,JSON.stringify(y),st.train,!!plan].join('/');
    if (plan || sceneKey!==key) {
      stage.innerHTML=plan?grid(y):V.model(s,y,angle);
      sceneKey=key;
    }
    var previous=stage.querySelector('.yv-building.selected');
    if (previous) previous.classList.remove('selected');
    if (selection) {
      var current=stage.querySelector('[data-building="'+selection+'"]');
      if (current) current.classList.add('selected');
    }
    var shelves=Object.keys(y.bins).filter(function (k) { return y.bins[k]; });
    el('yd-flow').classList.add('hidden');
    el('yd-status').innerHTML=plan?'<span id="yd-location">点选左上角地块放置 · Esc 取消</span>':
      '<span>原产　'+unit(s.produce,s.stock)+'</span><span class="yd-storage">仓库占用 '+(cap.used+cap.pending)+'/'+cap.total+
      (cap.pending?' · 含预留 '+cap.pending:'')+capacityBar(cap)+'</span><span>装卸 '+y.handled+'/'+cap.handling+'</span>';
    el('yd-dock').innerHTML='<div class="yd-shelf">'+(shelves.length?shelves.map(function (k) {
      return btn('tab stock',unit(k,y.bins[k]));
    }).join(''):'<small>仓库暂无存货</small>')+'</div><div class="yd-summary">'+
      (st.ledger?'昨日经营净利 <b>'+(st.ledger.total>0?'+':'')+number(st.ledger.total)+'</b>':'每日到货后自动加工')+'</div>';
    el('yd-tabs').innerHTML=Object.keys(tabs).map(function (k) { return btn('tab '+k,tabs[k],tab===k?'active':''); }).join('');
    var top=reset?0:side.scrollTop;
    if (plan && tab==='work') {
      var c=C[plan.type];
      side.innerHTML=card(facilityName(plan.type)+' · '+(plan.rotate?c.h:c.w)+'×'+(plan.rotate?c.w:c.h)+note(detail(c))+
        note(plan.bid?'移动免费。':'建造费用 '+number(c.cost))+
        (c.output?note('与起重机共边可增加 1 件日产能。'):'')+btn('cancel','返回生产'));
      top=0;
    } else side.innerHTML=({work:work,build:build,lines:lines,stock:stock})[tab](y,cap);
    side.scrollTop=top;
    fit();
  }
  function stopAuto() { if (el('auto').classList.contains('running')) el('auto').click(); }
  function open(stationId,section) {
    if (!G.state || G.state.finished) return;
    if (!N.rail) return global.UI.toast('铁路网加载中，请稍后再打开货场');
    stopAuto(); global.UI.hideStationTip();
    st=G.state; I=G.industry;
    id=st.cities.indexOf(stationId)>=0 ? stationId : st.cities[0];
    global.Tutorial.visitYard(id);
    angle=32; zoom=1; tab=section || 'work'; plan=draft=selection=seenReceipt=null; teaching=true; sceneKey='';
    focusType=global.Tutorial.industry && global.Tutorial.industry.type;
    el('app').inert=true; root.classList.remove('hidden');
    root.innerHTML='<div id="yd-head"></div><div class="yd-main"><div class="yd-yard">'+
      '<div id="yd-view"></div><div id="yd-stage"></div><div id="yd-flow" class="hidden"></div><div id="yd-status"></div><div id="yd-dock"></div></div>'+
      '<div class="yd-panel"><div id="yd-course" class="hidden"></div><div id="yd-tabs"></div><div id="yd-side"></div></div></div><div id="yd-alert" role="status"></div>';
    draw(true); root.querySelector('button').focus();
  }
  function close() {
    st=null; I=null;
    root.classList.add('hidden'); root.innerHTML=''; el('app').inert=false;
    el('open-yard').focus();
  }
  function command(action,k) {
    var y=I.yard(id);
    if (action==='close') return close();
    if (action==='skipcourse' || action==='graduate' || action==='stay') {
      global.Tutorial.close();
      if (action==='graduate') return close();
      teaching=action!=='skipcourse';
      return draw(true);
    }
    if (action==='resume') { teaching=true; tab='work'; return draw(true); }
    if (action==='teach') { teaching=!teaching; return draw(true); }
    if (action==='learn') {
      global.Tutorial.selectFactory(id,k);
      tab='work'; teaching=true; focusType=k; plan=draft=selection=null; return draw(true);
    }
    if (action==='expand') {
      stopAuto();
      if (!G.buyCity(k)) flash('站点状态已变，请检查资金和相邻站。',true);
      return;
    }
    if (action==='schedule' && nextLine) {
      stopAuto(); return report(I.createLine(nextLine));
    }
    if (action==='nextbatch') {
      var plant=focusPlant(y);
      if (plant) seenReceipt=y.receipts[C[plant.type].output];
      return draw(true);
    }
    if (action==='advance') {
      if (!plan && !draft) G.advance();
      return;
    }
    if (action==='speed') return G.changeSpeed();
    if (action==='auto') return G.setRunning(!st.running);
    if (action==='left') angle=(angle+270)%360;
    if (action==='right') angle=(angle+90)%360;
    if (action==='reset') { angle=32; zoom=1; }
    if (action==='plus' || action==='minus') zoom=Math.min(1.65,Math.max(.65,zoom+(action==='plus' ? .15 : -.15)));
    if (action==='tab') {
      tab=k; draft=plan=null;
      if (k!=='work') selection=null;
    }
    if (action==='pick' || action==='show') {
      selection=action==='pick' && selection===k ? null : k;
      var selected=y.buildings.filter(function (item) { return item.id===k; })[0];
      if (selected && C[selected.type].output) focusType=selected.type;
      tab='work'; plan=draft=null;
    }
    if (action==='build' || action==='move') {
      stopAuto();
      var b=y.buildings.filter(function (item) { return item.id===k; })[0];
      plan={bid:b?b.id:null,type:b?b.type:k,rotate:b?b.w!==C[b.type].w:false};
    }
    if (action==='cancel') plan=draft=null;
    if (action==='flip') plan.rotate=!plan.rotate;
    if (action==='pause' || action==='upgrade') return report(I.manage(id,k,action));
    if (action==='remove') {
      if (global.confirm('拆除建筑不会返还资金或材料，确定拆除？')) {
        selection=focusType=null; report(I.manage(id,k,'remove'));
      }
      return;
    }
    if (action==='sell' || action==='all') return report(I.sell(id,k,action==='all'?y.bins[k]:1));
    if (action==='toggle' || action==='outlet' || action==='release') return report(I.manageLine(k,action==='release'?'remove':action));
    if (action==='new' || action==='send' || action==='recipe') {
      stopAuto(); return edit(action==='recipe'?k:null,action==='send'?k:null);
    }
    if (action==='buy') {
      G.buyFacility('locomotive');
      if (draft && available().length) draft.trainId=available()[0].id;
    }
    if (action==='add') draft.loads.push(defaultLoad(draft.to));
    if (action==='delete') draft.loads.splice(+k,1);
    if (action==='save') {
      if (!report(I.createLine(draft))) return;
      if (draft.to===id && !draft.sale && focusPlant(y)) tab='work';
      draft=null;
    }
    draw(action==='tab' || action==='save');
    if (action==='show' || action==='pick') el('yd-side').scrollTop=0;
  }
  root.onclick=function (e) {
    var tile=e.target.closest('[data-cell]'), item=e.target.closest('[data-building]'), button=e.target.closest('[data-yd]');
    if (tile) return place(+tile.dataset.cell);
    if (item) return command('show',item.dataset.building);
    if (button) {
      var a=button.dataset.yd.split(' ');
      command(a[0],a[1]);
    }
  };
  root.onchange=function (e) {
    var key=e.target.dataset.field;
    if (key==='station') {
      id=e.target.value; tab='work'; selection=focusType=plan=draft=null;
      global.Tutorial.visitYard(id);
      focusType=global.Tutorial.industry && global.Tutorial.industry.type;
      draw(true);
    } else if (key && key.indexOf('reserve ')===0) {
      var value=e.target.value;
      report(I.setReserve(id,key.slice(8),value==='off'?null:Number(value)));
    } else if (draft) changeDraft(key,e.target.value);
  };
  root.onmouseover=root.onfocusin=function (e) {
    var t=e.target.closest('[data-cell]');
    if (t && plan) hover(t);
  };
  document.addEventListener('keydown',function (e) {
    if (!st || e.target.tagName==='SELECT') return;
    if (e.key==='Escape') command(plan || draft?'cancel':'close');
    if (e.key===' ' && !plan && !draft && e.target.tagName!=='BUTTON') { e.preventDefault(); G.advance(); }
  });
  global.addEventListener('resize',fit);
  document.addEventListener('click',function (e) {
    var b=e.target.closest('[data-open-yard]');
    if (b && G.state) { e.stopPropagation(); open(b.dataset.openYard,b.dataset.yardTab); }
  },true);
  el('open-yard').onclick=function () {
    var course=global.Tutorial.industry;
    if (G.state) open(course?course.id:G.state.freight.length?G.state.freight[0].to:id);
  };
  demo.onclick=function () {
    if (G.state || !N.rail) return;
    try {
      var stationId=N.startIndustryDemo();
      el('start-screen').classList.add('hidden');
      global.UI.resetPanels(); global.GameMap.focusHome();
      open(stationId);
    } catch (err) {
      G.clear(); console.error(err); global.UI.toast('工业试玩加载失败，请从普通基地开始',true);
    }
  };
  var params=new URLSearchParams(global.location.search);
  var demoRequested=params.get('industry')==='1';
  var lessonRequested=params.get('yard')==='1' && params.get('base');
  function onChange(state) {
    demo.disabled=!N.rail;
    if (demoRequested && N.rail && !state) {
      demoRequested=false; global.setTimeout(function () { demo.click(); },0);
    }
    if (!state) return;
    demoRequested=false;
    el('open-yard').disabled=!!state.finished;
    if (lessonRequested && N.rail && N.realById[state.home]) {
      lessonRequested=false;
      global.setTimeout(function () { if (state===G.state && !st) open(state.home); },0);
    }
    if (!st) return;
    if (st!==state || st.finished) return close();
    if (st.cities.indexOf(id)<0) {
      id=st.cities[0]; tab='lines'; selection=focusType=plan=draft=null;
      flash('车站已被对手买断，已切换至我方车站。可在铁路图赎回。',true);
    }
    draw();
  }
  G.onChange(onChange); onChange(G.state);
})(window);
