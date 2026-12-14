# 翔安校园 3D 导览

![项目预览](preview.png)

厦门大学翔安校区的交互式 3D 校园地图（《Introduction to Computational Thinking》期末项目）。

采用深色全息视觉，支持**透视模式**：地面和楼体半透明，能看到每栋楼的楼层结构、地下停车场和地下通道。相机可以 **360° 环绕**，甚至翻到地面以下、从地底仰视整个校园。用户可以在浏览器里旋转、缩放浏览校园，点击建筑查看信息，搜索建筑并自动定位，按类别筛选建筑。

> 说明：建筑名称、坐标和轮廓来自厦门大学校园地图服务系统（map.xmu.edu.cn）的公开接口；分区布局参考学校总平面图。模型为课程作业的简化重建，不用于真实导航。

## 功能（v1）

- 31 栋命名建筑 + 96 个建筑轮廓（官方多边形为主，少数用示意矩形补充）的三维场景：图书馆、教学楼、学院楼、食堂、学生公寓、体育馆，以及芙蓉湖、两条运动场跑道和低多边形树木。
- 相对高度按常见 4m 层高估算：图书馆 26m、教学楼 20m、学院楼 22–26m、宿舍 21m，体现校园天际线。
- 坐标：接口 GCJ-02 先转 WGS-84，再投影到本地坐标；1 场景单位 = 6.65 米，高度按米存储、渲染时换算，避免楼被拉高。
- 默认显示实体建筑；"透视：开"可切回半透明楼层和地下空间。
- 大地块不再挤出成楼：`life`、`lab` 降为低层，超过 2.5 公顷的通用地块只画地面色块。
- 芙蓉湖按平面图原始轮廓生成（含学生广场半岛凹口），使用动态水纹着色器、湖岸发光描边和"芙蓉湖"标签。
- **透视模式**：点击"透视：开/关"切换。开启时地面和楼体半透明，能看到楼板分层、地下停车场和地下通道；关闭时恢复实体外观。
- **360° 自由视角**：轨道相机没有俯角限制，可以转到地面以下，从地底仰视校园和地下空间。
- 深色全息风格：发光建筑边缘、楼层楼板、冷色网格和暖色地下空间。
- **官方建筑轮廓层**：来自学校校园地图服务 API 的 96 个建筑轮廓（宿舍、实验楼、配套用房等），按实际形状挤出；命名建筑也使用各自的多边形轮廓，不再是清一色的盒子。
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

## 数据管线

原始接口数据已放在 `data/raw/`，没有网络也能重建：

```bash
python tools/fetch_data.py       # 可选：重新拉取原始数据
python tools/build_official.py   # 生成 js/data.js、named_footprints.js、footprints.js
```

生成脚本会做 GCJ-02 → WGS-84 转换，并以校园包围盒中心为原点投影；所有高度以米为单位存储，渲染时除以 6.65 换算成场景单位。

## 目录结构

```
xmu-campus-3d/
├── index.html            页面结构
├── css/
│   └── style.css         界面样式
├── js/
│   ├── data.js           校园数据（建筑、道路、湖面、运动场、地下空间）
│   ├── footprints.js     从总平面图提取的真实建筑轮廓（生成文件）
│   ├── named_footprints.js  命名建筑的真实轮廓与锚点（生成文件）
│   ├── scene.js          Three.js 场景、建模、相机动画、筛选
│   ├── theme.js          心情 -> 天空/雾/灯光/水色/UI accent
│   ├── weather.js        天气系统（空模块，prestoq 实现）
│   ├── mood.js           心情测试（空模块，Polothen 实现）
│   ├── interaction.js    鼠标点击拾取建筑
│   └── main.js           面板、搜索、信息卡等页面逻辑
├── vendor/
│   ├── three.min.js      Three.js r128
│   ├── OrbitControls.js  轨道相机控制
│   └── CSS2DRenderer.js  HTML 文字标签
├── data/raw/
│   ├── list.json         学校地图 API 的建筑名称/坐标原始返回
│   └── bound.json        学校地图 API 的建筑轮廓原始返回
├── tools/
│   ├── fetch_data.py     重新拉取 data/raw 下的原始数据
│   └── build_official.py 原始数据 -> GCJ 转 WGS -> js/ 下的场景数据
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
| `parcel` | 是否是大地块（大地块渲染为低层） |

通用建筑（`footprints.js`）额外有 `h`（米）和 `ground`（是否只画地面色块）。

道路用 `roads` 数组描述（中点线段 + 宽度），湖面用 `lakes` 数组描述（中心 + 椭圆半径），运动场用 `fields` 数组描述（中心 + 椭圆半径），地下空间用 `underground` 对象描述（停车场 + 地下通道）。修改 `js/data.js` 里的数组并刷新页面即可生效，不需要改其他代码。

> 地下停车场和地下通道为**示意**，没有真实车位或管线测绘数据；它们用于展示透视效果，不代表实际地下结构。

> `footprints.js` 和 `named_footprints.js` 里的轮廓来自学校校园地图服务 API，用于让建筑形状和位置更接近实际；它不是测绘级数据。主楼不在官方接口中，按总平面图补在文宣楼与坤銮楼之间。生成脚本见 `tools/build_official.py`。

## 技术说明

- **Three.js r128**：负责 3D 渲染，本地引入，保证离线可用。
- **OrbitControls**：轨道相机，提供旋转、平移、缩放；极角范围设为 0~180°，所以可以转到地面以下。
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
- 建筑名称、坐标与轮廓来自 [厦门大学校园地图服务系统](https://map.xmu.edu.cn) 的公开接口（`/openmap/mapi/bd/v1/list`、`/bd/v1/bound`），仅用于课程项目展示；未分发地图瓦片或原始接口数据文件。
- 分区布局参考学校发布的《翔安校区总体规划设计》总平面图；不使用 OpenStreetMap 等第三方地图数据。
- 本项目代码采用 [MIT License](LICENSE)。

## 团队分工

| 成员 | 负责内容 |
| --- | --- |
| iskip-love | 地图细化：几何/数据、道路与湖岸、高度表、材质与验收 |
| prestoq | 天气系统：`js/weather.js`（雨/雪/雾/晴/雷暴、过渡与性能） |
| Polothen | 心情测试 + vibe：`js/mood.js`、`js/theme.js`（首屏测试、结果映射） |

共享文件 `index.html`、`main.js`、`scene.js` 由地图负责人统一改；天气和心情只新增自己的模块文件。

### 模块接口

```js
Theme.apply(mood);                  // mood: calm | energetic | night | curious
Weather.init(scene, camera);
Weather.set("rain", 1);             // clear | rain | snow | fog | storm
Weather.update(dt);                 // scene.js 的渲染循环会自动调用
Mood.init(function (mood) {});      // 测试结束回调 Theme.apply
Mood.open(); Mood.close(); Mood.get(); Mood.finish(mood);
```

## 验收清单

- [ ] 双击 `index.html` 能直接打开，无需安装依赖。
- [ ] 拖拽、缩放流畅，没有明显卡顿。
- [ ] 点击任意建筑能高亮并显示正确的信息卡。
- [ ] 搜索“图书馆”能定位到德旺图书馆。
- [ ] 分类筛选后，3D 场景和左侧列表同步变化。
- [ ] 换一台电脑按 README 操作仍能运行。

## 已知限制

- 道路仍是手工画的简化线，尚未按真实路网逐条描。
- 芙蓉湖是按平面图手描的近似轮廓，地下停车场/通道为示意。
- 高度来自 `data/heights.csv`，多数是类型估算，不是实测层数。
- 屋顶目前是平顶 + 红瓦色，还没有坡屋顶、立面窗格等细节。
- 只对 31 栋主要建筑做了命名和高度表，其余建筑使用通用高度。

## 后续计划

- v2：路网 + Dijkstra 最短路径，起点终点导航和路线动画。
- v3：日夜光照切换、分享当前视角链接。
- 可选：失物招领模式（在地图上标记失物/招领信息）。
