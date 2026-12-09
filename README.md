# 翔安校园 3D 导览

![项目预览](preview.png)

厦门大学翔安校区的交互式 3D 校园地图（《Introduction to Computational Thinking》期末项目）。

用户可以在浏览器里旋转、缩放浏览校园，点击建筑查看信息，搜索建筑并自动定位，按类别筛选建筑。

> 说明：建筑位置为**示意布局**，基于公开资料简化，不用于真实导航；名称和位置请按实际校园核对调整。

## 功能（v1）

- 13 栋建筑的三维场景：图书馆、教学楼、学院楼、食堂、学生公寓、体育馆。
- 鼠标左键拖拽旋转，右键拖拽平移，滚轮缩放。
- 点击建筑：高亮并弹出信息卡（名称、类别、简介）。
- 搜索：输入名称或类别，点击结果后相机平滑飞向目标建筑。
- 分类筛选：只看某一类建筑，3D 场景和左侧列表同步过滤。
- 双击 `index.html` 即可离线运行，不需要安装、不需要联网。

## 快速开始

**方式一（推荐）**：直接双击 `index.html`，用 Chrome / Edge / Firefox 打开。

**方式二**：如果浏览器限制本地文件，用 Python 起一个静态服务器：

```bash
python -m http.server 8000
```

然后访问 <http://localhost:8000>。

> 需要浏览器支持 WebGL（近几年的主流浏览器都支持）。

## 目录结构

```
xmu-campus-3d/
├── index.html            页面结构
├── css/
│   └── style.css         界面样式
├── js/
│   ├── data.js           校园数据（建筑、道路）
│   ├── scene.js          Three.js 场景、建模、相机动画、筛选
│   ├── interaction.js    鼠标点击拾取建筑
│   └── main.js           面板、搜索、信息卡等页面逻辑
├── vendor/
│   ├── three.min.js      Three.js r128
│   ├── OrbitControls.js  轨道相机控制
│   └── CSS2DRenderer.js  HTML 文字标签
├── README.md
└── LICENSE
```

## 数据格式

坐标系：`x` 向东，`z` 向南，`y` 向上，单位为“米”（示意比例）。所有建筑和道路都使用这一套局部坐标，不涉及经纬度。

每栋建筑字段：

| 字段 | 含义 |
| --- | --- |
| `id` | 唯一标识，用于程序内部引用 |
| `name` | 显示名称 |
| `category` | 分类：图书馆 / 教学楼 / 学院楼 / 食堂 / 生活 / 体育 |
| `x`, `z` | 建筑中心在地面上的位置 |
| `w`, `d`, `h` | 宽、深、高 |
| `color` | 建筑颜色（十六进制） |
| `desc` | 信息卡里的简介 |

修改 `js/data.js` 里的数组并刷新页面即可生效，不需要改其他代码。

## 技术说明

- **Three.js r128**：负责 3D 渲染，本地引入，保证离线可用。
- **OrbitControls**：轨道相机，提供旋转、平移、缩放。
- **CSS2DRenderer**：把建筑名称渲染成 HTML 标签，文字清晰且不占 WebGL 性能。
- **Raycaster**：把鼠标位置转换成射线，检测点击到了哪栋建筑。
- **相机飞行**：用 `smoothstep` 缓动在 0.9 秒内插值相机位置和观察点。
- **场景组织**：每栋建筑是一个盒子网格加一个屋顶压边，全部由 `js/data.js` 驱动。

## AI 使用说明

本项目在任课教师允许借助 AI 的前提下完成。我们使用 Claude Code 辅助生成初始项目骨架与部分代码；团队三名成员逐行阅读、运行、修改并理解了全部代码，并能在演示视频中解释每个模块的作用。

- 使用的工具：Claude Code
- AI 参与的部分：项目骨架、Three.js 场景初始化、交互与搜索逻辑
- 我们自己的验证方式：本地运行、逐模块修改测试、在演示前互相提问
- 未从其他仓库复制完整项目代码（参考思路的项目见下方）

## 参考与许可

- [Three.js](https://threejs.org/)（MIT License），`vendor/` 下的 `three.min.js`、`OrbitControls.js`、`CSS2DRenderer.js` 均来自 Three.js r128。
- 设计思路参考了以下开源项目（仅参考思路，未复制代码）：
  - [wcqqq1214/gxu-campus-3d](https://github.com/wcqqq1214/gxu-campus-3d)（MIT）
  - [PUCTech/3D-puc](https://github.com/PUCTech/3D-puc)（MIT）
  - [baadaldev/diu-campus-navigator](https://github.com/baadaldev/diu-campus-navigator)（MIT）
- 校园布局为示意，不涉及 OpenStreetMap 等第三方地图数据。
- 本项目代码采用 [MIT License](LICENSE)。

## 团队分工

| 成员 | 负责内容 |
| --- | --- |
| 成员 A | 场景与渲染：相机、光照、建筑建模、相机飞行动画 |
| 成员 B | 界面与交互：页面布局、搜索、分类筛选、信息卡 |
| 成员 C | 数据与交付：校园数据、README、测试、演示视频 |

## 验收清单

- [ ] 双击 `index.html` 能直接打开，无需安装依赖。
- [ ] 拖拽、缩放流畅，没有明显卡顿。
- [ ] 点击任意建筑能高亮并显示正确的信息卡。
- [ ] 搜索“图书馆”能定位到德旺图书馆。
- [ ] 分类筛选后，3D 场景和左侧列表同步变化。
- [ ] 换一台电脑按 README 操作仍能运行。

## 后续计划

- v2：路网 + Dijkstra 最短路径，起点终点导航和路线动画。
- v3：日夜光照切换、分享当前视角链接。
- 可选：失物招领模式（在地图上标记失物/招领信息）。
