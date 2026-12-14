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
    elapsed: 0,
    sun: null,
    hemi: null
  };

  var GROUND_W = 700;
  var GROUND_D = 600;
  var METERS_PER_UNIT = 6.65;
  var BASE_EMISSIVE = 0x0b2a33;
  var SELECTED_EMISSIVE = 0x2fd8ff;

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
    camera.position.set(0, 260, 250);

    var renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = false;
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
    scene.add(sun);
    state.sun = sun;

    // 地面：半透明，能透到地下
    var ground = new THREE.Mesh(
      new THREE.PlaneGeometry(GROUND_W, GROUND_D),
      new THREE.MeshStandardMaterial({
        color: 0x081a20,
        roughness: 0.9,
        metalness: 0.15,
        transparent: true,
        opacity: 0.55,
        depthWrite: false
      })
    );
    ground.rotation.x = -Math.PI / 2;
    state.scene = scene;
    state.ground = ground;
    scene.add(ground);

    // 霓虹网格
    var grid = new THREE.GridHelper(700, 70, 0x2a8aa0, 0x123a46);
    grid.material.transparent = true;
    grid.material.opacity = 0.35;
    grid.position.y = 0.02;
    scene.add(grid);

    // 地块体积线框，暗示“悬浮地层”
    var volume = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(GROUND_W, 2, GROUND_D)),
      new THREE.LineBasicMaterial({
        color: 0x1a5f70,
        transparent: true,
        opacity: 0.35
      })
    );
    volume.position.y = -1;
    scene.add(volume);

    var controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 30;
    controls.maxDistance = 500;
    controls.maxPolarAngle = Math.PI;
    controls.target.set(0, 0, 20);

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
        new THREE.BoxGeometry(len, 0.12, r.width),
        new THREE.MeshStandardMaterial({
          color: 0x0d2a33,
          roughness: 0.8,
          metalness: 0.2,
          transparent: true,
          opacity: 0.65,
          emissive: new THREE.Color(0x061a1f),
          emissiveIntensity: 0.4
        })
      );
      road.position.set((r.x1 + r.x2) / 2, 0.08, (r.z1 + r.z2) / 2);
      road.rotation.y = -Math.atan2(dz, dx);
      state.scene.add(road);
    });

    // 湖面：按原始轮廓生成，动态水纹 + 冷色高光
    (data.lakes || []).forEach(function (l, index) {
      var waterMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(0x1f7fa8) }
        },
        vertexShader: [
          "varying vec3 vWorld;",
          "void main() {",
          "  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;",
          "  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);",
          "}"
        ].join("\n"),
        fragmentShader: [
          "uniform float uTime;",
          "uniform vec3 uColor;",
          "varying vec3 vWorld;",
          "void main() {",
          "  float w1 = sin(vWorld.x * 0.55 + uTime * 1.6) * 0.5 + 0.5;",
          "  float w2 = sin(vWorld.z * 0.70 - uTime * 1.2) * 0.5 + 0.5;",
          "  float ripple = smoothstep(0.62, 1.0, abs(sin((vWorld.x + vWorld.z) * 0.85 + uTime * 2.4)));",
          "  vec3 col = mix(vec3(0.02, 0.10, 0.18), uColor, w1 * 0.55 + w2 * 0.45);",
          "  col += vec3(0.30, 0.62, 0.78) * ripple * 0.55;",
          "  gl_FragColor = vec4(col, 0.9);",
          "}"
        ].join("\n"),
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide
      });

      var lake;
      if (l.poly) {
        var shape = new THREE.Shape();
        l.poly.forEach(function (p, i) {
          if (i === 0) shape.moveTo(p[0], -p[1]);
          else shape.lineTo(p[0], -p[1]);
        });
        shape.closePath();
        (l.holes || []).forEach(function (hole) {
          var path = new THREE.Path();
          hole.forEach(function (p, i) {
            if (i === 0) path.moveTo(p[0], -p[1]);
            else path.lineTo(p[0], -p[1]);
          });
          path.closePath();
          shape.holes.push(path);
        });
        lake = new THREE.Mesh(new THREE.ShapeGeometry(shape), waterMat);
        lake.rotation.x = -Math.PI / 2;
        lake.position.y = 0.05;

        var shorePts = l.poly.map(function (p) {
          return new THREE.Vector3(p[0], 0.07, p[1]);
        });
        var shore = new THREE.LineLoop(
          new THREE.BufferGeometry().setFromPoints(shorePts),
          new THREE.LineBasicMaterial({
            color: 0x7fe6ff,
            transparent: true,
            opacity: 0.55
          })
        );
        state.scene.add(shore);
      } else {
        lake = new THREE.Mesh(new THREE.CircleGeometry(1, 48), waterMat);
        lake.rotation.x = -Math.PI / 2;
        lake.scale.set(l.rx, l.rz, 1);
        lake.position.set(l.x, 0.05, l.z);
      }

      state.scene.add(lake);
      state.waterMats.push(waterMat);

      if (index === 0) {
        var waterEl = document.createElement("div");
        waterEl.className = "water-label";
        waterEl.textContent = "芙蓉湖";
        var waterLabel = new THREE.CSS2DObject(waterEl);
        waterLabel.position.set(l.x, 0.8, l.z);
        state.scene.add(waterLabel);
      }
    });

    // 运动场
    (data.fields || []).forEach(function (f) {
      var inner = new THREE.Mesh(
        new THREE.CircleGeometry(0.74, 48),
        new THREE.MeshStandardMaterial({
          color: 0x0a2018,
          roughness: 1,
          transparent: true,
          opacity: 1.0
        })
      );
      inner.rotation.x = -Math.PI / 2;
      inner.scale.set(f.rx, f.rz, 1);
      inner.position.set(f.x, 0.06, f.z);
      state.scene.add(inner);

      var ring = new THREE.Mesh(
        new THREE.RingGeometry(0.74, 1, 48),
        new THREE.MeshStandardMaterial({
          color: 0xcf6a4a,
          roughness: 0.9,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.8,
          emissive: new THREE.Color(0x3a120a),
          emissiveIntensity: 0.8
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.scale.set(f.rx, f.rz, 1);
      ring.position.set(f.x, 0.07, f.z);
      state.scene.add(ring);
    });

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

      var roof = null;
      if (hasPoly) {
        roof = new THREE.Mesh(new THREE.ShapeGeometry(shape), roofMat);
        roof.rotation.x = -Math.PI / 2;
        roof.position.y = hUnits + 0.02;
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
        label: label,
        footprint: hasPoly,
        categoryVisible: true
      });
    });

    buildFootprints();
    buildUnderground(data);
    buildTrees(data);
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

    list.forEach(function (f) {
      if (!f.poly || f.poly.length < 3) return;

      var shape = new THREE.Shape();
      f.poly.forEach(function (p, i) {
        if (i === 0) shape.moveTo(p[0], -p[1]);
        else shape.lineTo(p[0], -p[1]);
      });
      shape.closePath();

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

      var edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo),
        lineMat
      );
      mesh.add(edges);

      group.add(mesh);
    });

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

  function buildTrees(data) {
    var rand = mulberry32(20261209);

    var trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 1.5, 5);
    var leafGeo = new THREE.ConeGeometry(1.1, 3.6, 6);
    var trunkMat = new THREE.MeshStandardMaterial({
      color: 0x1a2a2a,
      roughness: 1
    });
    var leafMats = [0x1f5a52, 0x2a6f63, 0x184d47, 0x33796b].map(function (c) {
      return new THREE.MeshStandardMaterial({
        color: c,
        roughness: 0.9,
        transparent: true,
        opacity: 0.85,
        emissive: new THREE.Color(0x0a2a26),
        emissiveIntensity: 0.5
      });
    });

    var spots = [
      { x0: -165, x1: 130, z0: -190, z1: 40, count: 110 },
      { x0: -140, x1: 140, z0: 40, z1: 90, count: 20 }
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

        tree.add(trunk);
        tree.add(leaves);
        tree.position.set(x, 0, z);
        tree.scale.setScalar(scale * 0.16);

        group.add(tree);
        placed++;
      }
    });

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

  /* ---------------- 分类筛选 ---------------- */
  function filter(category) {
    state.entries.forEach(function (entry) {
      var show = !category || entry.building.category === category;
      entry.mesh.visible = show;
      if (entry.roof) entry.roof.visible = show;
      entry.edges.visible = show;
      entry.categoryVisible = show;
      entry.label.visible = show;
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

    if (window.Weather && Weather.update) Weather.update(dt);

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

  window.Scene3D = {
    init: init,
    build: build,
    select: select,
    focus: focus,
    filter: filter,
    setXray: setXray,
    applyTheme: applyTheme,
    getScene: function () { return state.scene; },
    getCamera: function () { return state.camera; },
    getRenderer: function () { return state.renderer; },
    getEntries: function () { return state.entries; }
  };
})();
