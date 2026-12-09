/* ============================================================
   场景层：Three.js 初始化、建模、相机飞行、筛选
   对外暴露 window.Scene3D，其他文件通过它调用 3D 能力。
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
    entries: [],        // 每栋建筑：{ building, mesh, roof, label }
    selectedId: null,
    flying: null,       // 相机飞行动画状态
    clock: null
  };

  var GROUND_W = 700;
  var GROUND_D = 600;

  /* ---------------- 初始化 ---------------- */
  function init(container) {
    state.container = container;

    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0xdfe9f5);
    scene.fog = new THREE.Fog(0xdfe9f5, 320, 620);

    var camera = new THREE.PerspectiveCamera(
      45,
      container.clientWidth / container.clientHeight,
      0.1,
      2000
    );
    camera.position.set(0, 300, 110);

    var renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputEncoding = THREE.sRGBEncoding;
    container.appendChild(renderer.domElement);

    // 文字标签用 CSS 渲染，清晰且不吃 WebGL 性能
    var labelRenderer = new THREE.CSS2DRenderer();
    labelRenderer.setSize(container.clientWidth, container.clientHeight);
    labelRenderer.domElement.style.position = "absolute";
    labelRenderer.domElement.style.top = "0";
    labelRenderer.domElement.style.left = "0";
    labelRenderer.domElement.style.pointerEvents = "none";
    container.appendChild(labelRenderer.domElement);

    // 光照：半球光给环境底色，平行光负责阴影
    scene.add(new THREE.HemisphereLight(0xffffff, 0x7f8c8d, 0.6));

    var sun = new THREE.DirectionalLight(0xffffff, 0.75);
    sun.position.set(120, 190, 110);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 700;
    sun.shadow.camera.left = -220;
    sun.shadow.camera.right = 220;
    sun.shadow.camera.top = 220;
    sun.shadow.camera.bottom = -220;
    sun.shadow.bias = -0.0004;
    scene.add(sun);

    // 地面
    var ground = new THREE.Mesh(
      new THREE.PlaneGeometry(GROUND_W, GROUND_D),
      new THREE.MeshStandardMaterial({ color: 0x6f8f5f, roughness: 1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // 淡淡的网格，帮助判断距离
    var grid = new THREE.GridHelper(320, 32, 0xffffff, 0xffffff);
    grid.material.transparent = true;
    grid.material.opacity = 0.14;
    grid.position.y = 0.02;
    scene.add(grid);

    // 轨道控制：拖拽旋转、右键平移、滚轮缩放
    var controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 30;
    controls.maxDistance = 420;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.target.set(0, 0, 10);

    state.scene = scene;
    state.camera = camera;
    state.renderer = renderer;
    state.labelRenderer = labelRenderer;
    state.controls = controls;
    state.clock = new THREE.Clock();

    window.addEventListener("resize", resize);
    animate();
  }

  /* ---------------- 建模 ---------------- */
  function build(data) {
    // 道路
    data.roads.forEach(function (r) {
      var dx = r.x2 - r.x1;
      var dz = r.z2 - r.z1;
      var len = Math.sqrt(dx * dx + dz * dz);

      var road = new THREE.Mesh(
        new THREE.BoxGeometry(len, 0.15, r.width),
        new THREE.MeshStandardMaterial({ color: 0x69737b, roughness: 1 })
      );
      road.position.set((r.x1 + r.x2) / 2, 0.08, (r.z1 + r.z2) / 2);
      road.rotation.y = -Math.atan2(dz, dx);
      road.receiveShadow = true;
      state.scene.add(road);
    });

    // 湖面：圆片沿 y 轴压扁成椭圆
    (data.lakes || []).forEach(function (l) {
      var lake = new THREE.Mesh(
        new THREE.CircleGeometry(1, 48),
        new THREE.MeshStandardMaterial({
          color: 0x5fa8d3,
          roughness: 0.3,
          metalness: 0.15,
          transparent: true,
          opacity: 0.92
        })
      );
      lake.rotation.x = -Math.PI / 2;
      lake.scale.set(l.rx, l.rz, 1);
      lake.position.set(l.x, 0.05, l.z);
      lake.receiveShadow = true;
      state.scene.add(lake);
    });

    // 运动场：红色跑道环 + 绿色内场
    (data.fields || []).forEach(function (f) {
      var inner = new THREE.Mesh(
        new THREE.CircleGeometry(0.74, 48),
        new THREE.MeshStandardMaterial({ color: 0x6f9e5f, roughness: 1 })
      );
      inner.rotation.x = -Math.PI / 2;
      inner.scale.set(f.rx, f.rz, 1);
      inner.position.set(f.x, 0.06, f.z);
      inner.receiveShadow = true;
      state.scene.add(inner);

      var ring = new THREE.Mesh(
        new THREE.RingGeometry(0.74, 1, 48),
        new THREE.MeshStandardMaterial({
          color: 0xb45f4a,
          roughness: 0.95,
          side: THREE.DoubleSide
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.scale.set(f.rx, f.rz, 1);
      ring.position.set(f.x, 0.07, f.z);
      ring.receiveShadow = true;
      state.scene.add(ring);
    });

    // 建筑
    data.buildings.forEach(function (b) {
      var isOval = b.shape === "oval";

      var mesh = new THREE.Mesh(
        isOval
          ? new THREE.CylinderGeometry(1, 1, b.h, 32)
          : new THREE.BoxGeometry(b.w, b.h, b.d),
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(b.color),
          roughness: 0.72,
          metalness: 0.04
        })
      );
      if (isOval) mesh.scale.set(b.w / 2, 1, b.d / 2);
      mesh.position.set(b.x, b.h / 2, b.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.building = b;
      state.scene.add(mesh);

      // 楼顶压边，避免所有建筑都像纯色积木
      var roof = new THREE.Mesh(
        isOval
          ? new THREE.CylinderGeometry(1.02, 1.02, 0.6, 32)
          : new THREE.BoxGeometry(b.w + 0.6, 0.6, b.d + 0.6),
        new THREE.MeshStandardMaterial({ color: 0x34495e, roughness: 0.9 })
      );
      if (isOval) roof.scale.set(b.w / 2, 1, b.d / 2);
      roof.position.set(b.x, b.h + 0.3, b.z);
      roof.castShadow = true;
      state.scene.add(roof);

      // 图书馆的中庭：屋顶中央开一块绿地，俯视时能认出来
      if (b.id === "library") {
        var court = new THREE.Mesh(
          new THREE.BoxGeometry(b.w * 0.42, 0.5, b.d * 0.42),
          new THREE.MeshStandardMaterial({ color: 0x4f7f5a, roughness: 1 })
        );
        court.position.set(b.x, b.h + 0.58, b.z);
        state.scene.add(court);
      }

      // CSS2D 文字标签
      var el = document.createElement("div");
      el.className = "building-label";
      el.textContent = b.name;

      var label = new THREE.CSS2DObject(el);
      label.position.set(b.x, b.h + 5, b.z);
      state.scene.add(label);

      state.entries.push({
        building: b,
        mesh: mesh,
        roof: roof,
        label: label,
        categoryVisible: true
      });
    });

    buildTrees(data);
  }

  /* ---------------- 树木（纯装饰） ---------------- */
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

  function buildTrees(data) {
    var rand = mulberry32(20261209);

    var trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 1.5, 5);
    var leafGeo = new THREE.ConeGeometry(1.1, 3.6, 6);
    var trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4f2a, roughness: 1 });
    var leafMats = [0x2f7d4f, 0x3d8b57, 0x26704a, 0x4a9a63].map(function (c) {
      return new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 });
    });

    var spots = [
      { x0: 10, x1: 62, z0: -92, z1: -25, count: 24 },
      { x0: -136, x1: -80, z0: -60, z1: 90, count: 30 },
      { x0: -12, x1: 58, z0: -22, z1: 38, count: 20 },
      { x0: 58, x1: 120, z0: -20, z1: 92, count: 22 },
      { x0: -80, x1: 80, z0: 82, z1: 130, count: 26 },
      { x0: -80, x1: 80, z0: -96, z1: -78, count: 14 },
      { x0: -140, x1: 140, z0: 116, z1: 160, count: 34 }
    ];

    var group = new THREE.Group();

    spots.forEach(function (spot) {
      var placed = 0;
      var tries = 0;

      while (placed < spot.count && tries < spot.count * 10) {
        tries++;

        var x = spot.x0 + rand() * (spot.x1 - spot.x0);
        var z = spot.z0 + rand() * (spot.z1 - spot.z0);

        var blocked = data.buildings.some(function (b) {
          return Math.abs(x - b.x) < b.w / 2 + 2 && Math.abs(z - b.z) < b.d / 2 + 2;
        });
        if (blocked) continue;

        blocked = (data.lakes || []).some(function (l) {
          var dx = (x - l.x) / l.rx;
          var dz = (z - l.z) / l.rz;
          return dx * dx + dz * dz < 1.2;
        });
        if (blocked) continue;

        blocked = (data.fields || []).some(function (f) {
          var dx = (x - f.x) / f.rx;
          var dz = (z - f.z) / f.rz;
          return dx * dx + dz * dz < 1.15;
        });
        if (blocked) continue;

        blocked = data.roads.some(function (r) {
          return distanceToSegment(x, z, r.x1, r.z1, r.x2, r.z2) < r.width / 2 + 2.5;
        });
        if (blocked) continue;

        var scale = 0.75 + rand() * 0.6;

        var tree = new THREE.Group();

        var trunk = new THREE.Mesh(trunkGeo, trunkMat);
        trunk.position.y = 0.75;

        var leaves = new THREE.Mesh(
          leafGeo,
          leafMats[Math.floor(rand() * leafMats.length)]
        );
        leaves.position.y = 3.3;
        leaves.castShadow = true;

        tree.add(trunk);
        tree.add(leaves);
        tree.position.set(x, 0, z);
        tree.scale.setScalar(scale);

        group.add(tree);
        placed++;
      }
    });

    state.scene.add(group);
  }

  /* ---------------- 选中高亮 ---------------- */
  function select(id) {
    state.entries.forEach(function (entry) {
      var on = entry.building.id === id;
      entry.mesh.material.emissive.setHex(on ? 0xffffff : 0x000000);
      entry.mesh.material.emissiveIntensity = on ? 0.28 : 0;
      entry.mesh.scale.setScalar(on ? 1.03 : 1);
    });
    state.selectedId = id;
  }

  /* ---------------- 相机飞行 ---------------- */
  function focus(building) {
    var size = Math.max(building.w, building.d);
    var toPos = new THREE.Vector3(
      building.x + size * 1.3 + 20,
      Math.max(building.h * 2, 42),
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

  /* ---------------- 分类筛选 ---------------- */
  function filter(category) {
    state.entries.forEach(function (entry) {
      var show = !category || entry.building.category === category;
      entry.mesh.visible = show;
      entry.roof.visible = show;
      entry.categoryVisible = show;
      entry.label.visible = show;
    });
  }

  /* 标签避让：按屏幕距离挑出互不重叠的标签。
     楼越高优先级越高，选中的楼强制显示。 */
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
        .set(entry.building.x, entry.building.h + 5, entry.building.z)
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
      // 标签大致是横向的长条，用椭圆判断重叠更贴近实际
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

    // 相机飞行动画：smoothstep 缓动
    if (state.flying) {
      var f = state.flying;
      f.t = Math.min(1, f.t + dt / f.duration);
      var k = f.t * f.t * (3 - 2 * f.t);
      state.camera.position.lerpVectors(f.fromPos, f.toPos, k);
      state.controls.target.lerpVectors(f.fromTarget, f.toTarget, k);
      if (f.t >= 1) state.flying = null;
    }

    state.controls.update();
    state.camera.updateMatrixWorld();
    updateLabels();
    state.renderer.render(state.scene, state.camera);
    state.labelRenderer.render(state.scene, state.camera);
  }

  /* ---------------- 对外接口 ---------------- */
  window.Scene3D = {
    init: init,
    build: build,
    select: select,
    focus: focus,
    filter: filter,
    getCamera: function () { return state.camera; },
    getRenderer: function () { return state.renderer; },
    getEntries: function () { return state.entries; }
  };
})();
