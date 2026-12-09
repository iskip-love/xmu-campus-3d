/* ============================================================
   翔安校园数据（参考学校官网总平面图简化，非精确测绘）
   ------------------------------------------------------------
   坐标系：x 向东，z 向南，y 向上，单位为“示意米”。
   想改建筑，直接改 buildings 数组；想改道路/湖面，改 roads / lakes。
   ============================================================ */

window.CAMPUS = {
  buildings: [
    {
      id: "library",
      name: "德旺图书馆",
      category: "图书馆",
      x: 13.7, z: 55.4,
      w: 14, d: 12, h: 20,
      color: "#c0392b",
      desc: "校园的学习中心，藏书、自习区和借阅服务集中在这里。"
    },
    {
      id: "kunluan",
      name: "坤銮楼（二号楼）",
      category: "教学楼",
      x: 25.8, z: 63.6,
      w: 9, d: 7, h: 14,
      color: "#3498db",
      desc: "公共教学楼，主要授课楼之一。"
    },
    {
      id: "xuewu",
      name: "学武楼（一号楼）",
      category: "教学楼",
      x: 34.6, z: 65.9,
      w: 9, d: 7, h: 14,
      color: "#5dade2",
      desc: "公共教学楼，主要授课楼之一。"
    },
    {
      id: "environment",
      name: "环境与生态学院（金泉楼）",
      category: "学院楼",
      x: 49.4, z: 40.8,
      w: 12, d: 9, h: 15,
      color: "#16a085",
      desc: "环境与生态学院教学科研楼。"
    },
    {
      id: "energy",
      name: "能源学院（和木楼）",
      category: "学院楼",
      x: 66.4, z: 44.3,
      w: 9, d: 7, h: 14,
      color: "#8e44ad",
      desc: "能源学院教学科研楼。"
    },
    {
      id: "ocean",
      name: "海洋与地球学院（希平楼）",
      category: "学院楼",
      x: 67.5, z: 56.6,
      w: 10, d: 8, h: 15,
      color: "#1abc9c",
      desc: "海洋与地球学院教学科研楼。"
    },
    {
      id: "electronics",
      name: "电子科学与技术学院（南存钿楼）",
      category: "学院楼",
      x: 71.4, z: 79.3,
      w: 11, d: 8, h: 15,
      color: "#2ecc71",
      desc: "电子科学与技术学院教学科研楼。"
    },
    {
      id: "aerospace",
      name: "航空航天学院",
      category: "学院楼",
      x: 2.2, z: 22.2,
      w: 10, d: 8, h: 16,
      color: "#d35400",
      desc: "航空航天学院教学科研楼。"
    },
    {
      id: "medical",
      name: "医学院（成义楼）",
      category: "学院楼",
      x: -72.5, z: 65.3,
      w: 10, d: 8, h: 16,
      color: "#e74c3c",
      desc: "医学院教学科研楼。"
    },
    {
      id: "life",
      name: "生命科学学院（黄朝阳楼）",
      category: "学院楼",
      x: -45.0, z: 70.0,
      w: 10, d: 8, h: 16,
      color: "#27ae60",
      desc: "生命科学学院教学科研楼。"
    },
    {
      id: "publichealth",
      name: "公共卫生学院（曾宪梓楼）",
      category: "学院楼",
      x: -45.6, z: 49.6,
      w: 9, d: 7, h: 14,
      color: "#2ecc71",
      desc: "公共卫生学院教学科研楼。"
    },
    {
      id: "pharmacy",
      name: "药学院",
      category: "学院楼",
      x: -32.9, z: 29.2,
      w: 9, d: 7, h: 14,
      color: "#27ae60",
      desc: "药学院教学科研楼。"
    },
    {
      id: "informatics",
      name: "信息学院",
      category: "学院楼",
      x: -134.5, z: 96.2,
      w: 11, d: 8, h: 15,
      color: "#2c3e50",
      desc: "信息学院教学科研楼，也是这个课程项目的大本营。"
    },
    {
      id: "exchange",
      name: "国际学术交流中心",
      category: "生活",
      x: -95.0, z: 79.3,
      w: 14, d: 8, h: 12,
      color: "#9b59b6",
      desc: "学术交流、会议和来访接待的场所。"
    },
    {
      id: "activity",
      name: "学生活动中心（小巨蛋）",
      category: "生活",
      x: 38.4, z: 35.0,
      w: 8, d: 8, h: 10,
      color: "#e67e22",
      desc: "社团活动、演出和讲座常在这里举办。"
    },
    {
      id: "gym",
      name: "爱秋体育馆",
      category: "体育",
      x: 43.9, z: -11.7,
      w: 14, d: 11, h: 12,
      color: "#d35400",
      desc: "综合体育馆，篮球、羽毛球和大型活动场地。"
    },
    {
      id: "canteen-jf",
      name: "竞丰餐厅",
      category: "食堂",
      x: 27.5, z: 20.1,
      w: 8, d: 6, h: 8,
      color: "#f1c40f",
      desc: "靠近教学区和学生活动中心的食堂。"
    },
    {
      id: "canteen-ft",
      name: "丰庭餐厅",
      category: "食堂",
      x: -127.0, z: 23.0,
      w: 8, d: 6, h: 8,
      color: "#f39c12",
      desc: "西区宿舍附近的食堂。"
    },
    {
      id: "dorm-west",
      name: "学生公寓（西区）",
      category: "生活",
      x: -115.3, z: 35.0,
      w: 16, d: 11, h: 18,
      color: "#95a5a6",
      desc: "西区学生公寓，靠近丰庭餐厅和二期运动场。"
    },
    {
      id: "dorm-east",
      name: "学生公寓（东区）",
      category: "生活",
      x: 85.1, z: -17.5,
      w: 16, d: 11, h: 18,
      color: "#95a5a6",
      desc: "东区学生公寓，靠近爱秋体育馆和一期运动场。"
    }
  ],

  /* 道路只用于视觉表现，暂时不参与导航计算。
     x1,z1 -> x2,z2 是一条路的中线，width 是路宽。 */
  roads: [
    { x1: -150, z1: -40,  x2: 150, z2: -40,  width: 4 },
    { x1: -150, z1: 105,  x2: 150, z2: 105,  width: 5 },
    { x1: -145, z1: -40,  x2: -145, z2: 105, width: 4 },
    { x1: 100,  z1: -40,  x2: 100,  z2: 105, width: 4 },
    { x1: 85,   z1: 20,   x2: 85,   z2: 105, width: 5 }
  ],

  /* 湖面：椭圆，rx/rz 是东西/南北半径 */
  lakes: [
    { x: 54.9, z: 14.6, rx: 18, rz: 8 }
  ]
};
