/* ============================================================
   天气层：天空穹顶 + 日月 + 星空 + 云 + 雨/雪/雷暴 + 流星雨
   负责人：prestoq
   接口：
     Weather.init(scene, camera)
     Weather.set(type, intensity)   type: clear|cloudy|rain|storm|snow|fog|meteor
     Weather.setTime(time)          time: day|dusk|night
     Weather.update(dt)             由 scene.js 的渲染循环调用
     Weather.getCurrent() -> { type, time, intensity, phase, drift }
     Weather.setPhase(p)            把天色流转进度跳到 0~1（0=白天 0.25=黄昏 0.5=夜晚 0.75=清晨）
     Weather.setCycle(seconds)      设置一整轮天色流转的秒数（默认 2400 秒 = 40 分钟）
     Weather.toggleDrift()          开/关自动天色流转（默认开启）
   说明：
     - 天空/雾/灯光由天气层接管，在 Theme.apply() 之后生效（Weather 优先）
     - 自动天色流转：40 分钟走完 白天→黄昏→夜晚→清晨→白天，
       每 10 分钟进入下一个时段，天色/雾/灯光/日月位置连续渐变，肉眼能看出变化
     - 支持深链接：#w=rain&t=night（可选 &p=0.5 指定流转进度）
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
      sun: 0xfff6dd, sunIntensity: 1.5,
      hemiSky: 0xa9dcec, hemiGround: 0x10242e, hemiIntensity: 0.62,
      star: 0, cloud: 0.28, cloudTint: 0xffffff,
      sunDir: [0.45, 0.62, -0.62]
    },
    dusk: {
      top: 0x2b2350, bottom: 0xf59a5c,
      fog: 0xd08d6e, fogNear: 300, fogFar: 720,
      sun: 0xffb46e, sunIntensity: 1.12,
      hemiSky: 0xcb9a86, hemiGround: 0x140f1c, hemiIntensity: 0.48,
      star: 0.24, cloud: 0.42, cloudTint: 0xffd9c0,
      sunDir: [0.72, 0.14, -0.68]
    },
    night: {
      top: 0x04070f, bottom: 0x0d2b40,
      fog: 0x081a29, fogNear: 260, fogFar: 700,
      sun: 0xbfd8ff, sunIntensity: 0.5,
      hemiSky: 0x2a5a78, hemiGround: 0x02060a, hemiIntensity: 0.36,
      star: 1, cloud: 0.35, cloudTint: 0x9fc6e8,
      sunDir: [-0.55, 0.42, -0.72]
    },
    dawn: {
      top: 0x2f4a7a, bottom: 0xf4b58a,
      fog: 0xd6a98f, fogNear: 310, fogFar: 730,
      sun: 0xffd7a8, sunIntensity: 1.08,
      hemiSky: 0xc9b09f, hemiGround: 0x1a1420, hemiIntensity: 0.5,
      star: 0.18, cloud: 0.34, cloudTint: 0xffe4d2,
      sunDir: [0.62, 0.20, -0.74]
    }
  };

  // 自动天色流转：白天 → 黄昏 → 夜晚 → 清晨 → 白天，每段 1/4 周期
  var PHASE_ORDER = ["day", "dusk", "night", "dawn"];
  var PHASE_ANCHOR = { day: 0, dusk: 0.25, night: 0.5, dawn: 0.75 };
  var PHASE_NAMES = { day: "白天", dusk: "黄昏", night: "夜晚", dawn: "清晨" };
  // 天色段对应的“夜感 / 暮感”，用来连续驱动穹顶指数、日月位置等视觉参数
  var TIME_MOOD = {
    day: { night: 0, dusk: 0 },
    dusk: { night: 0, dusk: 1 },
    night: { night: 1, dusk: 0 },
    dawn: { night: 0.45, dusk: 0.55 }
  };
  // 展示用的时钟刻度（小时）：白天 09:00 → 黄昏 18:00 → 夜晚 23:00 → 清晨 06:00 → 白天 09:00
  var PHASE_HOURS = [9, 18, 23, 30]; // 30 = 次日 06:00
  var SKY_CYCLE_SECONDS = 2400;       // 一整轮 40 分钟，每 10 分钟换一个时段
  var CLOCK_START_HOUR = 9;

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

    phase: 0,              // 天色流转进度 0~1（0=白天 0.25=黄昏 0.5=夜晚 0.75=清晨）
    drift: true,           // 是否自动流转
    cycle: SKY_CYCLE_SECONDS,

    dome: null,
    domeU: null,
    sunSprite: null,
    sunGlow: null,
    hemi: null,
    sunLight: null,

    starGroup: null,
    starMat: null,

    clouds: [],
    cloudCanvas: null,
    cloudCtx: null,
    cloudImg: null,
    cloudTinted: null,
    cloudTintHex: "",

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
  var CLOUD_COUNT = 7;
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

  var _cA = new THREE.Color();
  var _vA = new THREE.Vector3();
  var _vB = new THREE.Vector3();

  function lerpHex(out, a, b, k) {
    var col = out || new THREE.Color();
    col.setHex(a);
    _cA.setHex(b);
    col.lerp(_cA, k);
    return col;
  }

  // 把 0~1 的流转进度映射成 白天/黄昏/夜晚/清晨 四段连续混合的基调
  function phaseToBase(phase) {
    var p = ((phase % 1) + 1) % 1;
    var f = p * PHASE_ORDER.length;
    var i = Math.floor(f) % PHASE_ORDER.length;
    var k = f - Math.floor(f);
    var a = PHASE_ORDER[i];
    var b = PHASE_ORDER[(i + 1) % PHASE_ORDER.length];
    var pa = TIME_PRESETS[a];
    var pb = TIME_PRESETS[b];
    var ma = TIME_MOOD[a];
    var mb = TIME_MOOD[b];

    return {
      top: lerpHex(null, pa.top, pb.top, k),
      bottom: lerpHex(null, pa.bottom, pb.bottom, k),
      fog: lerpHex(null, pa.fog, pb.fog, k),
      fogNear: pa.fogNear + (pb.fogNear - pa.fogNear) * k,
      fogFar: pa.fogFar + (pb.fogFar - pa.fogFar) * k,
      sun: lerpHex(null, pa.sun, pb.sun, k),
      sunIntensity: pa.sunIntensity + (pb.sunIntensity - pa.sunIntensity) * k,
      hemiSky: lerpHex(null, pa.hemiSky, pb.hemiSky, k),
      hemiGround: lerpHex(null, pa.hemiGround, pb.hemiGround, k),
      hemiIntensity: pa.hemiIntensity + (pb.hemiIntensity - pa.hemiIntensity) * k,
      star: pa.star + (pb.star - pa.star) * k,
      cloud: pa.cloud + (pb.cloud - pa.cloud) * k,
      cloudTint: lerpHex(null, pa.cloudTint, pb.cloudTint, k),
      nightness: ma.night + (mb.night - ma.night) * k,
      duskness: ma.dusk + (mb.dusk - ma.dusk) * k,
      sunDir: _vA.fromArray(pa.sunDir).lerp(_vB.fromArray(pb.sunDir), k).normalize()
    };
  }

  function compose(type, phase) {
    var base = phaseToBase(phase);

    var env = {
      top: base.top,
      bottom: base.bottom,
      fog: base.fog,
      fogNear: base.fogNear,
      fogFar: base.fogFar,
      sun: base.sun,
      sunIntensity: base.sunIntensity,
      hemiSky: base.hemiSky,
      hemiGround: base.hemiGround,
      hemiIntensity: base.hemiIntensity,
      star: base.star,
      cloud: base.cloud,
      cloudTint: base.cloudTint,
      nightness: base.nightness,
      duskness: base.duskness,
      rain: 0,
      snow: 0,
      meteor: 0,
      wet: 0,
      sunDir: base.sunDir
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
        env.cloudTint = C(0xeef4f8);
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
      "star", "cloud", "rain", "snow", "meteor", "wet",
      "nightness", "duskness"].forEach(function (key) {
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
      1.1 + env.duskness * 0.1 + env.nightness * 0.35;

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
      var apronTone = 0.56 - env.duskness * 0.04 + env.nightness * 0.06;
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
    var side = 0.30 - env.nightness * 0.56;   // 白天在右上，夜里换到左上
    var upOff = 0.40 + env.nightness * 0.06;
    TMP.dir.copy(basis.fwd)
      .addScaledVector(basis.up, upOff)
      .addScaledVector(basis.right, side);
    if (TMP.dir.lengthSq() < 1e-6) TMP.dir.copy(basis.fwd);
    TMP.dir.normalize();

    var sunPos = TMP.vec.copy(S.camera.position).addScaledVector(TMP.dir, SKY_R * 0.82);
    S.sunSprite.position.copy(sunPos);
    S.sunGlow.position.copy(sunPos);
    S.sunSprite.material.color.copy(env.sun);
    S.sunGlow.material.color.copy(env.sun);
    // 越接近夜晚，日月越小越冷（月亮）
    S.sunSprite.scale.setScalar(96 - env.nightness * 34);
    S.sunGlow.scale.setScalar(320 - env.nightness * 110);
    S.sunSprite.material.opacity = Math.min(1, 0.25 + env.sunIntensity * 0.85);
    S.sunGlow.material.opacity = Math.min(0.55, 0.08 + env.sunIntensity * 0.32);

    // 星空
    S.starGroup.position.copy(S.camera.position);
    S.starGroup.visible = env.star > 0.02;
    S.starMat.opacity = Math.min(1, env.star);

    // 云由 2D 叠加层绘制（见 drawClouds），这里只记录颜色与浓度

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

  // 画一张“多团云朵叠在一起”的贴图，边缘更柔、底部更淡，像自然的高空薄云
  function makeCloudTexture() {
    var w = 512, h = 256;
    var canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext("2d");

    // [cx, cy, rx, ry] 归一化坐标：横向舒展、顶部起伏、底部渐淡
    var puffs = [
      [0.16, 0.68, 0.12, 0.14],
      [0.24, 0.62, 0.15, 0.18],
      [0.32, 0.54, 0.17, 0.22],
      [0.41, 0.48, 0.19, 0.25],
      [0.50, 0.45, 0.20, 0.26],
      [0.59, 0.48, 0.18, 0.24],
      [0.67, 0.54, 0.17, 0.21],
      [0.75, 0.60, 0.15, 0.18],
      [0.84, 0.66, 0.12, 0.14],
      [0.36, 0.68, 0.21, 0.17],
      [0.49, 0.72, 0.25, 0.17],
      [0.62, 0.68, 0.21, 0.16],
      [0.74, 0.72, 0.16, 0.13],
      [0.28, 0.74, 0.16, 0.12],
      [0.55, 0.38, 0.12, 0.16],
      [0.46, 0.40, 0.11, 0.15]
    ];

    puffs.forEach(function (p) {
      var cx = p[0] * w;
      var cy = p[1] * h;
      var rx = p[2] * w;
      var ry = p[3] * h;
      var r = Math.max(rx, ry);
      var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, "rgba(255,255,255,0.55)");
      g.addColorStop(0.45, "rgba(255,255,255,0.42)");
      g.addColorStop(0.78, "rgba(250,253,255,0.20)");
      g.addColorStop(1, "rgba(245,250,255,0)");

      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(rx / r, ry / r);
      ctx.translate(-cx, -cy);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // 顶部略实、底部逐渐透明，形成自然的云底
    var mask = ctx.createLinearGradient(0, 0, 0, h);
    mask.addColorStop(0, "rgba(0,0,0,0.95)");
    mask.addColorStop(0.55, "rgba(0,0,0,0.8)");
    mask.addColorStop(0.82, "rgba(0,0,0,0.35)");
    mask.addColorStop(1, "rgba(0,0,0,0)");
    ctx.globalCompositeOperation = "destination-in";
    ctx.fillStyle = mask;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";

    return canvas;
  }

  // 云朵改用 2D 画布叠加层绘制：位置/大小直接按窗口像素计算，任何视角、任何分辨率都看得见
  function setupClouds() {
    var img = makeCloudTexture();
    var cvs = document.createElement("canvas");
    cvs.id = "weather-clouds";
    cvs.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
    var host = document.getElementById("viewport") || document.body;
    // 插在 WebGL 画布之上、建筑文字标签层之下
    if (host.lastElementChild) {
      host.insertBefore(cvs, host.lastElementChild);
    } else {
      host.appendChild(cvs);
    }
    S.cloudCanvas = cvs;
    S.cloudCtx = cvs.getContext("2d");
    S.cloudImg = img;

    // 阈值越低越容易露脸：晴天只露最淡的 1 朵，阴天 5~6 朵，雨天/雷暴最浓
    var thresholds = [0.16, 0.32, 0.46, 0.60, 0.72, 0.84, 0.92];

    for (var i = 0; i < CLOUD_COUNT; i++) {
      S.clouds.push({
        // 屏幕空间锚点：u -1.15 左缘外 ~ 1.15 右缘外；v 集中在画面顶部天空带，不遮挡校园主体
        u: rand(-1.1, 1.1),
        v: rand(0.055, 0.115),
        // 宽度占当前画面宽度的比例，保证不同分辨率/窗口大小下观感一致
        sizeF: rand(0.10, 0.20),
        aspect: rand(0.26, 0.36),
        alpha: rand(0.28, 0.52),
        // 每秒横移的屏宽比例，缓慢飘动
        speed: rand(0.004, 0.012),
        bob: rand(0, Math.PI * 2),
        threshold: thresholds[i % thresholds.length]
      });
    }
  }

  // 平滑漂移 + 随窗口大小自适应 + 跟当天时段一起变色
  function drawClouds(dt) {
    var cvs = S.cloudCanvas, ctx = S.cloudCtx;
    if (!cvs || !ctx) return;

    var W = cvs.clientWidth, H = cvs.clientHeight;
    if (!W || !H) return;
    if (cvs.width !== W || cvs.height !== H) {
      cvs.width = W;
      cvs.height = H;
    }
    ctx.clearRect(0, 0, W, H);

    var env = S.cur;
    if (!env || env.cloud <= 0.03) return;

    // 按当前云的色调缓存一份染色贴图
    var tintHex = "#" + env.cloudTint.getHexString();
    if (S.cloudTintHex !== tintHex) {
      S.cloudTintHex = tintHex;
      var tinted = S.cloudTinted || document.createElement("canvas");
      tinted.width = S.cloudImg.width;
      tinted.height = S.cloudImg.height;
      var tctx = tinted.getContext("2d");
      tctx.clearRect(0, 0, tinted.width, tinted.height);
      tctx.drawImage(S.cloudImg, 0, 0);
      tctx.globalCompositeOperation = "source-in";
      tctx.fillStyle = tintHex;
      tctx.fillRect(0, 0, tinted.width, tinted.height);
      tctx.globalCompositeOperation = "source-over";
      S.cloudTinted = tinted;
    }

    S.clouds.forEach(function (c) {
      c.u += c.speed * dt;
      if (c.u > 1.18) c.u = -1.18;

      var vis = (env.cloud - c.threshold) / 0.28;
      if (vis <= 0.02) return;

      var w = c.sizeF * W;
      var h = w * c.aspect;
      var x = (c.u * 0.5 + 0.5) * W - w / 2;
      var y = (c.v + Math.sin(S.elapsed * 0.35 + c.bob) * 0.012) * H - h / 2;

      ctx.globalAlpha = Math.min(1, vis) * c.alpha * (1 - 0.45 * env.nightness);
      ctx.drawImage(S.cloudTinted, x, y, w, h);
    });
    ctx.globalAlpha = 1;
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

    var driftBtn = document.createElement("button");
    driftBtn.type = "button";
    driftBtn.className = "chip";
    driftBtn.textContent = "自动天色";
    driftBtn.title = "开启后每 10 分钟进入下一个时段：白天→黄昏→夜晚→清晨→白天（40 分钟一轮）";
    driftBtn.addEventListener("click", function () {
      toggleDrift();
    });
    timeBox.appendChild(driftBtn);
    S.driftBtn = driftBtn;
  }

  // 按流转进度判断当前处于哪个时段（显示/按钮高亮用）
  function liveTimeId(phase) {
    var p = ((phase % 1) + 1) % 1;
    if (p < 0.125 || p >= 0.875) return "day";
    if (p < 0.375) return "dusk";
    if (p < 0.625) return "night";
    return "dawn";
  }

  // 展示用时钟（HH:MM）：白天 09:00 → 黄昏 18:00 → 夜晚 23:00 → 清晨 06:00 → 白天 09:00
  function clockString(phase) {
    var p = ((phase % 1) + 1) % 1;
    var f = p * PHASE_ORDER.length;
    var i = Math.floor(f) % PHASE_ORDER.length;
    var k = f - Math.floor(f);
    var a = PHASE_HOURS[i];
    var b = PHASE_HOURS[(i + 1) % PHASE_ORDER.length];
    if (i === PHASE_ORDER.length - 1) b += 24; // 清晨 → 白天跨过午夜
    var h = (a + (b - a) * k) % 24;
    var hh = Math.floor(h);
    var mm = Math.floor((h - hh) * 60);
    return (hh < 10 ? "0" : "") + hh + ":" + (mm < 10 ? "0" : "") + mm;
  }

  function refreshUI() {
    if (!S.weatherButtons) return;

    var live = liveTimeId(S.phase);

    Object.keys(S.weatherButtons).forEach(function (id) {
      S.weatherButtons[id].classList.toggle("active", id === S.type);
    });
    Object.keys(S.timeButtons).forEach(function (id) {
      S.timeButtons[id].classList.toggle("active", id === live);
    });
    if (S.driftBtn) {
      S.driftBtn.classList.toggle("active", S.drift);
    }

    if (S.statusEl) {
      var w = null;
      WEATHERS.forEach(function (x) { if (x.id === S.type) w = x; });
      S.statusEl.textContent = (w ? w.name : S.type) + " · " + (PHASE_NAMES[live] || live) +
        (S.drift ? " " + clockString(S.phase) : "");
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
    if (validT) {
      S.time = t;
      S.phase = PHASE_ANCHOR[t] || 0;
    }
    if (params.p !== undefined) {
      var pv = parseFloat(params.p);
      if (!isNaN(pv)) S.phase = ((pv % 1) + 1) % 1;
    }
    if (params.drift === "0" || params.drift === "off") S.drift = false;
    if (params.drift === "1" || params.drift === "on") S.drift = true;
  }

  /* ---------------- 公共接口 ---------------- */

  function set(type, intensity) {
    var valid = WEATHERS.some(function (w) { return w.id === type; });
    if (!valid) type = "clear";

    // 流星雨只有夜里好看，白天自动切到夜晚
    if (type === "meteor" && liveTimeId(S.phase) === "day") {
      S.time = "night";
      S.phase = PHASE_ANCHOR.night;
    }

    S.type = type;
    S.intensity = intensity === undefined ? 1 : intensity;

    if (S.ready) {
      S.target = compose(S.type, S.phase);
      refreshUI();
    }
  }

  function setTime(time) {
    var valid = TIMES.some(function (t) { return t.id === time; });
    if (!valid) return;

    S.time = time;
    S.phase = PHASE_ANCHOR[time] || 0;
    if (S.ready) {
      S.target = compose(S.type, S.phase);
      refreshUI();
    }
  }

  function setPhase(phase) {
    if (typeof phase !== "number" || isNaN(phase)) return;
    S.phase = ((phase % 1) + 1) % 1;
    var live = liveTimeId(S.phase);
    S.time = live === "dawn" ? "day" : live;
    if (S.ready) {
      S.target = compose(S.type, S.phase);
      refreshUI();
    }
  }

  function setCycle(seconds) {
    if (!(seconds > 0)) return;
    S.cycle = seconds;
  }

  function toggleDrift() {
    S.drift = !S.drift;
    if (!S.drift && S.ready) {
      // 停止时吸附到最近的标准时段（白天/黄昏/夜晚），避免停在半路
      var nearest = Math.round(S.phase * PHASE_ORDER.length) % PHASE_ORDER.length;
      if (nearest === 3) nearest = 0; // 清晨并回白天
      S.time = PHASE_ORDER[nearest];
      S.phase = PHASE_ANCHOR[S.time];
      S.target = compose(S.type, S.phase);
    }
    refreshUI();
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
    setupClouds();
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
    scene.add(rain);
    scene.add(snow);
    scene.add(meteors);
    scene.add(flash);

    S.flashLight = flash;

    // 默认：按本地时间选基調，天气晴；自动天色流转默认开启
    S.time = autoTime();
    S.phase = PHASE_ANCHOR[S.time] || 0;
    readHash();

    buildUI();

    S.cur = compose(S.type, S.phase);
    S.target = compose(S.type, S.phase);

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
      S.target = compose(S.type, S.phase);
      refreshUI();
    }, false);
  }

  function pushSceneFX() {
    if (window.Scene3D && typeof Scene3D.setWeatherFX === "function") {
      Scene3D.setWeatherFX({ rain: S.cur.rain, snow: S.cur.snow, wet: S.cur.wet });
    }
  }

  function update(dt) {
    if (!S.ready) return;

    if (dt > 0.1) dt = 0.1;
    S.elapsed += dt;

    // 天色流转：默认 2400 秒走完一轮，每 10 分钟换一个时段
    if (S.drift) {
      S.phase = (S.phase + dt / S.cycle) % 1;
    }
    S.target = compose(S.type, S.phase);

    // 稍慢的指数过渡，让天气/时段切换更柔和连贯
    var k = 1 - Math.exp(-dt * 2.2);
    lerpEnv(S.cur, S.target, k);

    applyEnv(S.cur);
    pushSceneFX();

    // 云飘动：2D 叠加层绘制（自适应窗口大小）
    drawClouds(dt);

    updateRain(dt);
    updateSnow(dt);
    updateMeteors(dt, S.cur);
    updateFlash(dt, S.cur);

    // 星空轻微闪烁
    if (S.starGroup.visible) {
      S.starMat.opacity = Math.min(1, S.cur.star) *
        (0.85 + Math.sin(S.elapsed * 1.7) * 0.06 + Math.sin(S.elapsed * 4.3) * 0.03);
    }

    // 自动流转时状态栏的时段/时钟每 0.5 秒刷新一次
    if (S.drift) {
      S._uiTick = (S._uiTick || 0) + dt;
      if (S._uiTick > 0.5) {
        S._uiTick = 0;
        refreshUI();
      }
    }
  }

  function getCurrent() {
    var live = liveTimeId(S.phase);
    return {
      type: S.type,
      time: S.time,
      intensity: S.intensity,
      phase: S.phase,
      drift: S.drift,
      liveTime: live,
      clock: clockString(S.phase)
    };
  }

  window.Weather = {
    types: WEATHERS.map(function (w) { return w.id; }),
    times: TIMES.map(function (t) { return t.id; }),
    names: WEATHERS,
    init: init,
    set: set,
    setTime: setTime,
    setPhase: setPhase,
    setCycle: setCycle,
    toggleDrift: toggleDrift,
    update: update,
    getCurrent: getCurrent
  };
})();
