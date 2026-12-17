/* ============================================================
   主题层：把心情测试结果映射成场景参数
   负责人：Polothen
  接口：
     Theme.apply(mood) -> 应用场景/天气/时段/UI accent/CSS 氛围层
     Theme.get(mood)   -> 读取一套主题的配置
   mood：calm | energetic | night | curious
   ============================================================ */
(function () {
  "use strict";

  var moods = {
    calm: {
      id: "calm",
      glyph: "静",
      label: "平静",
      title: "湖畔微风",
      en: "STILLWATER",
      summary: "把节奏放慢，让思绪像湖面一样舒展开。",
      keywords: ["青瓷", "薄雾", "慢节奏"],
      weatherLabel: "薄雾",
      weather: "fog",
      time: "day",
      timeLabel: "白天",
      sky: 0x0b1c26, fog: 0x0b1c26, fogNear: 360, fogFar: 880,
      sun: 0xbfe6ff, sunIntensity: 0.7,
      hemi: 0x8fb8c8, hemiIntensity: 0.58,
      water: 0x2a7789,
      accent: "#8fe8c8", accentRgb: "143, 232, 200"
    },
    energetic: {
      id: "energetic",
      glyph: "燃",
      label: "雀跃",
      title: "日光旷野",
      en: "SUNRUSH",
      summary: "让阳光和心跳一起加速，把校园走成一条发光的跑道。",
      keywords: ["暖金", "晴空", "高能量"],
      weatherLabel: "晴空",
      weather: "clear",
      time: "day",
      timeLabel: "白天",
      sky: 0x1b1f1d, fog: 0x1f231f, fogNear: 480, fogFar: 1120,
      sun: 0xffd18a, sunIntensity: 1.22,
      hemi: 0xffd6a0, hemiIntensity: 0.62,
      water: 0x3b9fbb,
      accent: "#ffcc70", accentRgb: "255, 204, 112"
    },
    night: {
      id: "night",
      glyph: "夜",
      label: "夜行",
      title: "霓虹夜航",
      en: "NIGHTWAVE",
      summary: "当校园安静下来，灯光替你守住清醒和想象。",
      keywords: ["深靛", "夜雨", "霓虹"],
      weatherLabel: "夜雨",
      weather: "rain",
      time: "night",
      timeLabel: "夜晚",
      sky: 0x030711, fog: 0x050915, fogNear: 300, fogFar: 760,
      sun: 0x7f92ff, sunIntensity: 0.36,
      hemi: 0x4a3f8c, hemiIntensity: 0.42,
      water: 0x12486b,
      accent: "#b0a0ff", accentRgb: "176, 160, 255"
    },
    curious: {
      id: "curious",
      glyph: "探",
      label: "好奇",
      title: "初雪秘境",
      en: "AURORA",
      summary: "循着陌生的光往前走，让每一步都通向新的发现。",
      keywords: ["冰蓝", "初雪", "极光"],
      weatherLabel: "初雪",
      weather: "snow",
      time: "dusk",
      timeLabel: "黄昏",
      sky: 0x081725, fog: 0x0a1b2c, fogNear: 360, fogFar: 820,
      sun: 0xc6e8ff, sunIntensity: 0.72,
      hemi: 0x8dd8e8, hemiIntensity: 0.55,
      water: 0x3a8fb8,
      accent: "#8edcff", accentRgb: "142, 220, 255"
    }
  };

  var atmosphere = null;

  // 在 3D 画布之上、建筑文字标签之下加一层轻量 CSS 氛围。
  function ensureAtmosphere() {
    var viewport = document.getElementById("viewport");
    if (!viewport) return;

    if (atmosphere && atmosphere.parentNode === viewport) return;

    var existing = document.getElementById("mood-atmosphere");
    if (existing) {
      atmosphere = existing;
      return;
    }

    var layer = document.createElement("div");
    layer.id = "mood-atmosphere";
    layer.className = "mood-atmosphere";
    layer.setAttribute("aria-hidden", "true");
    viewport.insertBefore(layer, viewport.firstChild);
    atmosphere = layer;
  }

  function apply(mood) {
    var key = moods[mood] ? mood : "calm";
    var t = moods[key];
    var root = document.documentElement;
    Theme.current = key;

    root.setAttribute("data-mood", key);
    root.style.setProperty("--accent", t.accent);
    root.style.setProperty("--accent-rgb", t.accentRgb);
    root.style.setProperty("--line", "rgba(" + t.accentRgb + ", 0.2)");

    ensureAtmosphere();

    try {
      if (window.Scene3D && Scene3D.applyTheme) Scene3D.applyTheme(t);
    } catch (err) {
      console.warn("Theme: 3D 场景主题应用失败", err);
    }

    // 新版天气层会接管天空、雾和灯光；时段和天气一起切，四套主题才会稳定对应
    // “雾/晴/雨/雪 × 白天/夜晚/黄昏”，而不是取决于用户打开页面时的本地时间。
    try {
      if (window.Weather) {
        if (Weather.setTime && t.time) Weather.setTime(t.time);
        if (Weather.set) Weather.set(t.weather);
      }
    } catch (err) {
      console.warn("Theme: 天气切换失败", err);
    }

    return t;
  }

  var Theme = {
    moods: moods,
    current: null,
    get: function (mood) {
      return moods[mood] || moods.calm;
    },
    apply: apply
  };

  window.Theme = Theme;
})();
