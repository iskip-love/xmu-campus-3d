/* ============================================================
   天气层（空模块，功能由 prestoq 实现）
   接口：
     Weather.init(scene, camera)
     Weather.set("clear" | "rain" | "snow" | "fog" | "storm", intensity)
     Weather.update(dt)
   ============================================================ */
(function () {
  "use strict";

  var state = {
    scene: null,
    camera: null,
    type: "clear",
    intensity: 1
  };

  window.Weather = {
    types: ["clear", "rain", "snow", "fog", "storm"],

    init: function (scene, camera) {
      state.scene = scene;
      state.camera = camera;
      // TODO(prestoq): 建雨/雪粒子组、天空/雾的辅助对象
    },

    set: function (type, intensity) {
      state.type = type || "clear";
      state.intensity = intensity === undefined ? 1 : intensity;
      // TODO(prestoq): 切换天气，1 秒过渡
    },

    update: function (dt) {
      // TODO(prestoq): 每帧更新粒子位置、雷暴闪烁等
    },

    getCurrent: function () {
      return { type: state.type, intensity: state.intensity };
    }
  };
})();
