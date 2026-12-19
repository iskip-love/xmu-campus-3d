/* ============================================================
   特色景点展示：精选视角、氛围卡片、自动巡游
   接口：window.ScenicGuide
     ScenicGuide.init()
     ScenicGuide.select(index)
     ScenicGuide.closeCard()
     ScenicGuide.stopTour()
   ============================================================ */
(function () {
  "use strict";

  var spots = [];
  var activeIndex = -1;
  var tourTimer = null;
  var tourOn = false;
  var ui = {};

  function getBuilding(name) {
    var list = (window.CAMPUS && window.CAMPUS.buildings) || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].name === name) return list[i];
    }
    return null;
  }

  function buildSpots() {
    var lib = getBuilding("德旺图书馆");
    var egg = getBuilding("小巨蛋");
    var libX = lib ? lib.x : 19.4;
    var libZ = lib ? lib.z : 74.3;
    var libH = lib ? (lib.h / 6.65) : 5.4;
    var eggX = egg ? egg.x : 56.9;
    var eggZ = egg ? egg.z : 34.2;

    spots = [
      {
        id: "furong",
        name: "芙蓉湖",
        en: "FURONG LAKE",
        tagline: "湖光潋滟 · 黑天鹅与锦鲤",
        desc: "由东西两片水面组成的芙蓉湖，是校园最温柔的一角。湖底起伏如沙盘，锦鲤成群游过，三五只黑天鹅带着尾波缓缓巡游；黄昏时分，对岸的主楼群与图书馆倒映在水面上。",
        tags: ["推荐：黄昏 · 晴天", "黑天鹅", "锦鲤"],
        camera: [-12, 15, 6],
        target: [19, 0, 47],
        marker: [16, 1.4, 46.8],
        time: "dusk",
        weather: "clear"
      },
      {
        id: "library",
        name: "德旺图书馆",
        en: "DEWANG LIBRARY",
        tagline: "主楼群核心 · 知识殿堂",
        desc: "翔安校区的知识中枢，位于主楼群中轴线上，北临芙蓉湖、南接教学区。建筑体量方整，内藏中庭，周围环绕着林荫道与草坪，是同学们自习、借阅与集合的地标。",
        tags: ["推荐：白天 · 晴天", "主楼群", "中庭"],
        camera: [-10, 12, 30],
        target: [libX, 2.8, libZ],
        marker: [libX, libH + 2.4, libZ],
        time: "day",
        weather: "clear"
      },
      {
        id: "egg",
        name: "小巨蛋",
        en: "THE EGG DOME",
        tagline: "湖畔半椭圆穹顶 · 校园地标",
        desc: "坐落在芙蓉湖东岸的半椭圆形穹顶建筑，红色屋面配半椭球曲线，朝向湖面展开。傍晚灯光亮起时，弧形屋顶和湖面反光互相呼应，是校园里最具辨识度的演出与活动场地。",
        tags: ["推荐：黄昏 · 晴天", "半椭圆穹顶", "湖畔"],
        camera: [73, 8, 55],
        target: [eggX, 1.4, eggZ],
        marker: [eggX, 3.5, eggZ],
        time: "dusk",
        weather: "clear"
      },
      {
        id: "mainhall",
        name: "主楼群",
        en: "MAIN TEACHING HALLS",
        tagline: "嘉庚风格 · 中轴对称",
        desc: "以德旺图书馆为核心，文宣楼、坤銮楼、学武楼与 5 号楼沿中轴一字排开，红瓦浅墙、庭院深深，构成翔安校区最完整的天际线。傍晚灯火与暮色交织，尤为壮观。",
        tags: ["推荐：白天 · 晴天", "嘉庚建筑", "中轴线"],
        camera: [-30, 27, 126],
        target: [18, 2.2, 78],
        marker: [-4, 4.0, 82],
        time: "day",
        weather: "clear"
      },
      {
        id: "bamin",
        name: "八闽园",
        en: "BAMIN GARDEN",
        tagline: "山林园林 · 曲径通幽",
        desc: "藏在校园北侧山谷里的园林景观，步道环绕草坪与水池，四周是起伏的绿色山体与成片林冠。清晨薄雾或晴天斜阳下，是散步、拍照和远离喧嚣的好去处。",
        tags: ["推荐：白天 · 晴天", "山林", "园林步道"],
        camera: [0, 22, -46],
        target: [30, 0.5, -103],
        marker: [29, 1.6, -103],
        time: "day",
        weather: "clear"
      },
      {
        id: "stadium",
        name: "一期运动场",
        en: "FIRST STADIUM",
        tagline: "红跑道绿茵场 · 青春赛场",
        desc: "标准 8 道红色跑道环抱绿色足球场，旁边是成片的篮球场、网球场与排球场。傍晚这里是校园最有活力的地方：跑步、球赛、散步的人群和亮起的看台灯光。",
        tags: ["推荐：白天 · 晴天", "田径场", "球场群"],
        camera: [88, 24, 58],
        target: [128, 0, 15],
        marker: [130.5, 1.5, 15.3],
        time: "day",
        weather: "clear"
      }
    ];
  }

  function ensureMarkers() {
    if (!window.Scene3D || !Scene3D.getScene) return;
    var scene = Scene3D.getScene();
    var group = new THREE.Group();
    group.name = "scenic-markers";
    spots.forEach(function (s, idx) {
      var el = document.createElement("button");
      el.type = "button";
      el.className = "scenic-pin";
      el.title = s.name;
      el.textContent = String(idx + 1).padStart(2, "0");
      el.addEventListener("click", function (ev) {
        ev.stopPropagation();
        stopTour();
        select(idx);
      });
      var label = new THREE.CSS2DObject(el);
      label.position.set(s.marker[0], s.marker[1], s.marker[2]);
      group.add(label);
      s.pinEl = el;
    });
    scene.add(group);
  }

  function renderList() {
    if (!ui.list) return;
    ui.list.innerHTML = "";
    spots.forEach(function (s, idx) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "scenic-item";
      btn.innerHTML =
        '<span class="scenic-no">' + String(idx + 1).padStart(2, "0") + "</span>" +
        '<span class="scenic-name">' + s.name + "</span>" +
        '<span class="scenic-sub">' + s.tagline.replace(/ · /, " / ") + "</span>";
      btn.addEventListener("click", function () {
        stopTour();
        select(idx);
      });
      ui.list.appendChild(btn);
    });
  }

  function updateActiveUI() {
    if (ui.list) {
      var items = ui.list.querySelectorAll(".scenic-item");
      for (var i = 0; i < items.length; i++) {
        items[i].classList.toggle("active", i === activeIndex);
      }
    }
    spots.forEach(function (s, idx) {
      if (s.pinEl) s.pinEl.classList.toggle("active", idx === activeIndex);
    });
  }

  function closeCard() {
    activeIndex = -1;
    if (ui.card) ui.card.classList.add("hidden");
    updateActiveUI();
  }

  function select(index) {
    if (index < 0 || index >= spots.length) return;
    activeIndex = index;
    var s = spots[index];
    if (window.GuideUI) GuideUI.open("scenic");
    if (window.RouteGuide && RouteGuide.clear) RouteGuide.clear();
    else if (window.Scene3D && Scene3D.clearRoute) Scene3D.clearRoute();

    // 关掉建筑信息卡，避免和景点卡片重叠
    var info = document.getElementById("info-card");
    if (info) info.classList.add("hidden");
    if (window.Scene3D && Scene3D.select) Scene3D.select(null);

    // 应用推荐天色 / 天气（带平滑过渡）
    if (window.Weather) {
      if (s.time && Weather.setTime) Weather.setTime(s.time);
      if (s.weather && Weather.set) Weather.set(s.weather, 1);
    }

    if (window.Scene3D && Scene3D.flyTo) {
      Scene3D.flyTo(s.camera, s.target, 1.9);
    }

    updateActiveUI();

    if (ui.card) {
      ui.card.querySelector("#scenic-index").textContent = String(index + 1).padStart(2, "0") + " / " + String(spots.length).padStart(2, "0");
      ui.card.querySelector("#scenic-en").textContent = s.en;
      ui.card.querySelector("#scenic-title").textContent = s.name;
      ui.card.querySelector("#scenic-tagline").textContent = s.tagline;
      ui.card.querySelector("#scenic-desc").textContent = s.desc;
      var tagsEl = ui.card.querySelector("#scenic-tags");
      tagsEl.innerHTML = "";
      s.tags.forEach(function (t) {
        var span = document.createElement("span");
        span.className = "tag";
        span.textContent = t;
        tagsEl.appendChild(span);
      });
      ui.card.classList.remove("hidden");
    }
  }

  function step(delta) {
    var next = (activeIndex + delta + spots.length) % spots.length;
    select(next);
  }

  function stopTour() {
    tourOn = false;
    if (tourTimer) {
      clearTimeout(tourTimer);
      tourTimer = null;
    }
    if (ui.tour) {
      ui.tour.classList.remove("active");
      ui.tour.textContent = "自动巡游";
    }
  }

  function scheduleTour() {
    if (!tourOn) return;
    tourTimer = setTimeout(function () {
      if (!tourOn) return;
      var next = (activeIndex + 1) % spots.length;
      select(next);
      scheduleTour();
    }, 6800);
  }

  function startTour() {
    tourOn = true;
    if (ui.tour) {
      ui.tour.classList.add("active");
      ui.tour.textContent = "停止巡游";
    }
    if (activeIndex < 0) select(0);
    else {
      // 当前已选景点时，从下一个开始
      var next = (activeIndex + 1) % spots.length;
      select(next);
    }
    scheduleTour();
  }

  function init() {
    buildSpots();
    ui.list = document.getElementById("scenic-list");
    ui.card = document.getElementById("scenic-card");
    ui.tour = document.getElementById("scenic-tour");
    if (!ui.list || !ui.card) return;
    renderList();
    ensureMarkers();

    if (ui.tour) {
      ui.tour.addEventListener("click", function () {
        if (tourOn) stopTour();
        else startTour();
      });
    }
    var closeBtn = document.getElementById("scenic-close");
    if (closeBtn) closeBtn.addEventListener("click", function () {
      stopTour();
      closeCard();
    });
    var prevBtn = document.getElementById("scenic-prev");
    var nextBtn = document.getElementById("scenic-next");
    if (prevBtn) prevBtn.addEventListener("click", function () {
      stopTour();
      step(-1);
    });
    if (nextBtn) nextBtn.addEventListener("click", function () {
      stopTour();
      step(1);
    });
  }

  window.ScenicGuide = {
    init: init,
    select: select,
    closeCard: closeCard,
    stopTour: stopTour,
    spots: function () { return spots; }
  };
})();
