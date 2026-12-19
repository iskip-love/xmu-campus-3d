/* ============================================================
   最短路线导览：校园道路图 + Dijkstra + 路线动画
   接口：window.RouteGuide
     RouteGuide.init()
     RouteGuide.isPicking()      是否正在地图上选点
     RouteGuide.handlePick(b)    由 main.js 的点击拾取转发
     RouteGuide.plan()           规划当前起终点
     RouteGuide.clear()
   ============================================================ */
(function () {
  "use strict";

  var graph = null;
  var ui = {};
  var picking = null; // "start" | "end" | null
  var lastResult = null;

  /* ---------------- 路网图构建 ---------------- */
  function buildGraph() {
    var roads = (window.CAMPUS.roads || []).filter(function (r) {
      if (!r.pts || r.pts.length < 2) return false;
      // 校外主干道（翔安南路、沙美路）不参与校园步行导航
      if (r.cls === "road" && (r.w || 1.2) >= 3.2) return false;
      return true;
    });

    var cell = 2.0;
    var snap = 0.45;
    var nodes = [];
    var grid = {};
    var adj = [];

    function getNode(x, z) {
      var cx = Math.floor(x / cell);
      var cz = Math.floor(z / cell);
      for (var dx = -1; dx <= 1; dx++) {
        for (var dz = -1; dz <= 1; dz++) {
          var bucket = grid[(cx + dx) + "_" + (cz + dz)];
          if (!bucket) continue;
          for (var i = 0; i < bucket.length; i++) {
            var idx = bucket[i];
            if (Math.hypot(nodes[idx][0] - x, nodes[idx][1] - z) < snap) return idx;
          }
        }
      }
      var id = nodes.length;
      nodes.push([x, z]);
      adj.push({});
      var key = cx + "_" + cz;
      if (!grid[key]) grid[key] = [];
      grid[key].push(id);
      return id;
    }

    function addEdge(a, b) {
      if (a === b) return;
      var w = Math.hypot(nodes[a][0] - nodes[b][0], nodes[a][1] - nodes[b][1]);
      if (w < 1e-4) return;
      if (!adj[a][b] || w < adj[a][b]) {
        adj[a][b] = w;
        adj[b][a] = w;
      }
    }

    roads.forEach(function (r) {
      var pts = r.pts;
      var prev = getNode(pts[0][0], pts[0][1]);
      for (var i = 1; i < pts.length; i++) {
        var cur = getNode(pts[i][0], pts[i][1]);
        if (cur !== prev) addEdge(prev, cur);
        prev = cur;
      }
    });

    // 把互不相连的小路网组件桥接到主路网上（最近节点对）
    function getComponents() {
      var seen = new Uint8Array(nodes.length);
      var comps = [];
      for (var i = 0; i < nodes.length; i++) {
        if (seen[i]) continue;
        var stack = [i];
        seen[i] = 1;
        var comp = [];
        while (stack.length) {
          var u = stack.pop();
          comp.push(u);
          for (var key in adj[u]) {
            var v = parseInt(key, 10);
            if (!seen[v]) {
              seen[v] = 1;
              stack.push(v);
            }
          }
        }
        comps.push(comp);
      }
      return comps;
    }

    for (var bridgeGuard = 0; bridgeGuard < 20; bridgeGuard++) {
      var comps = getComponents();
      if (comps.length <= 1) break;
      comps.sort(function (a, b) { return b.length - a.length; });
      var main = comps[0];
      var best = { d: Infinity, a: -1, b: -1 };
      for (var ci = 1; ci < comps.length; ci++) {
        var comp = comps[ci];
        for (var ii = 0; ii < comp.length; ii++) {
          var na = comp[ii];
          for (var jj = 0; jj < main.length; jj++) {
            var nb = main[jj];
            var dx = nodes[na][0] - nodes[nb][0];
            var dz = nodes[na][1] - nodes[nb][1];
            var d = dx * dx + dz * dz;
            if (d < best.d) {
              best.d = d;
              best.a = na;
              best.b = nb;
            }
          }
        }
      }
      if (best.a < 0) break;
      addEdge(best.a, best.b);
    }

    graph = { nodes: nodes, adj: adj };
  }

  function nearestNode(x, z) {
    var best = 0;
    var bestD = Infinity;
    var nodes = graph.nodes;
    for (var i = 0; i < nodes.length; i++) {
      var dx = nodes[i][0] - x;
      var dz = nodes[i][1] - z;
      var d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  function dijkstra(start, end) {
    var n = graph.nodes.length;
    var adj = graph.adj;
    var dist = new Float64Array(n);
    var prev = new Int32Array(n);
    var done = new Uint8Array(n);
    for (var i = 0; i < n; i++) {
      dist[i] = Infinity;
      prev[i] = -1;
    }
    dist[start] = 0;

    // 二叉最小堆
    var heapD = [0];
    var heapN = [start];
    function push(d, node) {
      heapD.push(d);
      heapN.push(node);
      var idx = heapD.length - 1;
      while (idx > 0) {
        var p = (idx - 1) >> 1;
        if (heapD[p] <= heapD[idx]) break;
        var td = heapD[p]; heapD[p] = heapD[idx]; heapD[idx] = td;
        var tn = heapN[p]; heapN[p] = heapN[idx]; heapN[idx] = tn;
        idx = p;
      }
    }
    function pop() {
      var topD = heapD[0];
      var topN = heapN[0];
      var lastD = heapD.pop();
      var lastN = heapN.pop();
      if (heapD.length) {
        heapD[0] = lastD;
        heapN[0] = lastN;
        var idx = 0;
        var len = heapD.length;
        while (true) {
          var l = idx * 2 + 1;
          var r = l + 1;
          var small = idx;
          if (l < len && heapD[l] < heapD[small]) small = l;
          if (r < len && heapD[r] < heapD[small]) small = r;
          if (small === idx) break;
          var td = heapD[small]; heapD[small] = heapD[idx]; heapD[idx] = td;
          var tn = heapN[small]; heapN[small] = heapN[idx]; heapN[idx] = tn;
          idx = small;
        }
      }
      return [topD, topN];
    }

    while (heapD.length) {
      var top = pop();
      var d = top[0];
      var u = top[1];
      if (done[u]) continue;
      done[u] = 1;
      if (u === end) break;
      if (d > dist[u] + 1e-9) continue;
      for (var key in adj[u]) {
        var v = parseInt(key, 10);
        var nd = d + adj[u][key];
        if (nd < dist[v]) {
          dist[v] = nd;
          prev[v] = u;
          push(nd, v);
        }
      }
    }

    if (!done[end]) return null;
    var path = [];
    var cur = end;
    while (cur !== -1) {
      path.push(cur);
      cur = prev[cur];
    }
    path.reverse();
    return path;
  }

  function getBuilding(id) {
    var list = (window.CAMPUS && window.CAMPUS.buildings) || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  function computeRoute(startId, endId) {
    if (!graph) buildGraph();
    var a = getBuilding(startId);
    var b = getBuilding(endId);
    if (!a || !b) return null;
    var na = nearestNode(a.x, a.z);
    var nb = nearestNode(b.x, b.z);
    var nodePath = dijkstra(na, nb);
    if (!nodePath) return null;

    var pts = [[a.x, a.z]];
    for (var i = 0; i < nodePath.length; i++) {
      var nd = graph.nodes[nodePath[i]];
      var last = pts[pts.length - 1];
      if (Math.hypot(last[0] - nd[0], last[1] - nd[1]) > 0.05) {
        pts.push([nd[0], nd[1]]);
      }
    }
    var endPoint = [b.x, b.z];
    var lastPt = pts[pts.length - 1];
    if (Math.hypot(lastPt[0] - endPoint[0], lastPt[1] - endPoint[1]) > 0.05) {
      pts.push(endPoint);
    }

    var totalUnits = 0;
    for (var k = 0; k < pts.length - 1; k++) {
      totalUnits += Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
    }
    var meters = Math.round(totalUnits * 6.65);
    var minutes = Math.max(1, Math.round(meters / 1.3 / 60));

    // 步行带路路径（只取路网节点，避免走进建筑内部）与路口转向提示
    var walkPts = [];
    var walkNodes = [];
    for (var wi = 0; wi < nodePath.length; wi++) {
      var wn = graph.nodes[nodePath[wi]];
      var wlast = walkPts[walkPts.length - 1];
      if (!wlast || Math.hypot(wlast[0] - wn[0], wlast[1] - wn[1]) > 0.15) {
        walkPts.push([wn[0], wn[1]]);
        walkNodes.push(nodePath[wi]);
      }
    }
    var cum = [0];
    for (var ci = 0; ci < walkPts.length - 1; ci++) {
      cum.push(cum[ci] + Math.hypot(walkPts[ci + 1][0] - walkPts[ci][0], walkPts[ci + 1][1] - walkPts[ci][1]));
    }
    var walkTotal = cum[cum.length - 1] || 0;
    var steps = [];
    var lastStepDist = -999;
    for (var si = 1; si < walkPts.length - 1; si++) {
      var uNode = walkNodes[si];
      var deg = Object.keys(graph.adj[uNode] || {}).length;
      var pa = walkPts[si - 1], pb = walkPts[si], pc = walkPts[si + 1];
      var fx = pb[0] - pa[0], fz = pb[1] - pa[1];
      var nx = pc[0] - pb[0], nz = pc[1] - pb[1];
      var lf = Math.hypot(fx, fz) || 1;
      var ln = Math.hypot(nx, nz) || 1;
      fx /= lf; fz /= lf; nx /= ln; nz /= ln;
      var cosA = Math.max(-1, Math.min(1, fx * nx + fz * nz));
      var ang = Math.atan2(fx * nz - fz * nx, cosA);
      if (deg >= 3 || Math.abs(ang) > 0.5) {
        if (cum[si] - lastStepDist < 1.2) continue;
        var type, text, icon;
        if (Math.abs(ang) < 0.35) {
          type = "straight"; text = "直行通过路口"; icon = "↑";
        } else if (ang > 0) {
          if (ang > 0.95) { type = "right"; text = "路口右转"; icon = "↱"; }
          else { type = "slight-right"; text = "稍向右转"; icon = "↗"; }
        } else {
          if (ang < -0.95) { type = "left"; text = "路口左转"; icon = "↰"; }
          else { type = "slight-left"; text = "稍向左转"; icon = "↖"; }
        }
        steps.push({
          dist: cum[si], pos: [pb[0], pb[1]],
          type: type, text: text, icon: icon
        });
        lastStepDist = cum[si];
      }
    }
    steps.push({
      dist: walkTotal,
      pos: walkPts[walkPts.length - 1] || [b.x, b.z],
      type: "arrive",
      text: "到达终点 · " + b.name,
      icon: "◎",
      arrive: true
    });

    return {
      points: pts,
      walkPoints: walkPts,
      walkTotal: walkTotal,
      steps: steps,
      units: totalUnits,
      meters: meters,
      minutes: minutes,
      from: a,
      to: b
    };
  }

  /* ---------------- 界面 ---------------- */
  function setStatus(text) {
    if (ui.status) ui.status.textContent = text;
  }

  function updatePickButtons() {
    if (ui.pickStart) ui.pickStart.classList.toggle("active", picking === "start");
    if (ui.pickEnd) ui.pickEnd.classList.toggle("active", picking === "end");
    if (ui.pickStart) ui.pickStart.textContent = picking === "start" ? "取消选点" : "地图选";
    if (ui.pickEnd) ui.pickEnd.textContent = picking === "end" ? "取消选点" : "地图选";
    if (picking) {
      setStatus(picking === "start" ? "请点击地图上的建筑作为起点" : "请点击地图上的建筑作为终点");
    } else if (!lastResult) {
      setStatus("选择起点和终点");
    }
  }

  function setPicking(mode) {
    picking = picking === mode ? null : mode;
    if (picking && window.GuideUI) GuideUI.open("route");
    updatePickButtons();
  }

  function fillSelect(sel, placeholder) {
    if (!sel) return;
    sel.innerHTML = "";
    var ph = document.createElement("option");
    ph.value = "";
    ph.textContent = placeholder;
    sel.appendChild(ph);
    var list = ((window.CAMPUS && window.CAMPUS.buildings) || []).slice();
    list.sort(function (a, b) {
      return a.name.localeCompare(b.name, "zh-Hans-CN");
    });
    list.forEach(function (b) {
      var opt = document.createElement("option");
      opt.value = b.id;
      opt.textContent = b.name;
      sel.appendChild(opt);
    });
  }

  function plan(silent) {
    var a = ui.start ? ui.start.value : "";
    var b = ui.end ? ui.end.value : "";
    if (!a || !b) {
      if (!silent) setStatus(a ? "请选择终点" : "请选择起点和终点");
      return;
    }
    if (a === b) {
      lastResult = null;
      if (window.Scene3D && Scene3D.clearRoute) Scene3D.clearRoute();
      if (ui.info) ui.info.classList.add("hidden");
      setStatus("起点和终点相同");
      return;
    }
    var result = computeRoute(a, b);
    if (!result) {
      lastResult = null;
      setStatus("未找到可通行路线");
      return;
    }
    lastResult = result;
    if (window.Scene3D && Scene3D.stopGuidedWalk) Scene3D.stopGuidedWalk();
    stopGuideHUD(true);
    if (window.ScenicGuide && ScenicGuide.closeCard) {
      ScenicGuide.stopTour();
      ScenicGuide.closeCard();
    }
    var infoCardEl = document.getElementById("info-card");
    if (infoCardEl) infoCardEl.classList.add("hidden");
    if (window.Scene3D && Scene3D.showRoute) {
      Scene3D.showRoute(result.points);
      // 镜头框住整条路线
      var pts = result.points;
      var minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
      pts.forEach(function (p) {
        if (p[0] < minx) minx = p[0];
        if (p[0] > maxx) maxx = p[0];
        if (p[1] < minz) minz = p[1];
        if (p[1] > maxz) maxz = p[1];
      });
      var mx = (minx + maxx) / 2;
      var mz = (minz + maxz) / 2;
      var span = Math.max(maxx - minx, maxz - minz, 18);
      var dist = Math.max(52, span * 1.12);
      if (Scene3D.flyTo) {
        Scene3D.flyTo(
          [mx + dist * 0.32, Math.max(36, dist * 0.72), mz + dist * 0.66],
          [mx, 0, mz],
          1.1
        );
      }
    }
    setStatus("已规划路线");
    if (window.GuideUI) GuideUI.open("route");
    if (ui.info) {
      ui.info.innerHTML =
        '<div class="route-endpoints">' +
          '<span class="route-dot start"></span><span class="route-from">' + result.from.name + "</span>" +
          '<span class="route-arrow">→</span>' +
          '<span class="route-dot end"></span><span class="route-to">' + result.to.name + "</span>" +
        "</div>" +
        '<div class="route-stats">' +
          '<div class="route-stat"><span>全程距离</span><b>' + result.meters + "<em>米</em></b></div>" +
          '<div class="route-stat is-time"><span>步行约</span><b>' + result.minutes + "<em>分钟</em></b></div>" +
        "</div>" +
        '<button id="route-fp-btn" class="route-fp-btn" type="button">▶ 第一人称带路</button>';
      ui.info.classList.remove("hidden");
      var fpBtn = document.getElementById("route-fp-btn");
      if (fpBtn) {
        fpBtn.addEventListener("click", function () { startGuide(); });
      }
    }
  }

  /* ---------------- 第一人称自动带路 ---------------- */
  var guideInterval = null;
  var guideArrivedShown = false;
  var guideActive = false;

  function setGuideTip(text) {
    var tip = document.getElementById("fp-tip");
    if (tip && text !== null) tip.textContent = text;
  }

  function updateGuideHUD() {
    var guide = document.getElementById("fp-guide");
    if (!guide) return;
    if (!guideActive || !lastResult) {
      guide.classList.add("hidden");
      return;
    }
    var p = window.Scene3D && Scene3D.getGuidedProgress ? Scene3D.getGuidedProgress() : null;
    if (!p || (!p.active && !p.arrived)) {
      guide.classList.add("hidden");
      return;
    }
    var steps = lastResult.steps || [];
    var progress = p.progress || 0;
    var next = null;
    for (var i = 0; i < steps.length; i++) {
      if (steps[i].dist > progress + 0.5) {
        next = steps[i];
        break;
      }
    }
    if (!next) next = steps[steps.length - 1];
    if (!next) {
      guide.classList.add("hidden");
      return;
    }
    var meters = Math.max(0, Math.round((next.dist - progress) * 6.65));
    var arrived = !!p.arrived || !!next.arrive && meters <= 2;
    guide.classList.remove("hidden");
    guide.dataset.type = next.type || "straight";
    guide.classList.toggle("is-arrived", arrived);
    guide.classList.toggle("is-near", !arrived && meters <= 18);
    var iconEl = document.getElementById("fp-guide-icon");
    var textEl = document.getElementById("fp-guide-text");
    var distEl = document.getElementById("fp-guide-dist");
    if (iconEl) iconEl.textContent = arrived ? "✓" : (next.icon || "↑");
    if (textEl) textEl.textContent = arrived ? ("已到达终点 · " + lastResult.to.name) : next.text;
    if (distEl) distEl.textContent = arrived ? "到达" : ("前方 " + meters + " 米");
    if (arrived && !guideArrivedShown) {
      guideArrivedShown = true;
      setGuideTip("已到达终点 · 可继续自由行走或按 Esc 退出");
    }
  }

  function stopGuideHUD(keepTip) {
    guideActive = false;
    guideArrivedShown = false;
    if (guideInterval) {
      clearInterval(guideInterval);
      guideInterval = null;
    }
    var guide = document.getElementById("fp-guide");
    if (guide) guide.classList.add("hidden");
    if (!keepTip) setGuideTip("点击画面锁定鼠标 · 鼠标转头 · WASD/方向键行走 · Shift 加速");
  }

  function startGuide() {
    if (!lastResult || !lastResult.walkPoints || !lastResult.walkPoints.length) return;
    if (!window.Scene3D || !Scene3D.setFirstPerson) return;
    var wp = lastResult.walkPoints;
    var spawn = wp[0];
    var face = wp[1] || [lastResult.to.x, lastResult.to.z];
    stopGuideHUD(true);
    guideActive = true;
    Scene3D.setFirstPerson(true, { spawn: spawn, face: face });
    if (Scene3D.startGuidedWalk) Scene3D.startGuidedWalk(wp, 0.9);
    setGuideTip("自动带路中 · Shift 加速 · 鼠标可环顾 · Esc 退出");
    updateGuideHUD();
    guideInterval = setInterval(updateGuideHUD, 120);
  }

  window.addEventListener("firstpersonchange", function (event) {
    if (!event.detail || !event.detail.on) {
      stopGuideHUD(false);
    }
  });

  function clear() {
    if (window.Scene3D && Scene3D.stopGuidedWalk) Scene3D.stopGuidedWalk();
    stopGuideHUD(false);
    lastResult = null;
    picking = null;
    updatePickButtons();
    if (window.Scene3D && Scene3D.clearRoute) Scene3D.clearRoute();
    if (ui.info) ui.info.classList.add("hidden");
    setStatus("选择起点和终点");
  }

  function handlePick(building) {
    if (!picking) return false;
    if (!building) return true;
    if (picking === "start" && ui.start) ui.start.value = building.id;
    if (picking === "end" && ui.end) ui.end.value = building.id;
    picking = null;
    updatePickButtons();
    if (ui.start && ui.end && ui.start.value && ui.end.value) {
      plan();
    } else if (ui.start && ui.end && ui.start.value && !ui.end.value) {
      setStatus("起点已选，请选择终点");
    } else if (ui.start && ui.end && ui.end.value && !ui.start.value) {
      setStatus("终点已选，请选择起点");
    }
    return true;
  }

  function init() {
    ui.start = document.getElementById("route-start");
    ui.end = document.getElementById("route-end");
    ui.go = document.getElementById("route-go");
    ui.swap = document.getElementById("route-swap");
    ui.clear = document.getElementById("route-clear");
    ui.pickStart = document.getElementById("route-pick-start");
    ui.pickEnd = document.getElementById("route-pick-end");
    ui.info = document.getElementById("route-info");
    ui.status = document.getElementById("route-status");
    if (!ui.start || !ui.end) return;

    buildGraph();
    fillSelect(ui.start, "选择起点");
    fillSelect(ui.end, "选择终点");

    ui.start.addEventListener("change", function () {
      if (ui.start.value && ui.end.value) plan(true);
      else updatePickButtons();
    });
    ui.end.addEventListener("change", function () {
      if (ui.start.value && ui.end.value) plan(true);
      else updatePickButtons();
    });
    if (ui.go) ui.go.addEventListener("click", function () { plan(false); });
    if (ui.swap) ui.swap.addEventListener("click", function () {
      var tmp = ui.start.value;
      ui.start.value = ui.end.value;
      ui.end.value = tmp;
      if (ui.start.value && ui.end.value) plan(true);
    });
    if (ui.clear) ui.clear.addEventListener("click", function () {
      clear();
      if (ui.start) ui.start.value = "";
      if (ui.end) ui.end.value = "";
    });
    if (ui.pickStart) ui.pickStart.addEventListener("click", function () { setPicking("start"); });
    if (ui.pickEnd) ui.pickEnd.addEventListener("click", function () { setPicking("end"); });
  }

  window.RouteGuide = {
    init: init,
    isPicking: function () { return !!picking; },
    handlePick: handlePick,
    plan: plan,
    clear: clear,
    getLastResult: function () { return lastResult; },
    computeRoute: computeRoute
  };
})();
