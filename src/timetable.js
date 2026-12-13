/* 按绝对游戏分钟编排运行图。预览只读已发车的站台预约，不预占任何资源。 */
(function (N) {
  'use strict';
  var DAY = 1440, EPS = 1e-7, PREP = 3;
  var handling = {coal:6,ore:6,grain:4,cotton:4,electronics:3,steel:6,food:4,cloth:3,machine:8,parts:7};
  function now(st) { return (st.day-1)*DAY + st.minute; }
  function dueDay(time) { return Math.max(1,Math.ceil((time-EPS)/DAY)); }

  // 同站的卸货、装货连续占用同一站台。允许短车次使用已有预约前的空档。
  function berth(st,id,count,arrival,duration) {
    var busy = [], best = null;
    st.trips.forEach(function (t) {
      t.schedule.bookings.forEach(function (b) {
        if (b.id === id && b.end > arrival) busy.push(b);
      });
    });
    busy.sort(function (a,b) { return a.start-b.start; });
    for (var i=0; i<count; i++) {
      var time = arrival;
      busy.forEach(function (b) {
        if (b.platform === i && b.end > time && b.start < time+duration-EPS) time = b.end;
      });
      if (!best || time < best.start) best = {id:id,platform:i,start:time,end:time+duration};
    }
    return best;
  }
  function schedule(st,train,stops,route,loads) {
    var start = now(st), time = start, phases = [], visits = [start], bookings = [], drops = [];
    var wait = 0, dwell = 0, perKm = 60/train.kmh;
    stops.forEach(function (id,index) {
      var km = route.stopKm[index];
      function add(phase,minutes,li,per) {
        var p = {phase:phase,index:index,start:time,end:time+minutes,km:km,load:li,per:per};
        phases.push(p); time = p.end;
      }
      if (index) {
        var prev = route.stopKm[index-1];
        for (var j=route.stopVisit[index-1]+1;j<=route.stopVisit[index];j++) {
          visits[j] = time+(route.passedKm[j]-prev)*perKm;
        }
        if (km > prev) add('moving',(km-prev)*perKm);
      }
      var work = [], platforms = 1, cranes = 0, duration = 0;
      if (st.yards[id]) st.yards[id].buildings.forEach(function (b) {
        if (b.type === 'platform') platforms++;
        if (b.type === 'crane') cranes++;
      });
      function batch(l,li,phase) {
        var per = Math.max(1,Math.ceil((handling[l.cargo] || 5)/(1+cranes*0.5)));
        var minutes = PREP + per*l.units;
        work.push({li:li,phase:phase,per:per,minutes:minutes});
        duration += minutes;
      }
      loads.forEach(function (l,i) { if (l.dropIndex === index) batch(l,i,'unloading'); });
      loads.forEach(function (l,i) { if (l.pickup === index) batch(l,i,'loading'); });
      if (!duration) return;
      var b = berth(st,id,platforms,time,duration);
      bookings.push(b);
      if (b.start > time) {
        wait += b.start-time;
        add('waiting',b.start-time);
      }
      dwell += duration;
      work.forEach(function (w) {
        add(w.phase,w.minutes,w.li,w.per);
        if (w.phase === 'unloading') drops[w.li] = time;
      });
    });
    return {start:start,end:time,kmh:train.kmh,model:train.id,haul:train.haul,visits:visits,drops:drops,
      bookings:bookings,phases:phases,dwell:dwell,wait:wait,travel:route.km*perKm};
  }

  function phaseAt(plan,time) {
    for (var i=0; i<plan.phases.length; i++) if (plan.phases[i].end > time+EPS) return plan.phases[i];
    return null;
  }
  function progress(t,time,p) {
    if (p === undefined) p = phaseAt(t.schedule,time);
    if (!p) return 1;
    var km = p.phase === 'moving' ? p.km-(p.end-time)*t.schedule.kmh/60 : p.km;
    return Math.max(0,Math.min(1,km/t.route.km));
  }
  function visual(t,time) {
    var plan = t.schedule, p = phaseAt(plan,time), loaded = [], cars = [];
    plan.phases.forEach(function (op) {
      if (!op.per || op.start > time) return;
      var n = t.load[op.load].units;
      var handled = Math.max(0,Math.min(n,Math.floor((time-op.start-PREP+EPS)/op.per)));
      loaded[op.load] = op.phase === 'loading' ? handled : n-handled;
    });
    loaded.forEach(function (n,i) { while (n-- > 0) cars.push(t.load[i].cargo); });
    return {phase:p ? p.phase : 'done',index:p ? p.index : t.stops.length-1,
      remaining:p ? Math.ceil(p.end-time) : 0,cars:cars,progress:t.progress,
      overall:Math.min(1,(time-plan.start)/(plan.end-plan.start)),
      returning:!!t.lineId && time+EPS >= plan.drops[plan.drops.length-1]};
  }
  N.timetable = {DAY:DAY,EPS:EPS,now:now,dueDay:dueDay,schedule:schedule,phaseAt:phaseAt,progress:progress,visual:visual};
})(window.NETWORK);
