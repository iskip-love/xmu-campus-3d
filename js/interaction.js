/* ============================================================
   交互层：鼠标点击拾取建筑
   用 THREE.Raycaster 从相机发一条射线，看它打到哪个盒子。
   ============================================================ */
(function () {
  "use strict";

  var raycaster = new THREE.Raycaster();
  var pointer = new THREE.Vector2();
  var downX = 0;
  var downY = 0;

  function pick(event, canvas) {
    var rect = canvas.getBoundingClientRect();

    // 把屏幕像素坐标转换成 -1 ~ 1 的标准化设备坐标
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointer, Scene3D.getCamera());

    var meshes = Scene3D.getEntries()
      .filter(function (entry) { return entry.mesh.visible; })
      .map(function (entry) { return entry.mesh; });

    var hits = raycaster.intersectObjects(meshes, false);
    return hits.length ? hits[0].object.userData.building : null;
  }

  function init(canvas, onPick) {
    canvas.addEventListener("pointerdown", function (event) {
      downX = event.clientX;
      downY = event.clientY;
    });

    canvas.addEventListener("pointerup", function (event) {
      // 拖动旋转时不要误触“点击建筑”
      if (Math.hypot(event.clientX - downX, event.clientY - downY) > 6) return;
      onPick(pick(event, canvas));
    });

    canvas.addEventListener("pointermove", function (event) {
      if (event.buttons) return; // 正在拖拽时保持系统光标
      var hit = pick(event, canvas);
      canvas.style.cursor = hit ? "pointer" : "grab";
    });
  }

  window.Picker = { init: init };
})();
