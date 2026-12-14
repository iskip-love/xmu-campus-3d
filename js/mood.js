/* ============================================================
   心情测试层（空模块，功能由 Polothen 实现）
   接口：
     Mood.init(onResult)   初始化；若本地有结果会回调
     Mood.open()           打开测试
     Mood.close()          关闭
     Mood.get()            取当前心情
     Mood.finish(mood)     测试结束时调用（保存并回调）
   可选 mood：calm | energetic | night | curious
   ============================================================ */
(function () {
  "use strict";

  var result = null;
  var onResult = null;

  window.Mood = {
    moods: ["calm", "energetic", "night", "curious"],

    init: function (callback) {
      onResult = callback;
      try {
        result = localStorage.getItem("campusMood") || null;
      } catch (err) {
        result = null;
      }
      if (result && onResult) onResult(result);
      // TODO(Polothen): 建首屏测试模态框；没有本地结果时调用 Mood.open()
    },

    open: function () {
      // TODO(Polothen): 显示测试界面
    },

    close: function () {
      // TODO(Polothen): 关闭测试界面
    },

    get: function () {
      return result;
    },

    finish: function (mood) {
      result = mood;
      try {
        localStorage.setItem("campusMood", mood);
      } catch (err) {
        // 本地文件或隐私模式下可能不可用；不影响本次使用
      }
      if (onResult) onResult(mood);
    }
  };
})();
