/* ============================================================
   场景层：Three.js 初始化、建模、相机飞行、筛选
   视觉：深色全息 + 透视（地面/楼体半透明 + 地下空间）
   对外暴露 window.Scene3D。
   ============================================================ */
(function () {
  "use strict";

  var state = {
    scene: null,
    camera: null,
    renderer: null,
    labelRenderer: null,
    controls: null,
    container: null,
    entries: [],
    selectedId: null,
    flying: null,
    clock: null,
    xray: false,
    ground: null,
    underground: null,
    undergroundLabels: [],
    details: null,
    detailMat: null,
    waterMats: [],
    roadMeshes: [],
    lakeLabelAdded: false,
    fpBridges: null,
    fish: null,
    swans: null,
    parkingLots: null,
    fillBlockers: null,
    traffic: null,
    roofMats: null,
    roadBase: null,
    greenMats: [],
    leafMats: [],
    weatherFX: { rain: 0, snow: 0, wet: 0 },
    appliedFX: { rain: -1, snow: -1, wet: -1 },
    moveKeys: {},
    moveVel: null,
    routeGroup: null,
    routeMat: null,
    firstPerson: { enabled: false, yaw: 0, pitch: 0, vx: 0, vz: 0, bob: 0, locked: false, dragging: false },
    fpColliders: null,
    fpLakes: null,
    walk: null,
    elapsed: 0,
    sun: null,
    hemi: null
  };

  // 地图裁剪后的地面范围（场景单位）：只保留校园及紧邻外围道路/山体，去掉大片空地
  var GROUND_X0 = -255;
  var GROUND_X1 = 185;
  var GROUND_Z0 = -160;
  var GROUND_Z1 = 178;
  var GROUND_W = GROUND_X1 - GROUND_X0;
  var GROUND_D = GROUND_Z1 - GROUND_Z0;
  var GROUND_CX = (GROUND_X0 + GROUND_X1) / 2;
  var GROUND_CZ = (GROUND_Z0 + GROUND_Z1) / 2;
  var METERS_PER_UNIT = 6.65;
  var LAKE_BANK = 0.22;                                       // 岸顶到水面高差（约 1.5m）
  var LAKE_WATER_DEPTH = 3.0 / METERS_PER_UNIT;               // 平均水深 3m
  var LAKE_WATER_Y = -LAKE_BANK;                              // 水面高度
  var LAKE_BED_Y = LAKE_WATER_Y - LAKE_WATER_DEPTH;           // 湖底基准高度
  var LAKE_CELL = 1.15;                                       // 湖底地形网格最大边长（约 7.6m）
  var BASE_EMISSIVE = 0x0b2a33;
  var SELECTED_EMISSIVE = 0x2fd8ff;
  var FX_SNOW_ROOF = new THREE.Color(0xf3f8fb);
  var FX_SNOW_GREEN = new THREE.Color(0xcfe2dc);
  var FX_SNOW_LEAF = new THREE.Color(0xd8ebe6);
  var FX_SNOW_ROAD = new THREE.Color(0xcbd6da);
  var FX_TERRAIN_EM = new THREE.Color(0x041618);
  var FX_SNOW_TERRAIN_EM = new THREE.Color(0x9fb8c2);

  /* ---------------- 初始化 ---------------- */
  function init(container) {
    state.container = container;

    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0x040a10);
    scene.fog = new THREE.Fog(0x040a10, 450, 900);

    var camera = new THREE.PerspectiveCamera(
      45,
      container.clientWidth / container.clientHeight,
      0.1,
      2000
    );
    camera.position.set(-5, 245, 240);

    var renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputEncoding = THREE.sRGBEncoding;
    container.appendChild(renderer.domElement);

    // 文字标签用 CSS 渲染
    var labelRenderer = new THREE.CSS2DRenderer();
    labelRenderer.setSize(container.clientWidth, container.clientHeight);
    labelRenderer.domElement.style.position = "absolute";
    labelRenderer.domElement.style.top = "0";
    labelRenderer.domElement.style.left = "0";
    labelRenderer.domElement.style.pointerEvents = "none";
    container.appendChild(labelRenderer.domElement);

    // 冷色环境光 + 一束偏蓝的主光
    var hemi = new THREE.HemisphereLight(0x3fa8c8, 0x010305, 0.6);
    scene.add(hemi);
    state.hemi = hemi;

    var sun = new THREE.DirectionalLight(0xbfefff, 0.9);
    sun.position.set(120, 220, 100);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -310;
    sun.shadow.camera.right = 310;
    sun.shadow.camera.top = 310;
    sun.shadow.camera.bottom = -310;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 900;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
    scene.add(sun);
    state.sun = sun;

    // 地面：半透明，能透到地下
    var ground = new THREE.Mesh(
      new THREE.PlaneGeometry(GROUND_W, GROUND_D),
      new THREE.MeshStandardMaterial({
        color: 0x1d2225,
        map: makeGroundTexture(),
        roughness: 0.9,
        metalness: 0.15,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(GROUND_CX, 0, GROUND_CZ);
    ground.receiveShadow = true;
    ground.renderOrder = -4;
    state.scene = scene;
    state.ground = ground;
    scene.add(ground);

    // 成品画面不画开发用的地面网格与体积线框
    var controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 8;
    controls.maxDistance = 1400;
    controls.maxPolarAngle = Math.PI;
    controls.target.set(-18, 0, 12);
    controls.zoomSpeed = 1.1;

    state.camera = camera;
    state.renderer = renderer;
    state.labelRenderer = labelRenderer;
    state.controls = controls;
    state.clock = new THREE.Clock();
    state.moveVel = new THREE.Vector3();

    window.addEventListener("resize", resize);
    window.addEventListener("keydown", onMoveKeyDown);
    window.addEventListener("keyup", onMoveKeyUp);
    document.addEventListener("mousemove", onFPMouseMove);
    document.addEventListener("mouseup", onFPMouseUp);
    document.addEventListener("pointerlockchange", onFPLockChange);
    renderer.domElement.addEventListener("mousedown", onFPMouseDown);
    renderer.domElement.addEventListener("click", onFPCanvasClick);
    animate();
  }

  /* ---------------- 键盘自由移动（WASD / 方向键 + Q/E 升降 + Shift 加速） ---------------- */
  var MOVE_CODES = {
    KeyW: "forward", ArrowUp: "forward",
    KeyS: "back", ArrowDown: "back",
    KeyA: "left", ArrowLeft: "left",
    KeyD: "right", ArrowRight: "right",
    KeyQ: "down", KeyE: "up",
    ShiftLeft: "boost", ShiftRight: "boost"
  };
  var moveFwd = new THREE.Vector3();
  var moveRight = new THREE.Vector3();
  var moveDesired = new THREE.Vector3();
  var moveDelta = new THREE.Vector3();
  var WORLD_UP = new THREE.Vector3(0, 1, 0);

  function isTypingTarget(el) {
    if (!el) return false;
    var tag = el.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
  }

  function onMoveKeyDown(event) {
    if (isTypingTarget(event.target)) return;
    var action = MOVE_CODES[event.code];
    if (!action) return;
    state.moveKeys[action] = true;
    if (event.code.indexOf("Arrow") === 0) event.preventDefault();
  }

  function onMoveKeyUp(event) {
    var action = MOVE_CODES[event.code];
    if (!action) return;
    state.moveKeys[action] = false;
  }

  function updateFreeMove(dt) {
    var k = state.moveKeys;
    var f = (k.forward ? 1 : 0) - (k.back ? 1 : 0);
    var r = (k.right ? 1 : 0) - (k.left ? 1 : 0);
    var u = (k.up ? 1 : 0) - (k.down ? 1 : 0);
    var boost = k.boost ? 2.7 : 1;

    moveDesired.set(0, 0, 0);
    if (f || r || u) {
      state.camera.getWorldDirection(moveFwd);
      moveFwd.y = 0;
      if (moveFwd.lengthSq() < 1e-6) moveFwd.set(0, 0, -1);
      moveFwd.normalize();
      moveRight.crossVectors(moveFwd, WORLD_UP).normalize();
      if (f) moveDesired.addScaledVector(moveFwd, f);
      if (r) moveDesired.addScaledVector(moveRight, r);
      if (moveDesired.lengthSq() > 1) moveDesired.normalize();
      moveDesired.multiplyScalar(26 * boost);
      moveDesired.y = u * 15 * boost;
    }

    var smooth = 1 - Math.exp(-dt * 8);
    state.moveVel.lerp(moveDesired, smooth);
    if (state.moveVel.lengthSq() < 0.00002) {
      state.moveVel.set(0, 0, 0);
      return;
    }

    moveDelta.copy(state.moveVel).multiplyScalar(dt);
    var cam = state.camera;
    var nx = Math.max(-650, Math.min(650, cam.position.x + moveDelta.x));
    var ny = Math.max(-30, Math.min(520, cam.position.y + moveDelta.y));
    var nz = Math.max(-550, Math.min(550, cam.position.z + moveDelta.z));
    moveDelta.set(nx - cam.position.x, ny - cam.position.y, nz - cam.position.z);
    cam.position.add(moveDelta);
    state.controls.target.add(moveDelta);
  }

  /* ---------------- 第一人称漫游 ---------------- */
  var FP_EYE = 0.3; // 约 2.0m 视高

  function buildFPColliders() {
    var rects = [];
    state.entries.forEach(function (entry) {
      var b = entry.building;
      if (!b) return;
      var m = 0.12;
      rects.push([b.x - b.w / 2 - m, b.x + b.w / 2 + m, b.z - b.d / 2 - m, b.z + b.d / 2 + m]);
    });
    (window.FOOTPRINTS || []).forEach(function (g) {
      if (g.ground || !g.poly) return;
      var bb = bboxOf(g.poly);
      rects.push([bb[0] - 0.12, bb[1] + 0.12, bb[2] - 0.12, bb[3] + 0.12]);
    });
    state.fpColliders = rects;
    state.fpLakes = ((window.CAMPUS && window.CAMPUS.lakes) || []).filter(function (l) {
      return l.poly && l.poly.length >= 3;
    }).map(function (l) {
      return { poly: l.poly, bb: bboxOf(l.poly) };
    });
  }

  function fpBlocked(x, z) {
    if (x < GROUND_X0 + 2 || x > GROUND_X1 - 2 || z < GROUND_Z0 + 2 || z > GROUND_Z1 - 2) return true;
    var rects = state.fpColliders || [];
    for (var i = 0; i < rects.length; i++) {
      var r = rects[i];
      if (x > r[0] && x < r[1] && z > r[2] && z < r[3]) return true;
    }
    var bridges = state.fpBridges || [];
    for (var b = 0; b < bridges.length; b++) {
      var br = bridges[b];
      if (distanceToSegment(x, z, br.x1, br.z1, br.x2, br.z2) < br.half) return false;
    }
    var lakes = state.fpLakes || [];
    for (var j = 0; j < lakes.length; j++) {
      var lk = lakes[j];
      if (x > lk.bb[0] && x < lk.bb[1] && z > lk.bb[2] && z < lk.bb[3] && pointInPoly(x, z, lk.poly)) return true;
    }
    return false;
  }

  function findFPSpawn(x, z) {
    if (!fpBlocked(x, z)) return [x, z];
    for (var radius = 1.5; radius <= 26; radius += 1.5) {
      for (var k = 0; k < 20; k++) {
        var a = k / 20 * Math.PI * 2;
        var sx = x + Math.cos(a) * radius;
        var sz = z + Math.sin(a) * radius;
        if (!fpBlocked(sx, sz)) return [sx, sz];
      }
    }
    return [GROUND_CX, GROUND_CZ];
  }

  function nearestRoadPoint(x, z) {
    var roads = (window.CAMPUS && window.CAMPUS.roads) || [];
    var best = null;
    var bestD = Infinity;
    for (var i = 0; i < roads.length; i++) {
      var r = roads[i];
      if (!r.pts || r.pts.length < 2) continue;
      if (r.cls === "road" && (r.w || 1.2) >= 3.2) continue;
      for (var j = 0; j < r.pts.length - 1; j++) {
        var a = r.pts[j], b = r.pts[j + 1];
        var dx = b[0] - a[0], dz = b[1] - a[1];
        var len2 = dx * dx + dz * dz;
        var t = len2 ? ((x - a[0]) * dx + (z - a[1]) * dz) / len2 : 0;
        t = Math.max(0, Math.min(1, t));
        var qx = a[0] + t * dx, qz = a[1] + t * dz;
        var d = Math.hypot(x - qx, z - qz);
        if (d < bestD) {
          bestD = d;
          best = [qx, qz];
        }
      }
    }
    return best || [x, z];
  }

  function setFirstPerson(on, options) {
    var fp = state.firstPerson;
    if (!fp) return;
    on = !!on;
    options = options || {};
    if (on === fp.enabled) {
      if (on && options.spawn) {
        var sp0 = options.spawn;
        var fa = options.face || sp0;
        var fdx0 = fa[0] - sp0[0], fdz0 = fa[1] - sp0[1];
        if (Math.hypot(fdx0, fdz0) < 0.01) { fdx0 = 0; fdz0 = -1; }
        fp.yaw = Math.atan2(-fdx0, -fdz0);
        fp.pitch = 0;
        fp.vx = 0; fp.vz = 0;
        var cam0 = state.camera;
        cam0.position.set(sp0[0], terrainHeightAt(sp0[0], sp0[1]) + FP_EYE, sp0[1]);
        cam0.rotation.order = "YXZ";
        cam0.rotation.set(0, fp.yaw, 0);
        cam0.updateMatrixWorld();
      }
      return;
    }
    var cam = state.camera;
    if (on) {
      fp.pitch = 0;
      fp.vx = 0;
      fp.vz = 0;
      fp.bob = 0;
      fp.locked = false;
      fp.dragging = false;

      // 起点：如果指定了 options.spawn（路线带路），直接使用；
      // 否则如果当前选中了建筑，就站到它最近的道路上并面向它；
      // 否则站到芙蓉湖北岸步道，面向湖面与主楼群。
      var spawnX, spawnZ, faceX = null, faceZ = null;
      var selected = null;
      if (options.spawn) {
        spawnX = options.spawn[0];
        spawnZ = options.spawn[1];
        faceX = options.face ? options.face[0] : spawnX;
        faceZ = options.face ? options.face[1] : spawnZ - 1;
      } else if (state.selectedId) {
        for (var ei = 0; ei < state.entries.length; ei++) {
          if (state.entries[ei].building.id === state.selectedId) {
            selected = state.entries[ei].building;
            break;
          }
        }
      }
      if (selected) {
        var near = nearestRoadPoint(selected.x, selected.z);
        spawnX = near[0];
        spawnZ = near[1];
        faceX = selected.x;
        faceZ = selected.z;
        // 离建筑太近时沿连线退开一点
        var backDx = spawnX - selected.x, backDz = spawnZ - selected.z;
        var backLen = Math.hypot(backDx, backDz) || 1;
        if (backLen < 2.5) {
          spawnX = selected.x + backDx / backLen * 3.0;
          spawnZ = selected.z + backDz / backLen * 3.0;
        }
      } else {
        spawnX = 15.1;
        spawnZ = 34.1;
        faceX = 18;
        faceZ = 46;
      }
      if (!options.spawn) {
        var spawn = findFPSpawn(spawnX, spawnZ);
        spawnX = spawn[0];
        spawnZ = spawn[1];
      }
      var fdx = faceX - spawnX, fdz = faceZ - spawnZ;
      if (Math.hypot(fdx, fdz) < 0.01) { fdx = 0; fdz = 1; }
      fp.yaw = Math.atan2(-fdx, -fdz);

      fp.enabled = true;
      state.flying = null;
      state.controls.enabled = false;
      cam.fov = 66;
      cam.near = 0.03;
      cam.updateProjectionMatrix();
      cam.position.set(spawnX, terrainHeightAt(spawnX, spawnZ) + FP_EYE, spawnZ);
      cam.rotation.order = "YXZ";
      cam.rotation.set(fp.pitch, fp.yaw, 0);
      cam.updateMatrixWorld();
      if (document.body) document.body.classList.add("first-person");
      window.dispatchEvent(new Event("resize"));
      if (state.renderer.domElement.requestPointerLock) {
        try {
          var res = state.renderer.domElement.requestPointerLock();
          if (res && res.catch) res.catch(function () {});
        } catch (err) { /* 忽略：点击画面可再次锁定 */ }
      }
    } else {
      stopGuidedWalk();
      fp.enabled = false;
      fp.locked = false;
      fp.dragging = false;
      if (document.pointerLockElement) {
        try { document.exitPointerLock(); } catch (err) { /* ignore */ }
      }
      state.controls.enabled = true;
      cam.fov = 45;
      cam.near = 0.1;
      cam.updateProjectionMatrix();
      cam.rotation.order = "XYZ";
      var fx = -Math.sin(fp.yaw), fz = -Math.cos(fp.yaw);
      state.controls.target.set(
        cam.position.x + fx * 12,
        Math.max(0.2, cam.position.y * 0.4),
        cam.position.z + fz * 12
      );
      state.controls.update();
      if (document.body) document.body.classList.remove("first-person");
      window.dispatchEvent(new Event("resize"));
    }
    try {
      window.dispatchEvent(new CustomEvent("firstpersonchange", { detail: { on: on } }));
    } catch (err) { /* ignore */ }
  }

  function startGuidedWalk(points, speed) {
    var fp = state.firstPerson;
    if (!fp || !fp.enabled || !points || !points.length) return;
    var pts = points.map(function (p) { return [p[0], p[1]]; });
    var total = 0;
    for (var i = 0; i < pts.length - 1; i++) {
      total += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    }
    state.walk = {
      active: pts.length > 1,
      arrived: pts.length <= 1,
      points: pts,
      idx: pts.length > 1 ? 1 : 0,
      x: pts[0][0],
      z: pts[0][1],
      progress: 0,
      total: total,
      speed: speed || 0.85,
      bob: 0
    };
    if (pts.length > 1) {
      var dx = pts[1][0] - pts[0][0], dz = pts[1][1] - pts[0][1];
      fp.yaw = Math.atan2(-dx, -dz);
      fp.pitch = 0;
    }
    var cam = state.camera;
    cam.position.set(pts[0][0], terrainHeightAt(pts[0][0], pts[0][1]) + FP_EYE, pts[0][1]);
    cam.rotation.order = "YXZ";
    cam.rotation.set(fp.pitch, fp.yaw, 0);
  }

  function stopGuidedWalk() {
    if (state.walk) {
      state.walk.active = false;
      state.walk = null;
    }
  }

  function getGuidedProgress() {
    var w = state.walk;
    if (!w) return { active: false, arrived: false, progress: 0, total: 0, idx: 0 };
    return {
      active: !!w.active,
      arrived: !!w.arrived,
      progress: w.progress,
      total: w.total,
      idx: w.idx
    };
  }

  function updateGuidedWalk(dt) {
    var w = state.walk;
    var fp = state.firstPerson;
    if (!w || !w.active || !fp.enabled) return;
    var boost = state.moveKeys.boost ? 2.0 : 1;
    var remaining = w.speed * boost * dt;
    while (remaining > 0 && w.idx < w.points.length) {
      var target = w.points[w.idx];
      var dx = target[0] - w.x, dz = target[1] - w.z;
      var d = Math.hypot(dx, dz);
      if (d <= remaining || d < 1e-4) {
        w.x = target[0];
        w.z = target[1];
        w.progress += d;
        remaining -= d;
        w.idx++;
      } else {
        w.x += dx / d * remaining;
        w.z += dz / d * remaining;
        w.progress += remaining;
        remaining = 0;
      }
    }
    if (w.idx >= w.points.length) {
      w.active = false;
      w.arrived = true;
    }
    if (w.idx < w.points.length) {
      var tx = w.points[w.idx][0] - w.x;
      var tz = w.points[w.idx][1] - w.z;
      var tl = Math.hypot(tx, tz);
      if (tl > 1e-4) {
        var desired = Math.atan2(-tx / tl, -tz / tl);
        var diff = desired - fp.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        fp.yaw += diff * (1 - Math.exp(-dt * 4.2));
        fp.pitch += (0 - fp.pitch) * (1 - Math.exp(-dt * 1.8));
      }
    }
    w.bob += dt * (w.active ? 9.2 * boost : 2);
    var bob = w.active ? Math.sin(w.bob) * 0.008 : 0;
    var cam = state.camera;
    cam.position.x = w.x;
    cam.position.z = w.z;
    var targetY = terrainHeightAt(w.x, w.z) + FP_EYE + bob;
    cam.position.y += (targetY - cam.position.y) * Math.min(1, dt * 10);
    cam.rotation.order = "YXZ";
    cam.rotation.set(fp.pitch, fp.yaw, 0);
  }

  function onFPMouseMove(event) {
    var fp = state.firstPerson;
    if (!fp.enabled) return;
    if (!fp.locked && !fp.dragging) return;
    fp.yaw -= event.movementX * 0.0022;
    fp.pitch -= event.movementY * 0.0022;
    fp.pitch = Math.max(-1.3, Math.min(1.3, fp.pitch));
    state.camera.rotation.order = "YXZ";
    state.camera.rotation.set(fp.pitch, fp.yaw, 0);
  }

  function onFPMouseDown(event) {
    var fp = state.firstPerson;
    if (!fp.enabled || fp.locked || event.button !== 0) return;
    fp.dragging = true;
  }

  function onFPMouseUp() {
    if (state.firstPerson) state.firstPerson.dragging = false;
  }

  function onFPLockChange() {
    var fp = state.firstPerson;
    if (!fp) return;
    if (state.renderer && document.pointerLockElement === state.renderer.domElement) {
      fp.locked = true;
    } else {
      fp.locked = false;
      if (fp.enabled) setFirstPerson(false);
    }
  }

  function onFPCanvasClick() {
    var fp = state.firstPerson;
    if (!fp || !fp.enabled || fp.locked) return;
    if (state.renderer.domElement.requestPointerLock) {
      try {
        var res = state.renderer.domElement.requestPointerLock();
        if (res && res.catch) res.catch(function () {});
      } catch (err) { /* ignore */ }
    }
  }

  function updateFirstPerson(dt) {
    var fp = state.firstPerson;
    if (!fp.enabled) return;
    if (state.walk && state.walk.active) {
      updateGuidedWalk(dt);
      return;
    }
    var k = state.moveKeys;
    var f = (k.forward ? 1 : 0) - (k.back ? 1 : 0);
    var r = (k.right ? 1 : 0) - (k.left ? 1 : 0);
    var boost = k.boost ? 2.2 : 1;
    var speed = 0.9 * boost;
    var fx = -Math.sin(fp.yaw), fz = -Math.cos(fp.yaw);
    var rx = Math.cos(fp.yaw), rz = -Math.sin(fp.yaw);
    var dx = f * fx + r * rx;
    var dz = f * fz + r * rz;
    var dl = Math.hypot(dx, dz);
    if (dl > 1) { dx /= dl; dz /= dl; }
    var tvx = dx * speed, tvz = dz * speed;
    var smooth = 1 - Math.exp(-dt * 10);
    fp.vx += (tvx - fp.vx) * smooth;
    fp.vz += (tvz - fp.vz) * smooth;

    var cam = state.camera;
    var nx = cam.position.x + fp.vx * dt;
    if (!fpBlocked(nx, cam.position.z)) cam.position.x = nx; else fp.vx = 0;
    var nz = cam.position.z + fp.vz * dt;
    if (!fpBlocked(cam.position.x, nz)) cam.position.z = nz; else fp.vz = 0;

    var moving = Math.hypot(fp.vx, fp.vz) > 0.05;
    fp.bob += dt * (moving ? 9.5 * boost : 2.2);
    var bob = moving ? Math.sin(fp.bob) * 0.009 : 0;
    var targetY = terrainHeightAt(cam.position.x, cam.position.z) + FP_EYE + bob;
    cam.position.y += (targetY - cam.position.y) * Math.min(1, dt * 10);
    cam.rotation.order = "YXZ";
    cam.rotation.set(fp.pitch, fp.yaw, 0);
  }

  /* ---------------- 铺装底面贴图 ---------------- */
  function makeGroundTexture() {
    var c = document.createElement("canvas");
    c.width = c.height = 256;
    var ctx = c.getContext("2d");
    ctx.fillStyle = "#cfd3d3";
    ctx.fillRect(0, 0, 256, 256);
    var rnd = mulberry32(20261220);
    for (var i = 0; i < 1800; i++) {
      var x = rnd() * 256;
      var y = rnd() * 256;
      var s = 1 + rnd() * 2.2;
      var v = 176 + Math.floor(rnd() * 62);
      ctx.fillStyle = "rgba(" + v + "," + v + "," + (v + 2) + ",0.32)";
      ctx.fillRect(x, y, s, s);
    }
    // 淡淡的铺装分缝
    ctx.strokeStyle = "rgba(118,124,126,0.28)";
    ctx.lineWidth = 1;
    for (var p = 0; p < 256; p += 64) {
      ctx.beginPath(); ctx.moveTo(p + 0.5, 0); ctx.lineTo(p + 0.5, 256); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p + 0.5); ctx.lineTo(256, p + 0.5); ctx.stroke();
    }
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(0.12, 0.12);
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = 4;
    return tex;
  }

  /* ---------------- 形状工具 ---------------- */
  function makeShape(poly, holes) {
    var shape = new THREE.Shape();
    poly.forEach(function (p, i) {
      if (i === 0) shape.moveTo(p[0], -p[1]);
      else shape.lineTo(p[0], -p[1]);
    });
    shape.closePath();
    (holes || []).forEach(function (hole) {
      var path = new THREE.Path();
      hole.forEach(function (p, i) {
        if (i === 0) path.moveTo(p[0], -p[1]);
        else path.lineTo(p[0], -p[1]);
      });
      path.closePath();
      shape.holes.push(path);
    });
    return shape;
  }

  /* ---------------- 道路（折线带状网格，按类别合并） ---------------- */
  var ROAD_STYLES = {
    // 深色沥青车行道（带白色/灰色标线）
    road: { color: 0x111416, opacity: 0.98, emissive: 0x050607, y: 0.048, emissiveIntensity: 0.3 },
    service: { color: 0x181b1d, opacity: 0.92, emissive: 0x060708, y: 0.045, emissiveIntensity: 0.25 },
    // 自行车道刷成暗绿色
    cycle: { color: 0x143f2e, opacity: 0.88, emissive: 0x071a12, y: 0.044, emissiveIntensity: 0.35 },
    // 步道/人行道用暖灰色铺装
    path: { color: 0x2f2b23, opacity: 0.86, emissive: 0x0d0c08, y: 0.043, emissiveIntensity: 0.3 }
  };

  function appendRibbon(out, pts, width) {
    if (!pts || pts.length < 2) return;
    var half = width / 2;
    var left = [];
    var right = [];
    var n = pts.length;

    for (var i = 0; i < n; i++) {
      var prev = i > 0 ? pts[i - 1] : null;
      var next = i < n - 1 ? pts[i + 1] : null;
      var n1 = null;
      var n2 = null;
      if (prev) {
        var dx1 = pts[i][0] - prev[0];
        var dz1 = pts[i][1] - prev[1];
        var l1 = Math.hypot(dx1, dz1) || 1;
        n1 = [-dz1 / l1, dx1 / l1];
      }
      if (next) {
        var dx2 = next[0] - pts[i][0];
        var dz2 = next[1] - pts[i][1];
        var l2 = Math.hypot(dx2, dz2) || 1;
        n2 = [-dz2 / l2, dx2 / l2];
      }
      var nx;
      var nz;
      var scale = half;
      if (n1 && n2) {
        var mx = n1[0] + n2[0];
        var mz = n1[1] + n2[1];
        var ml = Math.hypot(mx, mz);
        if (ml < 1e-4) {
          nx = n1[0];
          nz = n1[1];
        } else {
          nx = mx / ml;
          nz = mz / ml;
          var cosHalf = nx * n1[0] + nz * n1[1];
          scale = half / Math.max(0.35, cosHalf);
          if (scale > half * 2.2) scale = half * 2.2;
        }
      } else {
        var nn = n1 || n2 || [0, 1];
        nx = nn[0];
        nz = nn[1];
      }
      left.push([pts[i][0] + nx * scale, pts[i][1] + nz * scale]);
      right.push([pts[i][0] - nx * scale, pts[i][1] - nz * scale]);
    }

    for (var j = 0; j < n - 1; j++) {
      var l0 = left[j];
      var r0 = right[j];
      var l1p = left[j + 1];
      var r1p = right[j + 1];
      // 逆时针（从上方看）保证法线朝上，受光照正常
      out.push(l0[0], 0, l0[1], l1p[0], 0, l1p[1], r0[0], 0, r0[1]);
      out.push(r0[0], 0, r0[1], l1p[0], 0, l1p[1], r1p[0], 0, r1p[1]);
    }
  }

  function offsetPolyline(pts, offset) {
    var out = [];
    var n = pts.length;
    for (var i = 0; i < n; i++) {
      var prev = i > 0 ? pts[i - 1] : null;
      var next = i < n - 1 ? pts[i + 1] : null;
      var n1 = null;
      var n2 = null;
      if (prev) {
        var dx1 = pts[i][0] - prev[0];
        var dz1 = pts[i][1] - prev[1];
        var l1 = Math.hypot(dx1, dz1) || 1;
        n1 = [-dz1 / l1, dx1 / l1];
      }
      if (next) {
        var dx2 = next[0] - pts[i][0];
        var dz2 = next[1] - pts[i][1];
        var l2 = Math.hypot(dx2, dz2) || 1;
        n2 = [-dz2 / l2, dx2 / l2];
      }
      var nx, nz, scale = offset;
      if (n1 && n2) {
        var mx = n1[0] + n2[0];
        var mz = n1[1] + n2[1];
        var ml = Math.hypot(mx, mz);
        if (ml < 1e-4) {
          nx = n1[0]; nz = n1[1];
        } else {
          nx = mx / ml; nz = mz / ml;
          var cosHalf = nx * n1[0] + nz * n1[1];
          scale = offset / Math.max(0.35, cosHalf);
          if (Math.abs(scale) > Math.abs(offset) * 2.2) scale = offset * 2.2;
        }
      } else {
        var nn = n1 || n2 || [0, 1];
        nx = nn[0]; nz = nn[1];
      }
      out.push([pts[i][0] + nx * scale, pts[i][1] + nz * scale]);
    }
    return out;
  }

  function appendSegments(out, pts, y) {
    for (var i = 0; i < pts.length - 1; i++) {
      out.push(pts[i][0], y, pts[i][1], pts[i + 1][0], y, pts[i + 1][1]);
    }
  }

  function appendDashedCenter(out, pts, dash, gap, y) {
    var pos = 0;
    var drawing = true;
    var remaining = dash;
    for (var i = 0; i < pts.length - 1; i++) {
      var ax = pts[i][0], az = pts[i][1];
      var bx = pts[i + 1][0], bz = pts[i + 1][1];
      var segLen = Math.hypot(bx - ax, bz - az);
      if (segLen < 1e-5) continue;
      var ux = (bx - ax) / segLen;
      var uz = (bz - az) / segLen;
      var t = 0;
      while (t < segLen - 1e-5) {
        var step = Math.min(remaining, segLen - t);
        if (drawing) {
          var x1 = ax + ux * t;
          var z1 = az + uz * t;
          var x2 = ax + ux * (t + step);
          var z2 = az + uz * (t + step);
          out.push(x1, y, z1, x2, y, z2);
        }
        t += step;
        remaining -= step;
        if (remaining <= 1e-5) {
          drawing = !drawing;
          remaining = drawing ? dash : gap;
        }
      }
    }
  }

  function addRoadLines(positions, color, opacity, renderOrder) {
    if (!positions.length) return;
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    var lines = new THREE.LineSegments(
      geo,
      new THREE.LineBasicMaterial({
        color: color, transparent: true, opacity: opacity, depthWrite: false
      })
    );
    lines.renderOrder = renderOrder;
    state.scene.add(lines);
  }

  function buildRoads(roads) {
    state.roadBase = [];
    var groups = {};
    (roads || []).forEach(function (r) {
      if (!r.pts || r.pts.length < 2) return;
      var cls = r.cls || "road";
      if (!groups[cls]) groups[cls] = [];
      groups[cls].push(r);
    });

    var edgeLines = [];
    var centerLines = [];

    Object.keys(groups).forEach(function (cls) {
      var style = ROAD_STYLES[cls] || ROAD_STYLES.road;
      var positions = [];
      groups[cls].forEach(function (r) {
        appendRibbon(positions, r.pts, r.w || 1.2);
      });
      if (!positions.length) return;

      var geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      var normals = new Float32Array(positions.length);
      for (var i = 1; i < normals.length; i += 3) {
        normals[i] = 1;
      }
      geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));

      var mat = new THREE.MeshStandardMaterial({
        color: style.color,
        roughness: 0.86,
        metalness: 0.12,
        transparent: true,
        opacity: style.opacity,
        depthWrite: false,
        side: THREE.DoubleSide,
        emissive: new THREE.Color(style.emissive),
        emissiveIntensity: style.emissiveIntensity
      });

      var mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = style.y;
      mesh.renderOrder = cls === "path" ? 2 : 1;
      mesh.receiveShadow = true;
      state.scene.add(mesh);
      state.roadMeshes.push(mesh);
      state.roadBase.push({
        mat: mat,
        color: mat.color.clone(),
        roughness: mat.roughness,
        metalness: mat.metalness,
        emissiveIntensity: mat.emissiveIntensity
      });

      // 车行道标线：两侧边线 + 中央虚线
      if (cls === "road" || cls === "cycle") {
        groups[cls].forEach(function (r) {
          var w = r.w || 1.2;
          if (w < 1.0) return;
          var yLine = 0.061;
          var edgeOff = w / 2 - 0.07;
          if (edgeOff > 0.15) {
            var left = offsetPolyline(r.pts, edgeOff);
            var right = offsetPolyline(r.pts, -edgeOff);
            appendSegments(edgeLines, left, yLine);
            appendSegments(edgeLines, right, yLine);
          }
          if (cls === "road" && w >= 1.5) {
            appendDashedCenter(centerLines, r.pts, 0.7, 0.75, yLine + 0.002);
          }
        });
      }
    });

    addRoadLines(edgeLines, 0xcfd8d9, 0.34, 3);
    addRoadLines(centerLines, 0xf2f5f2, 0.62, 4);
  }

  /* ---------------- 地面挖湖 / 下沉湖盆 ---------------- */
  function cutGroundForLakes(lakes) {
    var holes = [];
    (lakes || []).forEach(function (l) {
      if (l.poly && l.poly.length >= 3) holes.push(l.poly);
    });
    // 形状坐标 (x, -z)：外框按逆时针给出，湖面多边形作为孔洞
    var rect = [
      [GROUND_X0, GROUND_Z0],
      [GROUND_X0, GROUND_Z1],
      [GROUND_X1, GROUND_Z1],
      [GROUND_X1, GROUND_Z0]
    ];
    var shape = makeShape(rect, holes);
    state.ground.geometry.dispose();
    state.ground.geometry = new THREE.ShapeGeometry(shape);
    state.ground.position.set(0, 0, 0);
  }

  function buildGrid(lakes) {
    var boxes = [];
    (lakes || []).forEach(function (l) {
      if (!l.poly || l.poly.length < 3) return;
      var minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
      l.poly.forEach(function (p) {
        if (p[0] < minx) minx = p[0];
        if (p[0] > maxx) maxx = p[0];
        if (p[1] < minz) minz = p[1];
        if (p[1] > maxz) maxz = p[1];
      });
      boxes.push({ poly: l.poly, minx: minx - 0.6, maxx: maxx + 0.6, minz: minz - 0.6, maxz: maxz + 0.6 });
    });

    function isWater(x, z) {
      for (var i = 0; i < boxes.length; i++) {
        var b = boxes[i];
        if (x < b.minx || x > b.maxx || z < b.minz || z > b.maxz) continue;
        if (pointInPoly(x, z, b.poly)) return true;
      }
      return false;
    }

    function emitLine(x0, z0, x1, z1, out) {
      var len = Math.hypot(x1 - x0, z1 - z0);
      var steps = Math.max(1, Math.ceil(len / 2));
      var runStart = null;
      var runLast = null;
      for (var s = 0; s <= steps; s++) {
        var t = s / steps;
        var px = x0 + (x1 - x0) * t;
        var pz = z0 + (z1 - z0) * t;
        if (!isWater(px, pz)) {
          if (runStart === null) runStart = [px, pz];
          runLast = [px, pz];
        } else if (runStart !== null) {
          if (Math.hypot(runLast[0] - runStart[0], runLast[1] - runStart[1]) > 0.01) {
            out.push(runStart[0], 0.02, runStart[1], runLast[0], 0.02, runLast[1]);
          }
          runStart = null;
          runLast = null;
        }
      }
      if (runStart !== null && runLast !== null &&
          Math.hypot(runLast[0] - runStart[0], runLast[1] - runStart[1]) > 0.01) {
        out.push(runStart[0], 0.02, runStart[1], runLast[0], 0.02, runLast[1]);
      }
    }

    var basePos = [];
    var centerPos = [];
    var step = 10;
    var startX = Math.ceil(GROUND_X0 / step) * step;
    var startZ = Math.ceil(GROUND_Z0 / step) * step;
    for (var x = startX; x <= GROUND_X1; x += step) {
      var i = Math.round(x);
      emitLine(x, GROUND_Z0, x, GROUND_Z1, i === 0 ? centerPos : basePos);
    }
    for (var z = startZ; z <= GROUND_Z1; z += step) {
      var j = Math.round(z);
      emitLine(GROUND_X0, z, GROUND_X1, z, j === 0 ? centerPos : basePos);
    }

    function addGridLines(pos, color) {
      if (!pos.length) return;
      var geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      var lines = new THREE.LineSegments(
        geo,
        new THREE.LineBasicMaterial({ color: color, transparent: true, opacity: 0.35 })
      );
      state.scene.add(lines);
    }
    addGridLines(basePos, 0x123a46);
    addGridLines(centerPos, 0x2a8aa0);
  }

  /* ---------------- 湖底地形（程序化起伏 + 三角网细分） ---------------- */
  function edgeKey(a, b) {
    return a < b ? a + "_" + b : b + "_" + a;
  }

  function hashNoise(ix, iz) {
    var s = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
    return s - Math.floor(s);
  }

  function smoothNoise2(x, z) {
    var ix = Math.floor(x);
    var iz = Math.floor(z);
    var fx = x - ix;
    var fz = z - iz;
    var ux = fx * fx * (3 - 2 * fx);
    var uz = fz * fz * (3 - 2 * fz);
    var a = hashNoise(ix, iz);
    var b = hashNoise(ix + 1, iz);
    var c = hashNoise(ix, iz + 1);
    var d = hashNoise(ix + 1, iz + 1);
    return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
  }

  function fbm2(x, z) {
    var v = 0;
    var amp = 0.55;
    var freq = 1;
    for (var i = 0; i < 4; i++) {
      v += amp * smoothNoise2(x * freq, z * freq);
      freq *= 2.03;
      amp *= 0.5;
    }
    return v;
  }

  function distanceToPolygonEdge(px, pz, poly) {
    var best = Infinity;
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i];
      var b = poly[(i + 1) % poly.length];
      var d = distanceToSegment(px, pz, a[0], a[1], b[0], b[1]);
      if (d < best) best = d;
    }
    return best;
  }

  function smoothstepJS(a, b, x) {
    var t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  // 湖底高度：岸边为 0，向湖心按指数剖面下降到约 3m 水深，叠加多层噪声形成
  // 沟脊、浅滩和起伏的岸线；部分噪声会让浅滩露出水面。
  function lakeBedHeight(x, z, edgeDist) {
    var profile = 1 - Math.exp(-edgeDist / 0.6);
    var base = LAKE_BED_Y * profile;

    var fade = smoothstepJS(0, 0.28, edgeDist);
    var broad = fbm2(x * 0.62 + 3.1, z * 0.62 - 1.7) * 2 - 1;          // 约 10m 尺度起伏
    var ridge = 1 - Math.abs(fbm2(x * 1.15 - 7.3, z * 1.15 + 2.9) * 2 - 1); // 沟脊
    var fine = smoothNoise2(x * 2.4 + 11.2, z * 2.4 + 4.4) * 2 - 1;     // 约 3m 细碎起伏
    var rough = broad * 0.105 + ridge * 0.05 + fine * 0.028 - 0.035;

    var y = base + fade * rough;
    if (y > 0) y = 0;
    if (y < LAKE_BED_Y - 0.17) y = LAKE_BED_Y - 0.17;
    return y;
  }

  function buildLakeBeds(lakes) {
    var positions = [];
    var colors = [];

    var cWet = new THREE.Color(0x27545a);
    var cShallow = new THREE.Color(0x4a6a62);
    var cRock = new THREE.Color(0x778a7e);
    var cDeep = new THREE.Color(0x072430);
    var tmp = new THREE.Color();

    (lakes || []).forEach(function (l) {
      if (!l.poly || l.poly.length < 3) return;
      var poly = l.poly;

      // 先用 earcut 三角化边界多边形（精确贴合湖岸）
      var contour = poly.map(function (p) { return new THREE.Vector2(p[0], p[1]); });
      var baseTris = THREE.ShapeUtils.triangulateShape(contour, []);
      if (!baseTris || !baseTris.length) return;

      var verts = poly.map(function (p) { return { x: p[0], z: p[1], boundary: true }; });
      var triangles = baseTris.map(function (t) { return [t[0], t[1], t[2]]; });
      var boundaryEdges = {};
      for (var i = 0; i < poly.length; i++) {
        boundaryEdges[edgeKey(i, (i + 1) % poly.length)] = true;
      }

      // 按最长边阈值做全边中点细分（共享边同时处理，不会出现 T 形裂缝）
      for (var pass = 0; pass < 7; pass++) {
        var longEdges = {};
        var anyLong = false;
        for (var ti = 0; ti < triangles.length; ti++) {
          var tri = triangles[ti];
          for (var e = 0; e < 3; e++) {
            var a = tri[e];
            var b = tri[(e + 1) % 3];
            var k = edgeKey(a, b);
            if (k in longEdges) continue;
            var va = verts[a];
            var vb = verts[b];
            if ((va.x - vb.x) * (va.x - vb.x) + (va.z - vb.z) * (va.z - vb.z) > LAKE_CELL * LAKE_CELL) {
              longEdges[k] = true;
              anyLong = true;
            } else {
              longEdges[k] = false;
            }
          }
        }
        if (!anyLong) break;

        var edgeMid = {};
        for (var key in longEdges) {
          if (!longEdges[key]) continue;
          var parts = key.split("_");
          var ia = parseInt(parts[0], 10);
          var ib = parseInt(parts[1], 10);
          var isBoundary = !!boundaryEdges[key];
          var mid = {
            x: (verts[ia].x + verts[ib].x) / 2,
            z: (verts[ia].z + verts[ib].z) / 2,
            boundary: isBoundary
          };
          var midIdx = verts.length;
          verts.push(mid);
          edgeMid[key] = midIdx;
          if (isBoundary) {
            delete boundaryEdges[key];
            boundaryEdges[edgeKey(ia, midIdx)] = true;
            boundaryEdges[edgeKey(midIdx, ib)] = true;
          }
        }

        var nextTris = [];
        function splitTriangle(a, b, c) {
          var m;
          m = edgeMid[edgeKey(a, b)];
          if (m !== undefined) {
            splitTriangle(a, m, c);
            splitTriangle(m, b, c);
            return;
          }
          m = edgeMid[edgeKey(b, c)];
          if (m !== undefined) {
            splitTriangle(b, m, a);
            splitTriangle(m, c, a);
            return;
          }
          m = edgeMid[edgeKey(c, a)];
          if (m !== undefined) {
            splitTriangle(c, m, b);
            splitTriangle(m, a, b);
            return;
          }
          nextTris.push([a, b, c]);
        }

        for (var t2 = 0; t2 < triangles.length; t2++) {
          var tr = triangles[t2];
          splitTriangle(tr[0], tr[1], tr[2]);
        }
        triangles = nextTris;
      }

      // 计算每个顶点的高度和颜色
      var heights = new Array(verts.length);
      for (var vi = 0; vi < verts.length; vi++) {
        var v = verts[vi];
        if (v.boundary) {
          v.y = 0;
        } else {
          var dist = distanceToPolygonEdge(v.x, v.z, poly);
          v.y = lakeBedHeight(v.x, v.z, dist);
        }
        heights[vi] = v.y;
      }

      function vertexColor(v, y) {
        var mottle = 0.82 + 0.36 * smoothNoise2(v.x * 3.1 + 1.7, v.z * 3.1 - 5.3);
        if (y >= LAKE_WATER_Y) {
          // 露出水面的浅滩 / 岸坡：湿润岸边 -> 砂石 -> 岩石
          var bankT = Math.max(0, Math.min(1, (y - LAKE_WATER_Y) / (0 - LAKE_WATER_Y)));
          tmp.copy(cWet).lerp(cShallow, smoothstepJS(0.05, 0.55, bankT));
          tmp.lerp(cRock, smoothstepJS(0.5, 1.0, bankT) * (0.55 + 0.45 * mottle));
        } else {
          var depthT = Math.max(0, Math.min(1, (LAKE_WATER_Y - y) / (LAKE_WATER_Y - (LAKE_BED_Y - 0.17))));
          tmp.copy(cWet).lerp(cDeep, smoothstepJS(0.12, 0.78, depthT));
        }
        tmp.multiplyScalar(mottle);
        return tmp;
      }

      for (var t3 = 0; t3 < triangles.length; t3++) {
        var ta = triangles[t3];
        for (var c = 0; c < 3; c++) {
          var vi2 = ta[c];
          var vv = verts[vi2];
          positions.push(vv.x, vv.y, vv.z);
          var col = vertexColor(vv, vv.y);
          colors.push(col.r, col.g, col.b);
        }
      }
    });

    if (!positions.length) return;
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    var mesh = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.95,
        metalness: 0.04,
        side: THREE.DoubleSide,
        flatShading: true,
        transparent: false,
        emissive: new THREE.Color(0x061a20),
        emissiveIntensity: 0.35
      })
    );
    mesh.renderOrder = 0;
    state.scene.add(mesh);
  }

  /* ---------------- 湖中游鱼（芙蓉湖） ---------------- */
  function buildFish(data) {
    state.fish = [];
    var basins = (data.lakes || []).filter(function (l) {
      return l.name === "芙蓉湖" && l.poly && l.poly.length >= 3;
    });
    if (!basins.length) basins = (data.lakes || []).slice(0, 1);

    var rand = mulberry32(20261215);
    var bodyGeo = new THREE.SphereGeometry(1, 8, 6);
    bodyGeo.scale(0.078, 0.026, 0.036);
    var tailGeo = new THREE.ConeGeometry(0.042, 0.085, 4);
    tailGeo.rotateZ(Math.PI / 2);
    tailGeo.translate(-0.035, 0, 0);

    var FISH_COLORS = [0xff7a33, 0xffb347, 0xf2ead9, 0xe64f2c, 0xffd27a];
    var mats = FISH_COLORS.map(function (c) {
      return new THREE.MeshStandardMaterial({
        color: c,
        roughness: 0.42,
        metalness: 0.08,
        emissive: new THREE.Color(c),
        emissiveIntensity: 0.42
      });
    });

    var fishGroup = new THREE.Group();
    fishGroup.name = "fish";

    basins.forEach(function (l, bi) {
      var poly = l.poly;
      var minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
      poly.forEach(function (p) {
        if (p[0] < minx) minx = p[0];
        if (p[0] > maxx) maxx = p[0];
        if (p[1] < minz) minz = p[1];
        if (p[1] > maxz) maxz = p[1];
      });
      var target = bi === 0 ? 12 : 7;
      var made = 0;
      var tries = 0;
      while (made < target && tries < 320) {
        tries++;
        var cx = minx + rand() * (maxx - minx);
        var cz = minz + rand() * (maxz - minz);
        if (!pointInPoly(cx, cz, poly)) continue;
        var edgeC = distanceToPolygonEdge(cx, cz, poly);
        if (edgeC < 1.6) continue;

        var maxR = Math.min(edgeC * 0.72, 5.5);
        var rx = 0.7 + rand() * maxR * 0.72;
        var rz = 0.6 + rand() * Math.min(maxR * 0.62, 3.4);

        var valid = true;
        var maxBed = -Infinity;
        for (var k = 0; k < 20; k++) {
          var a = k / 20 * Math.PI * 2;
          var sx = cx + Math.cos(a) * rx;
          var sz = cz + Math.sin(a) * rz;
          if (!pointInPoly(sx, sz, poly)) { valid = false; break; }
          var ed = distanceToPolygonEdge(sx, sz, poly);
          if (ed < 0.65) { valid = false; break; }
          var bed = lakeBedHeight(sx, sz, ed);
          if (bed > maxBed) maxBed = bed;
        }
        if (!valid) continue;

        var fy = LAKE_WATER_Y - 0.05 - rand() * 0.08;
        if (fy < maxBed + 0.14) continue;

        var ci = Math.floor(rand() * mats.length);
        var fish = new THREE.Group();
        var body = new THREE.Mesh(bodyGeo, mats[ci]);
        var tail = new THREE.Mesh(tailGeo, mats[ci]);
        tail.position.x = -0.075;
        fish.add(body);
        fish.add(tail);
        fish.scale.setScalar(0.8 + rand() * 0.5);
        fishGroup.add(fish);

        state.fish.push({
          group: fish,
          tail: tail,
          cx: cx, cz: cz,
          rx: rx, rz: rz,
          y: fy,
          speed: (0.22 + rand() * 0.18) * (rand() < 0.5 ? -1 : 1),
          phase: rand() * Math.PI * 2
        });
        made++;
      }
    });

    state.scene.add(fishGroup);
  }

  function updateFish(t) {
    var list = state.fish;
    if (!list || !list.length) return;
    for (var i = 0; i < list.length; i++) {
      var f = list[i];
      var ang = f.phase + t * f.speed;
      var x = f.cx + Math.cos(ang) * f.rx;
      var z = f.cz + Math.sin(ang) * f.rz;
      var dx = -Math.sin(ang) * f.rx * f.speed;
      var dz = Math.cos(ang) * f.rz * f.speed;
      f.group.position.set(x, f.y + Math.sin(t * 1.6 + f.phase) * 0.012, z);
      f.group.rotation.y = Math.atan2(-dz, dx);
      f.tail.rotation.y = Math.sin(t * 8.0 + f.phase) * 0.55;
    }
  }

  /* ---------------- 黑天鹅（芙蓉湖，3 只） ---------------- */
  function buildSwans(data) {
    state.swans = [];
    var basins = (data.lakes || []).filter(function (l) {
      return l.name === "芙蓉湖" && l.poly && l.poly.length >= 3;
    });
    if (!basins.length) return;

    var rand = mulberry32(20261216);
    var blackMat = new THREE.MeshStandardMaterial({
      color: 0x050607, roughness: 0.62, metalness: 0.05,
      emissive: new THREE.Color(0x010202), emissiveIntensity: 0.3
    });
    var wingMat = new THREE.MeshStandardMaterial({
      color: 0x0a0b0c, roughness: 0.7, metalness: 0.04,
      emissive: new THREE.Color(0x020303), emissiveIntensity: 0.25
    });
    var beakMat = new THREE.MeshStandardMaterial({
      color: 0xef5a2c, roughness: 0.45, metalness: 0.05,
      emissive: new THREE.Color(0x8a220e), emissiveIntensity: 0.6
    });
    var beakTipMat = new THREE.MeshStandardMaterial({
      color: 0xf4efe4, roughness: 0.5, metalness: 0.05
    });

    function makeSwan() {
      var g = new THREE.Group();
      // body, slightly below the surface line so it looks like it floats
      var body = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), blackMat);
      body.scale.set(0.19, 0.075, 0.105);
      body.position.y = 0.025;
      g.add(body);

      // folded wing on the back
      var wing = new THREE.Mesh(new THREE.SphereGeometry(1, 9, 6), wingMat);
      wing.scale.set(0.13, 0.05, 0.085);
      wing.position.set(-0.03, 0.065, 0);
      g.add(wing);

      // 水面轻微圆形尾波，帮助辨认天鹅位置
      var wake = new THREE.Mesh(
        new THREE.RingGeometry(0.2, 0.27, 24),
        new THREE.MeshBasicMaterial({
          color: 0xcfeeff, transparent: true, opacity: 0.22,
          side: THREE.DoubleSide, depthWrite: false
        })
      );
      wake.rotation.x = -Math.PI / 2;
      wake.position.y = 0.016;
      wake.scale.set(1.35, 1.0, 1);
      g.add(wake);

      // tail feathers
      var tail = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.12, 5), blackMat);
      tail.rotation.z = Math.PI / 2;
      tail.position.set(-0.19, 0.045, 0);
      g.add(tail);

      // S-curved neck
      var neckPts = [
        new THREE.Vector3(0.10, 0.045, 0),
        new THREE.Vector3(0.155, 0.12, 0),
        new THREE.Vector3(0.165, 0.215, 0),
        new THREE.Vector3(0.14, 0.30, 0)
      ];
      var curve = new THREE.CatmullRomCurve3(neckPts);
      var neck = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.021, 5, false), blackMat);
      g.add(neck);

      var head = new THREE.Mesh(new THREE.SphereGeometry(0.034, 8, 6), blackMat);
      head.position.set(0.135, 0.31, 0);
      g.add(head);

      var beak = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.095, 5), beakMat);
      beak.rotation.z = -Math.PI / 2;
      beak.position.set(0.195, 0.30, 0);
      g.add(beak);

      var tip = new THREE.Mesh(new THREE.ConeGeometry(0.013, 0.03, 5), beakTipMat);
      tip.rotation.z = -Math.PI / 2;
      tip.position.set(0.236, 0.298, 0);
      g.add(tip);

      g.scale.setScalar(1.9);
      return { group: g, tail: tail };
    }

    var group = new THREE.Group();
    group.name = "swans";

    // 2 on the west (main) lake, 1 on the east lake
    var plans = [
      { basin: 0, phase: 0.4, rx: 4.2, rz: 2.6, speed: 0.085 },
      { basin: 0, phase: 2.7, rx: 5.0, rz: 2.2, speed: -0.07 },
      { basin: 1, phase: 1.2, rx: 3.6, rz: 2.4, speed: 0.065 }
    ];

    plans.forEach(function (plan) {
      var l = basins[Math.min(plan.basin, basins.length - 1)];
      if (!l) return;
      var poly = l.poly;
      var cx = l.x, cz = l.z;
      // nudge the center if it is too close to the shore
      var edge = distanceToPolygonEdge(cx, cz, poly);
      if (edge < 1.4) {
        var minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
        poly.forEach(function (p) {
          if (p[0] < minx) minx = p[0];
          if (p[0] > maxx) maxx = p[0];
          if (p[1] < minz) minz = p[1];
          if (p[1] > maxz) maxz = p[1];
        });
        for (var tries = 0; tries < 120; tries++) {
          var px = minx + rand() * (maxx - minx);
          var pz = minz + rand() * (maxz - minz);
          var pe = distanceToPolygonEdge(px, pz, poly);
          if (pointInPoly(px, pz, poly) && pe > 2.2) { cx = px; cz = pz; break; }
        }
      }
      // keep the swim loop inside the lake polygon
      var rx = plan.rx, rz = plan.rz;
      for (var shrink = 0; shrink < 8; shrink++) {
        var ok = true;
        for (var k = 0; k < 24; k++) {
          var a = k / 24 * Math.PI * 2;
          var sx = cx + Math.cos(a) * rx;
          var sz = cz + Math.sin(a) * rz;
          if (!pointInPoly(sx, sz, poly) || distanceToPolygonEdge(sx, sz, poly) < 0.8) {
            ok = false;
            break;
          }
        }
        if (ok) break;
        rx *= 0.82;
        rz *= 0.82;
      }

      var swan = makeSwan();
      group.add(swan.group);
      state.swans.push({
        group: swan.group,
        tail: swan.tail,
        cx: cx, cz: cz,
        rx: rx, rz: rz,
        speed: plan.speed,
        phase: plan.phase,
        y: LAKE_WATER_Y + 0.005
      });
    });

    state.scene.add(group);
  }

  function updateSwans(t) {
    var list = state.swans;
    if (!list || !list.length) return;
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      var ang = s.phase + t * s.speed;
      var x = s.cx + Math.cos(ang) * s.rx;
      var z = s.cz + Math.sin(ang) * s.rz;
      var dx = -Math.sin(ang) * s.rx * s.speed;
      var dz = Math.cos(ang) * s.rz * s.speed;
      s.group.position.set(x, s.y + Math.sin(t * 1.1 + s.phase) * 0.012, z);
      s.group.rotation.y = Math.atan2(-dz, dx) + Math.sin(t * 0.9 + s.phase) * 0.08;
      s.tail.rotation.z = Math.PI / 2 + Math.sin(t * 2.2 + s.phase) * 0.12;
    }
  }

  /* ---------------- 地貌高程（真实 DEM 生成的低多边形沙盘地形） ---------------- */
  function terrainHeightAt(x, z) {
    var t = window.TERRAIN;
    if (!t || !t.h) return 0;
    var fx = (x - t.x0) / t.step;
    var fz = (z - t.z0) / t.step;
    if (fx < 0 || fz < 0 || fx > t.cols - 1 || fz > t.rows - 1) return 0;
    var ix = Math.floor(fx);
    var iz = Math.floor(fz);
    var tx = fx - ix;
    var tz = fz - iz;
    var ix1 = Math.min(t.cols - 1, ix + 1);
    var iz1 = Math.min(t.rows - 1, iz + 1);
    var h = t.h;
    var a = h[iz * t.cols + ix];
    var b = h[iz * t.cols + ix1];
    var c = h[iz1 * t.cols + ix];
    var d = h[iz1 * t.cols + ix1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }

  function terrainForestAt(x, z) {
    var t = window.TERRAIN;
    if (!t || !t.f) return 0;
    var fx = (x - t.x0) / t.step;
    var fz = (z - t.z0) / t.step;
    if (fx < 0 || fz < 0 || fx > t.cols - 1 || fz > t.rows - 1) return 0;
    var ix = Math.floor(fx);
    var iz = Math.floor(fz);
    var tx = fx - ix;
    var tz = fz - iz;
    var ix1 = Math.min(t.cols - 1, ix + 1);
    var iz1 = Math.min(t.rows - 1, iz + 1);
    var f = t.f;
    var a = f[iz * t.cols + ix];
    var b = f[iz * t.cols + ix1];
    var c = f[iz1 * t.cols + ix];
    var d = f[iz1 * t.cols + ix1];
    return ((a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz) / 255.0;
  }

  function buildTerrainMesh() {
    var t = window.TERRAIN;
    if (!t || !t.h) return;
    var cols = t.cols;
    var rows = t.rows;
    var step = t.step;
    var x0 = t.x0;
    var z0 = t.z0;
    var h = t.h;

    var cValley = new THREE.Color(0x0b2a1d);
    var cForest = new THREE.Color(0x14492b);
    var cHigh = new THREE.Color(0x236b43);
    var cRidge = new THREE.Color(0x5f8a6c);
    var cRock = new THREE.Color(0x515d54);
    var cCanopy = new THREE.Color(0x186b3a);
    var tmp = new THREE.Color();

    function colorAt(hh, x, z) {
      var n = smoothNoise2(x * 0.11 + 4.1, z * 0.11 - 2.3);
      var n2 = smoothNoise2(x * 0.45 - 8.0, z * 0.45 + 3.6);
      var t1 = Math.min(1, hh / 5.0);
      var t2 = Math.min(1, Math.max(0, (hh - 5.0) / 11.0));
      tmp.copy(cValley).lerp(cForest, t1);
      tmp.lerp(cHigh, t2);
      tmp.lerp(cRidge, smoothstepJS(0.72, 1.0, hh / 22.0) * 0.5);
      // Continuous forest canopy colour from the OSM woodland mask:
      // large contiguous green patches instead of scattered tree dots.
      var forest = terrainForestAt(x, z);
      tmp.lerp(cCanopy, smoothstepJS(0.18, 0.72, forest) * 0.86);
      // Steep slopes read as rocky / exposed faces.
      var sx = terrainHeightAt(x + 2, z) - terrainHeightAt(x - 2, z);
      var sz = terrainHeightAt(x, z + 2) - terrainHeightAt(x, z - 2);
      var slope = Math.hypot(sx, sz) / 4.0;
      tmp.lerp(cRock, smoothstepJS(0.42, 1.05, slope) * 0.68);
      var k = 0.74 + n * 0.26 + (n2 - 0.5) * 0.08;
      tmp.multiplyScalar(k);
      return tmp;
    }

    var positions = [];
    var colors = [];

    function pushVertex(x, y, z) {
      positions.push(x, y, z);
      var c = colorAt(y, x, z);
      colors.push(c.r, c.g, c.b);
    }

    for (var iz = 0; iz < rows - 1; iz++) {
      var za = z0 + iz * step;
      var zb = z0 + (iz + 1) * step;
      for (var ix = 0; ix < cols - 1; ix++) {
        var xa = x0 + ix * step;
        var xb = x0 + (ix + 1) * step;
        var hA = h[iz * cols + ix];
        var hB = h[iz * cols + ix + 1];
        var hC = h[(iz + 1) * cols + ix];
        var hD = h[(iz + 1) * cols + ix + 1];
        // triangle A-C-B (normal up)
        if (hA > 0.02 || hB > 0.02 || hC > 0.02) {
          pushVertex(xa, hA, za);
          pushVertex(xa, hC, zb);
          pushVertex(xb, hB, za);
        }
        // triangle B-C-D (normal up)
        if (hB > 0.02 || hC > 0.02 || hD > 0.02) {
          pushVertex(xb, hB, za);
          pushVertex(xa, hC, zb);
          pushVertex(xb, hD, zb);
        }
      }
    }

    if (!positions.length) return;
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    var mesh = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.95,
        metalness: 0.04,
        side: THREE.DoubleSide,
        flatShading: true,
        emissive: new THREE.Color(0x041618),
        emissiveIntensity: 0.25
      })
    );
    mesh.name = "terrain";
    mesh.renderOrder = -3;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    state.scene.add(mesh);
    state.terrainMesh = mesh;
  }

  /* ---------------- 绿地 / 植被底色 ---------------- */
  var GREEN_COLORS = {
    forest: 0x165a34,
    garden: 0x1c663a,
    grass: 0x1a6a3b,
    orchard: 0x206d3d,
    flower: 0x2a603f,
    park: 0x185e39
  };

  function buildGreenPatches(greens) {
    state.greenMats = [];
    (greens || []).forEach(function (g) {
      if (!g.poly || g.poly.length < 3) return;
      var mat = new THREE.MeshStandardMaterial({
        color: GREEN_COLORS[g.kind] || GREEN_COLORS.grass,
        roughness: 1,
        metalness: 0,
        transparent: true,
        opacity: g.kind === "flower" ? 0.85 : 0.8,
        depthWrite: false,
        side: THREE.DoubleSide,
        emissive: new THREE.Color(0x061c18),
        emissiveIntensity: 0.35
      });
      state.greenMats.push({ mat: mat, base: mat.color.clone() });
      var patch = new THREE.Mesh(new THREE.ShapeGeometry(makeShape(g.poly)), mat);
      patch.rotation.x = -Math.PI / 2;
      patch.position.y = 0.026;
      patch.renderOrder = -1;
      state.scene.add(patch);
    });
  }

  /* ---------------- 运动场 / 球场细节 ---------------- */
  function orientedRect(poly) {
    var cx = 0, cz = 0;
    poly.forEach(function (p) { cx += p[0]; cz += p[1]; });
    cx /= poly.length;
    cz /= poly.length;
    var sxx = 0, sxz = 0, szz = 0;
    poly.forEach(function (p) {
      var dx = p[0] - cx, dz = p[1] - cz;
      sxx += dx * dx; sxz += dx * dz; szz += dz * dz;
    });
    var angle = 0.5 * Math.atan2(2 * sxz, sxx - szz);
    function measure(a) {
      var ex = Math.cos(a), ez = Math.sin(a);
      var fx = -ez, fz = ex;
      var umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
      poly.forEach(function (p) {
        var dx = p[0] - cx, dz = p[1] - cz;
        var u = dx * ex + dz * ez;
        var v = dx * fx + dz * fz;
        if (u < umin) umin = u;
        if (u > umax) umax = u;
        if (v < vmin) vmin = v;
        if (v > vmax) vmax = v;
      });
      var midu = (umin + umax) / 2;
      var midv = (vmin + vmax) / 2;
      return {
        cx: cx + ex * midu + fx * midv,
        cz: cz + ez * midu + fz * midv,
        eL: [ex, ez], eW: [fx, fz],
        L: umax - umin, W: vmax - vmin,
        yaw: Math.atan2(-ez, ex)
      };
    }
    var box = measure(angle);
    if (box.W > box.L) box = measure(angle + Math.PI / 2);
    return box;
  }

  function bboxOf(poly) {
    var minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
    poly.forEach(function (p) {
      if (p[0] < minx) minx = p[0];
      if (p[0] > maxx) maxx = p[0];
      if (p[1] < minz) minz = p[1];
      if (p[1] > maxz) maxz = p[1];
    });
    return [minx, maxx, minz, maxz];
  }

  function boxToWorld(box, lx, lz) {
    return [
      box.cx + box.eL[0] * lx + box.eW[0] * lz,
      box.cz + box.eL[1] * lx + box.eW[1] * lz
    ];
  }

  function offsetClosedPoly(poly, dist) {
    var n = poly.length;
    var p0 = poly[0], p1 = poly[1];
    var dx0 = p1[0] - p0[0], dz0 = p1[1] - p0[1];
    var len0 = Math.hypot(dx0, dz0) || 1;
    var tx = -dz0 / len0, tz = dx0 / len0;
    var midx = (p0[0] + p1[0]) / 2 + tx * 0.03;
    var midz = (p0[1] + p1[1]) / 2 + tz * 0.03;
    var sign = pointInPoly(midx, midz, poly) ? -1 : 1;
    var out = [];
    for (var i = 0; i < n; i++) {
      var prev = poly[(i - 1 + n) % n];
      var cur = poly[i];
      var next = poly[(i + 1) % n];
      var d1x = cur[0] - prev[0], d1z = cur[1] - prev[1];
      var l1 = Math.hypot(d1x, d1z) || 1;
      var n1x = -d1z / l1 * sign, n1z = d1x / l1 * sign;
      var d2x = next[0] - cur[0], d2z = next[1] - cur[1];
      var l2 = Math.hypot(d2x, d2z) || 1;
      var n2x = -d2z / l2 * sign, n2z = d2x / l2 * sign;
      var mx = n1x + n2x, mz = n1z + n2z;
      var ml = Math.hypot(mx, mz);
      var ux, uz, scale;
      if (ml < 1e-4) {
        ux = n1x; uz = n1z; scale = dist;
      } else {
        ux = mx / ml; uz = mz / ml;
        var cosHalf = ux * n1x + uz * n1z;
        scale = dist / Math.max(0.4, cosHalf);
        if (Math.abs(scale) > Math.abs(dist) * 2.4) scale = dist * 2.4;
      }
      out.push([cur[0] + ux * scale, cur[1] + uz * scale]);
    }
    return out;
  }

  function buildSports(data) {
    var trackMat = new THREE.MeshStandardMaterial({
      color: 0x9c4734, roughness: 0.9, side: THREE.DoubleSide,
      transparent: true, opacity: 0.92,
      emissive: new THREE.Color(0x3a120a), emissiveIntensity: 0.5
    });
    var pitchMat = new THREE.MeshStandardMaterial({
      color: 0x1c6a3d, roughness: 1, side: THREE.DoubleSide,
      transparent: true, opacity: 0.95,
      emissive: new THREE.Color(0x06180f), emissiveIntensity: 0.35
    });

    var fieldLinePos = [];

    function pushFieldLine(ax, az, bx, bz, y) {
      fieldLinePos.push(ax, y, az, bx, y, bz);
    }
    function pushFieldLine3(ax, ay, az, bx, by, bz) {
      fieldLinePos.push(ax, ay, az, bx, by, bz);
    }

    (data.fields || []).forEach(function (f) {
      var edgeY = 0.062;
      if (f.poly && f.poly.length >= 3) {
        var track = new THREE.Mesh(new THREE.ShapeGeometry(makeShape(f.poly)), trackMat);
        track.rotation.x = -Math.PI / 2;
        track.position.y = 0.058;
        state.scene.add(track);

        var edgePts = f.poly.map(function (p) { return new THREE.Vector3(p[0], 0.071, p[1]); });
        state.scene.add(new THREE.LineLoop(
          new THREE.BufferGeometry().setFromPoints(edgePts),
          new THREE.LineBasicMaterial({ color: 0xffc4a4, transparent: true, opacity: 0.6 })
        ));

        if (f.inner && f.inner.length >= 3) {
          var innerPoly = new THREE.Mesh(new THREE.ShapeGeometry(makeShape(f.inner)), pitchMat);
          innerPoly.rotation.x = -Math.PI / 2;
          innerPoly.position.y = 0.064;
          state.scene.add(innerPoly);

          // 内场边缘 + 跑道分道线
          var ob = bboxOf(f.poly);
          var ib = bboxOf(f.inner);
          var gapX = ((ob[1] - ob[0]) - (ib[1] - ib[0])) / 2;
          var gapZ = ((ob[3] - ob[2]) - (ib[3] - ib[2])) / 2;
          var trackW = Math.max(0.8, (gapX + gapZ) / 2);
          var lanes = 8;
          for (var ln = 0; ln <= lanes; ln++) {
            var frac = ln / lanes;
            var offPoly = ln === 0 ? f.inner : offsetClosedPoly(f.inner, trackW * frac * 0.985);
            appendSegments(fieldLinePos, offPoly.map(function (p) { return [p[0], p[1]]; }), 0.073);
          }
        } else {
          var inner = new THREE.Mesh(new THREE.CircleGeometry(0.74, 48), pitchMat);
          inner.rotation.x = -Math.PI / 2;
          inner.scale.set(f.rx, f.rz, 1);
          inner.position.set(f.x, 0.064, f.z);
          state.scene.add(inner);
        }
      } else {
        var innerEllipse = new THREE.Mesh(new THREE.CircleGeometry(0.74, 48), pitchMat);
        innerEllipse.rotation.x = -Math.PI / 2;
        innerEllipse.scale.set(f.rx, f.rz, 1);
        innerEllipse.position.set(f.x, 0.06, f.z);
        state.scene.add(innerEllipse);
        var ring = new THREE.Mesh(new THREE.RingGeometry(0.74, 1, 48), trackMat);
        ring.rotation.x = -Math.PI / 2;
        ring.scale.set(f.rx, f.rz, 1);
        ring.position.set(f.x, 0.065, f.z);
        state.scene.add(ring);
      }
    });

    // 足球场标线
    (data.fields || []).forEach(function (f) {
      if (!f.poly || !f.inner || f.inner.length < 3) return;
      var ib = bboxOf(f.inner);
      var cx = (ib[0] + ib[1]) / 2;
      var cz = (ib[2] + ib[3]) / 2;
      var extentX = ib[1] - ib[0];
      var extentZ = ib[3] - ib[2];
      var longZ = extentZ >= extentX;
      var longExtent = longZ ? extentZ : extentX;
      var shortExtent = longZ ? extentX : extentZ;
      var scale = Math.min((longExtent - 1.4) / 15.79, (shortExtent - 0.7) / 10.23, 1.0);
      if (scale <= 0.3) return;
      var L = 105 * scale;   // scene units per meter along the pitch
      var W = 68 * scale;
      var y = 0.074;
      function pt(sx, sl) {
        // sx: across width, sl: along length
        return longZ ? [cx + sx, cz + sl] : [cx + sl, cz + sx];
      }
      function ln(sx1, sl1, sx2, sl2) {
        var a = pt(sx1, sl1), b = pt(sx2, sl2);
        pushFieldLine(a[0], a[1], b[0], b[1], y);
      }
      var hw = W / 2, hl = L / 2;
      ln(-hw, -hl, hw, -hl); ln(-hw, hl, hw, hl);
      ln(-hw, -hl, -hw, hl); ln(hw, -hl, hw, hl);
      ln(-hw, 0, hw, 0);
      // center circle
      var centerR = 9.15 * scale;
      var prevC = null;
      for (var ci = 0; ci <= 28; ci++) {
        var ang = ci / 28 * Math.PI * 2;
        var sx = Math.cos(ang) * centerR, sl = Math.sin(ang) * centerR;
        var cp = pt(sx, sl);
        if (prevC) pushFieldLine(prevC[0], prevC[1], cp[0], cp[1], y);
        prevC = cp;
      }
      // penalty & goal boxes + spots + arcs
      var boxD = 16.5 * scale, boxHW = 20.15 * scale;
      var goalD = 5.5 * scale, goalHW = 9.16 * scale;
      var spotD = 11 * scale;
      [1, -1].forEach(function (s) {
        var goalLine = s * hl;
        var boxLine = s * (hl - boxD);
        var goalLine2 = s * (hl - goalD);
        ln(-boxHW, goalLine, -boxHW, boxLine);
        ln(boxHW, goalLine, boxHW, boxLine);
        ln(-boxHW, boxLine, boxHW, boxLine);
        ln(-goalHW, goalLine, -goalHW, goalLine2);
        ln(goalHW, goalLine, goalHW, goalLine2);
        ln(-goalHW, goalLine2, goalHW, goalLine2);
        var sp = pt(0, s * (hl - spotD));
        var arcR = 9.15 * scale;
        var latMax = Math.sqrt(Math.max(0, arcR * arcR - (boxD - spotD) * (boxD - spotD)));
        var prevA = null;
        for (var ai = 0; ai <= 12; ai++) {
          var lat = -latMax + (latMax * 2) * ai / 12;
          var lcoord = s * (hl - spotD) - s * Math.sqrt(Math.max(0, arcR * arcR - lat * lat));
          var ap = pt(lat, lcoord);
          if (prevA) pushFieldLine(prevA[0], prevA[1], ap[0], ap[1], y);
          prevA = ap;
        }
        // 3D goal frame
        var goalHWu = 3.66 * scale;
        var goalH = 0.367;
        var gA = pt(-goalHWu, s * hl), gB = pt(goalHWu, s * hl);
        var gA2 = pt(-goalHWu, s * (hl - 0.9 * scale)), gB2 = pt(goalHWu, s * (hl - 0.9 * scale));
        pushFieldLine3(gA[0], 0.066, gA[1], gA[0], 0.066 + goalH, gA[1]);
        pushFieldLine3(gB[0], 0.066, gB[1], gB[0], 0.066 + goalH, gB[1]);
        pushFieldLine3(gA[0], 0.066 + goalH, gA[1], gB[0], 0.066 + goalH, gB[1]);
        pushFieldLine3(gA[0], 0.066 + goalH, gA[1], gA2[0], 0.066 + goalH, gA2[1]);
        pushFieldLine3(gB[0], 0.066 + goalH, gB[1], gB2[0], 0.066 + goalH, gB2[1]);
        pushFieldLine3(gA2[0], 0.066 + goalH, gA2[1], gB2[0], 0.066 + goalH, gB2[1]);
      });
    });

    if (fieldLinePos.length) {
      var fieldGeo = new THREE.BufferGeometry();
      fieldGeo.setAttribute("position", new THREE.Float32BufferAttribute(fieldLinePos, 3));
      var fieldLines = new THREE.LineSegments(
        fieldGeo,
        new THREE.LineBasicMaterial({ color: 0xf3f5ee, transparent: true, opacity: 0.68, depthWrite: false })
      );
      fieldLines.renderOrder = 4;
      state.scene.add(fieldLines);
    }

    // ---------------- 球场 ----------------
    var COURT_COLORS = {
      basketball: 0x7b4132,
      tennis: 0x1f6650,
      volleyball: 0x2b5b76,
      soccer: 0x1b5c37,
      badminton: 0x31574c
    };
    var courtMats = {};
    Object.keys(COURT_COLORS).forEach(function (sport) {
      courtMats[sport] = new THREE.MeshStandardMaterial({
        color: COURT_COLORS[sport], roughness: 0.9, transparent: true, opacity: 0.92,
        depthWrite: false, side: THREE.DoubleSide,
        emissive: new THREE.Color(COURT_COLORS[sport]), emissiveIntensity: 0.12
      });
    });

    var courtLinePos = [];
    var hoopPoles = [], hoopBoards = [], hoopRings = [];
    var netBodies = [], netTapes = [];
    var upQ = new THREE.Quaternion();
    var tiltQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);

    function cLine(box, x1, z1, x2, z2) {
      var a = boxToWorld(box, x1, z1);
      var b = boxToWorld(box, x2, z2);
      courtLinePos.push(a[0], 0.078, a[1], b[0], 0.078, b[1]);
    }
    function cRect(box, x0, z0, x1, z1) {
      cLine(box, x0, z0, x1, z0);
      cLine(box, x1, z0, x1, z1);
      cLine(box, x1, z1, x0, z1);
      cLine(box, x0, z1, x0, z0);
    }
    function cEllipse(box, cx, cz, rx, rz, seg) {
      var prev = null;
      for (var i = 0; i <= seg; i++) {
        var a = i / seg * Math.PI * 2;
        var px = cx + Math.cos(a) * rx;
        var pz = cz + Math.sin(a) * rz;
        var w = boxToWorld(box, px, pz);
        if (prev) courtLinePos.push(prev[0], 0.078, prev[1], w[0], 0.078, w[1]);
        prev = w;
      }
    }

    function matAt(box, lx, ly, lz, yaw, scaleX, scaleY, scaleZ, extraQ) {
      var w = boxToWorld(box, lx, lz);
      var q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      if (extraQ) q.multiply(extraQ);
      return new THREE.Matrix4().compose(
        new THREE.Vector3(w[0], ly, w[1]), q, new THREE.Vector3(scaleX, scaleY, scaleZ)
      );
    }

    (data.courts || []).forEach(function (c) {
      if (!c.poly || c.poly.length < 3) return;
      var sport = c.sport || "basketball";
      var mat = courtMats[sport] || courtMats.basketball;
      var fill = new THREE.Mesh(new THREE.ShapeGeometry(makeShape(c.poly)), mat);
      fill.rotation.x = -Math.PI / 2;
      fill.position.y = 0.054;
      state.scene.add(fill);

      var box = orientedRect(c.poly);
      var L = box.L, W = box.W;
      var yaw = box.yaw;

      if (sport === "basketball") {
        var u = L / 28, v = W / 15;
        var rectL = 13.9 * u, rectW = 7.4 * v;
        cRect(box, -rectL, -rectW, rectL, rectW);
        cLine(box, 0, -rectW, 0, rectW);
        cEllipse(box, 0, 0, 1.8 * u, 1.8 * v, 24);
        [1, -1].forEach(function (s) {
          var ftX = s * (14 - 5.8) * u;
          var baseX = s * 13.9 * u;
          cLine(box, ftX, -2.45 * v, ftX, 2.45 * v);
          cLine(box, ftX, -2.45 * v, baseX, -2.45 * v);
          cLine(box, ftX, 2.45 * v, baseX, 2.45 * v);
          cEllipse(box, ftX, 0, 1.8 * u, 1.8 * v, 20);
          var hoopX = s * (14 - 1.575) * u;
          var cornerZ = 6.6 * v;
          var threeR = 6.75 * u;
          var b = Math.asin(Math.min(1, (6.6 * v) / threeR));
          var cornerX = (14 - 1.575) * u - Math.cos(b) * threeR;
          cLine(box, s * 13.9 * u, -cornerZ, s * cornerX, -cornerZ);
          cLine(box, s * 13.9 * u, cornerZ, s * cornerX, cornerZ);
          var prevP = null;
          for (var ai = 0; ai <= 16; ai++) {
            var a = Math.PI - b + (2 * b) * ai / 16;
            var px = s * (hoopX + Math.cos(a) * threeR);
            var pz = Math.sin(a) * threeR;
            var wp = boxToWorld(box, px, pz);
            if (prevP) courtLinePos.push(prevP[0], 0.078, prevP[1], wp[0], 0.078, wp[1]);
            prevP = wp;
          }
          // 3D hoop: pole + backboard + ring
          var boardX = s * (14 - 1.2) * u;
          var rimX = s * (14 - 1.575) * u;
          hoopPoles.push(matAt(box, boardX + s * 0.05 * u, 0.054 + 0.23, 0, yaw, 1, 0.46, 1));
          hoopBoards.push(matAt(box, boardX, 0.054 + 0.44, 0, yaw, 0.014, 0.16, 0.27));
          hoopRings.push(matAt(box, rimX, 0.054 + 0.455, 0, yaw, 1, 1, 1, tiltQ));
        });
      } else if (sport === "tennis") {
        var ut = L / 23.77, vt = W / 10.97;
        var hl = 11.82 * ut, hw = 5.38 * vt;
        cRect(box, -hl, -hw, hl, hw);
        var sg = 4.115 * vt;
        cLine(box, -hl, -sg, hl, -sg);
        cLine(box, -hl, sg, hl, sg);
        var sv = 6.4 * ut;
        cLine(box, -sv, -sg, -sv, sg);
        cLine(box, sv, -sg, sv, sg);
        cLine(box, -sv, 0, sv, 0);
        cLine(box, 0, -hw, 0, hw);
        cLine(box, -hl, -0.12 * vt, -hl, 0.12 * vt);
        cLine(box, hl, -0.12 * vt, hl, 0.12 * vt);
        var netH = 0.9 / METERS_PER_UNIT;
        var netW = W - 0.18;
        netBodies.push(matAt(box, 0, 0.058 + netH / 2, 0, yaw, 0.016, netH, netW));
        netTapes.push(matAt(box, 0, 0.058 + netH, 0, yaw, 0.024, 0.022, netW));
      } else if (sport === "volleyball") {
        var uv = L / 18, vv = W / 9;
        var hlV = 8.9 * uv, hwV = 4.42 * vv;
        cRect(box, -hlV, -hwV, hlV, hwV);
        cLine(box, 0, -hwV, 0, hwV);
        cLine(box, -3 * uv, -hwV, -3 * uv, hwV);
        cLine(box, 3 * uv, -hwV, 3 * uv, hwV);
        var netVH = 2.43 / METERS_PER_UNIT;
        var netVW = W - 0.3;
        netBodies.push(matAt(box, 0, 0.058 + netVH / 2, 0, yaw, 0.016, netVH, netVW));
        netTapes.push(matAt(box, 0, 0.058 + netVH, 0, yaw, 0.026, 0.022, netVW));
      } else if (sport === "soccer") {
        var rectLS = L / 2 - 0.08, rectWS = W / 2 - 0.08;
        cRect(box, -rectLS, -rectWS, rectLS, rectWS);
        cLine(box, 0, -rectWS, 0, rectWS);
        cEllipse(box, 0, 0, rectWS * 0.28, rectWS * 0.28, 18);
        [1, -1].forEach(function (s) {
          var bx = s * (L / 2 - Math.min(0.32, L * 0.16));
          var bw = rectWS * 0.52;
          cLine(box, bx, -bw, bx, bw);
        });
      }
    });

    if (courtLinePos.length) {
      var cGeo = new THREE.BufferGeometry();
      cGeo.setAttribute("position", new THREE.Float32BufferAttribute(courtLinePos, 3));
      var cLines = new THREE.LineSegments(
        cGeo,
        new THREE.LineBasicMaterial({ color: 0xf4f4ea, transparent: true, opacity: 0.78, depthWrite: false })
      );
      cLines.renderOrder = 5;
      state.scene.add(cLines);
    }

    // hoop / net 实例化渲染
    if (hoopPoles.length) {
      var poleGeo = new THREE.CylinderGeometry(0.014, 0.016, 1, 5);
      var poleMesh = new THREE.InstancedMesh(
        poleGeo,
        new THREE.MeshStandardMaterial({ color: 0x343b3e, roughness: 0.6, metalness: 0.4 }),
        hoopPoles.length
      );
      for (var hp = 0; hp < hoopPoles.length; hp++) poleMesh.setMatrixAt(hp, hoopPoles[hp]);
      poleMesh.instanceMatrix.needsUpdate = true;
      poleMesh.frustumCulled = false;
      state.scene.add(poleMesh);

      var boardMesh = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({ color: 0xe9efef, roughness: 0.5, metalness: 0.05 }),
        hoopBoards.length
      );
      for (var hb = 0; hb < hoopBoards.length; hb++) boardMesh.setMatrixAt(hb, hoopBoards[hb]);
      boardMesh.instanceMatrix.needsUpdate = true;
      boardMesh.frustumCulled = false;
      state.scene.add(boardMesh);

      var ringMesh = new THREE.InstancedMesh(
        new THREE.TorusGeometry(0.036, 0.008, 4, 10),
        new THREE.MeshStandardMaterial({
          color: 0xff7a33, roughness: 0.4, metalness: 0.3,
          emissive: new THREE.Color(0x6a2a0c), emissiveIntensity: 0.5
        }),
        hoopRings.length
      );
      for (var hr = 0; hr < hoopRings.length; hr++) ringMesh.setMatrixAt(hr, hoopRings[hr]);
      ringMesh.instanceMatrix.needsUpdate = true;
      ringMesh.frustumCulled = false;
      state.scene.add(ringMesh);
    }
    if (netBodies.length) {
      var netMesh = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({
          color: 0x1a2528, roughness: 0.8, transparent: true, opacity: 0.72, depthWrite: false
        }),
        netBodies.length
      );
      for (var nb = 0; nb < netBodies.length; nb++) netMesh.setMatrixAt(nb, netBodies[nb]);
      netMesh.instanceMatrix.needsUpdate = true;
      netMesh.frustumCulled = false;
      netMesh.renderOrder = 3;
      state.scene.add(netMesh);

      var tapeMesh = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({
          color: 0xf2f4ee, roughness: 0.6, emissive: new THREE.Color(0x555a55), emissiveIntensity: 0.3
        }),
        netTapes.length
      );
      for (var nt = 0; nt < netTapes.length; nt++) tapeMesh.setMatrixAt(nt, netTapes[nt]);
      tapeMesh.instanceMatrix.needsUpdate = true;
      tapeMesh.frustumCulled = false;
      tapeMesh.renderOrder = 4;
      state.scene.add(tapeMesh);
    }
  }

  /* ---------------- 小巨蛋：半椭圆穹顶建筑 ---------------- */
  function buildXiaoJudan(b, hUnits) {
    var lakes = (window.CAMPUS && window.CAMPUS.lakes) || [];
    var target = null;
    for (var li = 0; li < lakes.length; li++) {
      if (lakes[li].name === "芙蓉湖" && li > 0) { target = lakes[li]; break; }
    }
    if (!target) target = { x: 60.4, z: 40.9 };
    var baseX = b.x, baseZ = b.z;
    var dx = target.x - baseX, dz = target.z - baseZ;
    var dl = Math.hypot(dx, dz) || 1;
    dx /= dl; dz /= dl;
    var eB = [dx, dz];          // 朝向湖面的半椭圆鼓出方向
    var eC = [-dz, dx];         // 弦（平直背面）方向
    var rx = 3.2;              // 弦向半轴（约 21m）
    var rz = 3.0;              // 鼓出方向半轴（约 20m）
    var cx = baseX - eB[0] * 0.15;
    var cz = baseZ - eB[1] * 0.15;
    var baseH = 0.45;
    var roofH = Math.max(1.2, hUnits - baseH + 0.1);
    var segs = 28;

    function localPoint(theta, t) {
      var X = rx * Math.cos(theta) * t;
      var Z = rz * Math.sin(theta) * t;
      return [cx + eC[0] * X + eB[0] * Z, cz + eC[1] * X + eB[1] * Z];
    }
    function domeY(t) {
      return baseH + roofH * Math.sqrt(Math.max(0, 1 - t * t));
    }
    function domePoint(theta, t) {
      var p = localPoint(theta, t);
      return [p[0], domeY(t), p[1]];
    }

    var wallBase = new THREE.Color(0xd2cabd);
    var roofDark = new THREE.Color(0x8a2418);
    var roofLight = new THREE.Color(0xb4432c);
    var faceCol = new THREE.Color(0x708891);
    var positions = [];
    var colors = [];

    function pushVert(p, c) {
      positions.push(p[0], p[1], p[2]);
      colors.push(c.r, c.g, c.b);
    }
    function pushTri(p1, p2, p3, c1, c2, c3) {
      pushVert(p1, c1); pushVert(p2, c2); pushVert(p3, c3);
    }
    function pushQuad(p1, p2, p3, p4, c1, c2, c3, c4) {
      pushTri(p1, p2, p3, c1, c2, c3);
      pushTri(p1, p3, p4, c1, c3, c4);
    }

    // 1) 基座外墙（半椭圆边界一周，含背面弦墙）
    var ring = [];
    for (var s = 0; s <= segs; s++) ring.push(localPoint(Math.PI * s / segs, 1));
    for (var i = 0; i < ring.length; i++) {
      var a = ring[i];
      var nb = ring[(i + 1) % ring.length];
      var a0 = [a[0], 0.004, a[1]], a1 = [a[0], baseH, a[1]];
      var b0 = [nb[0], 0.004, nb[1]], b1 = [nb[0], baseH, nb[1]];
      var shade = 0.88 + 0.12 * smoothNoise2(a[0] * 0.7 + 1.3, a[1] * 0.7 - 2.1);
      var wc = wallBase.clone().multiplyScalar(shade);
      pushQuad(a0, b0, b1, a1, wc, wc, wc, wc);
    }

    // 2) 半椭球穹顶屋面
    var ringsN = 8;
    var centerP = domePoint(0, 0);
    var centerC = roofLight.clone();
    for (var ti = 0; ti < segs; ti++) {
      var th1 = Math.PI * ti / segs;
      var th2 = Math.PI * (ti + 1) / segs;
      var p1 = domePoint(th1, 1 / ringsN);
      var p2 = domePoint(th2, 1 / ringsN);
      var cEdge = roofDark.clone().lerp(roofLight, 1 - 1 / ringsN);
      pushTri(centerP, p1, p2, centerC, cEdge, cEdge);
    }
    for (var rj = 1; rj < ringsN; rj++) {
      var t0 = rj / ringsN;
      var t1 = (rj + 1) / ringsN;
      var c0 = roofDark.clone().lerp(roofLight, 1 - t0);
      var c1 = roofDark.clone().lerp(roofLight, 1 - t1);
      for (var si = 0; si < segs; si++) {
        var aTh = Math.PI * si / segs;
        var bTh = Math.PI * (si + 1) / segs;
        var q1 = domePoint(aTh, t0);
        var q2 = domePoint(bTh, t0);
        var q3 = domePoint(bTh, t1);
        var q4 = domePoint(aTh, t1);
        pushQuad(q1, q2, q3, q4, c0, c0, c1, c1);
      }
    }

    // 3) 平直背面的半椭圆端面（朝广场一侧）
    var faceShape = new THREE.Shape();
    faceShape.moveTo(-rx, 0);
    faceShape.lineTo(rx, 0);
    faceShape.lineTo(rx, baseH);
    for (var fk = 0; fk <= 24; fk++) {
      var th = Math.PI * fk / 24;
      faceShape.lineTo(rx * Math.cos(th), baseH + roofH * Math.sin(th));
    }
    faceShape.closePath();
    var faceGeo = new THREE.ShapeGeometry(faceShape);
    var fpos = faceGeo.getAttribute("position");
    for (var fi = 0; fi < fpos.count; fi++) {
      var lx = fpos.getX(fi);
      var ly = fpos.getY(fi);
      var wx = cx + eC[0] * lx;
      var wz = cz + eC[1] * lx;
      pushVert([wx, ly, wz], faceCol);
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    var mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.82,
      metalness: 0.03,
      transparent: true,
      opacity: 0.96,
      depthWrite: true,
      emissive: new THREE.Color(BASE_EMISSIVE),
      emissiveIntensity: 0.15,
      side: THREE.DoubleSide
    });
    var mesh = new THREE.Mesh(geo, mat);
    mesh.userData.building = b;
    mesh.castShadow = true;
    state.scene.add(mesh);

    // 轮廓线 / 肋线
    var edgePts = [];
    function addEdge(p, q) {
      edgePts.push(new THREE.Vector3(p[0], p[1], p[2]), new THREE.Vector3(q[0], q[1], q[2]));
    }
    for (var ri = 0; ri < segs; ri++) {
      var rA = localPoint(Math.PI * ri / segs, 1);
      var rB = localPoint(Math.PI * (ri + 1) / segs, 1);
      addEdge([rA[0], 0.012, rA[1]], [rB[0], 0.012, rB[1]]);
      addEdge([rA[0], baseH + 0.006, rA[1]], [rB[0], baseH + 0.006, rB[1]]);
    }
    var chordA = localPoint(0, 1), chordB = localPoint(Math.PI, 1);
    addEdge([chordA[0], 0.012, chordA[1]], [chordB[0], 0.012, chordB[1]]);
    var apex = [cx, baseH + roofH, cz];
    for (var rib = 0; rib <= 4; rib++) {
      var ribTh = Math.PI * rib / 4;
      var rp = localPoint(ribTh, 1);
      addEdge(apex, [rp[0], baseH + 0.006, rp[1]]);
    }
    var prevArch = null;
    for (var ai = 0; ai <= 24; ai++) {
      var ath = Math.PI * ai / 24;
      var ax = cx + eC[0] * (rx * Math.cos(ath));
      var az = cz + eC[1] * (rx * Math.cos(ath));
      var ay = baseH + roofH * Math.sin(ath);
      if (prevArch) addEdge(prevArch, [ax, ay, az]);
      prevArch = [ax, ay, az];
    }
    var edges = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(edgePts),
      new THREE.LineBasicMaterial({ color: 0x9fd8e8, transparent: true, opacity: 0.55 })
    );
    mesh.add(edges);

    // 半椭圆底面轮廓（用于楼板与包围盒）
    var footPoly = [];
    for (var fpI = 0; fpI <= segs; fpI++) {
      var fpp = localPoint(Math.PI * fpI / segs, 1);
      footPoly.push([fpp[0], fpp[1]]);
    }
    var floors = [];
    var floorMat = new THREE.MeshStandardMaterial({
      color: 0x9fc3c9,
      roughness: 0.7,
      metalness: 0.1,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    var floorStep = 4 / METERS_PER_UNIT;
    for (var fy = floorStep; fy < hUnits - 0.05; fy += floorStep) {
      var slab = new THREE.Mesh(new THREE.ShapeGeometry(makeShape(footPoly)), floorMat);
      slab.rotation.x = -Math.PI / 2;
      slab.position.y = fy;
      state.scene.add(slab);
      floors.push(slab);
    }

    // 更新锚点与包围盒（半椭圆质心距弦 4rz/(3π)）
    var newX = cx + eB[0] * (4 * rz / (3 * Math.PI));
    var newZ = cz + eB[1] * (4 * rz / (3 * Math.PI));
    var xs = footPoly.map(function (p) { return p[0]; });
    var zs = footPoly.map(function (p) { return p[1]; });
    b.x = newX;
    b.z = newZ;
    b.w = Math.round((Math.max.apply(null, xs) - Math.min.apply(null, xs)) * 10) / 10;
    b.d = Math.round((Math.max.apply(null, zs) - Math.min.apply(null, zs)) * 10) / 10;
    b.desc = "芙蓉湖东岸的半椭圆形穹顶建筑，常举办演出和活动。";

    var el = document.createElement("div");
    el.className = "building-label";
    el.textContent = b.name;
    var label = new THREE.CSS2DObject(el);
    label.position.set(b.x, hUnits + 1.2, b.z);
    state.scene.add(label);

    state.entries.push({
      building: b,
      mesh: mesh,
      roof: null,
      edges: edges,
      floors: floors,
      label: label,
      footprint: true,
      categoryVisible: true
    });
  }

  /* ---------------- 空地补充：停车场 + 口袋绿地 ---------------- */
  function buildCampusFill(data) {
    state.parkingLots = [];
    state.fillBlockers = [];
    state.parkingLines = [];
    var rand = mulberry32(20261217);

    var rects = [];
    (data.buildings || []).forEach(function (b) {
      rects.push([b.x - b.w / 2 - 0.9, b.x + b.w / 2 + 0.9, b.z - b.d / 2 - 0.9, b.z + b.d / 2 + 0.9]);
    });
    (window.FOOTPRINTS || []).forEach(function (g) {
      if (!g.poly) return;
      var bb = bboxOf(g.poly);
      rects.push([bb[0] - 0.7, bb[1] + 0.7, bb[2] - 0.7, bb[3] + 0.7]);
    });
    var featureRects = [];
    (data.fields || []).forEach(function (f) {
      if (!f.poly) return;
      var bb = bboxOf(f.poly);
      featureRects.push([bb[0] - 0.8, bb[1] + 0.8, bb[2] - 0.8, bb[3] + 0.8]);
    });
    (data.courts || []).forEach(function (c) {
      if (!c.poly) return;
      var bb = bboxOf(c.poly);
      featureRects.push([bb[0] - 0.8, bb[1] + 0.8, bb[2] - 0.8, bb[3] + 0.8]);
    });
    var lakeItems = (data.lakes || []).filter(function (l) { return l.poly && l.poly.length >= 3; }).map(function (l) {
      var bb = bboxOf(l.poly);
      return { poly: l.poly, bb: bb };
    });
    var greenItems = (data.greens || []).filter(function (g) { return g.poly && g.poly.length >= 3; }).map(function (g) {
      return { poly: g.poly, bb: bboxOf(g.poly) };
    });
    var roadSegs = [];
    (data.roads || []).forEach(function (r) {
      if (!r.pts || r.pts.length < 2) return;
      var half = (r.w || 1) / 2 + 0.95;
      for (var i = 0; i < r.pts.length - 1; i++) {
        roadSegs.push([r.pts[i][0], r.pts[i][1], r.pts[i + 1][0], r.pts[i + 1][1], half]);
      }
    });

    function inRect(x, z, rc) {
      return x > rc[0] && x < rc[1] && z > rc[2] && z < rc[3];
    }
    function isFree(x, z) {
      if (x < GROUND_X0 + 10 || x > GROUND_X1 - 10 || z < GROUND_Z0 + 10 || z > GROUND_Z1 - 10) return false;
      if (terrainHeightAt(x, z) > 0.12) return false;
      for (var i = 0; i < rects.length; i++) if (inRect(x, z, rects[i])) return false;
      for (var j = 0; j < featureRects.length; j++) if (inRect(x, z, featureRects[j])) return false;
      for (var k = 0; k < state.fillBlockers.length; k++) if (inRect(x, z, state.fillBlockers[k])) return false;
      for (var l = 0; l < lakeItems.length; l++) {
        var li = lakeItems[l];
        if (x > li.bb[0] && x < li.bb[1] && z > li.bb[2] && z < li.bb[3] && pointInPoly(x, z, li.poly)) return false;
      }
      for (var g = 0; g < greenItems.length; g++) {
        var gi = greenItems[g];
        if (x > gi.bb[0] && x < gi.bb[1] && z > gi.bb[2] && z < gi.bb[3] && pointInPoly(x, z, gi.poly)) return false;
      }
      for (var s = 0; s < roadSegs.length; s++) {
        var rs = roadSegs[s];
        if (x > Math.min(rs[0], rs[2]) - rs[4] && x < Math.max(rs[0], rs[2]) + rs[4] &&
            z > Math.min(rs[1], rs[3]) - rs[4] && z < Math.max(rs[1], rs[3]) + rs[4]) {
          if (distanceToSegment(x, z, rs[0], rs[1], rs[2], rs[3]) < rs[4]) return false;
        }
      }
      return true;
    }

    function rectFree(cx, cz, w, d) {
      for (var ix = 0; ix <= 4; ix++) {
        for (var iz = 0; iz <= 3; iz++) {
          var px = cx + (ix / 4 - 0.5) * w;
          var pz = cz + (iz / 3 - 0.5) * d;
          if (!isFree(px, pz)) return false;
        }
      }
      return true;
    }

    // 1) 停车场
    var asphaltMat = new THREE.MeshStandardMaterial({
      color: 0x1b1f22, roughness: 0.92, metalness: 0.08,
      transparent: true, opacity: 0.96, depthWrite: false, side: THREE.DoubleSide,
      emissive: new THREE.Color(0x050607), emissiveIntensity: 0.25
    });

    var lotTarget = 7;
    var lotTries = 0;
    while (state.parkingLots.length < lotTarget && lotTries < 900) {
      lotTries++;
      var lw = 7.5 + rand() * 4.5;
      var ld = 3.3 + rand() * 1.5;
      if (rand() < 0.35) { var tt = lw; lw = ld; ld = tt; }
      var lcx = -210 + rand() * 360;
      var lcz = -125 + rand() * 255;
      if (!rectFree(lcx, lcz, lw, ld)) continue;

      var lot = { x: lcx, z: lcz, w: lw, d: ld, spots: [] };
      var x0 = lcx - lw / 2, x1 = lcx + lw / 2, z0 = lcz - ld / 2, z1 = lcz + ld / 2;
      var fill = new THREE.Mesh(new THREE.ShapeGeometry(makeShape([[x0, z0], [x1, z0], [x1, z1], [x0, z1]])), asphaltMat);
      fill.rotation.x = -Math.PI / 2;
      fill.position.y = 0.050;
      fill.renderOrder = 1;
      state.scene.add(fill);

      var stallW = 0.44, stallD = 0.95;
      var lines = state.parkingLines;
      function pline(ax, az, bx, bz) {
        lines.push(ax, 0.059, az, bx, 0.059, bz);
      }
      if (lw >= ld) {
        var n = Math.max(2, Math.floor((lw - 0.5) / stallW));
        var startX = lcx - (n * stallW) / 2;
        for (var k = 0; k <= n; k++) {
          var lx = startX + k * stallW;
          pline(lx, z0 + 0.15, lx, z0 + 0.15 + stallD);
          pline(lx, z1 - 0.15, lx, z1 - 0.15 - stallD);
        }
        for (var k2 = 0; k2 < n; k2++) {
          var sx = startX + (k2 + 0.5) * stallW;
          lot.spots.push({ x: sx, z: z0 + 0.15 + stallD / 2, yaw: Math.PI / 2 });
          lot.spots.push({ x: sx, z: z1 - 0.15 - stallD / 2, yaw: -Math.PI / 2 });
        }
      } else {
        var n2 = Math.max(2, Math.floor((ld - 0.5) / stallW));
        var startZ = lcz - (n2 * stallW) / 2;
        for (var k3 = 0; k3 <= n2; k3++) {
          var lz = startZ + k3 * stallW;
          pline(x0 + 0.15, lz, x0 + 0.15 + stallD, lz);
          pline(x1 - 0.15, lz, x1 - 0.15 - stallD, lz);
        }
        for (var k4 = 0; k4 < n2; k4++) {
          var sz = startZ + (k4 + 0.5) * stallW;
          lot.spots.push({ x: x0 + 0.15 + stallD / 2, z: sz, yaw: 0 });
          lot.spots.push({ x: x1 - 0.15 - stallD / 2, z: sz, yaw: Math.PI });
        }
      }
      state.parkingLots.push(lot);
      var blk = [x0 - 0.5, x1 + 0.5, z0 - 0.5, z1 + 0.5];
      state.fillBlockers.push(blk);
      greenItems.push({ poly: [[x0 - 0.5, z0 - 0.5], [x1 + 0.5, z0 - 0.5], [x1 + 0.5, z1 + 0.5], [x0 - 0.5, z1 + 0.5]], bb: blk });
    }

    if (state.parkingLines.length) {
      var pgeo = new THREE.BufferGeometry();
      pgeo.setAttribute("position", new THREE.Float32BufferAttribute(state.parkingLines, 3));
      var plines = new THREE.LineSegments(
        pgeo,
        new THREE.LineBasicMaterial({ color: 0xdde4e4, transparent: true, opacity: 0.42, depthWrite: false })
      );
      plines.renderOrder = 4;
      state.scene.add(plines);
    }

    // 2) 口袋绿地（草地/小花园），同时加入 data.greens 让后续植被采样覆盖
    var parkTarget = 12;
    var parkAdded = 0;
    var parkTries = 0;
    while (parkAdded < parkTarget && parkTries < 1200) {
      parkTries++;
      var pcx = -210 + rand() * 360;
      var pcz = -125 + rand() * 255;
      var pr = 1.3 + rand() * 1.9;
      var pr2 = pr * (0.65 + rand() * 0.45);
      var pang = rand() * Math.PI;
      var ca = Math.cos(pang), sa = Math.sin(pang);
      var ok = isFree(pcx, pcz);
      if (!ok) continue;
      var pts = [];
      for (var pi = 0; pi < 18 && ok; pi++) {
        var a = pi / 18 * Math.PI * 2;
        var rr = 0.86 + 0.14 * Math.sin(a * 3 + parkAdded);
        var lx2 = Math.cos(a) * pr * rr;
        var lz2 = Math.sin(a) * pr2 * rr;
        var wx2 = pcx + lx2 * ca - lz2 * sa;
        var wz2 = pcz + lx2 * sa + lz2 * ca;
        if (!isFree(wx2, wz2)) ok = false;
        pts.push([Math.round(wx2 * 10) / 10, Math.round(wz2 * 10) / 10]);
      }
      if (!ok) continue;
      var areaM2 = 0;
      for (var ai = 0; ai < pts.length; ai++) {
        var q1 = pts[ai], q2 = pts[(ai + 1) % pts.length];
        areaM2 += q1[0] * q2[1] - q2[0] * q1[1];
      }
      areaM2 = Math.abs(areaM2) / 2 * METERS_PER_UNIT * METERS_PER_UNIT;
      var kind = rand() < 0.55 ? "grass" : "garden";
      var green = { kind: kind, poly: pts, area: Math.round(areaM2) };
      data.greens.push(green);
      greenItems.push({ poly: pts, bb: bboxOf(pts) });
      parkAdded++;
    }
  }

  /* ---------------- 车辆与行人 ---------------- */
  function buildTraffic(data) {
    if (!data || !data.roads) return;
    var rand = mulberry32(20261218);

    function makePath(pts, reverse) {
      if (!pts || pts.length < 2) return null;
      var arr = pts.map(function (p) { return [p[0], p[1]]; });
      if (reverse) arr.reverse();
      var cum = [0];
      var total = 0;
      for (var i = 0; i < arr.length - 1; i++) {
        total += Math.hypot(arr[i + 1][0] - arr[i][0], arr[i + 1][1] - arr[i][1]);
        cum.push(total);
      }
      if (total < 3.5) return null;
      return { pts: arr, cum: cum, total: total };
    }

    function samplePath(path, s) {
      var total = path.total;
      s = ((s % total) + total) % total;
      var cum = path.cum;
      var lo = 0, hi = cum.length - 1;
      while (lo < hi - 1) {
        var mid = (lo + hi) >> 1;
        if (cum[mid] <= s) lo = mid; else hi = mid;
      }
      var segLen = cum[lo + 1] - cum[lo] || 1;
      var t = (s - cum[lo]) / segLen;
      var a = path.pts[lo], b = path.pts[lo + 1];
      return {
        x: a[0] + (b[0] - a[0]) * t,
        z: a[1] + (b[1] - a[1]) * t,
        tx: (b[0] - a[0]) / segLen,
        tz: (b[1] - a[1]) / segLen
      };
    }

    var carPaths = [], bikePaths = [], walkPaths = [];
    (data.roads || []).forEach(function (r) {
      if (!r.pts || r.pts.length < 2) return;
      var w = r.w || 1.2;
      var len = 0;
      for (var i = 0; i < r.pts.length - 1; i++) {
        len += Math.hypot(r.pts[i + 1][0] - r.pts[i][0], r.pts[i + 1][1] - r.pts[i][1]);
      }
      if (len < 4) return;
      var p;
      if (r.cls === "road" && w >= 1.4) {
        p = makePath(offsetPolyline(r.pts, w * 0.23), false); if (p) carPaths.push(p);
        p = makePath(offsetPolyline(r.pts, -w * 0.23), true); if (p) carPaths.push(p);
        p = makePath(offsetPolyline(r.pts, w * 0.36), false); if (p) bikePaths.push(p);
        p = makePath(offsetPolyline(r.pts, -w * 0.36), true); if (p) bikePaths.push(p);
        p = makePath(offsetPolyline(r.pts, w / 2 + 0.35), false); if (p) walkPaths.push(p);
        p = makePath(offsetPolyline(r.pts, -(w / 2 + 0.35)), true); if (p) walkPaths.push(p);
      } else if (r.cls === "cycle") {
        p = makePath(r.pts, false); if (p) bikePaths.push(p);
        p = makePath(offsetPolyline(r.pts, 0.9), true); if (p) bikePaths.push(p);
        p = makePath(offsetPolyline(r.pts, -0.9), false); if (p) walkPaths.push(p);
      } else if (r.cls === "path" || r.cls === "service") {
        p = makePath(r.pts, false); if (p) walkPaths.push(p);
        p = makePath(r.pts, true); if (p) walkPaths.push(p);
        if (r.cls === "service") {
          p = makePath(r.pts, false); if (p) bikePaths.push(p);
        }
      }
    });

    // 静态摆放检查（建筑/水体/场地外）
    var occRects = [];
    (data.buildings || []).forEach(function (b) {
      occRects.push([b.x - b.w / 2 - 0.35, b.x + b.w / 2 + 0.35, b.z - b.d / 2 - 0.35, b.z + b.d / 2 + 0.35]);
    });
    (window.FOOTPRINTS || []).forEach(function (g) {
      if (!g.poly) return;
      var bb = bboxOf(g.poly);
      occRects.push([bb[0] - 0.3, bb[1] + 0.3, bb[2] - 0.3, bb[3] + 0.3]);
    });
    var lakePolys = (data.lakes || []).filter(function (l) { return l.poly && l.poly.length >= 3; }).map(function (l) {
      return { poly: l.poly, bb: bboxOf(l.poly) };
    });
    function staticFree(x, z) {
      if (x < GROUND_X0 + 8 || x > GROUND_X1 - 8 || z < GROUND_Z0 + 8 || z > GROUND_Z1 - 8) return false;
      if (terrainHeightAt(x, z) > 0.15) return false;
      for (var i = 0; i < occRects.length; i++) {
        var rc = occRects[i];
        if (x > rc[0] && x < rc[1] && z > rc[2] && z < rc[3]) return false;
      }
      for (var l = 0; l < lakePolys.length; l++) {
        var lp = lakePolys[l];
        if (x > lp.bb[0] && x < lp.bb[1] && z > lp.bb[2] && z < lp.bb[3] && pointInPoly(x, z, lp.poly)) return false;
      }
      return true;
    }

    var group = new THREE.Group();
    group.name = "traffic";
    var dummy = new THREE.Object3D();

    // ---------------- 小汽车 ----------------
    var CAR_COLORS = [0xf0f3f4, 0xb9c0c4, 0x2f353a, 0xb63b2f, 0x2f5f92];
    var cars = [];
    var carTarget = Math.min(24, Math.max(10, carPaths.length));
    for (var ci = 0; ci < carTarget; ci++) {
      if (!carPaths.length) break;
      var cp = carPaths[Math.floor(rand() * carPaths.length)];
      cars.push({
        moving: true, path: cp, s: rand() * cp.total,
        speed: 0.65 + rand() * 0.65,
        color: Math.floor(rand() * CAR_COLORS.length),
        scale: 0.9 + rand() * 0.18,
        _x: 0, _z: 0, _yaw: 0
      });
    }
    var lotCarCount = 0;
    (state.parkingLots || []).forEach(function (lot) {
      lot.spots.forEach(function (sp) {
        if (rand() < 0.58) {
          lotCarCount++;
          cars.push({
            moving: false, x: sp.x, z: sp.z, yaw: sp.yaw,
            color: Math.floor(rand() * CAR_COLORS.length),
            scale: 0.9 + rand() * 0.12,
            _x: sp.x, _z: sp.z, _yaw: sp.yaw
          });
        }
      });
    });
    // 路边停车
    var parkedRoad = 0;
    var roadForPark = (data.roads || []).filter(function (r) {
      return r.cls === "road" && (r.w || 1.2) <= 2.4 && r.pts && r.pts.length >= 2;
    });
    for (var prt = 0; prt < 400 && parkedRoad < 14 && roadForPark.length; prt++) {
      var rr = roadForPark[Math.floor(rand() * roadForPark.length)];
      var segs = rr.pts.length - 1;
      var si = Math.floor(rand() * segs);
      var a = rr.pts[si], b2 = rr.pts[si + 1];
      var dx = b2[0] - a[0], dz = b2[1] - a[1];
      var segL = Math.hypot(dx, dz) || 1;
      var t = 0.15 + rand() * 0.7;
      var nx = -dz / segL, nz = dx / segL;
      var side = rand() < 0.5 ? 1 : -1;
      var off = (rr.w || 1.2) / 2 + 0.32;
      var sx = a[0] + dx * t + nx * side * off;
      var sz = a[1] + dz * t + nz * side * off;
      if (!staticFree(sx, sz)) continue;
      var yaw = Math.atan2(-dz, dx) + (side < 0 ? Math.PI : 0);
      cars.push({
        moving: false, x: sx, z: sz, yaw: yaw,
        color: Math.floor(rand() * CAR_COLORS.length),
        scale: 0.88 + rand() * 0.14,
        _x: sx, _z: sz, _yaw: yaw
      });
      parkedRoad++;
    }
    var carBodyGeo = new THREE.BoxGeometry(0.62, 0.085, 0.26);
    carBodyGeo.translate(0, 0.135, 0);
    var carCabinGeo = new THREE.BoxGeometry(0.32, 0.07, 0.235);
    carCabinGeo.translate(-0.04, 0.21, 0);
    var cabinMat = new THREE.MeshStandardMaterial({ color: 0x18232b, roughness: 0.3, metalness: 0.4 });
    var carPools = CAR_COLORS.map(function (c) {
      return {
        list: [],
        mat: new THREE.MeshStandardMaterial({ color: c, roughness: 0.42, metalness: 0.28 }),
        mesh: null
      };
    });
    cars.forEach(function (car, idx) { carPools[car.color].list.push(car); car.cabinIdx = idx; });
    var carBodyMeshes = [];
    carPools.forEach(function (pool) {
      if (!pool.list.length) return;
      var mesh = new THREE.InstancedMesh(carBodyGeo, pool.mat, pool.list.length);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      pool.mesh = mesh;
      pool.list.forEach(function (car, i) { car.bodyMesh = mesh; car.bodyIdx = i; });
      carBodyMeshes.push(pool);
      group.add(mesh);
    });
    var carCabinMesh = new THREE.InstancedMesh(carCabinGeo, cabinMat, cars.length);
    carCabinMesh.frustumCulled = false;
    carCabinMesh.castShadow = true;
    group.add(carCabinMesh);

    function poseCar(car, dt) {
      if (car.moving) {
        car.s += car.speed * dt;
        var sm = samplePath(car.path, car.s);
        car._x = sm.x;
        car._z = sm.z;
        car._yaw = Math.atan2(-sm.tz, sm.tx);
      }
      dummy.position.set(car._x, 0.058 + terrainHeightAt(car._x, car._z), car._z);
      dummy.rotation.set(0, car._yaw, 0);
      dummy.scale.setScalar(car.scale);
      dummy.updateMatrix();
    }
    cars.forEach(function (car) {
      poseCar(car, 0);
      car.bodyMesh.setMatrixAt(car.bodyIdx, dummy.matrix);
      carCabinMesh.setMatrixAt(car.cabinIdx, dummy.matrix);
    });
    carPools.forEach(function (p) { if (p.mesh) p.mesh.instanceMatrix.needsUpdate = true; });
    carCabinMesh.instanceMatrix.needsUpdate = true;

    // ---------------- 电瓶车 ----------------
    var BIKE_COLORS = [0xf2c15b, 0x4c8fd1, 0x3d8f68, 0xe8735a, 0x8a6fc4];
    var bikes = [];
    var bikeTarget = Math.min(22, Math.max(8, bikePaths.length));
    for (var bi = 0; bi < bikeTarget; bi++) {
      if (!bikePaths.length) break;
      var bp = bikePaths[Math.floor(rand() * bikePaths.length)];
      bikes.push({
        moving: true, path: bp, s: rand() * bp.total,
        speed: 0.26 + rand() * 0.2,
        color: Math.floor(rand() * BIKE_COLORS.length),
        scale: 0.9 + rand() * 0.18,
        _x: 0, _z: 0, _yaw: 0
      });
    }
    var parkedBike = 0;
    for (var bt = 0; bt < 240 && parkedBike < 18 && bikePaths.length; bt++) {
      var bpath = bikePaths[Math.floor(rand() * bikePaths.length)];
      var bsm = samplePath(bpath, rand() * bpath.total);
      var bside = rand() < 0.5 ? 1 : -1;
      var bx = bsm.x - bsm.tz * 0.32 * bside;
      var bz = bsm.z + bsm.tx * 0.32 * bside;
      if (!staticFree(bx, bz)) continue;
      var byaw = Math.atan2(-bsm.tz, bsm.tx) + (rand() < 0.3 ? Math.PI : 0);
      bikes.push({
        moving: false, x: bx, z: bz, yaw: byaw,
        color: Math.floor(rand() * BIKE_COLORS.length),
        scale: 0.86 + rand() * 0.16,
        _x: bx, _z: bz, _yaw: byaw
      });
      parkedBike++;
    }
    var eBodyGeo = new THREE.BoxGeometry(0.22, 0.045, 0.06);
    eBodyGeo.translate(0, 0.085, 0);
    var eRiderGeo = new THREE.BoxGeometry(0.085, 0.14, 0.085);
    eRiderGeo.translate(0, 0.175, 0);
    var eHeadGeo = new THREE.SphereGeometry(0.032, 6, 5);
    eHeadGeo.translate(0, 0.262, 0);
    var eBodyMat = new THREE.MeshStandardMaterial({ color: 0x22282c, roughness: 0.6, metalness: 0.25 });
    var eHeadMat = new THREE.MeshStandardMaterial({ color: 0x2c3338, roughness: 0.6, metalness: 0.15 });
    var riderPools = BIKE_COLORS.map(function (c) {
      return {
        list: [],
        mat: new THREE.MeshStandardMaterial({ color: c, roughness: 0.65, metalness: 0.05 }),
        mesh: null
      };
    });
    bikes.forEach(function (bk) { riderPools[bk.color].list.push(bk); });
    var eBodyMesh = new THREE.InstancedMesh(eBodyGeo, eBodyMat, bikes.length);
    var eHeadMesh = new THREE.InstancedMesh(eHeadGeo, eHeadMat, bikes.length);
    eBodyMesh.frustumCulled = false;
    eHeadMesh.frustumCulled = false;
    group.add(eBodyMesh);
    group.add(eHeadMesh);
    riderPools.forEach(function (pool) {
      if (!pool.list.length) return;
      var mesh = new THREE.InstancedMesh(eRiderGeo, pool.mat, pool.list.length);
      mesh.frustumCulled = false;
      pool.mesh = mesh;
      pool.list.forEach(function (bk, i) { bk.riderMesh = mesh; bk.riderIdx = i; });
      group.add(mesh);
    });
    bikes.forEach(function (bk, i) { bk.bodyIdx = i; });

    function poseBike(bk, dt) {
      if (bk.moving) {
        bk.s += bk.speed * dt;
        var sm = samplePath(bk.path, bk.s);
        bk._x = sm.x; bk._z = sm.z;
        bk._yaw = Math.atan2(-sm.tz, sm.tx);
      }
      dummy.position.set(bk._x, 0.058 + terrainHeightAt(bk._x, bk._z), bk._z);
      dummy.rotation.set(0, bk._yaw, 0);
      dummy.scale.setScalar(bk.scale);
      dummy.updateMatrix();
    }
    bikes.forEach(function (bk) {
      poseBike(bk, 0);
      eBodyMesh.setMatrixAt(bk.bodyIdx, dummy.matrix);
      eHeadMesh.setMatrixAt(bk.bodyIdx, dummy.matrix);
      bk.riderMesh.setMatrixAt(bk.riderIdx, dummy.matrix);
    });
    eBodyMesh.instanceMatrix.needsUpdate = true;
    eHeadMesh.instanceMatrix.needsUpdate = true;
    riderPools.forEach(function (p) { if (p.mesh) p.mesh.instanceMatrix.needsUpdate = true; });

    // ---------------- 行人 ----------------
    var PED_COLORS = [0xe05e4f, 0x4f7fc4, 0x4fa37a, 0xe6b85c, 0x9b6fc7, 0xe8edf0];
    var peds = [];
    var pedWalkTarget = Math.min(28, Math.max(8, walkPaths.length));
    for (var pi2 = 0; pi2 < pedWalkTarget; pi2++) {
      if (!walkPaths.length) break;
      var wp = walkPaths[Math.floor(rand() * walkPaths.length)];
      peds.push({
        moving: true, path: wp, s: rand() * wp.total,
        speed: 0.11 + rand() * 0.08,
        color: Math.floor(rand() * PED_COLORS.length),
        scale: 0.92 + rand() * 0.14,
        phase: rand() * Math.PI * 2,
        _x: 0, _z: 0, _yaw: 0
      });
    }
    var blds = (data.buildings || []).filter(function (b) { return !b.parcel; });
    var staticPed = 0;
    for (var pt = 0; pt < 600 && staticPed < 26 && blds.length; pt++) {
      var bld = blds[Math.floor(rand() * blds.length)];
      var ang = rand() * Math.PI * 2;
      var rad = Math.max(bld.w, bld.d) / 2 + 0.45 + rand() * 1.4;
      var sx2 = bld.x + Math.cos(ang) * rad;
      var sz2 = bld.z + Math.sin(ang) * rad;
      if (!staticFree(sx2, sz2)) continue;
      peds.push({
        moving: false, x: sx2, z: sz2, yaw: rand() * Math.PI * 2,
        color: Math.floor(rand() * PED_COLORS.length),
        scale: 0.92 + rand() * 0.14,
        phase: rand() * Math.PI * 2,
        _x: sx2, _z: sz2, _yaw: rand() * Math.PI * 2
      });
      staticPed++;
    }
    var pedBodyGeo = new THREE.CylinderGeometry(0.036, 0.05, 0.17, 5);
    pedBodyGeo.translate(0, 0.115, 0);
    var pedHeadGeo = new THREE.SphereGeometry(0.034, 6, 5);
    pedHeadGeo.translate(0, 0.228, 0);
    var pedHeadMat = new THREE.MeshStandardMaterial({ color: 0xd9b79c, roughness: 0.8 });
    var pedHeadMesh = new THREE.InstancedMesh(pedHeadGeo, pedHeadMat, peds.length);
    pedHeadMesh.frustumCulled = false;
    group.add(pedHeadMesh);
    var pedPools = PED_COLORS.map(function (c) {
      return {
        list: [],
        mat: new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }),
        mesh: null
      };
    });
    peds.forEach(function (pd, idx) { pedPools[pd.color].list.push(pd); pd.headIdx = idx; });
    pedPools.forEach(function (pool) {
      if (!pool.list.length) return;
      var mesh = new THREE.InstancedMesh(pedBodyGeo, pool.mat, pool.list.length);
      mesh.frustumCulled = false;
      pool.mesh = mesh;
      pool.list.forEach(function (pd, i) { pd.bodyMesh = mesh; pd.bodyIdx = i; });
      group.add(mesh);
    });

    function posePed(pd, dt, elapsed) {
      var bob = 0;
      if (pd.moving) {
        pd.s += pd.speed * dt;
        var sm = samplePath(pd.path, pd.s);
        pd._x = sm.x; pd._z = sm.z;
        pd._yaw = Math.atan2(-sm.tz, sm.tx);
        bob = Math.abs(Math.sin(elapsed * 7.2 + pd.phase)) * 0.012;
      } else {
        bob = Math.sin(elapsed * 1.1 + pd.phase) * 0.004;
      }
      dummy.position.set(pd._x, 0.058 + terrainHeightAt(pd._x, pd._z) + bob, pd._z);
      dummy.rotation.set(0, pd._yaw, 0);
      dummy.scale.setScalar(pd.scale);
      dummy.updateMatrix();
    }
    peds.forEach(function (pd) {
      posePed(pd, 0, 0);
      pd.bodyMesh.setMatrixAt(pd.bodyIdx, dummy.matrix);
      pedHeadMesh.setMatrixAt(pd.headIdx, dummy.matrix);
    });
    pedPools.forEach(function (p) { if (p.mesh) p.mesh.instanceMatrix.needsUpdate = true; });
    pedHeadMesh.instanceMatrix.needsUpdate = true;

    state.scene.add(group);
    state.traffic = {
      update: function (dt, elapsed) {
        var dirtyCarPools = false;
        for (var i = 0; i < cars.length; i++) {
          var car = cars[i];
          if (!car.moving) continue;
          poseCar(car, dt);
          car.bodyMesh.setMatrixAt(car.bodyIdx, dummy.matrix);
          carCabinMesh.setMatrixAt(car.cabinIdx, dummy.matrix);
          dirtyCarPools = true;
        }
        if (dirtyCarPools) {
          carPools.forEach(function (p) { if (p.mesh) p.mesh.instanceMatrix.needsUpdate = true; });
          carCabinMesh.instanceMatrix.needsUpdate = true;
        }
        var dirtyBike = false;
        for (var j = 0; j < bikes.length; j++) {
          var bk = bikes[j];
          if (!bk.moving) continue;
          poseBike(bk, dt);
          eBodyMesh.setMatrixAt(bk.bodyIdx, dummy.matrix);
          eHeadMesh.setMatrixAt(bk.bodyIdx, dummy.matrix);
          bk.riderMesh.setMatrixAt(bk.riderIdx, dummy.matrix);
          dirtyBike = true;
        }
        if (dirtyBike) {
          eBodyMesh.instanceMatrix.needsUpdate = true;
          eHeadMesh.instanceMatrix.needsUpdate = true;
          riderPools.forEach(function (p) { if (p.mesh) p.mesh.instanceMatrix.needsUpdate = true; });
        }
        var dirtyPed = false;
        for (var k = 0; k < peds.length; k++) {
          var pd = peds[k];
          posePed(pd, dt, elapsed);
          pd.bodyMesh.setMatrixAt(pd.bodyIdx, dummy.matrix);
          pedHeadMesh.setMatrixAt(pd.headIdx, dummy.matrix);
          dirtyPed = true;
        }
        if (dirtyPed) {
          pedPools.forEach(function (p) { if (p.mesh) p.mesh.instanceMatrix.needsUpdate = true; });
          pedHeadMesh.instanceMatrix.needsUpdate = true;
        }
      }
    };
  }

  /* ---------------- 建筑立面细节：窗框/玻璃/窗台/楼层线/大门/雨棚 ---------------- */
  function appendFacadeGeometry(outPos, outCol, poly, hUnits, wallColor, seed, detailed) {
    if (!poly || poly.length < 3 || hUnits < 0.9) return;
    var n = poly.length;
    var p0 = poly[0], p1 = poly[1];
    var dx0 = p1[0] - p0[0], dz0 = p1[1] - p0[1];
    var len0 = Math.hypot(dx0, dz0) || 1;
    var nx0 = -dz0 / len0, nz0 = dx0 / len0;
    var midx = (p0[0] + p1[0]) / 2 + nx0 * 0.03;
    var midz = (p0[1] + p1[1]) / 2 + nz0 * 0.03;
    var sign = pointInPoly(midx, midz, poly) ? -1 : 1;

    var rnd = mulberry32(seed || 20261221);
    // 三种立面母题，按建筑随机选用，避免每栋楼都是同一种密集小窗
    var styleRoll = rnd();
    var style = styleRoll < 0.34 ? "ribbon" : (styleRoll < 0.68 ? "vertical" : "grid");
    var WHITE = new THREE.Color(0xf6f3ea);
    var floorH = 4 / METERS_PER_UNIT;
    var floors = Math.max(1, Math.floor(hUnits / floorH + 0.1));
    var doorEdge = -1, doorLen = 0;
    for (var de = 0; de < n; de++) {
      var da = poly[de], db = poly[(de + 1) % n];
      var dl = Math.hypot(db[0] - da[0], db[1] - da[1]);
      if (dl > doorLen) { doorLen = dl; doorEdge = de; }
    }
    var hasDoor = doorLen > 1.15 && hUnits > 1.0;
    var doorW = Math.min(0.46, doorLen * 0.34);
    var doorH = Math.min(0.48, Math.max(0.28, hUnits * 0.52));
    var plinthH = Math.min(0.10, hUnits * 0.18);
    var corniceH = Math.min(0.07, hUnits * 0.14);

    var frameCol = wallColor.clone().lerp(WHITE, 0.72);
    var glassBase = new THREE.Color(0x183a4c);
    var glassLight = new THREE.Color(0x2e637a);
    var glassWarm = new THREE.Color(0x8c744d);
    var doorCol = new THREE.Color(0x3c2b21);
    var plinthCol = wallColor.clone().multiplyScalar(0.6);
    var corniceCol = wallColor.clone().lerp(WHITE, 0.24);
    var bandCol = wallColor.clone().multiplyScalar(0.82);

    function pushVert(x, y, z, c) {
      outPos.push(x, y, z);
      outCol.push(c.r, c.g, c.b);
    }

    for (var ei = 0; ei < n; ei++) {
      var a = poly[ei], b = poly[(ei + 1) % n];
      var dx = b[0] - a[0], dz = b[1] - a[1];
      var len = Math.hypot(dx, dz);
      if (len < 0.3) continue;
      var tx = dx / len, tz = dz / len;
      var nx = -tz * sign, nz = tx * sign;
      var ax = a[0], az = a[1];

      function ptAt(s, off) {
        return [ax + tx * s + nx * off, az + tz * s + nz * off];
      }
      function addBand(s1, s2, y1, y2, off, col) {
        if (s2 - s1 < 1e-4 || y2 - y1 < 1e-4) return;
        var c1 = ptAt(s1, off), c2 = ptAt(s2, off);
        var A = [c1[0], y1, c1[1]], B = [c2[0], y1, c2[1]];
        var C = [c2[0], y2, c2[1]], D = [c1[0], y2, c1[1]];
        pushVert(A[0], A[1], A[2], col);
        pushVert(B[0], B[1], B[2], col);
        pushVert(C[0], C[1], C[2], col);
        pushVert(A[0], A[1], A[2], col);
        pushVert(C[0], C[1], C[2], col);
        pushVert(D[0], D[1], D[2], col);
      }
      function addFlatQuad(s1, s2, outA, outB, y, col) {
        var P1 = ptAt(s1, outA), P2 = ptAt(s2, outA);
        var P3 = ptAt(s2, outB), P4 = ptAt(s1, outB);
        pushVert(P1[0], y, P1[1], col);
        pushVert(P2[0], y, P2[1], col);
        pushVert(P3[0], y, P3[1], col);
        pushVert(P1[0], y, P1[1], col);
        pushVert(P3[0], y, P3[1], col);
        pushVert(P4[0], y, P4[1], col);
      }

      // 基座 / 腰线 / 檐口
      addBand(0, len, 0.01, plinthH, 0.01, plinthCol);
      addBand(0, len, hUnits - corniceH, hUnits - 0.004, 0.02, corniceCol);
      for (var fb = 1; fb < floors; fb++) {
        var by = fb * floorH;
        if (by > plinthH + 0.06 && by < hUnits - corniceH - 0.03) {
          addBand(0, len, by - 0.011, by + 0.011, 0.008, bandCol);
        }
      }

      // 窗户：按立面母题生成，留出大片墙面，降低重复密度
      var margin = 0.3;
      var usable = len - margin * 2;
      var winTopLimit = hUnits - corniceH - 0.04;
      var floorWinH = Math.min(0.3, floorH * 0.46);
      var pad = detailed ? 0.03 : 0.022;

      if (usable > 0.55) {
        if (style === "ribbon" && detailed && usable > 1.5) {
          // 现代横向带窗：每层一条长窗，由宽墙垛分成 1~2 段
          var segCount = Math.max(1, Math.round(usable / 3.4));
          var pier = 0.42;
          var segLen = (usable - (segCount - 1) * pier) / segCount;
          for (var rf = 0; rf < floors; rf++) {
            if (rf === 0 && ei === doorEdge && hasDoor) continue;
            var ry0 = rf === 0 ? Math.max(plinthH + 0.08, 0.19) : rf * floorH + floorH * 0.3;
            var ry1 = ry0 + Math.min(0.24, floorH * 0.42);
            if (ry1 > winTopLimit) continue;
            for (var rs = 0; rs < segCount; rs++) {
              var s1 = margin + rs * (segLen + pier);
              var s2 = Math.min(len - margin, s1 + segLen);
              if (s2 - s1 < 0.55) continue;
              var rFcol = frameCol.clone().multiplyScalar(0.9 + rnd() * 0.12);
              var rGcol = glassBase.clone().lerp(glassLight, 0.3 + rnd() * 0.4);
              addBand(s1 - pad, s2 + pad, ry0 - pad, ry1 + pad, 0.012, rFcol);
              addBand(s1, s2, ry0, ry1, 0.018, rGcol);
              for (var ms = s1 + 0.85; ms < s2 - 0.3; ms += 0.85) {
                addBand(ms - 0.01, ms + 0.01, ry0 + 0.008, ry1 - 0.008, 0.022, rFcol);
              }
              addBand(s1 - pad * 1.1, s2 + pad * 1.1, ry0 - pad * 1.6, ry0 - pad * 0.65, 0.023, corniceCol);
            }
          }
        } else if (style === "grid" || !detailed) {
          // 宽开间大窗：每跨只开一扇大窗，窗间留宽墙垛
          var gSpacing = detailed ? 1.55 : 1.4;
          var gBays = Math.max(1, Math.floor(usable / gSpacing));
          var gBayW = usable / gBays;
          for (var gf = 0; gf < floors; gf++) {
            var gy0 = gf === 0 ? Math.max(plinthH + 0.08, 0.19) : gf * floorH + floorH * 0.3;
            var gy1 = gy0 + Math.min(detailed ? 0.36 : 0.3, floorH * 0.56);
            if (gy1 > winTopLimit) continue;
            for (var gb = 0; gb < gBays; gb++) {
              if (detailed && gBays >= 3 && gb % 2 === 1 && rnd() < 0.35) continue;
              if (!detailed && rnd() < 0.28) continue;
              var gcs = margin + (gb + 0.5) * gBayW;
              var gWinW = Math.min(0.52, gBayW * 0.42);
              if (gf === 0 && ei === doorEdge && hasDoor) {
                if (Math.abs(gcs - len / 2) < doorW * 0.5 + gWinW * 0.5 + 0.1) continue;
              }
              var gFcol = frameCol.clone().multiplyScalar(0.9 + rnd() * 0.13);
              var gGcol = glassBase.clone().lerp(rnd() < 0.12 ? glassWarm : glassLight, 0.3 + rnd() * 0.42);
              addBand(gcs - gWinW / 2 - pad, gcs + gWinW / 2 + pad, gy0 - pad, gy1 + pad, 0.012, gFcol);
              addBand(gcs - gWinW / 2, gcs + gWinW / 2, gy0, gy1, 0.018, gGcol);
              if (detailed) {
                addBand(gcs - 0.011, gcs + 0.011, gy0 + 0.01, gy1 - 0.01, 0.022, gFcol);
                addBand(gcs - gWinW / 2 - pad * 1.1, gcs + gWinW / 2 + pad * 1.1,
                  gy0 - pad * 1.6, gy0 - pad * 0.65, 0.023, corniceCol);
              }
            }
          }
        } else {
          // 古典竖窗：成对/成组排列，每三跨留一段空墙
          var vSpacing = detailed ? 1.12 : 1.45;
          var vBays = Math.max(1, Math.floor(usable / vSpacing));
          var vBayW = usable / vBays;
          for (var vf = 0; vf < floors; vf++) {
            var vy0 = vf === 0 ? Math.max(plinthH + 0.08, 0.19) : vf * floorH + floorH * 0.3;
            var vy1 = vy0 + floorWinH;
            if (vy1 > winTopLimit) continue;
            for (var vb = 0; vb < vBays; vb++) {
              if (vBays >= 3 && vb % 3 === 2 && rnd() < 0.8) continue;
              if (rnd() < 0.1) continue;
              var vcs = margin + (vb + 0.5) * vBayW;
              var vWinW = Math.min(0.27, vBayW * 0.42);
              if (vf === 0 && ei === doorEdge && hasDoor) {
                if (Math.abs(vcs - len / 2) < doorW * 0.5 + vWinW * 0.5 + 0.1) continue;
              }
              var vFcol = frameCol.clone().multiplyScalar(0.9 + rnd() * 0.13);
              var vGcol = glassBase.clone().lerp(rnd() < 0.12 ? glassWarm : glassLight, 0.3 + rnd() * 0.42);
              addBand(vcs - vWinW / 2 - pad, vcs + vWinW / 2 + pad, vy0 - pad, vy1 + pad, 0.012, vFcol);
              addBand(vcs - vWinW / 2, vcs + vWinW / 2, vy0, vy1, 0.018, vGcol);
              if (detailed) {
                addBand(vcs - 0.01, vcs + 0.01, vy0 + 0.01, vy1 - 0.01, 0.022, vFcol);
                addBand(vcs - vWinW / 2 - pad * 1.1, vcs + vWinW / 2 + pad * 1.1,
                  vy0 - pad * 1.6, vy0 - pad * 0.65, 0.023, corniceCol);
              }
            }
          }
        }
      }

      // 大门 + 雨棚（位于最长边中部）
      if (hasDoor && ei === doorEdge) {
        var ds = len / 2;
        addBand(ds - doorW / 2 - 0.06, ds + doorW / 2 + 0.06, 0.01, doorH + 0.07, 0.014, corniceCol);
        addBand(ds - doorW / 2, ds + doorW / 2, 0.02, doorH, 0.02, doorCol);
        addBand(ds - 0.012, ds + 0.012, 0.02, doorH, 0.026, frameCol);
        // 门把手
        addBand(ds - 0.07, ds - 0.055, doorH * 0.42, doorH * 0.56, 0.029, corniceCol);
        addBand(ds + 0.055, ds + 0.07, doorH * 0.42, doorH * 0.56, 0.029, corniceCol);
        // 雨棚顶面与正面檐板
        var cy = doorH + 0.11;
        addFlatQuad(ds - doorW / 2 - 0.14, ds + doorW / 2 + 0.14, 0.02, 0.34, cy, corniceCol);
        addBand(ds - doorW / 2 - 0.14, ds + doorW / 2 + 0.14, cy - 0.035, cy + 0.01, 0.34, corniceCol);
        // 入口台阶
        addFlatQuad(ds - doorW / 2 - 0.06, ds + doorW / 2 + 0.06, 0.02, 0.26, 0.018, new THREE.Color(0x8d8f8c));
      }
    }
  }

  /* ---------------- 跨湖桥梁（道路/步道跨过水体时生成桥面、栏杆与桥墩） ---------------- */
  function buildBridges(roads, lakes) {
    state.fpBridges = [];
    var lakeItems = (lakes || []).filter(function (l) {
      return l.poly && l.poly.length >= 3;
    }).map(function (l) {
      return { poly: l.poly, bb: bboxOf(l.poly) };
    });
    if (!lakeItems.length) return;

    function inWater(x, z) {
      for (var i = 0; i < lakeItems.length; i++) {
        var l = lakeItems[i];
        if (x > l.bb[0] && x < l.bb[1] && z > l.bb[2] && z < l.bb[3] && pointInPoly(x, z, l.poly)) return true;
      }
      return false;
    }

    var positions = [];
    var colors = [];

    function pushVert(x, y, z, col) {
      positions.push(x, y, z);
      colors.push(col.r, col.g, col.b);
    }
    function addQuad(a, b, c, d, col) {
      pushVert(a[0], a[1], a[2], col); pushVert(b[0], b[1], b[2], col); pushVert(c[0], c[1], c[2], col);
      pushVert(a[0], a[1], a[2], col); pushVert(c[0], c[1], c[2], col); pushVert(d[0], d[1], d[2], col);
    }
    function addStrip(leftPts, rightPts, y, col) {
      for (var i = 0; i < leftPts.length - 1; i++) {
        addQuad(
          [leftPts[i][0], y, leftPts[i][1]],
          [leftPts[i + 1][0], y, leftPts[i + 1][1]],
          [rightPts[i + 1][0], y, rightPts[i + 1][1]],
          [rightPts[i][0], y, rightPts[i][1]],
          col
        );
      }
    }
    function addSideWall(pts, yTop, yBot, col) {
      for (var i = 0; i < pts.length - 1; i++) {
        addQuad(
          [pts[i][0], yTop, pts[i][1]],
          [pts[i + 1][0], yTop, pts[i + 1][1]],
          [pts[i + 1][0], yBot, pts[i + 1][1]],
          [pts[i][0], yBot, pts[i][1]],
          col
        );
      }
    }
    function addBox(cx, cz, w, d, y0, y1, col) {
      var x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
      addQuad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], col);
      addQuad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], col);
      addQuad([x1, y0, z1], [x0, y0, z1], [x0, y1, z1], [x1, y1, z1], col);
      addQuad([x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1], col);
      addQuad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], col);
    }

    var deckCol = new THREE.Color(0x968f80);
    var deckDark = new THREE.Color(0x6d675c);
    var railCol = new THREE.Color(0xd8d2c2);
    var postCol = new THREE.Color(0xb0a998);
    var pierCol = new THREE.Color(0x5d5952);
    var DECK_Y = 0.078;
    var DECK_T = 0.055;
    var RAIL_H = 0.18;
    var PIER_BOTTOM = -0.82;

    (roads || []).forEach(function (r) {
      if (!r.pts || r.pts.length < 2) return;
      if (r.cls === "road" && (r.w || 1.2) >= 3.2) return;
      var pts = r.pts;
      var runs = [];
      var cur = null;
      for (var i = 0; i < pts.length - 1; i++) {
        var a = pts[i], b = pts[i + 1];
        var mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
        var wet = inWater(mx, mz) || inWater(a[0], a[1]) || inWater(b[0], b[1]);
        if (wet) {
          if (!cur) cur = [a];
          cur.push(b);
        } else if (cur) {
          cur.push(b);
          runs.push(cur);
          cur = null;
        }
      }
      if (cur) runs.push(cur);

      runs.forEach(function (run) {
        // 仅保留足够长的跨水段，并去掉连续重复点
        var clean = [];
        run.forEach(function (p) {
          if (!clean.length || Math.hypot(clean[clean.length - 1][0] - p[0], clean[clean.length - 1][1] - p[1]) > 0.05) {
            clean.push(p);
          }
        });
        if (clean.length < 2) return;
        var total = 0;
        for (var ci = 0; ci < clean.length - 1; ci++) {
          total += Math.hypot(clean[ci + 1][0] - clean[ci][0], clean[ci + 1][1] - clean[ci][1]);
        }
        if (total < 1.2) return;

        var w = Math.min(2.2, Math.max(0.9, (r.w || 0.6) * 1.5));
        var half = w / 2;
        var left = offsetPolyline(clean, half);
        var right = offsetPolyline(clean, -half);
        // 桥面 + 侧梁
        addStrip(left, right, DECK_Y, deckCol);
        addSideWall(left, DECK_Y, DECK_Y - DECK_T, deckDark);
        addSideWall(right, DECK_Y, DECK_Y - DECK_T, deckDark);
        // 栏杆顶带
        var railLO = offsetPolyline(clean, half - 0.03);
        var railLI = offsetPolyline(clean, half - 0.09);
        var railRI = offsetPolyline(clean, -(half - 0.09));
        var railRO = offsetPolyline(clean, -(half - 0.03));
        addStrip(railLO, railLI, DECK_Y + RAIL_H, railCol);
        addStrip(railRI, railRO, DECK_Y + RAIL_H, railCol);
        addSideWall(railLO, DECK_Y + RAIL_H, DECK_Y, railCol);
        addSideWall(railRO, DECK_Y + RAIL_H, DECK_Y, railCol);

        // 栏杆立柱 & 桥墩：沿路径按里程插值
        var step = 0.95;
        var dist = 0;
        for (var si = 0; si < clean.length - 1; si++) {
          var p0 = clean[si], p1 = clean[si + 1];
          var segLen = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
          var tx = (p1[0] - p0[0]) / (segLen || 1), tz = (p1[1] - p0[1]) / (segLen || 1);
          var nx = -tz, nz = tx;
          var d = 0;
          while (d < segLen) {
            var t = d / (segLen || 1);
            var px = p0[0] + (p1[0] - p0[0]) * t;
            var pz = p0[1] + (p1[1] - p0[1]) * t;
            var m = dist + d;
            // 每 0.95 一个栏杆柱
            addBox(px + nx * (half - 0.06), pz + nz * (half - 0.06), 0.055, 0.055, DECK_Y, DECK_Y + RAIL_H + 0.02, postCol);
            addBox(px - nx * (half - 0.06), pz - nz * (half - 0.06), 0.055, 0.055, DECK_Y, DECK_Y + RAIL_H + 0.02, postCol);
            // 每 ~2.85 一个桥墩（两侧）
            var nearPier = (Math.floor(m / 2.85) !== Math.floor((m + 0.2) / 2.85)) || (m < 0.25);
            if (nearPier) {
              addBox(px + nx * (half - 0.16), pz + nz * (half - 0.16), 0.11, 0.11, PIER_BOTTOM, DECK_Y - DECK_T, pierCol);
              addBox(px - nx * (half - 0.16), pz - nz * (half - 0.16), 0.11, 0.11, PIER_BOTTOM, DECK_Y - DECK_T, pierCol);
            }
            d += step;
          }
          dist += segLen;
          for (var fi = 0; fi < clean.length - 1; fi++) { /* noop */ }
        }
        // 末端封口柱
        var e0 = clean[clean.length - 1];
        var ep = clean[clean.length - 2];
        var et = Math.atan2(e0[1] - ep[1], e0[0] - ep[0]);
        var enx = -Math.sin(et), enz = Math.cos(et);
        addBox(e0[0] + enx * (half - 0.06), e0[1] + enz * (half - 0.06), 0.06, 0.06, DECK_Y, DECK_Y + RAIL_H + 0.04, postCol);
        addBox(e0[0] - enx * (half - 0.06), e0[1] - enz * (half - 0.06), 0.06, 0.06, DECK_Y, DECK_Y + RAIL_H + 0.04, postCol);

        // 记录桥面走廊，第一人称可以通过桥面跨湖
        for (var bi = 0; bi < clean.length - 1; bi++) {
          state.fpBridges.push({
            x1: clean[bi][0], z1: clean[bi][1],
            x2: clean[bi + 1][0], z2: clean[bi + 1][1],
            half: half + 0.08
          });
        }
      });
    });

    if (!positions.length) return;
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    var mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.85,
      metalness: 0.05,
      side: THREE.DoubleSide,
      emissive: new THREE.Color(0x061014),
      emissiveIntensity: 0.22
    });
    var mesh = new THREE.Mesh(geo, mat);
    mesh.name = "bridges";
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    state.scene.add(mesh);
  }

  /* ---------------- 建模 ---------------- */
  function build(data) {
    // 地面按湖面挖孔
    cutGroundForLakes(data.lakes);

    // 道路
    buildRoads(data.roads);

    // 道路/步道跨过水体处生成桥梁
    buildBridges(data.roads, data.lakes);

    // 下沉湖底：起伏地形网格（水面以下可透见，浅滩露出水面）
    buildLakeBeds(data.lakes);

    // 补充空地：停车场与口袋绿地
    buildCampusFill(data);

    // 植被底色与真实 DEM 地貌（低多边形沙盘地形）
    buildGreenPatches(data.greens);
    buildTerrainMesh();

    // 湖面：按原始轮廓生成，动态水纹 + 冷色高光
    (data.lakes || []).forEach(function (l, index) {
      var waterMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(0x1f7fa8) },
          uRain: { value: 0 },
          uSnow: { value: 0 }
        },
        vertexShader: [
          "varying vec3 vWorld;",
          "varying vec3 vViewDir;",
          "void main() {",
          "  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;",
          "  vViewDir = cameraPosition - vWorld;",
          "  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);",
          "}"
        ].join("\n"),
        fragmentShader: [
          "uniform float uTime;",
          "uniform float uRain;",
          "uniform float uSnow;",
          "uniform vec3 uColor;",
          "varying vec3 vWorld;",
          "varying vec3 vViewDir;",
          "float hash21(vec2 p) {",
          "  p = fract(p * vec2(123.34, 456.21));",
          "  p += dot(p, p + 45.32);",
          "  return fract(p.x * p.y);",
          "}",
          "float vnoise(vec2 p) {",
          "  vec2 i = floor(p);",
          "  vec2 f = fract(p);",
          "  vec2 u = f * f * (3.0 - 2.0 * f);",
          "  float a = hash21(i);",
          "  float b = hash21(i + vec2(1.0, 0.0));",
          "  float c = hash21(i + vec2(0.0, 1.0));",
          "  float d = hash21(i + vec2(1.0, 1.0));",
          "  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);",
          "}",
          "float waves(vec2 p, float t) {",
          "  float a = vnoise(p * 0.36 + vec2(t * 0.13, t * 0.05));",
          "  float b = vnoise(p * 0.78 + vec2(-t * 0.10, t * 0.15));",
          "  float c = vnoise(p * 1.55 + vec2(t * 0.21, -t * 0.17));",
          "  return a * 0.56 + b * 0.30 + c * 0.14;",
          "}",
          "void main() {",
          "  vec2 p = vWorld.xz;",
          "  float tSpeed = uTime * (1.0 - uSnow * 0.42);",
          "  float h0 = waves(p, tSpeed);",
          "  float eps = 0.12;",
          "  float hx = waves(p + vec2(eps, 0.0), tSpeed);",
          "  float hz = waves(p + vec2(0.0, eps), tSpeed);",
          "  float strength = 1.8 + uRain * 1.2;",
          "  vec3 n = normalize(vec3((h0 - hx) / eps * strength, 1.0, (h0 - hz) / eps * strength));",
          "  vec3 viewDir = normalize(vViewDir);",
          "  vec3 L = normalize(vec3(0.35, 0.80, -0.45));",
          "  vec3 H = normalize(L + viewDir);",
          "  float ndh = max(dot(n, H), 0.0);",
          "  float spec = pow(ndh, 110.0) * 0.7 + pow(ndh, 22.0) * 0.14;",
          "  float fres = pow(1.0 - clamp(dot(n, viewDir), 0.0, 1.0), 3.0);",
          "  float ripples = smoothstep(0.55, 0.9, h0);",
          "  float rainNoise = vnoise(p * 5.0 + vec2(uTime * 1.8, -uTime * 1.3)) * vnoise(p * 3.6 - vec2(uTime * 1.4, uTime * 1.6));",
          "  float drops = smoothstep(0.58, 0.86, rainNoise) * uRain;",
          "  vec3 deep = vec3(0.012, 0.055, 0.085);",
          "  vec3 col = mix(deep, uColor, 0.32 + h0 * 0.68);",
          "  col += vec3(0.08, 0.17, 0.20) * ripples;",
          "  col = mix(col, vec3(0.34, 0.58, 0.70), clamp(fres * 0.62, 0.0, 0.62));",
          "  col += vec3(0.92, 0.97, 1.0) * spec;",
          "  col += vec3(0.32, 0.45, 0.52) * drops * 0.5;",
          "  col = mix(col, vec3(0.54, 0.65, 0.72), uSnow * 0.2);",
          "  float alpha = 0.40 + fres * 0.28 + spec * 0.22 + (h0 - 0.5) * 0.10 + drops * 0.12;",
          "  alpha = clamp(alpha, 0.30, 0.92);",
          "  gl_FragColor = vec4(col, alpha);",
          "}"
        ].join("\n"),
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide
      });

      var lake;
      if (l.poly) {
        var shape = makeShape(l.poly, l.holes);
        lake = new THREE.Mesh(new THREE.ShapeGeometry(shape), waterMat);
        lake.rotation.x = -Math.PI / 2;
        lake.position.y = LAKE_WATER_Y;

        var shorePts = l.poly.map(function (p) {
          return new THREE.Vector3(p[0], 0.035, p[1]);
        });
        var shore = new THREE.LineLoop(
          new THREE.BufferGeometry().setFromPoints(shorePts),
          new THREE.LineBasicMaterial({
            color: 0x7fe6ff,
            transparent: true,
            opacity: 0.45
          })
        );
        state.scene.add(shore);
      } else {
        lake = new THREE.Mesh(new THREE.CircleGeometry(1, 48), waterMat);
        lake.rotation.x = -Math.PI / 2;
        lake.scale.set(l.rx, l.rz, 1);
        lake.position.set(l.x, LAKE_WATER_Y, l.z);
      }

      state.scene.add(lake);
      state.waterMats.push(waterMat);

      if ((l.name === "芙蓉湖" && !state.lakeLabelAdded) || (index === 0 && !state.lakeLabelAdded)) {
        var waterEl = document.createElement("div");
        waterEl.className = "water-label";
        waterEl.textContent = l.name || "芙蓉湖";
        var waterLabel = new THREE.CSS2DObject(waterEl);
        waterLabel.position.set(l.x, 0.8, l.z);
        state.scene.add(waterLabel);
        state.lakeLabelAdded = true;
      }
    });

    buildFish(data);
    buildSwans(data);

    // 运动场（跑道分道线 + 足球场标线 + 球门）与球场（地面 + 场地线 + 篮架/球网）
    buildSports(data);

    // 车辆、电动车与行人（动态 + 静态）
    buildTraffic(data);

    // 建筑立面细节共享材质（窗框/玻璃/门/腰线，顶点色）
    if (!state.facadeMat) {
      state.facadeMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.58,
        metalness: 0.12,
        transparent: true,
        opacity: 0.96,
        side: THREE.DoubleSide,
        emissive: new THREE.Color(0x06141c),
        emissiveIntensity: 0.28
      });
    }

    // 建筑
    data.buildings.forEach(function (b) {
      var fp = (window.NAMED_FOOTPRINTS || {})[b.id];
      if (fp && fp.anchor) {
        b.x = fp.anchor[0];
        b.z = fp.anchor[1];
      }

      var isOval = b.shape === "oval";
      var hasPoly = !!(fp && fp.poly);
      var hUnits = (b.parcel ? Math.min(b.h, 10) : b.h) / METERS_PER_UNIT;
      b.hUnits = hUnits;
      var extras = [];

      if (b.name === "小巨蛋") {
        buildXiaoJudan(b, hUnits);
        return;
      }

      var wall = new THREE.Color(b.color || 0xd8cdb9).lerp(new THREE.Color(0xe8dfd0), 0.35);
      var mat = new THREE.MeshStandardMaterial({
        color: wall,
        roughness: 0.82,
        metalness: 0.02,
        transparent: true,
        opacity: 0.96,
        depthWrite: true,
        emissive: new THREE.Color(BASE_EMISSIVE),
        emissiveIntensity: 0.15,
        side: THREE.DoubleSide
      });

      var shape = null;
      var geo;
      var mesh;

      if (hasPoly) {
        shape = new THREE.Shape();
        fp.poly.forEach(function (p, i) {
          if (i === 0) shape.moveTo(p[0], -p[1]);
          else shape.lineTo(p[0], -p[1]);
        });
        shape.closePath();

        (fp.holes || []).forEach(function (hole) {
          var path = new THREE.Path();
          hole.forEach(function (p, i) {
            if (i === 0) path.moveTo(p[0], -p[1]);
            else path.lineTo(p[0], -p[1]);
          });
          path.closePath();
          shape.holes.push(path);
        });

        geo = new THREE.ExtrudeGeometry(shape, {
          depth: hUnits,
          bevelEnabled: false,
          steps: 1
        });
        mesh = new THREE.Mesh(geo, mat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.y = 0;
      } else {
        geo = isOval
          ? new THREE.CylinderGeometry(1, 1, hUnits, 32)
          : new THREE.BoxGeometry(b.w, hUnits, b.d);
        mesh = new THREE.Mesh(geo, mat);
        if (isOval) mesh.scale.set(b.w / 2, 1, b.d / 2);
        mesh.position.set(b.x, hUnits / 2, b.z);
      }

      mesh.userData.building = b;
      mesh.castShadow = true;
      state.scene.add(mesh);

      var edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo),
        new THREE.LineBasicMaterial({
          color: 0x9fd8e8,
          transparent: true,
          opacity: 0.55
        })
      );
      mesh.add(edges);

      var roofMat = new THREE.MeshStandardMaterial({
        color: 0xb5523c,
        roughness: 0.9,
        metalness: 0.02,
        transparent: true,
        opacity: 0.96,
        emissive: new THREE.Color(0x1a0a06),
        emissiveIntensity: 0.2,
        side: THREE.DoubleSide
      });
      if (!state.roofMats) state.roofMats = [];
      state.roofMats.push({ mat: roofMat, base: roofMat.color.clone() });

      var roof = null;
      if (hasPoly) {
        roof = new THREE.Mesh(new THREE.ShapeGeometry(shape), roofMat);
        roof.rotation.x = -Math.PI / 2;
        roof.position.y = hUnits + 0.02;
        roof.castShadow = true;
        state.scene.add(roof);
      } else {
        roof = new THREE.Mesh(
          isOval
            ? new THREE.CylinderGeometry(1.02, 1.02, 0.15, 32)
            : new THREE.BoxGeometry(b.w + 0.3, 0.15, b.d + 0.3),
          roofMat
        );
        if (isOval) roof.scale.set(b.w / 2, 1, b.d / 2);
        roof.position.set(b.x, hUnits + 0.075, b.z);
        state.scene.add(roof);
      }

      // 立面细节：窗户 / 窗框 / 窗台 / 基座 / 腰线 / 大门 / 雨棚
      if (hasPoly && fp.poly && fp.poly.length >= 3) {
        var fpos = [];
        var fcol = [];
        appendFacadeGeometry(
          fpos, fcol, fp.poly, hUnits, wall,
          Math.floor(Math.abs(b.x * 37 + b.z * 53)) + 11, true
        );
        if (fpos.length) {
          var fgeo = new THREE.BufferGeometry();
          fgeo.setAttribute("position", new THREE.Float32BufferAttribute(fpos, 3));
          fgeo.setAttribute("color", new THREE.Float32BufferAttribute(fcol, 3));
          fgeo.computeVertexNormals();
          var facadeMesh = new THREE.Mesh(fgeo, state.facadeMat);
          facadeMesh.name = "facade-" + b.id;
          state.scene.add(facadeMesh);
          extras.push(facadeMesh);
        }
      }

      var floors = [];
      var floorMat = new THREE.MeshStandardMaterial({
        color: 0x9fc3c9,
        roughness: 0.7,
        metalness: 0.1,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        side: THREE.DoubleSide
      });

      var floorStep = 4 / METERS_PER_UNIT;
      for (var y = floorStep; y < hUnits - 0.05; y += floorStep) {
        var slab;
        if (hasPoly) {
          slab = new THREE.Mesh(new THREE.ShapeGeometry(shape), floorMat);
          slab.rotation.x = -Math.PI / 2;
          slab.position.y = y;
        } else {
          slab = new THREE.Mesh(
            isOval
              ? new THREE.CylinderGeometry(1, 1, 0.02, 24)
              : new THREE.BoxGeometry(b.w - 0.3, 0.02, b.d - 0.3),
            floorMat
          );
          if (isOval) slab.scale.set(b.w / 2, 1, b.d / 2);
          slab.position.set(b.x, y, b.z);
        }
        state.scene.add(slab);
        floors.push(slab);
      }

      var el = document.createElement("div");
      el.className = "building-label";
      el.textContent = b.name;

      var label = new THREE.CSS2DObject(el);
      label.position.set(b.x, hUnits + 1.2, b.z);
      state.scene.add(label);

      state.entries.push({
        building: b,
        mesh: mesh,
        roof: roof,
        edges: edges,
        floors: floors,
        extras: extras,
        label: label,
        footprint: hasPoly,
        categoryVisible: true
      });
    });

    buildFootprints();
    buildUnderground(data);
    buildTrees(data);
    buildFPColliders();
    setXray(state.xray);
  }

  /* ---------------- 真实建筑轮廓层 ---------------- */
  function buildFootprints() {
    var list = window.FOOTPRINTS || [];
    if (!list.length) return;

    var group = new THREE.Group();

    var mat = new THREE.MeshStandardMaterial({
      color: 0xb9b2a7,
      roughness: 0.85,
      metalness: 0.02,
      transparent: true,
      opacity: 0.92,
      depthWrite: true,
      side: THREE.DoubleSide
    });

    var groundMat = new THREE.MeshStandardMaterial({
      color: 0x2b4038,
      roughness: 1,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      side: THREE.DoubleSide
    });

    var lineMat = new THREE.LineBasicMaterial({
      color: 0x8fc6d4,
      transparent: true,
      opacity: 0.35
    });

    var genericFacadePos = [];
    var genericFacadeCol = [];
    var genericWallColor = new THREE.Color(0xb6b0a6);

    list.forEach(function (f, idx) {
      if (!f.poly || f.poly.length < 3) return;

      var shape = makeShape(f.poly, f.holes);

      if (f.ground) {
        var ground = new THREE.Mesh(new THREE.ShapeGeometry(shape), groundMat);
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = 0.03;
        group.add(ground);
        return;
      }

      var height = (f.h || 12) / METERS_PER_UNIT;
      var geo = new THREE.ExtrudeGeometry(shape, {
        depth: height,
        bevelEnabled: false,
        steps: 1
      });

      var mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0;
      mesh.castShadow = true;

      var edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo),
        lineMat
      );
      mesh.add(edges);

      group.add(mesh);

      appendFacadeGeometry(
        genericFacadePos, genericFacadeCol, f.poly, height, genericWallColor,
        9001 + idx * 17, false
      );
    });

    if (genericFacadePos.length && state.facadeMat) {
      var gfGeo = new THREE.BufferGeometry();
      gfGeo.setAttribute("position", new THREE.Float32BufferAttribute(genericFacadePos, 3));
      gfGeo.setAttribute("color", new THREE.Float32BufferAttribute(genericFacadeCol, 3));
      gfGeo.computeVertexNormals();
      var gfMesh = new THREE.Mesh(gfGeo, state.facadeMat);
      gfMesh.name = "generic-facades";
      group.add(gfMesh);
    }

    state.details = group;
    state.detailMat = mat;
    state.scene.add(group);
  }

  /* ---------------- 地下空间（示意） ---------------- */
  function buildUnderground(data) {
    var group = new THREE.Group();
    state.underground = group;

    var ug = data.underground || {};
    var lineMat = new THREE.LineBasicMaterial({
      color: 0xff9a66,
      transparent: true,
      opacity: 0.8
    });

    // 地下停车场
    if (ug.parking) {
      var p = ug.parking;
      var depth = p.depth || 6;

      var floor = new THREE.Mesh(
        new THREE.BoxGeometry(p.w, 0.35, p.d),
        new THREE.MeshStandardMaterial({
          color: 0x3a1c10,
          roughness: 0.9,
          metalness: 0.2,
          transparent: true,
          opacity: 0.85,
          emissive: new THREE.Color(0x5a2410),
          emissiveIntensity: 0.9
        })
      );
      floor.position.set(p.x, -depth, p.z);
      group.add(floor);

      // 地下空间线框
      var boxEdges = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(p.w, depth, p.d)),
        lineMat
      );
      boxEdges.position.set(p.x, -depth / 2, p.z);
      group.add(boxEdges);

      // 柱子
      var columnMat = new THREE.MeshStandardMaterial({
        color: 0xd98a5a,
        roughness: 0.4,
        metalness: 0.5,
        transparent: true,
        opacity: 0.75,
        emissive: new THREE.Color(0x5a2410),
        emissiveIntensity: 0.9
      });

      for (var cx = -p.w / 2 + 5; cx <= p.w / 2 - 5; cx += 8) {
        for (var cz = -p.d / 2 + 5; cz <= p.d / 2 - 5; cz += 8) {
          var column = new THREE.Mesh(
            new THREE.BoxGeometry(0.8, depth - 0.4, 0.8),
            columnMat
          );
          column.position.set(p.x + cx, -depth / 2, p.z + cz);
          group.add(column);
        }
      }

      // 车位线
      var lineMatSolid = new THREE.MeshStandardMaterial({
        color: 0xffd0b0,
        roughness: 0.8,
        transparent: true,
        opacity: 0.55,
        emissive: new THREE.Color(0x5a3020),
        emissiveIntensity: 0.8
      });

      for (var lx = -p.w / 2 + 3; lx <= p.w / 2 - 3; lx += 4) {
        var line = new THREE.Mesh(
          new THREE.BoxGeometry(0.12, 0.05, p.d - 2),
          lineMatSolid
        );
        line.position.set(p.x + lx, -depth + 0.25, p.z);
        group.add(line);
      }

      var pLabelEl = document.createElement("div");
      pLabelEl.className = "underground-label";
      pLabelEl.textContent = "地下停车场（示意）";
      var pLabel = new THREE.CSS2DObject(pLabelEl);
      pLabel.position.set(p.x, -depth + 0.5, p.z + p.d / 2 + 3);
      group.add(pLabel);
      state.undergroundLabels.push(pLabel);

      var upLight = new THREE.PointLight(0xff9a66, 1.6, 46, 2);
      upLight.position.set(p.x, -depth + 0.5, p.z);
      group.add(upLight);
    }

    // 地下通道
    (ug.tunnels || []).forEach(function (t) {
      var dx = t.x2 - t.x1;
      var dz = t.z2 - t.z1;
      var len = Math.sqrt(dx * dx + dz * dz);

      var tunnel = new THREE.Mesh(
        new THREE.BoxGeometry(len, 0.5, t.width),
        new THREE.MeshStandardMaterial({
          color: 0xd98a5a,
          roughness: 0.5,
          metalness: 0.4,
          transparent: true,
          opacity: 0.4,
          emissive: new THREE.Color(0x5a2410),
          emissiveIntensity: 0.9
        })
      );
      tunnel.position.set((t.x1 + t.x2) / 2, -0.8, (t.z1 + t.z2) / 2);
      tunnel.rotation.y = -Math.atan2(dz, dx);
      group.add(tunnel);

      var tEdges = new THREE.LineSegments(
        new THREE.EdgesGeometry(tunnel.geometry),
        lineMat
      );
      tEdges.position.copy(tunnel.position);
      tEdges.rotation.copy(tunnel.rotation);
      group.add(tEdges);
    });

    state.scene.add(group);
  }

  /* ---------------- 树木 ---------------- */
  function mulberry32(seed) {
    return function () {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function distanceToSegment(px, pz, x1, z1, x2, z2) {
    var dx = x2 - x1;
    var dz = z2 - z1;
    var len2 = dx * dx + dz * dz;
    var t = len2 ? ((px - x1) * dx + (pz - z1) * dz) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    var qx = x1 + t * dx;
    var qz = z1 + t * dz;
    return Math.sqrt((px - qx) * (px - qx) + (pz - qz) * (pz - qz));
  }

  function pointInPoly(x, z, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i][0];
      var zi = poly[i][1];
      var xj = poly[j][0];
      var zj = poly[j][1];
      if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) {
        inside = !inside;
      }
    }
    return inside;
  }

  function distanceToPolyline(px, pz, pts) {
    var best = Infinity;
    for (var i = 0; i < pts.length - 1; i++) {
      var d = distanceToSegment(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      if (d < best) best = d;
    }
    return best;
  }

  function buildTrees(data) {
    var rand = mulberry32(20261209);
    var LEAF_COLORS = [0x2f8a55, 0x3ca06a, 0x257349, 0x56b577, 0x369060];

    // 预先计算遮挡物的包围盒，加快放置判断
    var lakeBoxes = (data.lakes || []).map(function (l) {
      var poly = l.poly || null;
      if (!poly) return { l: l, ellipse: true };
      var minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
      poly.forEach(function (p) {
        if (p[0] < minx) minx = p[0];
        if (p[0] > maxx) maxx = p[0];
        if (p[1] < minz) minz = p[1];
        if (p[1] > maxz) maxz = p[1];
      });
      return { l: l, poly: poly, minx: minx, maxx: maxx, minz: minz, maxz: maxz };
    });

    var genericBoxes = (window.FOOTPRINTS || []).map(function (g) {
      if (!g.poly) return null;
      var minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
      g.poly.forEach(function (p) {
        if (p[0] < minx) minx = p[0];
        if (p[0] > maxx) maxx = p[0];
        if (p[1] < minz) minz = p[1];
        if (p[1] > maxz) maxz = p[1];
      });
      return { minx: minx, maxx: maxx, minz: minz, maxz: maxz };
    }).filter(Boolean);

    var buildingBoxes = (data.buildings || []).map(function (b) {
      return {
        minx: b.x - b.w / 2 - 1.0, maxx: b.x + b.w / 2 + 1.0,
        minz: b.z - b.d / 2 - 1.0, maxz: b.z + b.d / 2 + 1.0
      };
    });

    var fieldBoxes = [];
    (data.fields || []).forEach(function (f) {
      if (f.poly && f.poly.length) {
        var minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
        f.poly.forEach(function (p) {
          if (p[0] < minx) minx = p[0];
          if (p[0] > maxx) maxx = p[0];
          if (p[1] < minz) minz = p[1];
          if (p[1] > maxz) maxz = p[1];
        });
        fieldBoxes.push({ minx: minx - 1.0, maxx: maxx + 1.0, minz: minz - 1.0, maxz: maxz + 1.0 });
      } else {
        fieldBoxes.push({ ellipse: true, f: f });
      }
    });

    var courtBoxes = (data.courts || []).map(function (c) {
      if (!c.poly) return null;
      var minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
      c.poly.forEach(function (p) {
        if (p[0] < minx) minx = p[0];
        if (p[0] > maxx) maxx = p[0];
        if (p[1] < minz) minz = p[1];
        if (p[1] > maxz) maxz = p[1];
      });
      return { minx: minx - 0.9, maxx: maxx + 0.9, minz: minz - 0.9, maxz: maxz + 0.9 };
    }).filter(Boolean);

    var roadSegs = [];
    (data.roads || []).forEach(function (r) {
      var pts = r.pts;
      if (!pts || pts.length < 2) return;
      var half = (r.w || 1) / 2 + 0.55;
      for (var i = 0; i < pts.length - 1; i++) {
        roadSegs.push([pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], half]);
      }
    });

    function isBlocked(x, z) {
      var fbl = state.fillBlockers || [];
      for (var fbi = 0; fbi < fbl.length; fbi++) {
        var fr = fbl[fbi];
        if (x > fr[0] && x < fr[1] && z > fr[2] && z < fr[3]) return true;
      }
      for (var i = 0; i < buildingBoxes.length; i++) {
        var bb = buildingBoxes[i];
        if (x > bb.minx && x < bb.maxx && z > bb.minz && z < bb.maxz) return true;
      }
      for (var j = 0; j < genericBoxes.length; j++) {
        var gb = genericBoxes[j];
        if (x > gb.minx - 0.5 && x < gb.maxx + 0.5 && z > gb.minz - 0.5 && z < gb.maxz + 0.5) return true;
      }
      for (var k = 0; k < fieldBoxes.length; k++) {
        var fb = fieldBoxes[k];
        if (fb.ellipse) {
          var dx = (x - fb.f.x) / fb.f.rx;
          var dz = (z - fb.f.z) / fb.f.rz;
          if (dx * dx + dz * dz < 1.1) return true;
        } else if (x > fb.minx && x < fb.maxx && z > fb.minz && z < fb.maxz) {
          return true;
        }
      }
      for (var c = 0; c < courtBoxes.length; c++) {
        var cb = courtBoxes[c];
        if (x > cb.minx && x < cb.maxx && z > cb.minz && z < cb.maxz) return true;
      }
      for (var m = 0; m < lakeBoxes.length; m++) {
        var lb = lakeBoxes[m];
        if (lb.ellipse) {
          var ldx = (x - lb.l.x) / lb.l.rx;
          var ldz = (z - lb.l.z) / lb.l.rz;
          if (ldx * ldx + ldz * ldz < 1.15) return true;
        } else if (x > lb.minx && x < lb.maxx && z > lb.minz && z < lb.maxz) {
          if (pointInPoly(x, z, lb.poly)) return true;
        }
      }
      for (var s = 0; s < roadSegs.length; s++) {
        var rs = roadSegs[s];
        if (x > Math.min(rs[0], rs[2]) - rs[4] && x < Math.max(rs[0], rs[2]) + rs[4] &&
            z > Math.min(rs[1], rs[3]) - rs[4] && z < Math.max(rs[1], rs[3]) + rs[4]) {
          if (distanceToSegment(x, z, rs[0], rs[1], rs[2], rs[3]) < rs[4]) return true;
        }
      }
      return false;
    }

    var trees = [];

    function addTree(x, z, coniferProb) {
      if (isBlocked(x, z)) return false;
      var y = terrainHeightAt(x, z);
      var conifer = rand() < coniferProb;
      trees.push({
        x: x, y: Math.max(0, y) - 0.02, z: z,
        type: conifer ? 1 : 0,
        color: Math.floor(rand() * LEAF_COLORS.length),
        scale: 1.05 + rand() * 0.9,
        stretch: 0.9 + rand() * 0.4,
        rot: rand() * Math.PI * 2
      });
      return true;
    }

    // 1) 大片林地不再铺满“小点”：林区内部用连续绿地/地形林冠色表现，
    //    只在林地/园地边缘种一圈较密的实体树，内部仅稀疏点缀。
    function edgeSampleTrees(poly, spacing, offset, coniferProb, cap) {
      var placed = 0;
      var n = poly.length;
      for (var i = 0; i < n && placed < cap; i++) {
        var a = poly[i];
        var b = poly[(i + 1) % n];
        var dx = b[0] - a[0];
        var dz = b[1] - a[1];
        var len = Math.hypot(dx, dz);
        if (len < 0.3) continue;
        var nx = -dz / len;
        var nz = dx / len;
        var mx = (a[0] + b[0]) / 2;
        var mz = (a[1] + b[1]) / 2;
        var sign = pointInPoly(mx + nx * 0.05, mz + nz * 0.05, poly) ? 1 : -1;
        var count = Math.floor(len / spacing);
        for (var k = 0; k < count && placed < cap; k++) {
          var t = (k + 0.5 + (rand() - 0.5) * 0.55) / count;
          var off = offset * (0.55 + rand() * 0.95);
          var px = a[0] + dx * t + nx * sign * off;
          var pz = a[1] + dz * t + nz * sign * off;
          if (!pointInPoly(px, pz, poly)) continue;
          if (addTree(px, pz, coniferProb)) placed++;
        }
      }
      return placed;
    }

    function edgeSampleBushes(poly, spacing, offset, cap) {
      var placed = 0;
      var n = poly.length;
      for (var i = 0; i < n && placed < cap; i++) {
        var a = poly[i];
        var b = poly[(i + 1) % n];
        var dx = b[0] - a[0];
        var dz = b[1] - a[1];
        var len = Math.hypot(dx, dz);
        if (len < 0.3) continue;
        var nx = -dz / len;
        var nz = dx / len;
        var mx = (a[0] + b[0]) / 2;
        var mz = (a[1] + b[1]) / 2;
        var sign = pointInPoly(mx + nx * 0.05, mz + nz * 0.05, poly) ? 1 : -1;
        var count = Math.floor(len / spacing);
        for (var k = 0; k < count && placed < cap; k++) {
          var t = (k + 0.5 + (rand() - 0.5) * 0.6) / count;
          var off = offset * (0.5 + rand() * 1.0);
          var px = a[0] + dx * t + nx * sign * off;
          var pz = a[1] + dz * t + nz * sign * off;
          if (!pointInPoly(px, pz, poly)) continue;
          if (addBush(px, pz)) placed++;
        }
      }
      return placed;
    }

    var bushes = [];
    var flowers = [];
    var BUSH_COLORS = [0x1d5c3b, 0x287348, 0x358758];
    var FLOWER_COLORS = [0xf29bb0, 0xf6d06b, 0xc59bf2, 0xf28c6c];

    function addBush(x, z) {
      if (isBlocked(x, z)) return false;
      var bh = terrainHeightAt(x, z);
      bushes.push({
        x: x, y: Math.max(0, bh) + 0.005, z: z,
        scale: 0.65 + rand() * 0.95,
        color: Math.floor(rand() * BUSH_COLORS.length),
        rot: rand() * Math.PI * 2
      });
      return true;
    }

    function bboxOfPoly(poly) {
      var minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
      poly.forEach(function (p) {
        if (p[0] < minx) minx = p[0];
        if (p[0] > maxx) maxx = p[0];
        if (p[1] < minz) minz = p[1];
        if (p[1] > maxz) maxz = p[1];
      });
      return { minx: minx, maxx: maxx, minz: minz, maxz: maxz };
    }

    var EDGE_SPACING = { forest: 2.9, garden: 2.7, grass: 4.0, orchard: 3.0 };
    (data.greens || []).forEach(function (g) {
      if (!g.poly || g.poly.length < 3) return;
      var kind = g.kind;
      var areaUnits = (g.area || 0) / (METERS_PER_UNIT * METERS_PER_UNIT);
      if (kind === "flower") {
        var bb = bboxOfPoly(g.poly);
        var fCount = Math.max(2, Math.min(70, Math.round(areaUnits * 1.2)));
        for (var fi = 0, ft = 0; fi < fCount && ft < fCount * 8; ft++) {
          var fx2 = bb.minx + rand() * (bb.maxx - bb.minx);
          var fz2 = bb.minz + rand() * (bb.maxz - bb.minz);
          if (!pointInPoly(fx2, fz2, g.poly) || isBlocked(fx2, fz2)) continue;
          flowers.push({
            x: fx2, y: Math.max(0, terrainHeightAt(fx2, fz2)) + 0.03, z: fz2,
            scale: 0.6 + rand() * 0.8,
            color: Math.floor(rand() * FLOWER_COLORS.length)
          });
          fi++;
        }
        return;
      }
      var spacing = EDGE_SPACING[kind];
      if (!spacing) return;
      var coniferProb = kind === "forest" ? 0.45 : 0.25;
      edgeSampleTrees(g.poly, spacing, 0.75, coniferProb, 650);
      if (areaUnits > 120) {
        edgeSampleTrees(g.poly, spacing * 1.55, 1.35, coniferProb, 420);
      }
      // 内部只保留极稀疏的散树，避免密集小点
      if (areaUnits > 20) {
        var innerCount = Math.min(70, Math.round(areaUnits * 0.014));
        var bb2 = bboxOfPoly(g.poly);
        for (var ii = 0, it = 0; ii < innerCount && it < innerCount * 8; it++) {
          var ix = bb2.minx + rand() * (bb2.maxx - bb2.minx);
          var iz = bb2.minz + rand() * (bb2.maxz - bb2.minz);
          if (!pointInPoly(ix, iz, g.poly)) continue;
          if (addTree(ix, iz, coniferProb)) ii++;
        }
      }
      if (kind === "forest") edgeSampleBushes(g.poly, 6.5, 0.45, 220);
    });

    // 2) 山体林缘：用 DEM 林冠遮罩的过渡带（0.12~0.6）确定林缘位置，
    //    在大片连续林冠的边缘补一圈实体树。
    var hillTarget = 420;
    var hillPlaced = 0;
    var hillTries = 0;
    while (hillPlaced < hillTarget && hillTries < hillTarget * 16) {
      hillTries++;
      var hx = -300 + rand() * 600;
      var hz = -260 + rand() * 520;
      var hh = terrainHeightAt(hx, hz);
      if (hh < 0.2) continue;
      var fc = terrainForestAt(hx, hz);
      if (fc < 0.12 || fc > 0.62) continue;
      if (rand() > 0.65) continue;
      if (addTree(hx, hz, 0.45)) hillPlaced++;
    }

    // 3) 校园平地 / 道路与建筑周围的零散行道树（数量克制）
    var flatTarget = 190;
    var flatPlaced = 0;
    var flatTries = 0;
    while (flatPlaced < flatTarget && flatTries < flatTarget * 20) {
      flatTries++;
      var fx = -195 + rand() * 365;
      var fz = -150 + rand() * 290;
      if (terrainHeightAt(fx, fz) > 0.08) continue;
      if (addTree(fx, fz, 0.22)) flatPlaced++;
    }

    // 4) 湖岸沿线补几棵岸边树（芙蓉湖及其他水体）
    var shoreTarget = 130;
    var shorePlaced = 0;
    (data.lakes || []).forEach(function (l) {
      if (!l.poly || l.poly.length < 3) return;
      var poly = l.poly;
      var n = poly.length;
      for (var si = 0; si < n && shorePlaced < shoreTarget; si++) {
        var a = poly[si];
        var b = poly[(si + 1) % n];
        var dx = b[0] - a[0];
        var dz = b[1] - a[1];
        var len = Math.hypot(dx, dz);
        if (len < 0.4) continue;
        var nx = -dz / len;
        var nz = dx / len;
        var mx = (a[0] + b[0]) / 2;
        var mz = (a[1] + b[1]) / 2;
        var sign = pointInPoly(mx + nx * 0.05, mz + nz * 0.05, poly) ? -1 : 1;
        var cnt = Math.floor(len / 9.0);
        for (var sk = 0; sk < cnt && shorePlaced < shoreTarget; sk++) {
          var st = (sk + 0.5 + (rand() - 0.5) * 0.7) / cnt;
          var off = 0.8 + rand() * 1.4;
          var px2 = a[0] + dx * st + nx * sign * off;
          var pz2 = a[1] + dz * st + nz * sign * off;
          if (pointInPoly(px2, pz2, poly)) continue;
          if (addTree(px2, pz2, 0.18)) shorePlaced++;
        }
      }
    });

    // 5) 灌木与花丛：沿林缘/湖岸点缀（变量在上面已初始化）
    function mergeGeoms(list) {
      var pos = [];
      var norm = [];
      list.forEach(function (g) {
        var gg = g.index ? g.toNonIndexed() : g;
        var p = gg.getAttribute("position");
        var n = gg.getAttribute("normal");
        for (var i = 0; i < p.count; i++) {
          pos.push(p.getX(i), p.getY(i), p.getZ(i));
          if (n) norm.push(n.getX(i), n.getY(i), n.getZ(i));
        }
      });
      var out = new THREE.BufferGeometry();
      out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      if (norm.length) out.setAttribute("normal", new THREE.Float32BufferAttribute(norm, 3));
      return out;
    }

    // 用 InstancedMesh 渲染：所有树干 1 个实例网格，树冠按（类型 × 颜色）分 10 组
    var trunkGeo = new THREE.CylinderGeometry(0.065, 0.11, 0.5, 5);
    trunkGeo.translate(0, 0.25, 0);
    var broadGeo = new THREE.IcosahedronGeometry(0.42, 1);
    broadGeo.scale(1, 0.9, 1);
    broadGeo.translate(0, 0.84, 0);
    var coneLow = new THREE.ConeGeometry(0.35, 0.72, 7);
    coneLow.translate(0, 0.72, 0);
    var coneHigh = new THREE.ConeGeometry(0.24, 0.56, 7);
    coneHigh.translate(0, 1.08, 0);
    var coniferGeo = mergeGeoms([coneLow, coneHigh]);

    var trunkMat = new THREE.MeshStandardMaterial({ color: 0x1a2a2a, roughness: 1 });
    var leafMats = LEAF_COLORS.map(function (c) {
      return new THREE.MeshStandardMaterial({
        color: c,
        roughness: 0.85,
        emissive: new THREE.Color(0x0a2a1c),
        emissiveIntensity: 0.4,
        flatShading: true
      });
    });
    if (!state.leafMats) state.leafMats = [];
    leafMats.forEach(function (m) { state.leafMats.push({ mat: m, base: m.color.clone() }); });

    var groups = {};
    var trunkMatrices = [];
    trees.forEach(function (t) {
      var dummy = new THREE.Object3D();
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.y = t.rot;
      dummy.scale.set(t.scale, t.scale * t.stretch, t.scale);
      dummy.updateMatrix();
      trunkMatrices.push(dummy.matrix.clone());
      var key = t.type + "_" + t.color;
      if (!groups[key]) groups[key] = { type: t.type, color: t.color, matrices: [] };
      groups[key].matrices.push(dummy.matrix.clone());
    });

    var group = new THREE.Group();
    group.name = "trees";

    var trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, trunkMatrices.length);
    for (var ti = 0; ti < trunkMatrices.length; ti++) trunkMesh.setMatrixAt(ti, trunkMatrices[ti]);
    trunkMesh.instanceMatrix.needsUpdate = true;
    trunkMesh.frustumCulled = false;
    trunkMesh.castShadow = true;
    group.add(trunkMesh);

    Object.keys(groups).forEach(function (key) {
      var grp = groups[key];
      var geo = grp.type === 1 ? coniferGeo : broadGeo;
      var mesh = new THREE.InstancedMesh(geo, leafMats[grp.color], grp.matrices.length);
      for (var i = 0; i < grp.matrices.length; i++) mesh.setMatrixAt(i, grp.matrices[i]);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      group.add(mesh);
    });

    // 灌木实例
    if (bushes.length) {
      var bushGeo = new THREE.IcosahedronGeometry(0.17, 0);
      var bushMats = BUSH_COLORS.map(function (c) {
        return new THREE.MeshStandardMaterial({
          color: c, roughness: 0.92, flatShading: true,
          emissive: new THREE.Color(0x082418), emissiveIntensity: 0.35
        });
      });
      bushMats.forEach(function (m) { state.leafMats.push({ mat: m, base: m.color.clone() }); });
      var bushGroups = {};
      bushes.forEach(function (b) {
        var dummy = new THREE.Object3D();
        dummy.position.set(b.x, b.y + 0.1 * b.scale, b.z);
        dummy.rotation.y = b.rot;
        dummy.scale.set(b.scale * 1.15, b.scale * 0.78, b.scale * 1.05);
        dummy.updateMatrix();
        if (!bushGroups[b.color]) bushGroups[b.color] = [];
        bushGroups[b.color].push(dummy.matrix.clone());
      });
      Object.keys(bushGroups).forEach(function (ci) {
        var arr = bushGroups[ci];
        var mesh = new THREE.InstancedMesh(bushGeo, bushMats[ci], arr.length);
        for (var i = 0; i < arr.length; i++) mesh.setMatrixAt(i, arr[i]);
        mesh.instanceMatrix.needsUpdate = true;
        mesh.frustumCulled = false;
        group.add(mesh);
      });
    }

    // 花丛点缀
    if (flowers.length) {
      var flowerGeo = new THREE.IcosahedronGeometry(0.055, 0);
      var flowerMats = FLOWER_COLORS.map(function (c) {
        return new THREE.MeshStandardMaterial({
          color: c, roughness: 0.8, flatShading: true,
          emissive: new THREE.Color(c), emissiveIntensity: 0.35
        });
      });
      var flowerGroups = {};
      flowers.forEach(function (fl) {
        var dummy = new THREE.Object3D();
        dummy.position.set(fl.x, fl.y + 0.05, fl.z);
        dummy.rotation.y = fl.x * 1.7 + fl.z;
        dummy.scale.setScalar(fl.scale);
        dummy.updateMatrix();
        if (!flowerGroups[fl.color]) flowerGroups[fl.color] = [];
        flowerGroups[fl.color].push(dummy.matrix.clone());
      });
      Object.keys(flowerGroups).forEach(function (ci) {
        var arr = flowerGroups[ci];
        var mesh = new THREE.InstancedMesh(flowerGeo, flowerMats[ci], arr.length);
        for (var i = 0; i < arr.length; i++) mesh.setMatrixAt(i, arr[i]);
        mesh.instanceMatrix.needsUpdate = true;
        mesh.frustumCulled = false;
        group.add(mesh);
      });
    }

    state.treeCount = trees.length;
    state.bushCount = bushes.length;
    state.flowerCount = flowers.length;
    state.scene.add(group);
  }

  /* ---------------- 透视开关 ---------------- */
  function setXray(on) {
    state.xray = on;
    state.ground.material.opacity = on ? 0.55 : 0.96;
    state.underground.visible = on;
    state.undergroundLabels.forEach(function (label) {
      label.visible = on;
    });
    if (state.detailMat) state.detailMat.opacity = on ? 0.3 : 0.92;
    if (state.facadeMat) {
      state.facadeMat.opacity = on ? 0.2 : 0.96;
      state.facadeMat.depthWrite = !on;
    }

    state.entries.forEach(function (entry) {
      entry.mesh.material.opacity = on ? 0.44 : 0.96;
      entry.mesh.material.depthWrite = !on;
      if (entry.roof) entry.roof.material.opacity = on ? 0.65 : 0.98;
      entry.edges.visible = entry.categoryVisible;
      entry.floors.forEach(function (slab) {
        slab.visible = on && entry.categoryVisible;
      });
    });
  }

  /* ---------------- 主题接口 ---------------- */
  function applyTheme(theme) {
    if (!theme) return;

    if (theme.sky !== undefined) state.scene.background.set(theme.sky);
    if (state.scene.fog) {
      if (theme.fog !== undefined) state.scene.fog.color.set(theme.fog);
      if (theme.fogNear !== undefined) state.scene.fog.near = theme.fogNear;
      if (theme.fogFar !== undefined) state.scene.fog.far = theme.fogFar;
    }

    if (state.sun) {
      if (theme.sun !== undefined) state.sun.color.set(theme.sun);
      if (theme.sunIntensity !== undefined) state.sun.intensity = theme.sunIntensity;
    }

    if (state.hemi) {
      if (theme.hemi !== undefined) state.hemi.color.set(theme.hemi);
      if (theme.hemiIntensity !== undefined) state.hemi.intensity = theme.hemiIntensity;
    }

    state.waterMats.forEach(function (mat) {
      if (theme.water !== undefined) mat.uniforms.uColor.value.set(theme.water);
    });
  }

  /* ---------------- 天气与场景交互（雪/雨/湿润） ---------------- */
  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  function setWeatherFX(fx) {
    if (!fx) return;
    var rain = clamp01(fx.rain || 0);
    var snow = clamp01(fx.snow || 0);
    var wet = clamp01(fx.wet || 0);
    var af = state.appliedFX;
    if (Math.abs(rain - af.rain) < 0.004 && Math.abs(snow - af.snow) < 0.003 &&
        Math.abs(wet - af.wet) < 0.004) return;
    af.rain = rain;
    af.snow = snow;
    af.wet = wet;

    // 湖面：雨滴涟漪增强波纹、雪天变缓变浅
    state.waterMats.forEach(function (mat) {
      if (mat.uniforms.uRain) mat.uniforms.uRain.value = rain;
      if (mat.uniforms.uSnow) mat.uniforms.uSnow.value = snow;
    });

    // 建筑屋顶积雪
    (state.roofMats || []).forEach(function (r) {
      r.mat.color.copy(r.base).lerp(FX_SNOW_ROOF, snow * 0.88);
      r.mat.roughness = 0.9 - snow * 0.15;
    });

    // 草地 / 树冠挂雪
    (state.greenMats || []).forEach(function (g) {
      g.mat.color.copy(g.base).lerp(FX_SNOW_GREEN, snow * 0.55);
    });
    (state.leafMats || []).forEach(function (l) {
      l.mat.color.copy(l.base).lerp(FX_SNOW_LEAF, snow * 0.52);
    });

    // 地形覆雪
    if (state.terrainMesh) {
      var tm = state.terrainMesh.material;
      tm.emissive.copy(FX_TERRAIN_EM).lerp(FX_SNOW_TERRAIN_EM, snow * 0.8);
      tm.emissiveIntensity = 0.25 + snow * 0.3;
    }

    // 道路：雨天变深变光滑反光，雪天泛白
    (state.roadBase || []).forEach(function (rb) {
      rb.mat.color.copy(rb.color);
      if (wet > 0.01) rb.mat.color.multiplyScalar(1 - 0.22 * wet);
      rb.mat.roughness = rb.roughness * (1 - wet * 0.62);
      rb.mat.metalness = rb.metalness + wet * 0.35;
      rb.mat.emissiveIntensity = rb.emissiveIntensity + wet * 0.25;
      if (snow > 0.01) {
        rb.mat.color.lerp(FX_SNOW_ROAD, snow * 0.5);
        rb.mat.roughness = Math.max(rb.mat.roughness, 0.55);
      }
    });
  }

  /* ---------------- 选中高亮 ---------------- */
  function select(id) {
    state.entries.forEach(function (entry) {
      var on = entry.building.id === id;
      entry.mesh.material.emissive.setHex(on ? SELECTED_EMISSIVE : BASE_EMISSIVE);
      entry.mesh.material.emissiveIntensity = on ? 1.1 : 0.7;
      entry.mesh.scale.setScalar(on && !entry.footprint ? 1.03 : 1);
    });
    state.selectedId = id;
  }

  /* ---------------- 相机飞行 ---------------- */
  function focus(building) {
    if (state.firstPerson && state.firstPerson.enabled) setFirstPerson(false);
    var size = Math.max(building.w, building.d);
    var h = building.hUnits || 3;
    var toPos = new THREE.Vector3(
      building.x + size * 1.3 + 20,
      Math.max(h * 4, 14),
      building.z + size * 1.8 + 30
    );
    var toTarget = new THREE.Vector3(building.x, 0, building.z);

    state.flying = {
      t: 0,
      duration: 0.9,
      fromPos: state.camera.position.clone(),
      toPos: toPos,
      fromTarget: state.controls.target.clone(),
      toTarget: toTarget
    };
  }

  function flyTo(pos, target, duration) {
    if (state.firstPerson && state.firstPerson.enabled) setFirstPerson(false);
    state.flying = {
      t: 0,
      duration: duration || 1.3,
      fromPos: state.camera.position.clone(),
      toPos: new THREE.Vector3(pos[0], pos[1], pos[2]),
      fromTarget: state.controls.target.clone(),
      toTarget: new THREE.Vector3(target[0], target[1], target[2])
    };
  }

  /* ---------------- 最短路线渲染 ---------------- */
  function disposeGroup(group) {
    if (!group) return;
    group.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    });
  }

  function clearRoute() {
    if (state.routeGroup) {
      state.routeGroup.traverse(function (o) {
        if (o.element && o.element.parentNode) {
          o.element.parentNode.removeChild(o.element);
        }
      });
      state.scene.remove(state.routeGroup);
      disposeGroup(state.routeGroup);
      state.routeGroup = null;
      state.routeMat = null;
    }
  }

  function showRoute(points) {
    clearRoute();
    if (!points || points.length < 2) return;
    var group = new THREE.Group();
    group.name = "route";

    function buildRibbonGeo(width, y) {
      var half = width / 2;
      var left = offsetPolyline(points, half);
      var right = offsetPolyline(points, -half);
      var cum = 0;
      var pos = [];
      var dist = [];
      function pushV(p, d) {
        pos.push(p[0], y, p[1]);
        dist.push(d);
      }
      for (var i = 0; i < points.length - 1; i++) {
        var segLen = Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
        var d0 = cum;
        var d1 = cum + segLen;
        var l0 = left[i], r0 = right[i], l1 = left[i + 1], r1 = right[i + 1];
        pushV(l0, d0); pushV(l1, d1); pushV(r0, d0);
        pushV(r0, d0); pushV(l1, d1); pushV(r1, d1);
        cum = d1;
      }
      var g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("aDist", new THREE.Float32BufferAttribute(dist, 1));
      return g;
    }

    // 外侧柔光带 + 内侧流动亮带
    var glow = new THREE.Mesh(
      buildRibbonGeo(1.9, 0.082),
      new THREE.MeshBasicMaterial({
        color: 0x19e3ff, transparent: true, opacity: 0.28,
        depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending
      })
    );
    glow.renderOrder = 5;
    group.add(glow);

    var geo = buildRibbonGeo(0.8, 0.088);
    var mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0x19f0ff) }
      },
      vertexShader: [
        "attribute float aDist;",
        "varying float vDist;",
        "void main() {",
        "  vDist = aDist;",
        "  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);",
        "}"
      ].join("\n"),
      fragmentShader: [
        "uniform float uTime;",
        "uniform vec3 uColor;",
        "varying float vDist;",
        "void main() {",
        "  float flow = smoothstep(0.45, 1.0, sin(vDist * 1.5 - uTime * 5.5) * 0.5 + 0.5);",
        "  vec3 col = mix(uColor, vec3(1.0, 0.95, 0.55), flow * 0.85);",
        "  float alpha = 0.86 + flow * 0.14;",
        "  gl_FragColor = vec4(col, alpha);",
        "}"
      ].join("\n"),
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    var ribbon = new THREE.Mesh(geo, mat);
    ribbon.renderOrder = 6;
    group.add(ribbon);
    state.routeMat = mat;

    function addMarker(p, color, text) {
      var ring = new THREE.Mesh(
        new THREE.RingGeometry(0.55, 0.82, 28),
        new THREE.MeshBasicMaterial({
          color: color, transparent: true, opacity: 0.9,
          side: THREE.DoubleSide, depthWrite: false
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(p[0], 0.095, p[1]);
      ring.renderOrder = 6;
      group.add(ring);
      var dot = new THREE.Mesh(
        new THREE.CircleGeometry(0.22, 20),
        new THREE.MeshBasicMaterial({
          color: color, transparent: true, opacity: 0.95,
          side: THREE.DoubleSide, depthWrite: false
        })
      );
      dot.rotation.x = -Math.PI / 2;
      dot.position.set(p[0], 0.097, p[1]);
      dot.renderOrder = 6;
      group.add(dot);
      var el = document.createElement("div");
      el.className = "route-pin " + (text === "起点" ? "is-start" : "is-end");
      el.textContent = text;
      var label = new THREE.CSS2DObject(el);
      label.position.set(p[0], 0.95, p[1]);
      group.add(label);
    }
    addMarker(points[0], 0x6fffd0, "起点");
    addMarker(points[points.length - 1], 0xffd166, "终点");

    state.routeGroup = group;
    state.scene.add(group);
  }

  /* ---------------- 分类筛选 ---------------- */
  function filter(category) {
    state.entries.forEach(function (entry) {
      var show = !category || entry.building.category === category;
      entry.mesh.visible = show;
      if (entry.roof) entry.roof.visible = show;
      entry.edges.visible = show;
      entry.categoryVisible = show;
      entry.label.visible = show;
      (entry.extras || []).forEach(function (m) { m.visible = show; });
      entry.floors.forEach(function (slab) {
        slab.visible = show && state.xray;
      });
    });

    if (state.details) state.details.visible = !category;
  }

  /* 标签避让 */
  var labelVector = new THREE.Vector3();

  function updateLabels() {
    var w = state.container.clientWidth;
    var h = state.container.clientHeight;
    if (!w || !h) return;

    var candidates = [];

    state.entries.forEach(function (entry) {
      if (!entry.categoryVisible) {
        entry.label.visible = false;
        return;
      }

      labelVector
        .set(entry.building.x, entry.building.hUnits + 1.2, entry.building.z)
        .project(state.camera);

      if (labelVector.z < -1 || labelVector.z > 1) {
        entry.label.visible = false;
        return;
      }

      candidates.push({
        entry: entry,
        x: (labelVector.x * 0.5 + 0.5) * w,
        y: (-labelVector.y * 0.5 + 0.5) * h,
        priority:
          entry.building.h +
          (entry.building.id === state.selectedId ? 1000 : 0)
      });
    });

    candidates.sort(function (a, b) {
      return b.priority - a.priority;
    });

    var accepted = [];

    candidates.forEach(function (candidate) {
      var ok = accepted.every(function (other) {
        var dx = (other.x - candidate.x) / 135;
        var dy = (other.y - candidate.y) / 32;
        return dx * dx + dy * dy > 1;
      });

      candidate.entry.label.visible = ok;
      if (ok) accepted.push(candidate);
    });
  }

  /* ---------------- 窗口自适应 ---------------- */
  function resize() {
    if (!state.container) return;
    var w = state.container.clientWidth;
    var h = state.container.clientHeight;

    state.camera.aspect = w / h;
    state.camera.updateProjectionMatrix();
    state.renderer.setSize(w, h);
    state.labelRenderer.setSize(w, h);
  }

  /* ---------------- 渲染循环 ---------------- */
  function animate() {
    requestAnimationFrame(animate);

    var dt = Math.min(state.clock.getDelta(), 0.05);
    state.elapsed += dt;
    state.waterMats.forEach(function (mat) {
      mat.uniforms.uTime.value = state.elapsed;
    });
    updateFish(state.elapsed);
    updateSwans(state.elapsed);
    if (state.routeMat) state.routeMat.uniforms.uTime.value = state.elapsed;
    if (state.traffic) state.traffic.update(dt, state.elapsed);

    if (window.Weather && Weather.update) Weather.update(dt);

    if (state.firstPerson && state.firstPerson.enabled) {
      updateFirstPerson(dt);
    } else {
      if (state.flying) {
        var f = state.flying;
        f.t = Math.min(1, f.t + dt / f.duration);
        var k = f.t * f.t * (3 - 2 * f.t);
        state.camera.position.lerpVectors(f.fromPos, f.toPos, k);
        state.controls.target.lerpVectors(f.fromTarget, f.toTarget, k);
        if (f.t >= 1) state.flying = null;
      } else {
        updateFreeMove(dt);
      }
      state.controls.update();
    }

    state.camera.updateMatrixWorld();
    updateLabels();
    state.renderer.render(state.scene, state.camera);
    state.labelRenderer.render(state.scene, state.camera);
  }

  window.Scene3D = {
    init: init,
    build: build,
    select: select,
    focus: focus,
    flyTo: flyTo,
    setFirstPerson: setFirstPerson,
    isFirstPerson: function () { return !!(state.firstPerson && state.firstPerson.enabled); },
    startGuidedWalk: startGuidedWalk,
    stopGuidedWalk: stopGuidedWalk,
    getGuidedProgress: getGuidedProgress,
    showRoute: showRoute,
    clearRoute: clearRoute,
    filter: filter,
    setXray: setXray,
    applyTheme: applyTheme,
    setWeatherFX: setWeatherFX,
    getScene: function () { return state.scene; },
    getCamera: function () { return state.camera; },
    getRenderer: function () { return state.renderer; },
    getEntries: function () { return state.entries; }
  };
})();
