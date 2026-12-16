/* ============================================================
   心情测试层（Polothen）
   流程：首屏心境测试 → 8 道 MBTI 风格偏好题 → 生成专属心境
   接口：
     Mood.init(onResult)   初始化；若本地有结果会回调 mood
     Mood.open()           打开测试 / 查看上次结果
     Mood.close()          关闭
     Mood.get()            取当前 mood 字符串
     Mood.getProfile()     取完整结果（mbti、scores、createdAt）
     Mood.finish(mood)     手动写入结果（兼容旧接口，也可传完整 profile）
     Mood.moods            可选 mood：calm | energetic | night | curious

   持久化：
     localStorage.campusMood         只存 mood 字符串（兼容旧代码）
     localStorage.campusMoodProfile  完整结果 JSON

   说明：
     MBTI 风格测试是轻量娱乐向偏好测试，不是官方 MBTI 测评，
     也不构成心理诊断。测试结束后只会改变 3D 校园的氛围与推荐第一站。
   ============================================================ */
(function () {
  "use strict";

  var STORAGE_MOOD = "campusMood";
  var STORAGE_PROFILE = "campusMoodProfile";
  var MOOD_IDS = ["calm", "energetic", "night", "curious"];
  var PROFILE_VERSION = 2;
  var LETTERS = ["E", "I", "S", "N", "T", "F", "J", "P"];
  var LETTER_NAMES = {
    E: "外倾",
    I: "内倾",
    S: "实感",
    N: "直觉",
    T: "思考",
    F: "情感",
    J: "判断",
    P: "感知"
  };
  // 新地图用 WASD/方向键/QE/Shift 移动相机；测试弹窗打开时拦截这些按键，
  // 避免在答题时把镜头在背景里开走。
  var SCENE_MOVE_CODES = {
    KeyW: 1, KeyA: 1, KeyS: 1, KeyD: 1, KeyQ: 1, KeyE: 1,
    ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1,
    ShiftLeft: 1, ShiftRight: 1
  };

  // 左右两极的顺序只影响结果图表的左右标签，不参与计分
  var MBTI_AXES = [
    {
      key: "EI",
      label: "能量",
      left: { letter: "I", name: "内倾" },
      right: { letter: "E", name: "外倾" }
    },
    {
      key: "SN",
      label: "信息",
      left: { letter: "S", name: "实感" },
      right: { letter: "N", name: "直觉" }
    },
    {
      key: "TF",
      label: "决策",
      left: { letter: "T", name: "思考" },
      right: { letter: "F", name: "情感" }
    },
    {
      key: "JP",
      label: "节奏",
      left: { letter: "J", name: "判断" },
      right: { letter: "P", name: "感知" }
    }
  ];

  // 当 theme.js 没有加载时的兜底展示信息，保证测试界面不至于崩溃
  var FALLBACK_META = {
    calm: {
      glyph: "静",
      label: "平静",
      title: "湖畔微风",
      en: "STILLWATER",
      summary: "把节奏放慢，让思绪像湖面一样舒展开。",
      weatherLabel: "薄雾",
      accent: "#8fe8c8",
      accentRgb: "143, 232, 200"
    },
    energetic: {
      glyph: "燃",
      label: "雀跃",
      title: "日光旷野",
      en: "SUNRUSH",
      summary: "让阳光和心跳一起加速，把校园走成一条发光的跑道。",
      weatherLabel: "晴空",
      accent: "#ffcc70",
      accentRgb: "255, 204, 112"
    },
    night: {
      glyph: "夜",
      label: "夜行",
      title: "霓虹夜航",
      en: "NIGHTWAVE",
      summary: "当校园安静下来，灯光替你守住清醒和想象。",
      weatherLabel: "夜雨",
      accent: "#b0a0ff",
      accentRgb: "176, 160, 255"
    },
    curious: {
      glyph: "探",
      label: "好奇",
      title: "初雪秘境",
      en: "AURORA",
      summary: "循着陌生的光往前走，让每一步都通向新的发现。",
      weatherLabel: "初雪",
      accent: "#8edcff",
      accentRgb: "142, 220, 255"
    }
  };

  var MOOD_CARDS = [
    {
      id: "calm",
      desc: "想把节奏放慢，让思绪在湖边安静一会儿。"
    },
    {
      id: "energetic",
      desc: "电量满格，想迎着光去外面走走。"
    },
    {
      id: "night",
      desc: "夜色让你清醒，想等灯光亮起再出发。"
    },
    {
      id: "curious",
      desc: "对没去过的地方很好奇，想拐进一条新路。"
    }
  ];

  var QUESTIONS = [
    {
      id: "q1",
      axis: "EI",
      axisLabel: "能量来源",
      weight: 1,
      prompt: "下课铃响，突然多出一个没有安排的下午。你会——",
      options: [
        {
          letter: "I",
          title: "先回宿舍或图书馆，安静待一会儿",
          desc: "独处几分钟，把电量慢慢充回来。"
        },
        {
          letter: "E",
          title: "叫上朋友，去校园里找个新地方逛逛",
          desc: "在新鲜的人和事里，把电量快速拉满。"
        }
      ]
    },
    {
      id: "q2",
      axis: "EI",
      axisLabel: "能量来源",
      weight: 2,
      prompt: "芙蓉湖边临时办起一场露天活动，你更可能——",
      options: [
        {
          letter: "E",
          title: "直接走进人群，跟着气氛玩起来",
          desc: "先加入再说，现场的热闹会让你开心。"
        },
        {
          letter: "I",
          title: "在边上看看，遇到熟人再自然加入",
          desc: "先观察一下，觉得舒服了再靠近也不迟。"
        }
      ]
    },
    {
      id: "q3",
      axis: "SN",
      axisLabel: "感知方式",
      weight: 1,
      prompt: "第一次走进翔安校区，你最先注意到的是——",
      options: [
        {
          letter: "S",
          title: "路牌、食堂、便利店这些具体的信息",
          desc: "先搞清楚怎么走、在哪里吃饭最实际。"
        },
        {
          letter: "N",
          title: "光线、建筑和空间之间那种整体的氛围",
          desc: "先感受这里给人的感觉，细节稍后再说。"
        }
      ]
    },
    {
      id: "q4",
      axis: "SN",
      axisLabel: "感知方式",
      weight: 2,
      prompt: "打算探索一个没去过的校园角落，你更相信——",
      options: [
        {
          letter: "N",
          title: "直觉：哪条路看起来更有故事",
          desc: "跟着感觉走，拐进一条没走过的小路。"
        },
        {
          letter: "S",
          title: "经验：哪里好走、哪里有树荫和长椅",
          desc: "先看地图和评价，确定舒服又不会迷路。"
        }
      ]
    },
    {
      id: "q5",
      axis: "TF",
      axisLabel: "决策方式",
      weight: 1,
      prompt: "朋友发来消息说“今天有点低落”，你会先——",
      options: [
        {
          letter: "F",
          title: "接住他的情绪，陪他把话说完",
          desc: "先让他知道你在，再慢慢问发生了什么。"
        },
        {
          letter: "T",
          title: "问清楚发生了什么，再一起想办法",
          desc: "先定位问题，看看有没有能立刻解决的部分。"
        }
      ]
    },
    {
      id: "q6",
      axis: "TF",
      axisLabel: "决策方式",
      weight: 2,
      prompt: "小组作业出现分歧，你通常更倾向——",
      options: [
        {
          letter: "T",
          title: "把几个方案的利弊列清楚，选最可行的",
          desc: "对事不对人，先把问题拆开讨论。"
        },
        {
          letter: "F",
          title: "先照顾大家的感受，找一个都能接受的平衡",
          desc: "氛围顺了，事情才更容易往下走。"
        }
      ]
    },
    {
      id: "q7",
      axis: "JP",
      axisLabel: "生活节奏",
      weight: 1,
      prompt: "周末准备去探索校园里的新地方，你会——",
      options: [
        {
          letter: "P",
          title: "睡醒再说，走到哪儿算哪儿",
          desc: "不排太满，随缘发现反而更有意思。"
        },
        {
          letter: "J",
          title: "提前看好路线和开放时间，按计划出发",
          desc: "先把时间安排妥当，玩起来才安心。"
        }
      ]
    },
    {
      id: "q8",
      axis: "JP",
      axisLabel: "生活节奏",
      weight: 2,
      prompt: "面对两周后截止的作业，你通常——",
      options: [
        {
          letter: "P",
          title: "等灵感来了效率最高，常在临近截止时冲刺",
          desc: "状态对了，一晚上也能做出很多东西。"
        },
        {
          letter: "J",
          title: "先拆成小任务，按自己的节奏提前推进",
          desc: "完成一点划掉一点，会很有安全感。"
        }
      ]
    }
  ];

  // 16 种 MBTI 风格漫游人格：标题、描述、推荐第一站
  var ARCHETYPES = {
    ISTJ: {
      title: "湖畔守序者",
      desc: "你相信秩序是一种温柔：计划写清楚，事情就能稳稳落地。在翔安，你偏爱有把握的路线，也享受把一件事做完整的踏实感。",
      spot: "library",
      reason: "在整齐的书架之间，把今天的待办一项项变成「已完成」。"
    },
    ISFJ: {
      title: "暖灯照顾者",
      desc: "你总能先注意到别人的需要，也记得住那些容易被忽略的小细节。安静、可靠，是你给身边人的安全感。",
      spot: "canteen-ft",
      reason: "先去吃一碗热乎的，再把今天的关心分一点给身边的人。"
    },
    INFJ: {
      title: "静水观星者",
      desc: "你擅长从细枝末节里看见脉络，表面安静，内心却一直在推演更远的可能。你需要独处，也珍惜真正有意义的连接。",
      spot: "environment",
      reason: "到环境与生态学院，看看细节之间那些安静而深刻的联系。"
    },
    INTJ: {
      title: "夜色构筑师",
      desc: "你习惯先搭好更大的框架，再决定每一步落在哪里。独立、克制、目标感强，偶尔也可以允许计划之外的风景出现。",
      spot: "osm947167731",
      reason: "去嘉庚创新实验室，把脑海里的蓝图对照现实的进度。"
    },
    ISTP: {
      title: "冷静拆解者",
      desc: "你冷静、务实，喜欢亲手弄明白一件事的运作方式。比起反复讨论，你更相信一次直接的尝试。",
      spot: "aerospace",
      reason: "到航空航天学院，看看一台飞行器是如何被拆开又重组的。"
    },
    ISFP: {
      title: "拾光漫游者",
      desc: "你对光线、色彩和气氛很敏感，不急着给一切下定义。慢一点走，反而更容易发现藏在日常里的美。",
      spot: "activity",
      reason: "去学生活动中心看一场演出，让感受先于语言发生。"
    },
    INFP: {
      title: "湖畔造梦师",
      desc: "你有一个只属于自己的内心世界，认真、柔软，又带着一点不肯妥协的理想主义。给你一点安静，你能把普通日子过成一封信。",
      spot: "library",
      reason: "在德旺图书馆找个靠窗的位置，把脑内的故事写下来。"
    },
    INTP: {
      title: "星图解码者",
      desc: "你的好奇心像一张不断分岔的地图：为什么会这样，还能不能是别的样子？你享受在概念之间漫游，也时常忘记时间。",
      spot: "osm1324616684",
      reason: "去益海嘉里楼的信息学院，顺便看看这个 3D 地图诞生的地方。"
    },
    ESTP: {
      title: "日光行动派",
      desc: "你相信现场感，行动永远比犹豫更快。哪里有变化、挑战和新鲜事，哪里就有你的能量。",
      spot: "gym",
      reason: "去爱秋体育馆打一场球，让心跳先替你给出答案。"
    },
    ESFP: {
      title: "草坪发光体",
      desc: "你天生会点亮周围的气氛，也善于接住当下的快乐。对你来说，校园不是一张规划图，而是一块正在发生的舞台。",
      spot: "osm1466730532",
      reason: "小巨蛋的灯光和人群，就是你的能量补给站。"
    },
    ENFP: {
      title: "追风灵感家",
      desc: "你的灵感来得快，也愿意把热情分给身边的人。你总能在一成不变的路线里，找到一条通向新可能的小路。",
      spot: "swimming",
      reason: "跳进佘明培游泳馆的蓝色里，给灵感换一口新鲜空气。"
    },
    ENTP: {
      title: "奇想发明家",
      desc: "你爱提问、爱拆解，也爱把两个毫不相干的点连在一起。规则在你眼里不是边界，而是可以重新设计的积木。",
      spot: "osm20081030",
      reason: "到嘉庚创新实验室，找一个还没有人问过的问题。"
    },
    ESTJ: {
      title: "日程掌舵人",
      desc: "你务实、清醒，遇到事情会自然地站出来把局面理顺。对你来说，再漂亮的计划最终也要落到可靠的执行上。",
      spot: "canteen-jf",
      reason: "去竞丰餐厅边吃边把今天的路线排好，效率和烟火气可以兼得。"
    },
    ESFJ: {
      title: "人群暖场王",
      desc: "你在人群里很自然地照顾到每个人，记得朋友的喜好，也擅长把大家聚在一起。你的能量来自真实而具体的连接。",
      spot: "canteen-ft",
      reason: "去丰庭餐厅，热热闹闹地和朋友交换今天的见闻。"
    },
    ENFJ: {
      title: "温柔引路人",
      desc: "你对人有天然的洞察，也愿意成为那个把大家往前带一步的人。你的理想主义有温度，行动也有方向。",
      spot: "exchange",
      reason: "到国际学术交流中心，听听别人的故事，再把你的分享出去。"
    },
    ENTJ: {
      title: "远征领航员",
      desc: "你习惯站在更高的视角看问题，迅速拆解目标、调动资源、推进结果。校园对你来说，是一张等待被重新安排的棋盘。",
      spot: "osm947171132",
      reason: "站在新工科大楼前，把整个校园的路线在心里排成一张图。"
    }
  };

  var ICONS = {
    calm:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<circle cx="17" cy="6" r="3"/>' +
      '<path d="M3 12c2.3-2.2 4.7-2.2 7 0s4.7 2.2 7 0 3.7-2 4.8-1.1"/>' +
      '<path d="M3 16.3c2.3-2.2 4.7-2.2 7 0s4.7 2.2 7 0 3.7-2 4.8-1.1"/>' +
      '<path d="M3 20.6c2.3-2.2 4.7-2.2 7 0s4.7 2.2 7 0"/>' +
      "</svg>",
    energetic:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<circle cx="12" cy="12" r="4"/>' +
      '<path d="M12 3v2.4M12 18.6V21M3 12h2.4M18.6 12H21M5.6 5.6l1.7 1.7M16.7 16.7l1.7 1.7M18.4 5.6l-1.7 1.7M7.3 16.7l-1.7 1.7"/>' +
      "</svg>",
    night:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M20 15.5A8.5 8.5 0 1 1 8.5 4a7 7 0 0 0 11.5 11.5Z"/>' +
      '<path d="M18.3 4.2l.8 1.8 1.8.8-1.8.8-.8 1.8-.8-1.8-1.8-.8 1.8-.8.8-1.8Z" fill="currentColor" stroke="none"/>' +
      "</svg>",
    curious:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<circle cx="12" cy="12" r="9"/>' +
      '<path d="m15.5 8.5-2.2 4.8-4.8 2.2 2.2-4.8 4.8-2.2Z"/>' +
      '<circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>' +
      "</svg>"
  };

  var ICON_CHECK =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="m5 12.5 4.2 4.2L19 7"/>' +
    "</svg>";

  var ICON_ARROW_RIGHT =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M5 12h14M13 6l6 6-6 6"/>' +
    "</svg>";

  var ICON_ARROW_LEFT =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M19 12H5M11 6l-6 6 6 6"/>' +
    "</svg>";

  var ICON_CLOSE =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M6 6l12 12M18 6 6 18"/>' +
    "</svg>";

  var dom = {};
  var state = {
    initialized: false,
    profile: null,
    view: "welcome",
    mood: null,
    answers: {},
    qIndex: 0,
    locked: false,
    hasRendered: false,
    loadingTimer: null,
    advanceTimer: null,
    autoOpenTimer: null
  };
  var onResult = null;
  var lastFocus = null;
  var toastTimer = null;

  function prefersReducedMotion() {
    return !!(
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  /* ---------------- 通用工具 ---------------- */
  function isValidMood(mood) {
    return MOOD_IDS.indexOf(mood) !== -1;
  }

  function getThemeMeta(mood) {
    if (window.Theme && window.Theme.moods && window.Theme.moods[mood]) {
      return window.Theme.moods[mood];
    }
    return FALLBACK_META[mood] || FALLBACK_META.calm;
  }

  function accentStyle(meta) {
    return (
      "--mood-accent:" +
      meta.accent +
      ";--mood-accent-rgb:" +
      meta.accentRgb +
      ";"
    );
  }

  function pad2(value) {
    return value < 10 ? "0" + value : String(value);
  }

  function normalizeProfile(input) {
    if (typeof input === "string") {
      if (!isValidMood(input)) return null;
      return {
        version: PROFILE_VERSION,
        mood: input,
        mbti: null,
        scores: null,
        createdAt: Date.now()
      };
    }

    if (!input || typeof input !== "object" || !isValidMood(input.mood)) {
      return null;
    }

    var profile = {
      version: PROFILE_VERSION,
      mood: input.mood,
      mbti: null,
      scores: null,
      createdAt:
        typeof input.createdAt === "number" && isFinite(input.createdAt)
          ? input.createdAt
          : Date.now()
    };

    if (input.scores && typeof input.scores === "object") {
      var ok = LETTERS.every(function (letter) {
        var value = input.scores[letter];
        return typeof value === "number" && isFinite(value) && value >= 0;
      });

      if (ok) {
        var axisHasVotes = MBTI_AXES.every(function (axis) {
          return (
            input.scores[axis.left.letter] +
              input.scores[axis.right.letter] >
            0
          );
        });
        if (axisHasVotes) {
          // 以分值重新推导四字母，保证字母与下方倾向条永远一致
          profile.mbti = MBTI_AXES.map(function (axis) {
            return input.scores[axis.left.letter] >=
              input.scores[axis.right.letter]
              ? axis.left.letter
              : axis.right.letter;
          }).join("");
          profile.scores = {};
          LETTERS.forEach(function (letter) {
            profile.scores[letter] = input.scores[letter];
          });
        }
      }
    }

    return profile;
  }

  function loadProfile() {
    try {
      var rawProfile = localStorage.getItem(STORAGE_PROFILE);
      if (rawProfile) {
        var parsed = JSON.parse(rawProfile);
        var profile = normalizeProfile(parsed);
        if (profile) return profile;
      }

      // 兼容旧版只存 mood 字符串的情况
      var legacyMood = localStorage.getItem(STORAGE_MOOD);
      if (isValidMood(legacyMood)) {
        return normalizeProfile(legacyMood);
      }
    } catch (err) {
      // 本地文件、隐私模式或存储被禁用时忽略即可
    }
    return null;
  }

  function saveProfile(profile) {
    try {
      localStorage.setItem(STORAGE_MOOD, profile.mood);
      localStorage.setItem(STORAGE_PROFILE, JSON.stringify(profile));
    } catch (err) {
      // 存储不可用时不影响本次使用
    }
  }

  function callResult(mood) {
    if (typeof onResult !== "function") return;
    try {
      onResult(mood);
    } catch (err) {
      console.warn("Mood: 主题回调执行失败", err);
    }
  }

  function injectStyles() {
    if (document.querySelector('link[data-mood-styles="true"]')) return;
    if (document.querySelector('link[href="css/mood.css"]')) return;
    if (document.querySelector('link[href$="/css/mood.css"]')) return;

    var link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "css/mood.css";
    link.setAttribute("data-mood-styles", "true");
    document.head.appendChild(link);
  }

  function ensureTrigger() {
    if (dom.trigger && document.body.contains(dom.trigger)) return;

    var existing = document.getElementById("mood-trigger");
    if (existing) {
      dom.trigger = existing;
      return;
    }

    var panel = document.getElementById("panel");
    if (!panel) return;
    var header = panel.querySelector("header") || panel;

    var button = document.createElement("button");
    button.type = "button";
    button.id = "mood-trigger";
    button.className = "mood-trigger";
    button.setAttribute("aria-haspopup", "dialog");
    button.addEventListener("click", function () {
      open();
    });

    var xray = document.getElementById("xray-toggle");
    if (xray && xray.parentNode === header) {
      header.insertBefore(button, xray);
    } else {
      header.appendChild(button);
    }

    dom.trigger = button;
  }

  function updateTrigger() {
    if (!dom.trigger) return;

    var profile = state.profile;
    var title;
    var subtitle;
    var glyph;
    var meta;

    if (profile) {
      meta = getThemeMeta(profile.mood);
      glyph = meta.glyph;
      title = "今日心境 · " + meta.label;
      if (profile.mbti && ARCHETYPES[profile.mbti]) {
        subtitle = ARCHETYPES[profile.mbti].title + " · 查看结果";
      } else {
        subtitle = "完善偏好测试，解锁漫游人格";
      }
      dom.trigger.style.setProperty("--accent", meta.accent);
      dom.trigger.style.setProperty("--accent-rgb", meta.accentRgb);
    } else {
      glyph = "?";
      title = "测一测此刻的心境";
      subtitle = "为翔安调一片专属天色";
      dom.trigger.style.removeProperty("--accent");
      dom.trigger.style.removeProperty("--accent-rgb");
    }

    dom.trigger.setAttribute("aria-label", title + "，" + subtitle);
    dom.trigger.innerHTML =
      '<span class="mood-trigger-icon" aria-hidden="true">' +
      glyph +
      "</span>" +
      '<span class="mood-trigger-copy">' +
      '<span class="mood-trigger-title">' +
      title +
      "</span>" +
      '<span class="mood-trigger-sub">' +
      subtitle +
      "</span>" +
      "</span>" +
      '<span class="mood-trigger-arrow" aria-hidden="true">' +
      ICON_ARROW_RIGHT +
      "</span>";
  }

  function ensureToast() {
    if (dom.toast) return;
    var el = document.createElement("div");
    el.id = "mood-toast";
    el.className = "mood-toast";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    document.body.appendChild(el);
    dom.toast = el;
  }

  function showToast(text) {
    ensureToast();
    dom.toast.innerHTML =
      '<span class="mood-toast-dot" aria-hidden="true"></span><span></span>';
    dom.toast.lastChild.textContent = text;
    dom.toast.classList.add("is-visible");

    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      dom.toast.classList.remove("is-visible");
    }, 4200);
  }

  function findBuilding(id) {
    var buildings = (window.CAMPUS && window.CAMPUS.buildings) || [];
    for (var i = 0; i < buildings.length; i++) {
      if (buildings[i].id === id) return buildings[i];
    }
    return null;
  }

  function shortBuildingName(name) {
    return String(name || "")
      .replace(/（[^）]*）/g, "")
      .trim();
  }

  function visitBuilding(building) {
    if (!building) return;

    // 复用 main.js 现有的列表点击逻辑：它会重置筛选、填写信息卡并飞向建筑
    try {
      var allChip = document.querySelector(
        '#category-filter .chip[data-category="all"]'
      );
      var activeChip = document.querySelector("#category-filter .chip.active");
      if (allChip && activeChip !== allChip) allChip.click();

      var buttons = document.querySelectorAll("#building-list .list-item");
      for (var i = 0; i < buttons.length; i++) {
        if (buttons[i].textContent === building.name) {
          buttons[i].click();
          return;
        }
      }
    } catch (err) {
      console.warn("Mood: 通过列表定位建筑失败", err);
    }

    if (window.Scene3D) {
      try {
        if (Scene3D.filter) Scene3D.filter(null);
        Scene3D.select(building.id);
        Scene3D.focus(building);
      } catch (err) {
        console.warn("Mood: 直接定位建筑失败", err);
      }
    }
  }

  function scoreAnswers(answers) {
    var scores = {};
    LETTERS.forEach(function (letter) {
      scores[letter] = 0;
    });

    QUESTIONS.forEach(function (question) {
      var chosenLetter = answers && answers[question.id];
      if (!chosenLetter) return;
      var valid = question.options.some(function (option) {
        return option.letter === chosenLetter;
      });
      if (valid) scores[chosenLetter] += question.weight;
    });

    var mbti = MBTI_AXES.map(function (axis) {
      return scores[axis.left.letter] >= scores[axis.right.letter]
        ? axis.left.letter
        : axis.right.letter;
    }).join("");

    return { mbti: mbti, scores: scores };
  }

  function buildProfileFromState() {
    var scored = scoreAnswers(state.answers);
    return {
      version: PROFILE_VERSION,
      mood: state.mood,
      mbti: scored.mbti,
      scores: scored.scores,
      createdAt: Date.now()
    };
  }

  /* ---------------- 界面骨架 ---------------- */
  function ensureDOM() {
    if (dom.root) return;

    var root = document.createElement("div");
    root.id = "mood-root";
    root.className = "mood-root";
    root.setAttribute("aria-hidden", "true");
    root.setAttribute("data-view", "welcome");
    root.setAttribute("data-scene", "none");

    root.innerHTML =
      '<div class="mood-backdrop" data-action="close" aria-hidden="true"></div>' +
      '<section class="mood-card" role="dialog" aria-modal="true" aria-labelledby="mood-title" tabindex="-1">' +
      '  <aside class="mood-side" aria-hidden="true">' +
      '    <div class="mood-side-orbit"></div>' +
      '    <div class="mood-side-brand">' +
      '      <span class="mood-brand-mark"></span>' +
      '      <span class="mood-brand-copy"><strong>厦门大学 · 翔安校区</strong><small>MOOD COMPASS</small></span>' +
      "    </div>" +
      '    <div class="mood-side-main">' +
      '      <p class="mood-side-eyebrow" id="mood-side-eyebrow"></p>' +
      '      <span class="mood-side-glyph" id="mood-side-glyph">?</span>' +
      '      <p class="mood-side-en" id="mood-side-en"></p>' +
      '      <h2 class="mood-side-name" id="mood-side-name"></h2>' +
      '      <p class="mood-side-desc" id="mood-side-desc"></p>' +
      "    </div>" +
      '    <ol class="mood-side-steps" id="mood-side-steps">' +
      '      <li data-step="1"><span>01</span>今天的心境</li>' +
      '      <li data-step="2"><span>02</span>漫游偏好</li>' +
      '      <li data-step="3"><span>03</span>专属天色</li>' +
      "    </ol>" +
      '    <p class="mood-side-foot">Introduction to Computational Thinking<br>Final Project</p>' +
      "  </aside>" +
      '  <div class="mood-panel">' +
      '    <header class="mood-panel-head">' +
      '      <div class="mood-panel-meta">' +
      '        <span class="mood-panel-tag" id="mood-step-tag"></span>' +
      '        <i aria-hidden="true"></i>' +
      '        <span class="mood-panel-count" id="mood-step-count"></span>' +
      "      </div>" +
      '      <button type="button" class="mood-close" id="mood-close" data-action="close" aria-label="关闭心境测试">' +
      ICON_CLOSE +
      "</button>" +
      "    </header>" +
      '    <div class="mood-panel-body" id="mood-panel-body"></div>' +
      '    <footer class="mood-panel-foot" id="mood-panel-foot"></footer>' +
      "  </div>" +
      "</section>";

    document.body.appendChild(root);

    dom.root = root;
    dom.card = root.querySelector(".mood-card");
    dom.sideGlyph = root.querySelector("#mood-side-glyph");
    dom.sideEyebrow = root.querySelector("#mood-side-eyebrow");
    dom.sideEn = root.querySelector("#mood-side-en");
    dom.sideName = root.querySelector("#mood-side-name");
    dom.sideDesc = root.querySelector("#mood-side-desc");
    dom.sideSteps = Array.prototype.slice.call(
      root.querySelectorAll("#mood-side-steps li")
    );
    dom.stepTag = root.querySelector("#mood-step-tag");
    dom.stepCount = root.querySelector("#mood-step-count");
    dom.closeBtn = root.querySelector("#mood-close");
    dom.body = root.querySelector("#mood-panel-body");
    dom.foot = root.querySelector("#mood-panel-foot");

    root.addEventListener("click", onRootClick);
    document.addEventListener("keydown", onDocumentKeyDown);
    window.addEventListener("keydown", onSceneMovementKeyDown, true);
  }

  /* ---------------- 界面状态 ---------------- */
  function isOpen() {
    return !!(dom.root && dom.root.classList.contains("is-open"));
  }

  function setBackgroundInert(on) {
    var ids = ["viewport", "panel", "info-card", "hint"];
    ids.forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      if (on) {
        if (!el.hasAttribute("data-mood-inert")) {
          el.setAttribute("data-mood-inert", "");
          el.setAttribute("inert", "");
        }
      } else if (el.hasAttribute("data-mood-inert")) {
        el.removeAttribute("inert");
        el.removeAttribute("data-mood-inert");
      }
    });
  }

  function cancelPending() {
    if (state.loadingTimer) {
      window.clearTimeout(state.loadingTimer);
      state.loadingTimer = null;
    }
    if (state.advanceTimer) {
      window.clearTimeout(state.advanceTimer);
      state.advanceTimer = null;
    }
  }

  function resetTest() {
    cancelPending();
    state.mood = null;
    state.answers = {};
    state.qIndex = 0;
    state.locked = false;
    state.view = "welcome";
  }

  function currentViewMood(view) {
    if (view === "result" && state.profile) return state.profile.mood;
    return state.mood;
  }

  function stepForView(view) {
    if (view === "welcome") return 0;
    if (view === "mood") return 1;
    if (view === "questions") return 2;
    return 3;
  }

  function updateSide(view) {
    var mood = currentViewMood(view);

    if (mood) {
      var meta = getThemeMeta(mood);
      dom.root.setAttribute("data-scene", mood);
      dom.root.style.setProperty("--md-accent", meta.accent);
      dom.root.style.setProperty("--md-accent-rgb", meta.accentRgb);

      dom.sideGlyph.textContent = meta.glyph;
      dom.sideEyebrow.textContent =
        view === "result" ? "YOUR CAMPUS WEATHER" : "YOUR CURRENT WEATHER";
      dom.sideEn.textContent = meta.en;
      dom.sideName.textContent = meta.title;
      dom.sideDesc.textContent = meta.summary;
    } else {
      dom.root.setAttribute("data-scene", "none");
      dom.root.style.removeProperty("--md-accent");
      dom.root.style.removeProperty("--md-accent-rgb");

      dom.sideGlyph.textContent = "?";
      if (view === "mood") {
        dom.sideEyebrow.textContent = "CHOOSE A FEELING";
        dom.sideEn.textContent = "MOOD / CHECK-IN";
        dom.sideName.textContent = "选一个此刻的心境";
        dom.sideDesc.textContent =
          "不必准确，只要接近。选择后，这片校园的天气会跟着变化。";
      } else {
        dom.sideEyebrow.textContent = "FIND YOUR WEATHER";
        dom.sideEn.textContent = "CAMPUS / MOOD";
        dom.sideName.textContent = "给今天的心情，换一片天空";
        dom.sideDesc.textContent =
          "四种心境，四片翔安。做完测试后，3D 校园会换成属于你的光线与天气。";
      }
    }

    var activeStep = stepForView(view);
    dom.sideSteps.forEach(function (li) {
      var step = Number(li.getAttribute("data-step"));
      li.classList.toggle("is-active", step === activeStep);
      li.classList.toggle("is-done", step < activeStep);
    });
  }

  function updateHeader(view) {
    var tag;
    var count;

    if (view === "welcome") {
      tag = "BEFORE YOU ENTER";
      count = "约 60 秒";
    } else if (view === "mood") {
      tag = "01 / 03 · 心境签到";
      count = "选择 1 项";
    } else if (view === "questions") {
      tag = "02 / 03 · 偏好探索";
      count = pad2(state.qIndex + 1) + " / " + pad2(QUESTIONS.length);
    } else if (view === "loading") {
      tag = "02 / 03 · 正在生成";
      count = "请稍候";
    } else {
      tag = "03 / 03 · 专属天色";
      count =
        state.profile && state.profile.mbti ? state.profile.mbti : "READY";
    }

    dom.stepTag.textContent = tag;
    dom.stepCount.textContent = count;
    dom.closeBtn.hidden = view === "loading";
  }

  /* ---------------- 各页面 HTML ---------------- */
  function buildWelcome() {
    var worlds = MOOD_IDS.map(function (id) {
      var meta = getThemeMeta(id);
      return (
        '<div class="mood-world" data-mood="' +
        id +
        '" role="listitem" style="' +
        accentStyle(meta) +
        '">' +
        '<span class="mood-world-glyph">' +
        meta.glyph +
        "</span>" +
        '<span class="mood-world-meta"><strong>' +
        meta.title +
        "</strong><small>" +
        meta.weatherLabel +
        " · " +
        meta.en +
        "</small></span>" +
        "</div>"
      );
    }).join("");

    return {
      body:
        '<div class="mood-page mood-welcome">' +
        '<p class="mood-eyebrow">A SMALL CHECK-IN BEFORE YOU WALK IN</p>' +
        '<h1 class="mood-hero-title" id="mood-title">此刻的你，<br><span>是什么颜色？</span></h1>' +
        '<p class="mood-lead">先选一种此刻的心境，再回答 8 道 MBTI 风格的轻量偏好题。我们会为你在翔安的 3D 校园里调出一片只属于你的天色，并找到最适合你出发的第一站。</p>' +
        '<div class="mood-worlds" role="list" aria-label="四种可选的校园氛围">' +
        worlds +
        "</div>" +
        '<p class="mood-note"><span>9 个选择</span><span>约 60 秒</span><span>无需注册</span><span>结果只保存在当前浏览器</span></p>' +
        "</div>",
      foot:
        '<span class="mood-foot-note">结果仅用于校园氛围推荐，不构成心理诊断。</span>' +
        '<div class="mood-foot-actions">' +
        '<button type="button" class="mood-btn mood-btn-text" data-action="skip">先逛逛地图</button>' +
        '<button type="button" class="mood-btn mood-btn-primary" data-action="start">开始心境测试 ' +
        ICON_ARROW_RIGHT +
        "</button>" +
        "</div>"
    };
  }

  function buildMoodStep() {
    var cards = MOOD_IDS.map(function (id) {
      var meta = getThemeMeta(id);
      var card = MOOD_CARDS.filter(function (item) {
        return item.id === id;
      })[0];
      var selected = state.mood === id;

      return (
        '<button type="button" class="mood-choice" data-action="mood" data-mood="' +
        id +
        '" aria-pressed="' +
        (selected ? "true" : "false") +
        '" style="' +
        accentStyle(meta) +
        '">' +
        '<span class="mood-choice-top">' +
        '<span class="mood-choice-icon">' +
        (ICONS[id] || "") +
        "</span>" +
        '<span class="mood-choice-check">' +
        ICON_CHECK +
        "</span>" +
        "</span>" +
        '<span class="mood-choice-label"><strong>' +
        meta.label +
        "</strong><small>" +
        meta.en +
        "</small></span>" +
        '<span class="mood-choice-desc">' +
        (card ? card.desc : "") +
        "</span>" +
        "</button>"
      );
    }).join("");

    return {
      body:
        '<div class="mood-page mood-mood-step">' +
        '<p class="mood-eyebrow">STEP 01 · MOOD CHECK-IN</p>' +
        '<h1 class="mood-section-title" id="mood-title" tabindex="-1">先不用想太多，<br>选一个最接近此刻的。</h1>' +
        '<p class="mood-lead">没有标准答案。你的选择会决定这片校园的光线、雾气和节奏。</p>' +
        '<div class="mood-choice-grid">' +
        cards +
        "</div>" +
        "</div>",
      foot:
        '<button type="button" class="mood-btn mood-btn-text" data-action="mood-back">' +
        ICON_ARROW_LEFT +
        " 返回</button>" +
        '<div class="mood-foot-actions">' +
        '<button type="button" class="mood-btn mood-btn-primary" data-action="mood-next"' +
        (state.mood ? "" : " disabled") +
        ">下一步 " +
        ICON_ARROW_RIGHT +
        "</button>" +
        "</div>"
    };
  }

  function buildQuestion() {
    var question = QUESTIONS[state.qIndex];
    if (!question) return buildWelcome();

    var chosen = state.answers[question.id];
    var progress = Math.round(
      ((state.qIndex + 1) / QUESTIONS.length) * 100
    );

    var options = question.options
      .map(function (option, index) {
        var selected = chosen === option.letter;
        return (
          '<button type="button" class="mood-option' +
          (selected ? " is-selected" : "") +
          '" data-action="answer" data-index="' +
          index +
          '">' +
          '<span class="mood-option-key">' +
          (index === 0 ? "A" : "B") +
          "</span>" +
          '<span class="mood-option-copy"><strong>' +
          option.title +
          "</strong><small>" +
          option.desc +
          "</small></span>" +
          '<span class="mood-option-arrow" aria-hidden="true">' +
          ICON_ARROW_RIGHT +
          "</span>" +
          "</button>"
        );
      })
      .join("");

    return {
      body:
        '<div class="mood-page mood-question">' +
        '<div class="mood-quiz-meter">' +
        '<span class="mood-quiz-count">问题 ' +
        pad2(state.qIndex + 1) +
        " / " +
        pad2(QUESTIONS.length) +
        "</span>" +
        '<span class="mood-quiz-bar"><i style="width:' +
        progress +
        '%"></i></span>' +
        '<span class="mood-quiz-tag">' +
        question.axisLabel +
        "</span>" +
        "</div>" +
        '<h1 class="mood-question-title" id="mood-title" tabindex="-1">' +
        question.prompt +
        "</h1>" +
        '<div class="mood-options">' +
        options +
        "</div>" +
        "</div>",
      foot:
        '<button type="button" class="mood-btn mood-btn-text" data-action="prev">' +
        ICON_ARROW_LEFT +
        " " +
        (state.qIndex === 0 ? "返回心境" : "上一题") +
        "</button>" +
        '<span class="mood-foot-hint">选择后自动继续 · 按 1 / 2 也可以</span>'
    };
  }

  function buildLoading() {
    return {
      body:
        '<div class="mood-page mood-loading">' +
        '<div class="mood-loader" aria-hidden="true"><span class="mood-loader-core"></span></div>' +
        '<p class="mood-eyebrow">TUNING YOUR CAMPUS</p>' +
        '<h1 class="mood-loading-title" id="mood-title" tabindex="-1">正在为你的心境调色</h1>' +
        '<p class="mood-loading-desc">读取偏好 · 调配光线 · 寻找第一站</p>' +
        "</div>",
      foot: ""
    };
  }

  function getStopForProfile(profile) {
    if (!profile || !profile.mbti) return null;
    var archetype = ARCHETYPES[profile.mbti];
    if (!archetype) return null;
    return findBuilding(archetype.spot);
  }

  function buildLegacyResult() {
    var profile = state.profile;
    var meta = getThemeMeta(profile.mood);

    return {
      body:
        '<div class="mood-page mood-result"><div class="mood-result-inner">' +
        '<p class="mood-eyebrow">YOUR CAMPUS WEATHER</p>' +
        '<h1 class="mood-result-title" id="mood-title" tabindex="-1">' +
        meta.glyph +
        " · " +
        meta.title +
        "</h1>" +
        '<p class="mood-result-sub">今日心境 · ' +
        meta.label +
        " · " +
        meta.weatherLabel +
        "</p>" +
        '<p class="mood-result-desc">' +
        meta.summary +
        "</p>" +
        '<div class="mood-legacy-prompt">你还没有完成漫游偏好测试。补上 8 个轻量选择，就能解锁 MBTI 风格人格、偏好地图和推荐第一站。</div>' +
        "</div></div>",
      foot:
        '<div class="mood-foot-actions mood-result-actions">' +
        '<button type="button" class="mood-btn mood-btn-primary" data-action="complete-prefs">测一测我的偏好 ' +
        ICON_ARROW_RIGHT +
        "</button>" +
        '<button type="button" class="mood-btn mood-btn-ghost" data-action="skip">先逛逛地图</button>' +
        "</div>"
    };
  }

  function buildResult() {
    var profile = state.profile;
    if (!profile) return buildWelcome();
    if (!profile.mbti || !profile.scores) return buildLegacyResult();

    var meta = getThemeMeta(profile.mood);
    var archetype = ARCHETYPES[profile.mbti] || ARCHETYPES.INFP;
    var building = getStopForProfile(profile);
    var stopName = building
      ? shortBuildingName(building.name)
      : "校园里的下一站";
    var stopCategory = building ? building.category : "推荐";

    var tiles = profile.mbti
      .split("")
      .map(function (letter, index) {
        return (
          '<span style="--i:' +
          index +
          '">' +
          letter +
          "<small>" +
          LETTER_NAMES[letter] +
          "</small></span>"
        );
      })
      .join("");

    var traits = MBTI_AXES.map(function (axis) {
      var left = axis.left;
      var right = axis.right;
      var leftScore = profile.scores[left.letter] || 0;
      var rightScore = profile.scores[right.letter] || 0;
      var total = leftScore + rightScore || 1;
      var leftPercent = Math.round((leftScore / total) * 100);
      var rightPercent = 100 - leftPercent;
      var leftWins = leftScore >= rightScore;
      var winner = leftWins ? left : right;
      var winnerPercent = leftWins ? leftPercent : rightPercent;

      return (
        '<div class="mood-trait" role="img" aria-label="' +
        axis.label +
        "：" +
        left.letter +
        " " +
        left.name +
        " " +
        leftPercent +
        "%，" +
        right.letter +
        " " +
        right.name +
        " " +
        rightPercent +
        '%">' +
        '<span class="mood-trait-name">' +
        axis.label +
        "</span>" +
        '<span class="mood-trait-bar">' +
        '<span class="mood-trait-fill' +
        (leftWins ? " is-win" : "") +
        '" style="width:' +
        leftPercent +
        '%"></span>' +
        '<span class="mood-trait-fill' +
        (leftWins ? "" : " is-win") +
        '" style="width:' +
        rightPercent +
        '%"></span>' +
        "</span>" +
        '<span class="mood-trait-val"><b>' +
        winner.letter +
        "</b> " +
        winnerPercent +
        "%</span>" +
        "</div>"
      );
    }).join("");

    return {
      body:
        '<div class="mood-page mood-result"><div class="mood-result-inner">' +
        '<div class="mood-result-head">' +
        '<div class="mood-result-title-wrap">' +
        '<p class="mood-eyebrow">YOUR CAMPUS PERSONA</p>' +
        '<h1 class="mood-result-title" id="mood-title" tabindex="-1">' +
        archetype.title +
        "</h1>" +
        '<p class="mood-result-sub">' +
        profile.mbti +
        " · 今日心境「" +
        meta.glyph +
        " " +
        meta.title +
        "」· " +
        meta.weatherLabel +
        "</p>" +
        "</div>" +
        '<div class="mood-type" role="img" aria-label="MBTI 风格类型 ' +
        profile.mbti +
        '">' +
        tiles +
        "</div>" +
        "</div>" +
        '<p class="mood-result-desc">' +
        archetype.desc +
        "</p>" +
        '<div class="mood-result-grid">' +
        '<div class="mood-traits">' +
        '<p class="mood-block-label">PREFERENCE MAP</p>' +
        traits +
        "</div>" +
        '<div class="mood-stop">' +
        '<div class="mood-stop-head"><span class="mood-stop-label">FIRST STOP · 推荐第一站</span><span class="mood-stop-cat">' +
        stopCategory +
        "</span></div>" +
        "<strong>" +
        stopName +
        "</strong>" +
        "<p>" +
        archetype.reason +
        "</p>" +
        "</div>" +
        "</div>" +
        '<p class="mood-disclaimer">轻量 MBTI 风格偏好测试，非官方 MBTI 测评或专业心理测评 · 结果仅供校园漫游娱乐</p>' +
        "</div></div>",
      foot:
        '<div class="mood-foot-actions mood-result-actions">' +
        '<button type="button" class="mood-btn mood-btn-primary" data-action="enter">走进我的翔安 ' +
        ICON_ARROW_RIGHT +
        "</button>" +
        '<button type="button" class="mood-btn mood-btn-ghost" data-action="retest">重新测试</button>' +
        "</div>"
    };
  }

  function buildView(view) {
    if (view === "mood") return buildMoodStep();
    if (view === "questions") return buildQuestion();
    if (view === "loading") return buildLoading();
    if (view === "result") return buildResult();
    return buildWelcome();
  }

  function focusCurrent() {
    if (!isOpen()) return;

    var view = state.view;
    var target = null;

    if (view === "welcome") {
      target = dom.body.querySelector('[data-action="start"]');
    } else if (view === "mood") {
      target =
        dom.body.querySelector('.mood-choice[aria-pressed="true"]') ||
        dom.body.querySelector(".mood-choice") ||
        dom.body.querySelector("#mood-title");
    } else if (view === "questions") {
      target =
        dom.body.querySelector(".mood-option.is-selected") ||
        dom.body.querySelector("#mood-title");
    } else if (view === "result" || view === "loading") {
      target = dom.body.querySelector("#mood-title");
    }

    if (!target) target = dom.card;

    try {
      target.focus({ preventScroll: true });
    } catch (err) {
      target.focus();
    }
  }

  function render(shouldFocus) {
    if (!dom.root) return;

    var view = state.view;
    var built = buildView(view);

    dom.body.innerHTML = built.body;
    dom.foot.innerHTML = built.foot || "";
    dom.foot.hidden = !built.foot;
    dom.root.setAttribute("data-view", view);

    updateSide(view);
    updateHeader(view);

    dom.body.scrollTop = 0;
    dom.root.scrollTop = 0;
    state.hasRendered = true;

    if (shouldFocus !== false) focusCurrent();
  }

  /* ---------------- 打开 / 关闭 ---------------- */
  function open() {
    ensureDOM();
    if (isOpen()) return;

    lastFocus = document.activeElement;
    setBackgroundInert(true);

    dom.root.classList.add("is-open");
    dom.root.setAttribute("aria-hidden", "false");

    if (!state.hasRendered) {
      render(false);
    }

    window.setTimeout(function () {
      if (isOpen()) focusCurrent();
    }, 60);
  }

  function close() {
    if (!isOpen()) return;

    var wasLoading = state.view === "loading";
    var hadPendingAdvance = !!state.advanceTimer;

    if (wasLoading || hadPendingAdvance) {
      cancelPending();
      state.locked = false;
      if (wasLoading) {
        state.view = "questions";
        state.qIndex = QUESTIONS.length - 1;
      }
      state.hasRendered = false;
    }

    dom.root.classList.remove("is-open");
    dom.root.setAttribute("aria-hidden", "true");
    setBackgroundInert(false);

    var target =
      dom.trigger && document.body.contains(dom.trigger)
        ? dom.trigger
        : lastFocus;

    if (target && typeof target.focus === "function") {
      window.setTimeout(function () {
        if (!isOpen()) {
          try {
            target.focus({ preventScroll: true });
          } catch (err) {
            target.focus();
          }
        }
      }, 80);
    }
  }

  /* ---------------- 测试逻辑 ---------------- */
  function selectMood(mood) {
    if (state.view !== "mood" || !isValidMood(mood)) return;

    state.mood = mood;
    var cards = dom.body.querySelectorAll(".mood-choice");
    Array.prototype.forEach.call(cards, function (card) {
      card.setAttribute(
        "aria-pressed",
        card.getAttribute("data-mood") === mood ? "true" : "false"
      );
    });

    var nextButton = dom.foot.querySelector('[data-action="mood-next"]');
    if (nextButton) nextButton.disabled = false;

    updateSide("mood");
  }

  function chooseOption(index, button) {
    if (state.view !== "questions" || state.locked) return;

    var question = QUESTIONS[state.qIndex];
    if (!question) return;
    var option = question.options[index];
    if (!option) return;

    state.answers[question.id] = option.letter;
    state.locked = true;

    var optionsEl = dom.body.querySelector(".mood-options");
    if (optionsEl) {
      optionsEl.classList.add("is-locked");
      Array.prototype.forEach.call(
        optionsEl.querySelectorAll(".mood-option"),
        function (el) {
          el.classList.toggle("is-selected", el === button);
        }
      );
    }

    var indexAtClick = state.qIndex;
    state.advanceTimer = window.setTimeout(
      function () {
        state.advanceTimer = null;
        if (
          !isOpen() ||
          state.view !== "questions" ||
          state.qIndex !== indexAtClick
        ) {
          return;
        }

        state.locked = false;
        if (indexAtClick >= QUESTIONS.length - 1) {
          startLoading();
        } else {
          state.qIndex += 1;
          render(true);
        }
      },
      prefersReducedMotion() ? 120 : 300
    );
  }

  function goPrev() {
    if (state.advanceTimer) {
      window.clearTimeout(state.advanceTimer);
      state.advanceTimer = null;
    }
    state.locked = false;

    if (state.qIndex > 0) {
      state.qIndex -= 1;
    } else {
      state.view = "mood";
    }
    render(true);
  }

  function startLoading() {
    cancelPending();
    state.locked = false;
    state.view = "loading";
    render(false);

    state.loadingTimer = window.setTimeout(
      function () {
        state.loadingTimer = null;
        if (!isOpen() || state.view !== "loading") return;

        var profile = buildProfileFromState();
        state.profile = profile;
        saveProfile(profile);
        updateTrigger();
        callResult(profile.mood);

        state.view = "result";
        render(true);
      },
      prefersReducedMotion() ? 380 : 1250
    );
  }

  function enterCampus() {
    var profile = state.profile;
    if (!profile) {
      close();
      return;
    }

    var meta = getThemeMeta(profile.mood);
    var building = getStopForProfile(profile);

    close();
    showToast("已进入你的翔安 · " + meta.glyph + " " + meta.title);

    if (building) {
      window.setTimeout(function () {
        visitBuilding(building);
      }, 220);
    }
  }

  function handleAction(action, el) {
    if (action === "close" || action === "skip") {
      close();
      return;
    }

    if (action === "start") {
      state.view = "mood";
      state.locked = false;
      render(true);
      return;
    }

    if (action === "mood") {
      selectMood(el.getAttribute("data-mood"));
      return;
    }

    if (action === "mood-back") {
      state.view = "welcome";
      state.locked = false;
      render(true);
      return;
    }

    if (action === "mood-next") {
      if (!state.mood) return;
      state.view = "questions";
      state.qIndex = 0;
      state.locked = false;
      render(true);
      return;
    }

    if (action === "answer") {
      chooseOption(parseInt(el.getAttribute("data-index"), 10), el);
      return;
    }

    if (action === "prev") {
      goPrev();
      return;
    }

    if (action === "retest") {
      resetTest();
      render(true);
      return;
    }

    if (action === "enter") {
      enterCampus();
      return;
    }

    if (action === "complete-prefs") {
      if (!state.profile) return;
      state.mood = state.profile.mood;
      state.answers = {};
      state.qIndex = 0;
      state.locked = false;
      state.view = "questions";
      render(true);
    }
  }

  function onRootClick(event) {
    if (!event.target || !event.target.closest) return;
    var actionEl = event.target.closest("[data-action]");
    if (!actionEl || !dom.root.contains(actionEl)) return;
    handleAction(actionEl.getAttribute("data-action"), actionEl);
  }

  function getFocusableElements() {
    var nodes = dom.card.querySelectorAll(
      'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
    );
    return Array.prototype.filter.call(nodes, function (el) {
      return !el.hidden && el.offsetParent !== null;
    });
  }

  function trapFocus(event) {
    var focusable = getFocusableElements();
    if (!focusable.length) {
      event.preventDefault();
      dom.card.focus();
      return;
    }

    var first = focusable[0];
    var last = focusable[focusable.length - 1];
    var active = document.activeElement;
    var inside = dom.card.contains(active);

    if (event.shiftKey) {
      if (active === first || !inside) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !inside) {
      event.preventDefault();
      first.focus();
    }
  }

  function onDocumentKeyDown(event) {
    if (!isOpen()) return;

    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }

    if (event.key === "Tab") {
      trapFocus(event);
      return;
    }

    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.repeat) return;
    if (event.target && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) {
      return;
    }

    if (state.view === "questions" && !state.locked) {
      if (event.key === "1" || event.key === "2") {
        event.preventDefault();
        var optionIndex = event.key === "1" ? 0 : 1;
        var optionButton = dom.body.querySelector(
          '.mood-option[data-index="' + optionIndex + '"]'
        );
        if (optionButton) chooseOption(optionIndex, optionButton);
      }
      return;
    }

    if (state.view === "mood" && /^[1-4]$/.test(event.key)) {
      var moodIndex = Number(event.key) - 1;
      var moodId = MOOD_IDS[moodIndex];
      if (!moodId) return;
      event.preventDefault();
      selectMood(moodId);
      var card = dom.body.querySelector(
        '.mood-choice[data-mood="' + moodId + '"]'
      );
      if (card) card.focus();
    }
  }

  function onSceneMovementKeyDown(event) {
    if (!isOpen()) return;
    if (!SCENE_MOVE_CODES[event.code]) return;
    // window 捕获阶段截断，避免 scene.js 的全局移动监听器在弹窗后面移动相机
    event.stopPropagation();
  }

  /* ---------------- 对外接口 ---------------- */
  function init(callback) {
    injectStyles();
    onResult = typeof callback === "function" ? callback : null;
    ensureTrigger();
    ensureToast();

    if (state.initialized) {
      if (state.profile && onResult) callResult(state.profile.mood);
      updateTrigger();
      return;
    }

    state.initialized = true;
    state.profile = loadProfile();

    if (state.profile) {
      state.view = "result";
      callResult(state.profile.mood);
    } else {
      state.view = "welcome";
    }

    updateTrigger();

    // 第一次进入：先做心境测试。已有结果时不打扰，只更新地图主题。
    if (!state.profile) {
      state.autoOpenTimer = window.setTimeout(function () {
        state.autoOpenTimer = null;
        if (!state.profile && !isOpen()) open();
      }, 90);
    }
  }

  function finish(input) {
    var profile = normalizeProfile(input);
    if (!profile) return;

    if (state.loadingTimer || state.advanceTimer) {
      cancelPending();
      state.locked = false;
    }

    state.profile = profile;
    state.mood = profile.mood;
    state.view = "result";
    state.hasRendered = false;
    saveProfile(profile);
    updateTrigger();
    callResult(profile.mood);

    if (isOpen()) {
      render(true);
    }
  }

  injectStyles();

  window.Mood = {
    moods: MOOD_IDS.slice(),

    init: init,

    open: open,

    close: close,

    get: function () {
      return state.profile ? state.profile.mood : null;
    },

    getProfile: function () {
      return state.profile ? JSON.parse(JSON.stringify(state.profile)) : null;
    },

    finish: finish
  };
})();
