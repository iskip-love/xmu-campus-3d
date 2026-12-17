/* ============================================================
   天气层：天空穹顶 + 日月 + 星空 + 云 + 雨/雪/雷暴 + 流星雨
   负责人：prestoq
   接口：
     Weather.init(scene, camera)
     Weather.set(type, intensity)   type: clear|cloudy|rain|storm|snow|fog|meteor
     Weather.setTime(time)          time: day|dusk|night
     Weather.update(dt)             由 scene.js 的渲染循环调用
     Weather.getCurrent() -> { type, time, intensity }
   说明：
     - 天空/雾/灯光由天气层接管，在 Theme.apply() 之后生效（Weather 优先）
     - 支持深链接：#w=rain&t=night
   ============================================================ */
(function () {
  "use strict";

  /* ---------------- 预设定义 ---------------- */

  var WEATHERS = [
    { id: "clear", name: "晴天" },
    { id: "cloudy", name: "阴天" },
    { id: "rain", name: "雨天" },
    { id: "storm", name: "雷暴" },
    { id: "snow", name: "雪天" },
    { id: "fog", name: "大雾" },
    { id: "meteor", name: "流星雨" }
  ];

  var TIMES = [
    { id: "day", name: "白天" },
    { id: "dusk", name: "黄昏" },
    { id: "night", name: "夜晚" }
  ];

  // 时间基调：天空顶/地平线、雾、太阳（月亮）颜色与强度、环境光、星空
  var TIME_PRESETS = {
    day: {
      top: 0x1a6fc4, bottom: 0x9ed8ee,
      fog: 0xa9d9e9, fogNear: 340, fogFar: 780,
      sun: 0xfff6dd, sunIntensity: 1.25,
      hemiSky: 0xa9dcec, hemiGround: 0x10242e, hemiIntensity: 0.9,
      star: 0, cloud: 0.28, cloudTint: 0xffffff,
      sunDir: [0.45, 0.62, -0.62]
    },
    dusk: {
      top: 0x2b2350, bottom: 0xf59a5c,
      fog: 0xd08d6e, fogNear: 300, fogFar: 720,
      sun: 0xffb46e, sunIntensity: 0.9,
      hemiSky: 0xcb9a86, hemiGround: 0x140f1c, hemiIntensity: 0.62,
      star: 0.24, cloud: 0.42, cloudTint: 0xffd9c0,
      sunDir: [0.72, 0.14, -0.68]
    },
    night: {
      top: 0x04070f, bottom: 0x0d2b40,
      fog: 0x081a29, fogNear: 260, fogFar: 700,
      sun: 0xbfd8ff, sunIntensity: 0.4,
      hemiSky: 0x2a5a78, hemiGround: 0x02060a, hemiIntensity: 0.45,
      star: 1, cloud: 0.35, cloudTint: 0x9fc6e8,
      sunDir: [-0.55, 0.42, -0.72]
    }
  };

  /* ---------------- 运行状态 ---------------- */

  var S = {
    scene: null,
    camera: null,
    ready: false,
    type: "clear",
    time: "day",
    intensity: 1,
    cur: null,
    target: null,
    elapsed: 0,

    dome: null,
    domeU: null,
    sunSprite: null,
    sunGlow: null,
    hemi: null,
    sunLight: null,

    starGroup: null,
    starMat: null,

    clouds: [],
    cloudGroup: null,

    rain: null,
    rainMat: null,
    drops: [],

    snow: null,
    snowMat: null,
    flakes: [],

    meteors: [],
    meteorTimer: 0,

    flashLight: null,
    flash: 0
  };

  var RAIN_COUNT = 1500;
  var SNOW_COUNT = 1100;
  var STAR_COUNT = 1700;
  var CLOUD_COUNT = 14;
  var METEOR_COUNT = 7;
  var AREA = 360;      // 粒子分布半径（约等于校园尺度）
  var SKY_R = 1400;    // 天空穹顶半径（相机 far=2000）

  // 复用的临时向量（相机基向量 / 位置计算），避免每帧 new
  var TMP = {
    right: new THREE.Vector3(),
    up: new THREE.Vector3(),
    fwd: new THREE.Vector3(),
    dir: new THREE.Vector3(),
    vec: new THREE.Vector3()
  };

  // 取相机世界基向量：右 / 上 / 前
  function cameraBasis(cam) {
    cam.updateMatrixWorld();
    var e = cam.matrixWorld.elements;
    TMP.right.set(e[0], e[1], e[2]).normalize();
    TMP.up.set(e[4], e[5], e[6]).normalize();
    TMP.fwd.set(-e[8], -e[9], -e[10]).normalize();
    return TMP;
  }

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function C(hex) {
    return new THREE.Color(hex);
  }

  /* ---------------- 环境合成 ---------------- */

  function scale(color, k) {
    return color.clone().multiplyScalar(k);
  }

  function mixHex(color, hex, k) {
    return color.clone().lerp(C(hex), k);
  }

  function compose(type, time) {
    var base = TIME_PRESETS[time] || TIME_PRESETS.day;

    var env = {
      top: C(base.top),
      bottom: C(base.bottom),
      fog: C(base.fog),
      fogNear: base.fogNear,
      fogFar: base.fogFar,
      sun: C(base.sun),
      sunIntensity: base.sunIntensity,
      hemiSky: C(base.hemiSky),
      hemiGround: C(base.hemiGround),
      hemiIntensity: base.hemiIntensity,
      star: base.star,
      cloud: base.cloud,
      cloudTint: C(base.cloudTint),
      rain: 0,
      snow: 0,
      meteor: 0,
      wet: 0,
      sunDir: new THREE.Vector3().fromArray(base.sunDir).normalize()
    };

    switch (type) {
      case "cloudy":
        env.top = scale(env.top, 0.78);
        env.bottom = scale(env.bottom, 0.82);
        env.sun = scale(env.sun, 0.6);
        env.sunIntensity *= 0.58;
        env.hemiIntensity *= 0.85;
        env.star *= 0.25;
        env.cloud = 0.85;
        env.cloudTint = C(0xdfe9ef);
        env.fog = mixHex(env.fog, 0xa9bcc8, 0.5);
        env.fogNear *= 0.85;
        env.fogFar *= 0.9;
        break;

      case "rain":
        env.top = scale(env.top, 0.58);
        env.bottom = scale(env.bottom, 0.66);
        env.sun = scale(env.sun, 0.45);
        env.sunIntensity *= 0.42;
        env.hemiIntensity *= 0.72;
        env.star *= 0.15;
        env.cloud = 0.96;
        env.cloudTint = C(0xb9c9d4);
        env.fog = mixHex(env.fog, 0x5d7a8a, 0.55);
        env.fogNear *= 0.72;
        env.fogFar *= 0.8;
        env.rain = 1;
        env.wet = 1;
        break;

      case "storm":
        env.top = scale(env.top, 0.42);
        env.bottom = scale(env.bottom, 0.5);
        env.sun = scale(env.sun, 0.32);
        env.sunIntensity *= 0.3;
        env.hemiIntensity *= 0.6;
        env.star = 0;
        env.cloud = 1;
        env.cloudTint = C(0x8fa4b4);
        env.fog = mixHex(env.fog, 0x445c6c, 0.6);
        env.fogNear *= 0.6;
        env.fogFar *= 0.72;
        env.rain = 1.6;
        env.wet = 1;
        break;

      case "snow":
        env.top = mixHex(env.top, 0x9fb8c8, 0.4);
        env.bottom = mixHex(env.bottom, 0xd8e8f0, 0.45);
        env.sun = mixHex(env.sun, 0xffffff, 0.4);
        env.sunIntensity *= 0.7;
        env.hemiIntensity *= 0.9;
        env.star *= 0.2;
        env.cloud = 0.8;
        env.cloudTint = C(0xffffff);
        env.fog = mixHex(env.fog, 0xc8d8e0, 0.5);
        env.fogNear *= 0.8;
        env.fogFar *= 0.85;
        env.snow = 1;
        break;

      case "fog":
        env.sun = scale(env.sun, 0.65);
        env.sunIntensity *= 0.55;
        env.hemiIntensity *= 1.15;
        env.star *= 0.12;
        env.cloud = 0.5;
        env.cloudTint = C(0xdfe8ec);
        env.fog = mixHex(env.fog, 0xb8c8d0, 0.65);
        env.fogNear = 120;
        env.fogFar = 430;
        env.top = mixHex(env.top, 0x8fa8b8, 0.55);
        env.bottom = mixHex(env.bottom, 0xc4d4dc, 0.6);
        break;

      case "meteor":
        env.star = 1.35;
        env.meteor = 1;
        env.cloud = Math.max(0, env.cloud - 0.15);
        env.bottom = scale(env.bottom, 1.1);
        break;

      default: // clear
        break;
    }

    return env;
  }

  function lerpEnv(a, b, k) {
    a.top.lerp(b.top, k);
    a.bottom.lerp(b.bottom, k);
    a.fog.lerp(b.fog, k);
    a.sun.lerp(b.sun, k);
    a.hemiSky.lerp(b.hemiSky, k);
    a.hemiGround.lerp(b.hemiGround, k);
    a.cloudTint.lerp(b.cloudTint, k);
    a.sunDir.lerp(b.sunDir, k).normalize();

    ["fogNear", "fogFar", "sunIntensity", "hemiIntensity",
      "star", "cloud", "rain", "snow", "meteor", "wet"].forEach(function (key) {
      a[key] += (b[key] - a[key]) * k;
    });
  }

  function applyEnv(env) {
    var scene = S.scene;
    if (!scene) return;

    // 天空：背景色兜底 + 穹顶着色
    if (scene.background && scene.background.isColor) {
      scene.background.copy(env.bottom).multiplyScalar(0.75);
    }
    S.dome.position.copy(S.camera.position);
    S.domeU.topColor.value.copy(env.top);
    S.domeU.bottomColor.value.copy(env.bottom);
    S.domeU.exponent.value =
      S.time === "night" ? 1.45 : (S.time === "dusk" ? 1.2 : 1.1);

    // 雾
    if (scene.fog) {
      scene.fog.color.copy(env.fog);
      scene.fog.near = env.fogNear;
      scene.fog.far = env.fogFar;
    }

    // 地平线延伸板：颜色跟着雾走，远处自然融进天色，不露出 campus 地面的硬边
    if (S.apron) {
      S.apron.position.set(S.camera.position.x, -2, S.camera.position.z);
      // 比雾色压暗一档，近处看起来像“地面在阴影里”，远处自动被雾吃掉
      var apronTone = S.time === "night" ? 0.62 : (S.time === "dusk" ? 0.52 : 0.56);
      S.apron.material.color.copy(env.fog).multiplyScalar(apronTone);
    }

    // 灯光
    if (S.hemi) {
      S.hemi.color.copy(env.hemiSky);
      S.hemi.groundColor.copy(env.hemiGround);
      S.hemi.intensity = env.hemiIntensity;
    }
    if (S.sunLight) {
      S.sunLight.color.copy(env.sun);
      S.sunLight.intensity = env.sunIntensity;
    }

    // 日月：跟着相机基向量摆在画面右上 / 左上，保证任何俯仰角都看得见
    var basis = cameraBasis(S.camera);
    var side = S.time === "night" ? -0.26 : 0.30;
    TMP.dir.copy(basis.fwd)
      .addScaledVector(basis.up, S.time === "night" ? 0.46 : 0.40)
      .addScaledVector(basis.right, side);
    if (TMP.dir.lengthSq() < 1e-6) TMP.dir.copy(basis.fwd);
    TMP.dir.normalize();

    var sunPos = TMP.vec.copy(S.camera.position).addScaledVector(TMP.dir, SKY_R * 0.82);
    S.sunSprite.position.copy(sunPos);
    S.sunGlow.position.copy(sunPos);
    S.sunSprite.material.color.copy(env.sun);
    S.sunGlow.material.color.copy(env.sun);
    // 夜晚把“太阳”当月亮：更小更冷
    var night = S.time === "night";
    S.sunSprite.scale.setScalar(night ? 62 : 96);
    S.sunGlow.scale.setScalar(night ? 210 : 320);
    S.sunSprite.material.opacity = Math.min(1, 0.25 + env.sunIntensity * 0.85);
    S.sunGlow.material.opacity = Math.min(0.55, 0.08 + env.sunIntensity * 0.32);

    // 星空
    S.starGroup.position.copy(S.camera.position);
    S.starGroup.visible = env.star > 0.02;
    S.starMat.opacity = Math.min(1, env.star);

    // 云
    S.clouds.forEach(function (cloud) {
      var spr = cloud.sprite;
      spr.material.color.copy(env.cloudTint);
      spr.material.opacity = env.cloud * cloud.alpha;
      spr.visible = env.cloud > 0.03;
    });

    // 雨
    S.rainMat.opacity = Math.min(0.72, env.rain * 0.5);
    S.rain.visible = env.rain > 0.02;
    // 雪
    S.snowMat.opacity = Math.min(0.95, env.snow);
    S.snow.visible = env.snow > 0.02;
  }

  /* ---------------- 天空穹顶 ---------------- */

  function makeDome() {
    var uniforms = {
      topColor: { value: C(0x1f74a8) },
      bottomColor: { value: C(0xb7e6f2) },
      offset: { value: 0.02 },
      exponent: { value: 0.85 },
      uFlash: { value: 0 }
    };

    var mat = new THREE.ShaderMaterial({
      uniforms: uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: [
        "varying vec3 vPos;",
        "varying float vUp;",
        "void main() {",
        "  vPos = position;",
        "  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);",
        "  vUp = clamp(gl_Position.y / gl_Position.w * 0.5 + 0.5, 0.0, 1.0);",
        "}"
      ].join("\n"),
      fragmentShader: [
        "uniform vec3 topColor;",
        "uniform vec3 bottomColor;",
        "uniform float offset;",
        "uniform float exponent;",
        "uniform float uFlash;",
        "varying vec3 vPos;",
        "varying float vUp;",
        "void main() {",
        // 相机俯视时地平线在屏幕外，用屏幕纵向做渐变最稳，看起来也像远景雾气
        "  float f = pow(clamp(vUp, 0.0, 1.0), exponent);",
        "  vec3 col = mix(bottomColor, topColor, clamp(f, 0.0, 1.0));",
        "  col += vec3(uFlash);",
        "  gl_FragColor = vec4(col, 1.0);",
        "}"
      ].join("\n")
    });

    var dome = new THREE.Mesh(new THREE.SphereGeometry(SKY_R, 32, 20), mat);
    dome.renderOrder = -1000;
    dome.frustumCulled = false;

    S.dome = dome;
    S.domeU = uniforms;
    return dome;
  }

  /* ---------------- 地平线延伸板 ---------------- */
  // campus 地面只有 700x600（scene.js），斜着看会露出地面的硬边和边界外的天幕；
  // 这里在 y=-2 铺一块很大的平面，颜色跟随雾色，远处直接被雾吃掉，看不出接缝。
  // side=FrontSide：从地下往上看时自动剔除，不影响“可转到地下”的体验。
  function makeApron() {
    var geo = new THREE.PlaneGeometry(9000, 9000);
    var mat = new THREE.MeshBasicMaterial({
      color: 0x1f74a8,
      fog: true
    });
    var apron = new THREE.Mesh(geo, mat);
    apron.rotation.x = -Math.PI / 2;
    apron.position.set(0, -2, 0);
    apron.renderOrder = -999;
    apron.frustumCulled = false;

    S.apron = apron;
    return apron;
  }

  /* ---------------- 日月贴图 ---------------- */

  function makeGlowTexture(inner, outer) {
    var size = 256;
    var canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    var ctx = canvas.getContext("2d");
    var g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, inner);
    g.addColorStop(0.35, outer);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);

    return new THREE.CanvasTexture(canvas);
  }

  function makeSun() {
    var tex = makeGlowTexture("rgba(255,255,255,1)", "rgba(255,236,200,0.55)");

    var core = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.9,
      fog: false
    }));
    core.scale.setScalar(96);

    var glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.25,
      fog: false
    }));
    glow.scale.setScalar(320);

    S.sunSprite = core;
    S.sunGlow = glow;
    return [core, glow];
  }

  /* ---------------- 星空 ---------------- */

  function makeStars() {
    var positions = new Float32Array(STAR_COUNT * 3);
    var colors = new Float32Array(STAR_COUNT * 3);

    for (var i = 0; i < STAR_COUNT; i++) {
      // 只放在地平线以上：地平线以下会被地面/地面延伸板挡住，放进去只会露在天际线外
      var theta = Math.random() * Math.PI * 2;
      var y = 0.06 + Math.random() * 0.94;
      var r = Math.sqrt(Math.max(0, 1 - y * y));

      positions[i * 3] = Math.cos(theta) * r * SKY_R * 0.92;
      positions[i * 3 + 1] = y * SKY_R * 0.92;
      positions[i * 3 + 2] = Math.sin(theta) * r * SKY_R * 0.92;

      var warm = Math.random();
      var bright = 0.6 + Math.random() * 0.4;
      colors[i * 3] = bright * (warm > 0.8 ? 1 : 0.86);
      colors[i * 3 + 1] = bright * 0.92;
      colors[i * 3 + 2] = bright * (warm > 0.8 ? 0.82 : 1);
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    var mat = new THREE.PointsMaterial({
      size: 2.6,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false
    });

    var points = new THREE.Points(geo, mat);
    points.frustumCulled = false;

    var group = new THREE.Group();
    group.add(points);
    group.renderOrder = -900;

    S.starGroup = group;
    S.starMat = mat;
    return group;
  }

  /* ---------------- 云层 ---------------- */

  function makeClouds() {
    var tex = makeGlowTexture("rgba(255,255,255,0.85)", "rgba(240,248,255,0.28)");
    var group = new THREE.Group();
    group.renderOrder = -800;

    for (var i = 0; i < CLOUD_COUNT; i++) {
      var mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        opacity: 0,
        fog: false
      });
      var sprite = new THREE.Sprite(mat);

      var scaleX = rand(520, 920);
      var scaleY = rand(170, 280);
      sprite.scale.set(scaleX, scaleY, 1);
      // 云必须离相机足够远（相机默认在 (0,260,250) 附近），否则会糊住整个画面
      var cAng = rand(0, Math.PI * 2);
      var cRad = rand(880, 1380);
      sprite.position.set(
        Math.cos(cAng) * cRad,
        rand(330, 640),
        Math.sin(cAng) * cRad - 260
      );
      sprite.renderOrder = -790;

      group.add(sprite);
      S.clouds.push({
        sprite: sprite,
        alpha: rand(0.16, 0.36),
        speed: rand(1.5, 6)
      });
    }

    S.cloudGroup = group;
    return group;
  }

  /* ---------------- 雨 ---------------- */

  function makeRain() {
    var positions = new Float32Array(RAIN_COUNT * 2 * 3);

    for (var i = 0; i < RAIN_COUNT; i++) {
      var drop = {
        x: rand(-AREA, AREA),
        z: rand(-AREA, AREA),
        y: rand(0, 320),
        speed: rand(150, 260),
        len: rand(5, 13)
      };
      S.drops.push(drop);
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));

    var mat = new THREE.LineBasicMaterial({
      color: 0xcfe9ff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false
    });

    var lines = new THREE.LineSegments(geo, mat);
    lines.frustumCulled = false;
    lines.renderOrder = 10;

    S.rain = lines;
    S.rainMat = mat;
    return lines;
  }

  function updateRain(dt) {
    if (!S.rain || !S.rain.visible) return;

    var attr = S.rain.geometry.getAttribute("position");
    var arr = attr.array;
    var t = S.elapsed;

    for (var i = 0; i < S.drops.length; i++) {
      var d = S.drops[i];
      d.y -= d.speed * dt;
      if (d.y < 0) {
        d.y = 300 + Math.random() * 60;
        d.x = rand(-AREA, AREA);
        d.z = rand(-AREA, AREA);
      }

      var slant = 3.4; // 轻微风偏
      var i2 = i * 6;
      arr[i2] = d.x + Math.sin(t * 0.6 + i) * 0.4;
      arr[i2 + 1] = d.y;
      arr[i2 + 2] = d.z;

      arr[i2 + 3] = d.x - d.len * slant * 0.12;
      arr[i2 + 4] = d.y + d.len;
      arr[i2 + 5] = d.z;
    }

    attr.needsUpdate = true;
  }

  /* ---------------- 雪 ---------------- */

  function makeSnow() {
    var positions = new Float32Array(SNOW_COUNT * 3);
    var tex = makeGlowTexture("rgba(255,255,255,1)", "rgba(230,244,255,0.5)");

    for (var i = 0; i < SNOW_COUNT; i++) {
      var flake = {
        x: rand(-AREA * 0.9, AREA * 0.9),
        z: rand(-AREA * 0.9, AREA * 0.9),
        y: rand(0, 320),
        speed: rand(8, 22),
        sway: rand(4, 14),
        phase: rand(0, Math.PI * 2)
      };
      S.flakes.push(flake);

      positions[i * 3] = flake.x;
      positions[i * 3 + 1] = flake.y;
      positions[i * 3 + 2] = flake.z;
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));

    var mat = new THREE.PointsMaterial({
      size: 2.4,
      map: tex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      fog: false
    });

    var points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = 10;

    S.snow = points;
    S.snowMat = mat;
    return points;
  }

  function updateSnow(dt) {
    if (!S.snow || !S.snow.visible) return;

    var attr = S.snow.geometry.getAttribute("position");
    var arr = attr.array;
    var t = S.elapsed;

    for (var i = 0; i < S.flakes.length; i++) {
      var f = S.flakes[i];
      f.y -= f.speed * dt;
      if (f.y < 0) {
        f.y = 300 + Math.random() * 40;
        f.x = rand(-AREA * 0.9, AREA * 0.9);
        f.z = rand(-AREA * 0.9, AREA * 0.9);
      }

      var i3 = i * 3;
      arr[i3] = f.x + Math.sin(t * 0.9 + f.phase) * f.sway * 0.35;
      arr[i3 + 1] = f.y;
      arr[i3 + 2] = f.z + Math.cos(t * 0.7 + f.phase) * f.sway * 0.25;
    }

    attr.needsUpdate = true;
  }

  /* ---------------- 流星雨 ---------------- */

  function makeMeteors() {
    var group = new THREE.Group();
    group.renderOrder = -850;

    var tex = makeGlowTexture("rgba(255,255,255,1)", "rgba(200,235,255,0.45)");

    for (var i = 0; i < METEOR_COUNT; i++) {
      var geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(2 * 3), 3));

      var mat = new THREE.LineBasicMaterial({
        color: 0xe8f6ff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false
      });

      var line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      line.visible = false;

      var head = new THREE.Sprite(new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0,
        fog: false
      }));
      head.scale.setScalar(26);
      head.visible = false;

      group.add(line);
      group.add(head);

      S.meteors.push({
        line: line,
        mat: mat,
        head: head,
        active: false,
        age: 0,
        ttl: 0,
        speed: 0,
        trail: 0,
        pos: new THREE.Vector3(),
        dir: new THREE.Vector3()
      });
    }

    S.meteorGroup = group;
    return group;
  }

  function spawnMeteor() {
    if (!S.camera) return;

    var m = null;
    for (var i = 0; i < S.meteors.length; i++) {
      if (!S.meteors[i].active) {
        m = S.meteors[i];
        break;
      }
    }
    if (!m) return;

    var basis = cameraBasis(S.camera);

    // 从「相机前方偏上」的天区进入：用相机基向量摆位，默认俯视机位也能看见
    var start = TMP.vec.copy(S.camera.position)
      .addScaledVector(basis.fwd, 780)
      .addScaledVector(basis.right, rand(-720, 720))
      .addScaledVector(basis.up, rand(220, 620))
      .clone();

    var dir = new THREE.Vector3()
      .addScaledVector(basis.right, -rand(0.2, 0.6))
      .addScaledVector(basis.up, -rand(0.5, 0.85))
      .addScaledVector(basis.fwd, rand(-0.1, 0.1))
      .normalize();

    m.pos.copy(start);
    m.dir.copy(dir);
    m.speed = rand(620, 1050);
    m.trail = rand(80, 190);
    m.ttl = rand(0.9, 1.8);
    m.age = 0;
    m.active = true;

    m.line.visible = true;
    m.head.visible = true;
    m.mat.opacity = 1;
    m.head.material.opacity = 0.9;
  }

  function updateMeteors(dt, env) {
    if (!S.meteorGroup) return;

    // 只有夜晚的流星雨场景才会出现
    var rate = env.meteor;
    S.meteorTimer -= dt;

    if (rate > 0.05 && S.meteorTimer <= 0) {
      spawnMeteor();
      S.meteorTimer = rand(0.5, 1.6);
    }

    S.meteors.forEach(function (m) {
      if (!m.active) return;

      m.age += dt;
      m.pos.addScaledVector(m.dir, m.speed * dt);

      var tail = m.pos.clone().addScaledVector(m.dir, -m.trail);
      var attr = m.line.geometry.getAttribute("position");
      attr.array[0] = m.pos.x;
      attr.array[1] = m.pos.y;
      attr.array[2] = m.pos.z;
      attr.array[3] = tail.x;
      attr.array[4] = tail.y;
      attr.array[5] = tail.z;
      attr.needsUpdate = true;

      m.head.position.copy(m.pos);

      // 淡入淡出
      var k = m.age / m.ttl;
      var fade = k < 0.15 ? k / 0.15 : (k > 0.7 ? (1 - k) / 0.3 : 1);
      m.mat.opacity = Math.max(0, Math.min(1, fade)) * 0.95;
      m.head.material.opacity = Math.max(0, Math.min(1, fade));

      if (m.age >= m.ttl || m.pos.y < -40) {
        m.active = false;
        m.line.visible = false;
        m.head.visible = false;
        m.mat.opacity = 0;
        m.head.material.opacity = 0;
      }
    });
  }

  /* ---------------- 闪电 ---------------- */

  function updateFlash(dt, env) {
    if (!S.flashLight) return;

    var stormy = env.rain > 1.05;
    if (stormy && Math.random() < dt * 0.55) {
      S.flash = rand(0.7, 1);
    }

    if (S.flash > 0.001) {
      S.flash *= Math.pow(0.02, dt); // 快速衰减
      if (S.flash < 0.01) S.flash = 0;
    }

    S.flashLight.intensity = S.flash * 3.2;
    S.domeU.uFlash.value = S.flash * 0.22;
  }

  /* ---------------- 面板 UI ---------------- */

  function buildUI() {
    var weatherBox = document.getElementById("weather-chips");
    var timeBox = document.getElementById("time-chips");
    var status = document.getElementById("weather-status");

    if (!weatherBox || !timeBox) return;

    var weatherButtons = {};
    var timeButtons = {};

    WEATHERS.forEach(function (w) {
      var btn = document.createElement("button");
      btn.className = "chip";
      btn.textContent = w.name;
      btn.dataset.weather = w.id;
      btn.addEventListener("click", function () {
        set(w.id);
      });
      weatherBox.appendChild(btn);
      weatherButtons[w.id] = btn;
    });

    TIMES.forEach(function (t) {
      var btn = document.createElement("button");
      btn.className = "chip";
      btn.textContent = t.name;
      btn.dataset.time = t.id;
      btn.addEventListener("click", function () {
        setTime(t.id);
      });
      timeBox.appendChild(btn);
      timeButtons[t.id] = btn;
    });

    S.weatherButtons = weatherButtons;
    S.timeButtons = timeButtons;
    S.statusEl = status;
  }

  function refreshUI() {
    if (!S.weatherButtons) return;

    Object.keys(S.weatherButtons).forEach(function (id) {
      S.weatherButtons[id].classList.toggle("active", id === S.type);
    });
    Object.keys(S.timeButtons).forEach(function (id) {
      S.timeButtons[id].classList.toggle("active", id === S.time);
    });

    if (S.statusEl) {
      var w = null;
      var t = null;
      WEATHERS.forEach(function (x) { if (x.id === S.type) w = x; });
      TIMES.forEach(function (x) { if (x.id === S.time) t = x; });
      S.statusEl.textContent = (w ? w.name : S.type) + " · " + (t ? t.name : S.time);
    }

    syncHash();
  }

  function syncHash() {
    try {
      var hash = "#w=" + S.type + "&t=" + S.time;
      if (window.location.hash !== hash) {
        window.history.replaceState(null, "", hash);
      }
    } catch (err) {
      // file:// 下可能失败，忽略
    }
  }

  function readHash() {
    var hash = (window.location.hash || "").replace(/^#/, "");
    if (!hash) return;

    var params = {};
    hash.split("&").forEach(function (pair) {
      var kv = pair.split("=");
      if (kv.length === 2) params[kv[0]] = kv[1];
    });

    var w = params.w;
    var t = params.t;
    var validW = WEATHERS.some(function (x) { return x.id === w; });
    var validT = TIMES.some(function (x) { return x.id === t; });

    if (validW) S.type = w;
    if (validT) S.time = t;
  }

  /* ---------------- 公共接口 ---------------- */

  function set(type, intensity) {
    var valid = WEATHERS.some(function (w) { return w.id === type; });
    if (!valid) type = "clear";

    // 流星雨只有夜里好看，白天自动切到夜晚
    if (type === "meteor" && S.time === "day") {
      S.time = "night";
    }

    S.type = type;
    S.intensity = intensity === undefined ? 1 : intensity;

    if (S.ready) {
      S.target = compose(S.type, S.time);
      refreshUI();
    }
  }

  function setTime(time) {
    var valid = TIMES.some(function (t) { return t.id === time; });
    if (!valid) return;

    S.time = time;
    if (S.ready) {
      S.target = compose(S.type, S.time);
      refreshUI();
    }
  }

  function autoTime() {
    var hour = new Date().getHours();
    if (hour >= 7 && hour < 17) return "day";
    if (hour >= 17 && hour < 19) return "dusk";
    return "night";
  }

  function init(scene, camera) {
    if (!scene || !camera) return;

    S.scene = scene;
    S.camera = camera;

    // 拿场景里已有的灯光（scene.js 建的 hemi / directional）
    scene.children.forEach(function (child) {
      if (child.isHemisphereLight && !S.hemi) S.hemi = child;
      if (child.isDirectionalLight && !S.sunLight) S.sunLight = child;
    });

    var dome = makeDome();
    var apron = makeApron();
    var sunPair = makeSun();
    var stars = makeStars();
    var clouds = makeClouds();
    var rain = makeRain();
    var snow = makeSnow();
    var meteors = makeMeteors();

    var flash = new THREE.PointLight(0xffffff, 0, 2600, 2);
    flash.position.set(0, 460, 0);

    scene.add(dome);
    scene.add(apron);
    scene.add(sunPair[0]);
    scene.add(sunPair[1]);
    scene.add(stars);
    scene.add(clouds);
    scene.add(rain);
    scene.add(snow);
    scene.add(meteors);
    scene.add(flash);

    S.flashLight = flash;

    // 默认：按本地时间选基調，天气晴
    S.time = autoTime();
    readHash();

    buildUI();

    S.cur = compose(S.type, S.time);
    S.target = compose(S.type, S.time);

    // 首次进入的大气感：让环境从“偏暗”平滑过渡到目标色
    S.cur.top.multiplyScalar(0.55);
    S.cur.bottom.multiplyScalar(0.55);

    applyEnv(S.cur);

    S.ready = true;
    refreshUI();

    // 直接把 #w=rain&t=night 粘到已打开页面的地址栏时也要生效
    window.addEventListener("hashchange", function () {
      if (!S.ready) return;
      readHash();
      refreshUI();
      S.target = compose(S.type, S.time);
    }, false);
  }

  function update(dt) {
    if (!S.ready) return;

    if (dt > 0.1) dt = 0.1;
    S.elapsed += dt;

    var k = 1 - Math.exp(-dt * 3.4);
    lerpEnv(S.cur, S.target, k);

    applyEnv(S.cur);

    // 云飘动
    if (S.cloudGroup && S.cur.cloud > 0.03) {
      S.clouds.forEach(function (cloud) {
        cloud.sprite.position.x += cloud.speed * dt;
        if (cloud.sprite.position.x > 1400) cloud.sprite.position.x = -1400;
      });
    }

    updateRain(dt);
    updateSnow(dt);
    updateMeteors(dt, S.cur);
    updateFlash(dt, S.cur);

    // 星空轻微闪烁
    if (S.starGroup.visible) {
      S.starMat.opacity = Math.min(1, S.cur.star) *
        (0.85 + Math.sin(S.elapsed * 1.7) * 0.06 + Math.sin(S.elapsed * 4.3) * 0.03);
    }
  }

  function getCurrent() {
    return { type: S.type, time: S.time, intensity: S.intensity };
  }

  window.Weather = {
    types: WEATHERS.map(function (w) { return w.id; }),
    times: TIMES.map(function (t) { return t.id; }),
    names: WEATHERS,
    init: init,
    set: set,
    setTime: setTime,
    update: update,
    getCurrent: getCurrent
  };
})();
