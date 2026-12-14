/* ============================================================
   主题层：把心情测试结果映射成场景参数
   负责人：Polothen（可调整下面的预设）
   接口：Theme.apply(mood) -> 应用天空/雾/灯光/水色/UI accent
   ============================================================ */
(function () {
  "use strict";

  var moods = {
    calm: {
      sky: 0x0b1c26, fog: 0x0b1c26, fogNear: 420, fogFar: 900,
      sun: 0xbfe6ff, sunIntensity: 0.65,
      hemi: 0x8fb8c8, hemiIntensity: 0.55,
      water: 0x2a6f8a, accent: "#7fd8ff", weather: "fog"
    },
    energetic: {
      sky: 0x0a2230, fog: 0x0a2230, fogNear: 500, fogFar: 1000,
      sun: 0xffe0b0, sunIntensity: 1.0,
      hemi: 0xbfd8e0, hemiIntensity: 0.7,
      water: 0x2f9fc0, accent: "#ffd166", weather: "clear"
    },
    night: {
      sky: 0x040a12, fog: 0x040a12, fogNear: 350, fogFar: 800,
      sun: 0x6fa8c8, sunIntensity: 0.35,
      hemi: 0x2a6f8a, hemiIntensity: 0.35,
      water: 0x124a63, accent: "#4fd8ff", weather: "rain"
    },
    curious: {
      sky: 0x0b1220, fog: 0x0b1220, fogNear: 380, fogFar: 850,
      sun: 0xd8e6ff, sunIntensity: 0.55,
      hemi: 0x9fb8d8, hemiIntensity: 0.5,
      water: 0x3a7fa0, accent: "#b9e6ff", weather: "snow"
    }
  };

  var Theme = {
    moods: moods,
    current: null,
    apply: function (mood) {
      var t = moods[mood] || moods.calm;
      Theme.current = mood;

      if (window.Scene3D && Scene3D.applyTheme) Scene3D.applyTheme(t);
      document.documentElement.style.setProperty("--accent", t.accent);

      if (window.Weather && Weather.set) Weather.set(t.weather);
      return t;
    }
  };

  window.Theme = Theme;
})();
