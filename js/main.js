/* ============================================================
   页面逻辑：把 3D 场景和左侧面板、信息卡连起来
   ============================================================ */
(function () {
  "use strict";

  var data = window.CAMPUS;

  var viewport = document.getElementById("viewport");
  var searchInput = document.getElementById("search-input");
  var resultsEl = document.getElementById("search-results");
  var listEl = document.getElementById("building-list");
  var chips = Array.prototype.slice.call(
    document.querySelectorAll("#category-filter .chip")
  );

  var infoCard = document.getElementById("info-card");
  var infoName = document.getElementById("info-name");
  var infoCategory = document.getElementById("info-category");
  var infoDesc = document.getElementById("info-desc");
  var infoClose = document.getElementById("info-close");
  var infoFocus = document.getElementById("info-focus");
  var xrayToggle = document.getElementById("xray-toggle");
  var fpToggle = document.getElementById("fp-toggle");
  var hintEl = document.getElementById("hint");
  var baseHint = hintEl ? hintEl.textContent : "";

  var current = null;
  var activeCategory = null;

  /* ---------------- 启动 ---------------- */
  Scene3D.init(viewport);
  Scene3D.build(data);
  Picker.init(Scene3D.getRenderer().domElement, handlePick);
  renderList(null);

  /* ---------------- 悬浮导览窗：页签 / 收起 ---------------- */
  var guideFloat = document.getElementById("guide-float");
  var guideTabs = Array.prototype.slice.call(document.querySelectorAll(".guide-tab"));
  var guideToggle = document.getElementById("guide-toggle");

  function switchGuideTab(name, expand) {
    if (!guideFloat) return;
    guideTabs.forEach(function (btn) {
      btn.classList.toggle("active", btn.dataset.guideTab === name);
    });
    var panels = guideFloat.querySelectorAll(".guide-tab-panel");
    Array.prototype.forEach.call(panels, function (p) {
      p.classList.toggle("active", p.id === "guide-tab-" + name);
    });
    if (expand) {
      guideFloat.classList.remove("collapsed");
      if (guideToggle) guideToggle.textContent = "▾";
    }
  }
  window.GuideUI = { open: function (tab) { switchGuideTab(tab, true); }, switchTab: switchGuideTab };

  guideTabs.forEach(function (btn) {
    btn.addEventListener("click", function () {
      switchGuideTab(btn.dataset.guideTab, true);
    });
  });
  if (guideToggle) {
    guideToggle.addEventListener("click", function () {
      if (!guideFloat) return;
      var collapsed = guideFloat.classList.toggle("collapsed");
      guideToggle.textContent = collapsed ? "▸" : "▾";
    });
  }

  try {
    if (window.RouteGuide && RouteGuide.init) RouteGuide.init();
  } catch (err) {
    console.warn("RouteGuide init failed:", err);
  }

  xrayToggle.addEventListener("click", function () {
    var on = xrayToggle.getAttribute("aria-pressed") !== "true";
    xrayToggle.setAttribute("aria-pressed", String(on));
    xrayToggle.textContent = on ? "透视：开" : "透视：关";
    Scene3D.setXray(on);
  });

  function updateFirstPersonUI(on) {
    if (!fpToggle) return;
    fpToggle.setAttribute("aria-pressed", String(on));
    fpToggle.textContent = on ? "第一人称：开" : "第一人称：关";
    if (hintEl) {
      hintEl.textContent = on
        ? "第一人称漫游：点击画面锁定鼠标 · 鼠标转头 · WASD/方向键行走 · Shift 加速 · Esc 退出"
        : baseHint;
    }
  }

  if (fpToggle) {
    fpToggle.addEventListener("click", function () {
      if (window.Scene3D && Scene3D.setFirstPerson) {
        Scene3D.setFirstPerson(!Scene3D.isFirstPerson());
      }
    });
  }
  window.addEventListener("firstpersonchange", function (event) {
    updateFirstPersonUI(!!(event.detail && event.detail.on));
  });
  var fpExit = document.getElementById("fp-exit");
  if (fpExit) {
    fpExit.addEventListener("click", function () {
      if (window.Scene3D && Scene3D.setFirstPerson) Scene3D.setFirstPerson(false);
    });
  }
  window.addEventListener("keydown", function (event) {
    if (event.code !== "KeyF") return;
    var t = event.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
    if (window.Mood && document.querySelector(".mood-root.is-open")) return;
    if (fpToggle) fpToggle.click();
  });

  // 天气/心情模块由队友实现；任一出错都不能影响地图本身
  try {
    if (window.Weather && Weather.init) {
      Weather.init(Scene3D.getScene(), Scene3D.getCamera());
    }

    if (window.Mood && Mood.init) {
      Mood.init(function (mood) {
        if (window.Theme && Theme.apply) Theme.apply(mood);
      });
    }

    if (window.ScenicGuide && ScenicGuide.init) {
      ScenicGuide.init();
    }
  } catch (err) {
    console.warn("Weather/Mood/Scenic init failed:", err);
  }

  /* ---------------- 点击建筑 ---------------- */
  function handlePick(building) {
    if (window.Scene3D && Scene3D.isFirstPerson && Scene3D.isFirstPerson()) return;
    if (window.RouteGuide && RouteGuide.isPicking && RouteGuide.isPicking()) {
      RouteGuide.handlePick(building);
      return;
    }
    if (building) {
      fillInfo(building);
      Scene3D.select(building.id);
    } else {
      Scene3D.select(null);
      hideInfo();
    }
  }

  /* ---------------- 信息卡 ---------------- */
  function fillInfo(building) {
    if (window.ScenicGuide && ScenicGuide.closeCard) {
      ScenicGuide.stopTour();
      ScenicGuide.closeCard();
    }
    current = building;
    infoName.textContent = building.name;
    infoCategory.textContent = building.category;
    infoDesc.textContent = building.desc || "";
    infoCard.classList.remove("hidden");
  }

  function hideInfo() {
    current = null;
    infoCard.classList.add("hidden");
  }

  infoClose.addEventListener("click", function () {
    hideInfo();
    Scene3D.select(null);
  });

  infoFocus.addEventListener("click", function () {
    if (current) Scene3D.focus(current);
  });

  /* ---------------- 搜索 ---------------- */
  searchInput.addEventListener("input", function () {
    renderResults(searchInput.value);
  });

  searchInput.addEventListener("focus", function () {
    if (searchInput.value.trim()) renderResults(searchInput.value);
  });

  searchInput.addEventListener("keydown", function (event) {
    if (event.key !== "Enter") return;
    var first = resultsEl.querySelector(".result-item");
    if (first) first.click();
  });

  document.addEventListener("click", function (event) {
    if (!event.target.closest(".search-box")) {
      resultsEl.classList.add("hidden");
    }
  });

  function renderResults(query) {
    var q = query.trim().toLowerCase();

    if (!q) {
      resultsEl.innerHTML = "";
      resultsEl.classList.add("hidden");
      return;
    }

    var matches = data.buildings.filter(function (b) {
      return (
        b.name.toLowerCase().indexOf(q) !== -1 ||
        b.category.toLowerCase().indexOf(q) !== -1
      );
    }).slice(0, 8);

    resultsEl.innerHTML = "";

    if (!matches.length) {
      var empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "没有找到相关建筑";
      resultsEl.appendChild(empty);
    } else {
      matches.forEach(function (b) {
        var btn = document.createElement("button");
        btn.className = "result-item";

        var name = document.createElement("span");
        name.className = "result-name";
        name.textContent = b.name;

        var cat = document.createElement("span");
        cat.className = "result-cat";
        cat.textContent = b.category;

        btn.appendChild(name);
        btn.appendChild(cat);

        btn.addEventListener("click", function () {
          searchInput.value = b.name;
          resultsEl.classList.add("hidden");
          focusBuilding(b);
        });

        resultsEl.appendChild(btn);
      });
    }

    resultsEl.classList.remove("hidden");
  }

  /* ---------------- 建筑列表 ---------------- */
  function renderList(category) {
    listEl.innerHTML = "";

    data.buildings.forEach(function (b) {
      if (category && b.category !== category) return;

      var li = document.createElement("li");
      var btn = document.createElement("button");
      btn.className = "list-item";
      btn.textContent = b.name;

      btn.addEventListener("click", function () {
        focusBuilding(b);
      });

      li.appendChild(btn);
      listEl.appendChild(li);
    });
  }

  function focusBuilding(building) {
    // 如果目标建筑被当前分类筛选隐藏了，先把筛选重置为“全部”
    if (activeCategory && building.category !== activeCategory) {
      activeCategory = null;
      chips.forEach(function (c) {
        c.classList.toggle("active", c.dataset.category === "all");
      });
      Scene3D.filter(null);
      renderList(null);
    }

    fillInfo(building);
    Scene3D.select(building.id);
    Scene3D.focus(building);
  }

  /* ---------------- 分类筛选 ---------------- */
  chips.forEach(function (chip) {
    chip.addEventListener("click", function () {
      chips.forEach(function (c) {
        c.classList.toggle("active", c === chip);
      });

      var category = chip.dataset.category;
      var value = category === "all" ? null : category;

      activeCategory = value;
      Scene3D.filter(value);
      renderList(value);

      // 当前选中的建筑被筛掉时，收起信息卡
      if (current && value && current.category !== value) {
        hideInfo();
        Scene3D.select(null);
      }
    });
  });
})();
