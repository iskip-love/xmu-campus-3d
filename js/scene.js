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

  var GROUND_W = 320;
  var GROUND_D = 260;

  /* ---------------- 初始化 ---------------- */
  function init(container) {
    state.container = container;

    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0xdfe9f5);
    scene.fog = new THREE.Fog(0xdfe9f5, 300, 560);

    var camera = new THREE.PerspectiveCamera(
      45,
      container.clientWidth / container.clientHeight,
      0.1,
      2000
    );
    camera.position.set(130, 115, 165);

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
    scene.add(new THREE.HemisphereLight(0xffffff, 0x7f8c8d, 0.85));

    var sun = new THREE.DirectionalLight(0xffffff, 0.9);
    sun.position.set(110, 170, 90);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 520;
    sun.shadow.camera.left = -180;
    sun.shadow.camera.right = 180;
    sun.shadow.camera.top = 180;
    sun.shadow.camera.bottom = -180;
    sun.shadow.bias = -0.0004;
    scene.add(sun);

    // 地面
    var ground = new THREE.Mesh(
      new THREE.PlaneGeometry(GROUND_W, GROUND_D),
      new THREE.MeshStandardMaterial({ color: 0xa9c29a, roughness: 1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // 淡淡的网格，帮助判断距离
    var grid = new THREE.GridHelper(GROUND_W, 32, 0xffffff, 0xffffff);
    grid.material.transparent = true;
    grid.material.opacity = 0.14;
    grid.position.y = 0.02;
    scene.add(grid);

    // 轨道控制：拖拽旋转、右键平移、滚轮缩放
    var controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 35;
    controls.maxDistance = 340;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.target.set(0, 4, 0);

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

    // 建筑
    data.buildings.forEach(function (b) {
      var mesh = new THREE.Mesh(
        new THREE.BoxGeometry(b.w, b.h, b.d),
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(b.color),
          roughness: 0.72,
          metalness: 0.04
        })
      );
      mesh.position.set(b.x, b.h / 2, b.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.building = b;
      state.scene.add(mesh);

      // 楼顶压边，避免所有建筑都像纯色积木
      var roof = new THREE.Mesh(
        new THREE.BoxGeometry(b.w + 0.6, 0.6, b.d + 0.6),
        new THREE.MeshStandardMaterial({ color: 0x34495e, roughness: 0.9 })
      );
      roof.position.set(b.x, b.h + 0.3, b.z);
      roof.castShadow = true;
      state.scene.add(roof);

      // CSS2D 文字标签
      var el = document.createElement("div");
      el.className = "building-label";
      el.textContent = b.name;

      var label = new THREE.CSS2DObject(el);
      label.position.set(b.x, b.h + 5, b.z);
      state.scene.add(label);

      state.entries.push({ building: b, mesh: mesh, roof: roof, label: label });
    });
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
      entry.label.visible = show;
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
