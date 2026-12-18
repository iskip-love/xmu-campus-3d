# 翔安校园 3D 导览

![项目预览](preview.png)

厦门大学翔安校区的交互式 3D 校园地图（《Introduction to Computational Thinking》期末项目）。

采用深色全息视觉，支持**透视模式**：地面和楼体半透明，能看到每栋楼的楼层结构、地下停车场和地下通道。相机可以 **360° 环绕**，甚至翻到地面以下、从地底仰视整个校园。用户可以在浏览器里旋转、缩放浏览校园，点击建筑查看信息，搜索建筑并自动定位，按类别筛选建筑。

> 说明：建筑、道路、水体、运动场和球场的几何轮廓来自 OpenStreetMap（© OpenStreetMap contributors，ODbL），并用卫星影像逐一核对；建筑名称、分类和简介在生成脚本中整理，部分宿舍名称和 POI 名称参考厦门大学校园地图服务系统（map.xmu.edu.cn）的公开接口。模型为课程作业的简化重建，不用于真实导航。

## 功能（v2）

- **123 栋可交互命名建筑 + 126 个背景建筑轮廓**：图书馆、主楼群、学院楼、食堂、学生公寓、体育馆等，全部使用 OpenStreetMap 的真实多边形轮廓（含中庭孔洞），不再是示意矩形。
- 芙蓉湖按 OSM 真实轮廓生成：**西侧主湖 + 东侧小湖**两个湖面分别绘制，位置、岸线和"学生广场半岛"凹口与实际一致；湖面**下沉入湖盆**（水面低于地面约 1.5m，平均水深约 3m），湖底是程序化生成的**起伏地形网格**（沟脊、浅滩、不规则岸线），半透明水面下能透见水下地形；地面在湖面处挖空；同时包含校园内的埕前水库、西浦水库、军民水库、天鹅池等水体。
- **真实道路网络**：412 条 OSM 折线（原手绘的 6 条直线已移除），区分主干道 / 校内道路 / 辅路 / 自行车道 / 步道，按等级设置宽度、颜色和发光强度；翔安南路、沙美路作为校园外围道路保留。
- **真实地貌沙盘**：使用公开 z15 DEM（约 4.4m/像素）生成 4 单位网格的低多边形地形（131×106 高度点、约 1.7 万三角面），保留校园北侧/东侧的真实山体起伏；按高度/坡度/噪声渐变着色，并叠加 OSM 林地遮罩作为**大片连续林冠色**（不再用密集小点铺满山林，也不显示开发用的地面网格与等高线）；建筑、道路、湖泊、运动场和球场周边做了更宽的高斯平滑压平。地面改为深灰铺装底纹（程序化 CanvasTexture 分缝与颗粒）。
- **地图范围裁减**：地面范围收紧到 x∈[-255, 185]、z∈[-160, 178]（440×338 场景单位，约 2.9km×2.2km），只保留校园主体及紧邻的外围道路；周边地形也由原来的 840×720 收缩到 520×420，去掉了大量空白地面与远山。
- **植被与游鱼天鹅**：OSM 林地/园林/果园/草地多边形作为绿底色块（不把球场用地当绿地）；树木不再均匀撒满，而是**大片连成片 + 边缘实体树**的表示：林地内部用连续绿地和地形林冠色，林缘/湖岸/校园道路边用约 **980 棵实例化低多边形树**（阔叶 + 双层针叶、5 种葱绿配色、随机尺度）围合，另有约 84 丛灌木和 51 处花丛；球场/运动场/道路/建筑/水体周边留空；**芙蓉湖内有 19 条小锦鲤沿椭圆路径游动**，以及 **3 只黑天鹅**（2 只在西主湖、1 只在东湖）在水面游弋，带白色飞羽斑、红喙、摆尾和圆形尾波。
- **地面语义清晰**：深灰底面表示硬化铺装/广场，绿色表示植被，车行道为深色沥青带两侧边线和中央白色虚线，自行车道刷暗绿，步道用暖灰石材；篮球场（红土色 + 全场线 + 篮架/篮板/篮筐）、网球场（绿色 + 单双打线/发球线 + 球网）、排球场和足球场各有对应配色、场地标线和球网/球门；一期、二期运动场有 8 道跑道分道线、内场足球场标线和 3D 球门。
- **小巨蛋**：单独按半椭圆形重做：朝芙蓉湖方向鼓出的半椭圆平面 + 半椭球穹顶屋面 + 平直背面的半椭圆端面，配屋脊肋线、xray 楼板和半椭圆底面轮廓。
- **真实运动场与球场**：一期、二期运动场使用 OSM 真实跑道外轮廓和内场轮廓；另有 35 个篮球/网球/排球/足球场地面色块。
- 高度：优先使用 OSM `building:levels` × 4m（例如 6 层宿舍 24m、9 层图书馆 36m、10 层新工科大楼 40m），其余按类型估算；`data/heights.csv` 可按建筑名称逐栋覆盖（国光 12–15 标注为 6 层 21m）。
- 坐标：OSM 数据本身就是 WGS-84，直接投影到本地坐标；1 场景单位 = 6.65 米，高度按米存储、渲染时换算，避免楼被拉高。
- 默认显示实体建筑；"透视：开"可切换为半透明楼层和地下空间。
- **透视模式**：点击"透视：开/关"切换。开启时地面和楼体半透明，能看到楼板分层、地下停车场和地下通道；关闭时恢复实体外观。
- **360° 自由视角**：轨道相机没有俯角限制，可以转到地面以下，从地底仰视校园和地下空间。
- **空地补全与动态交通**：自动避让建筑/道路/水体/场地后补充了约 7 个停车场（带车位线与停放的车辆）和 12 块口袋绿地；道路与步道上分布着行驶/停放的汽车、电瓶车和步行行人，全部用 `InstancedMesh` 渲染（汽车 5 色车身 + 车窗、电动车 + 骑手、行人 6 色衣服 + 头部，动态对象按路径采样移动，静态对象分布在停车场、路边和建筑入口附近）。
- 深色全息风格：发光建筑边缘、楼层楼板、铺装地面和暖色地下空间。
- 鼠标左键拖拽旋转，右键拖拽平移，滚轮缩放；**键盘 WASD / 方向键**自由移动，**Q / E** 下降 / 上升，**Shift** 加速（可达校园任意位置和高度）。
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

原始数据已放在 `data/raw/`，没有网络也能重建：

```bash
python tools/fetch_data.py       # 可选：重新拉取 OSM 原始数据（及厦大 API 参考数据）
python tools/build_official.py   # 生成 js/data.js、named_footprints.js、footprints.js
python tools/build_terrain.py    # 可选：DEM 高程 + 压平遮罩 -> js/terrain.js（需 Pillow、numpy）
```

生成脚本读取 `data/raw/osm/` 下的 Overpass 导出（buildings / highways / water / leisure / landuse / vegetation，WGS-84），组装 multipolygon 环、按校园范围裁剪，再以固定原点（118.305375°E, 24.612723°N）投影到本地坐标；所有高度以米为单位存储，渲染时除以 6.65 换算成场景单位。旧版厦大 API 数据（GCJ-02）只作为名称参考保留在 `data/raw/`。

`build_terrain.py` 读取 `data/raw/elevation/` 下的 z15 Terrarium PNG 高程瓦片（缺失会并发自动从公开 Terrain Tiles 下载），对建筑、道路、湖泊、运动场、球场周边做高斯平滑压平遮罩，生成覆盖 520×420 场景单位、4 单位网格（131×106）的 `js/terrain.js`（`window.TERRAIN`）。高程基准 10m、垂直夸张 0.8 倍。

## 目录结构

```
xmu-campus-3d/
├── index.html            页面结构
├── css/
│   ├── style.css         界面样式（含天气面板）
│   └── mood.css          心境测试弹层与主题氛围（由 mood.js 自动注入）
├── js/
│   ├── data.js           校园数据（建筑、道路折线、湖面、运动场、球场、绿地、地下空间）
│   ├── footprints.js     无名称背景建筑轮廓（生成文件）
│   ├── named_footprints.js  命名建筑的真实轮廓、孔洞与锚点（生成文件）
│   ├── terrain.js        由真实 DEM 生成的地形高度网格 window.TERRAIN（生成文件）
│   ├── scene.js          Three.js 场景、建模、相机动画、筛选、自由移动
│   ├── theme.js          心情 -> CSS 氛围 / UI accent / 天气与时段映射
│   ├── weather.js        天气系统：7 种天气 × 3 个时段（prestoq）
│   ├── mood.js           心情测试 + MBTI 风格漫游人格（Polothen）
│   ├── interaction.js    鼠标点击拾取建筑
│   └── main.js           面板、搜索、信息卡等页面逻辑
├── vendor/
│   ├── three.min.js      Three.js r128
│   ├── OrbitControls.js  轨道相机控制
│   └── CSS2DRenderer.js  HTML 文字标签
├── data/
│   ├── heights.csv       按建筑名称覆盖高度（米）
│   └── raw/
│       ├── osm/          OpenStreetMap Overpass 原始数据（WGS-84）
│       │   ├── buildings.json   建筑（含 multipolygon 中庭）
│       │   ├── highways.json    道路 / 步道 / 自行车道
│       │   ├── water.json       水体
│       │   ├── leisure.json     运动场 / 球场
│       │   ├── landuse.json     用地（用于排除军训/校外区域）
│       │   └── vegetation.json  林地 / 果园 / 草地 / 花坛
│       ├── elevation/    Terrarium 高程瓦片（z15，Mapzen / AWS Terrain Tiles）
│       ├── list.json     厦大地图 API 的建筑名称/坐标原始返回（参考）
│       └── bound.json    厦大地图 API 的建筑轮廓原始返回（参考）
├── tools/
│   ├── fetch_data.py     重新拉取 data/raw 下的原始数据
│   ├── build_official.py OSM 原始数据 -> WGS-84 本地投影 -> js/ 下的场景数据
│   ├── build_terrain.py  DEM + 压平遮罩 -> js/terrain.js（需 Pillow、numpy）
│   ├── check_imagery.py  可选：拉取 Esri 卫星瓦片用于人工核对（缓存不入库）
│   ├── preview_data.py   可选：把生成数据叠加到卫星图上做视觉核查
│   └── cdp_test.mjs      可选：无头 Chrome 截图验证页面交互
├── README.md
└── LICENSE
```

> `tools/check_imagery.py` 下载的 Esri World Imagery 瓦片只缓存在本地 `data/raw/esri/`（已加入 `.gitignore`），用于核对坐标和轮廓，不随项目分发。

## 数据格式

坐标系：`x` 向东，`z` 向南，`y` 向上；1 单位 = 6.65 米。所有数据都用这一套局部坐标。

命名建筑（`CAMPUS.buildings`）字段：

| 字段 | 含义 |
| --- | --- |
| `id` | 唯一标识，用于程序内部引用 |
| `name` | 显示名称 |
| `category` | 分类：图书馆 / 教学楼 / 学院楼 / 食堂 / 生活 / 体育 |
| `x`, `z` | 建筑轮廓质心在地面上的位置 |
| `w`, `d`, `h` | 包围盒宽、深，以及高度（米） |
| `color` | 建筑颜色（十六进制） |
| `desc` | 信息卡里的简介 |
| `parcel` | 保留字段（当前均为 `false`） |

背景建筑（`footprints.js`）每条有 `poly`、可选的 `holes`、`x`、`z`、`area`、`h`（米）和 `ground`。

其它图层：

- `roads`：`{ pts: [[x, z], ...], w: 宽度, cls: "road" | "service" | "cycle" | "path" }` 折线；`scene.js` 按类别合并成带状网格。
- `lakes`：`{ x, z, poly, name? }`，可包含多个水体多边形；`芙蓉湖` 有两块（西主湖和东湖）。
- `fields`：`{ name, x, z, rx, rz, poly, inner }`，优先使用 `poly` / `inner` 真实轮廓，缺省时退回椭圆。
- `courts`：`{ sport, poly }` 球场地面色块。
- `greens`：`{ kind: "forest" | "garden" | "grass" | "orchard" | "flower" | "park", poly, area }` 绿地多边形（用于绿底色块和树木种植）。
- `js/terrain.js`：`window.TERRAIN = { x0, z0, step, cols, rows, h, f }`，行优先的高度数组（场景单位）与林地覆盖遮罩 `f`（0–255），构建地形网格、林冠色和树木落地高度时使用。
- `underground`：地下停车场 + 地下通道（示意，非实测）。

修改 `js/data.js` 里的数组并刷新页面即可生效，不需要改其他代码。

> 地下停车场和地下通道为**示意**，没有真实车位或管线测绘数据；它们用于展示透视效果，不代表实际地下结构。

> `footprints.js` 和 `named_footprints.js` 里的轮廓来自 OpenStreetMap，并用卫星影像核对过位置；OSM 是社区维护的开放数据，不是测绘级数据。生成脚本见 `tools/build_official.py`。

## 技术说明

- **Three.js r128**：负责 3D 渲染，本地引入，保证离线可用。
- **OrbitControls**：轨道相机，提供旋转、平移、缩放；极角范围设为 0~180°，所以可以转到地面以下；最近/最远距离放宽到 8~1400，便于贴近观察或拉远看沙盘全貌。
- **键盘自由移动**：在渲染循环里按相机当前朝向计算水平前进/横移向量，WASD/方向键平移、Q/E 升降、Shift 加速，使用 `1 - e^(-dt·8)` 平滑速度并同步移动相机和轨道中心；移动不会打断点击拾取或搜索飞行。
- **CSS2DRenderer**：把建筑名称渲染成 HTML 标签，文字清晰且不占 WebGL 性能。
- **Raycaster**：把鼠标位置转换成射线，检测点击到了哪栋建筑。
- **相机飞行**：用 `smoothstep` 缓动在 0.9 秒内插值相机位置和观察点。
- **轮廓建模**：`NAMED_FOOTPRINTS` 与 `FOOTPRINTS` 的多边形（含中庭孔洞）经 `THREE.Shape` + `ExtrudeGeometry` 挤出；OSM multipolygon 关系在生成脚本里按节点拼接成环。
- **道路渲染**：每条道路折线按宽度生成带状三角网格，按 `road / service / cycle / path` 四类合并成 4 个 `BufferGeometry`，减少 draw call；三角形按从上方看逆时针绕序，保证法线朝上受光正常。
- **水体与场地**：先对湖岸多边形做 earcut 三角化，再按边长阈值做全边中点细分（共享边同时分裂，无 T 形裂缝）；顶点高度由离岸距离剖面 + 多层值噪声/脊噪声生成，颜色按水深插值；水面着色器用 3 层滚动值噪声的有限差分求法线，叠加 Blinn-Phong 高光、菲涅尔天空反射和浪峰提亮，透明度随视角/高光变化；芙蓉湖中有 19 条锦鲤和 3 只黑天鹅（半椭球身体 + 管状 S 颈 + 红喙/白斑/尾波）沿椭圆路径游动。运动场使用 OSM 外圈跑道和内场轮廓，偏移内场多边形生成 8 条分道线，叠加足球场标线和球门框。
- **地貌沙盘**：z15 DEM 高程经“离地物距离”压平遮罩后生成 4 单位网格的非索引三角网格（平面着色 + 高度/坡度/噪声顶点色 + OSM 林地遮罩林冠色）；遮罩由建筑、道路、湖泊、运动场、球场及绿地多边形栅格化并高斯模糊得到。成品画面已移除地面网格线、等高线和地层线框。
- **空地补全与交通**：`buildCampusFill` 用建筑/道路/湖泊/场地/绿地/地形高度做占用检查，自动找空位生成停车场（车位线 + 停放车辆）和口袋绿地（加入 `data.greens` 参与植被）；`buildTraffic` 从 `roads` 折线偏移出车道/非机动车道/人行道，用 `InstancedMesh` 池渲染动态汽车、电瓶车、行人及静态停放车辆与行人。
- **天气-场景联动**：`Weather.update` 把平滑过渡中的 `rain/snow/wet` 传给 `Scene3D.setWeatherFX`，联动湖面 `uRain/uSnow` 波纹、建筑屋顶积雪、草地/树冠挂雪、地形覆雪、道路湿润反光与积雪泛白。
- **植被**：绿地多边形以半透明 `ShapeGeometry` 铺在地表；约 980 棵树、84 丛灌木、51 处花丛全部用 `InstancedMesh` 渲染，每棵树的落点用 `terrainHeightAt()` 贴合地形高度；树木主要沿绿地多边形边界、地形林缘过渡带（`terrainForestAt` 0.12–0.62）和湖岸采样，林地内部只保留极稀疏散点；树木/灌木生成时排除建筑、道路、球场、运动场、湖泊和背景建筑范围。
- **运动场地细节**：球场先做 PCA 定向矩形拟合，再按真实米制比例绘制场地标线（篮球全场/三分线/罚球区、网球单双打/发球线、排球进攻线等）；篮球场配实例化篮架/篮板/篮筐，网球与排球场配球网和白色网带。
- **道路标线**：车行道按折线法线偏移生成两侧边线和中央虚线，与路面一起合并进 4 类道路网格；道路颜色改为沥青深灰，与灰底面和绿地形成语义区分。
- **场景组织**：由 `js/data.js`、`js/named_footprints.js`、`js/footprints.js`、`js/terrain.js` 驱动。

## AI 使用说明

本项目在任课教师允许借助 AI 的前提下完成。我们使用 Claude Code 辅助生成初始项目骨架与部分代码，并使用 DeepSeek Harness 辅助实现心情测试模块；团队三名成员逐行阅读、运行、修改并理解了全部代码，并能在演示视频中解释每个模块的作用。

- 使用的工具：Claude Code、DeepSeek Harness
- AI 参与的部分：项目骨架、Three.js 场景初始化、交互与搜索逻辑；心情测试模块（`js/mood.js`、`js/theme.js`、`css/mood.css`）的界面、问卷逻辑与主题联调
- 我们自己的验证方式：本地运行、逐模块修改测试、在演示前互相提问
- 未从其他仓库复制完整项目代码（参考思路的项目见下方）

## 参考与许可

- [Three.js](https://threejs.org/)（MIT License），`vendor/` 下的 `three.min.js`、`OrbitControls.js`、`CSS2DRenderer.js` 均来自 Three.js r128。
- 设计思路参考了以下开源项目（仅参考思路，未复制代码）：
  - [wcqqq1214/gxu-campus-3d](https://github.com/wcqqq1214/gxu-campus-3d)（MIT）
  - [PUCTech/3D-puc](https://github.com/PUCTech/3D-puc)（MIT）
  - [baadaldev/diu-campus-navigator](https://github.com/baadaldev/diu-campus-navigator)（MIT）
- 建筑、道路、水体、运动场、球场和绿地几何数据来自 [OpenStreetMap](https://www.openstreetmap.org/)（© OpenStreetMap contributors，[ODbL 1.0](https://opendatacommons.org/licenses/odbl/)），原始 Overpass 导出保存在 `data/raw/osm/`。
- 高程瓦片来自 [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/)（Mapzen / Linux Foundation，Terrarium PNG 编码，底层包含 SRTM 等公开高程数据），保存在 `data/raw/elevation/`。
- 建筑名称、分类、简介等展示信息由项目整理；建筑名称与 POI 坐标参考了 [厦门大学校园地图服务系统](https://map.xmu.edu.cn) 的公开接口（`/openmap/mapi/bd/v1/list`、`/bd/v1/bound`），仅用于课程项目展示。
- 数据核对使用 Esri World Imagery 卫星影像仅作人工视觉比对，瓦片不随仓库分发。
- 分区布局参考学校发布的《翔安校区总体规划设计》总平面图。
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
Theme.get(mood);                    // 读取主题配置（含对应天气与时段）
Weather.init(scene, camera);
Weather.set("rain", 1);             // clear | cloudy | rain | storm | snow | fog | meteor
Weather.setTime("night");           // day | dusk | night
Weather.update(dt);                 // scene.js 的渲染循环会自动调用
Weather.getCurrent();               // { type, time, intensity }
Mood.init(function (mood) {});      // 首次进入自动打开；测试结束回调 Theme.apply
Mood.open(); Mood.close(); Mood.get(); Mood.getProfile(); Mood.finish(mood);
```

## 天气系统（`js/weather.js`）

左侧面板里多了一块“天气场景”，7 种天气 × 3 个时段可以任意组合，切换时按 `1 - e^(-dt*2.2)` 平滑过渡，并联动屋顶积雪、湖面雨纹、湿路反光和树草挂雪，不会硬切。

| 天气 | id | 视觉表现 |
| --- | --- | --- |
| 晴天 | `clear` | 通透天空、日月、少量薄云 |
| 阴天 | `cloudy` | 灰白天空、云量增加、光照变平 |
| 雨天 | `rain` | 1500 条雨丝，带风偏 |
| 雷暴 | `storm` | 更密的雨 + 闪电（点光源闪烁 + 天空闪白） |
| 雪天 | `snow` | 1100 片雪花，左右摇摆下落 |
| 大雾 | `fog` | 雾距压到 120–430，远景整片消失 |
| 流星雨 | `meteor` | 星空加强 + 随机流星（带拖尾） |

时段 `day` / `dusk` / `night` 影响天空渐变配色、雾色、日月位置与大小、星空亮度和灯光强度；进入页面时按本地时间自动选（7–17 点白天、17–19 点黄昏、其余夜晚）。

实现要点：

- 天空穹顶用 `ShaderMaterial` 做**屏幕纵向渐变**：相机默认俯视，地平线落在屏幕外，按几何高度算渐变会几乎只剩一个颜色。
- 日月、流星按相机基向量摆在视野内，任何俯仰角都能看见；星空只分布在地平线以上。
- 云层为 2D 叠加画布，限制在画面顶部天空带（7 朵、更小更淡、底部渐隐、缓慢飘动），不会遮住校园主体视角。
- `y = -2` 处铺了一块跟随雾色的“地平线延伸板”，用来消除场景地面（440×338）在斜视角下的硬边；材质是 `FrontSide`，从地底往上看会被剔除，不影响“转到地下”。
- 深链接：`#w=rain&t=night` 可以直接分享某个场景，点天气 chip 时也会同步 URL（`history.replaceState`）。
- 性能：雨、雪、星、流星都是一次性建好的 `Points` / `LineSegments`，逐帧只改 position 属性，不重建几何体。

## 心境测试与漫游人格（`js/mood.js` + `js/theme.js`）

点开页面首先进入全屏的“心境测试”浮层，不需要注册，结果只保存在当前浏览器。流程如下：

1. 先选一种此刻的心境：静（平静）、燃（雀跃）、夜（夜行）、探（好奇）。
2. 再回答 8 道 MBTI 风格的轻量偏好题（每个维度 2 题，第 2 题权重更高）。
3. 生成 4 字母 MBTI 风格类型、16 种漫游人格之一、四个维度的偏好条，以及你的“推荐第一站”。
4. 点击“走进我的翔安”后，地图切换对应的天气与时段，镜头自动飞到推荐建筑并打开信息卡。

四套心境与场景的对应关系：

| 心境 | 主题 | 天气（`Weather.set`） | 时段（`Weather.setTime`） |
| --- | --- | --- | --- |
| 平静 | 湖畔微风 | 大雾 `fog` | 白天 `day` |
| 雀跃 | 日光旷野 | 晴天 `clear` | 白天 `day` |
| 夜行 | 霓虹夜航 | 雨天 `rain` | 夜晚 `night` |
| 好奇 | 初雪秘境 | 雪天 `snow` | 黄昏 `dusk` |

实现要点：

- 结果写入 `localStorage.campusMood`（兼容旧接口）和 `localStorage.campusMoodProfile`（完整结果）；下次打开自动恢复对应主题，左侧面板的“今日心境”按钮可查看结果或重新测试。
- `Theme.apply(mood)` 会调用 `Scene3D.applyTheme()`、`Weather.setTime()`、`Weather.set()`，并设置 `--accent` 与 CSS 氛围层；如果天气模块未加载，会退回 `Scene3D` 的基础主题参数。
- 测试弹层使用独立样式 `css/mood.css`，由 `js/mood.js` 自动注入，`index.html` 不需要额外改动。
- 打开测试时，会拦截 WASD / 方向键 / Q / E / Shift，避免误操作地图的新自由移动；关闭后恢复。
- 支持 Esc / 点击遮罩关闭、Tab 焦点循环、`1 / 2` 选择偏好题、`1–4` 选择心境；首次进入若中途关闭，可从左侧“测一测此刻的心境”重新打开。
- MBTI 风格测试是轻量娱乐向偏好测试，不是官方 MBTI 测评，也不构成心理诊断。

## 验收清单

- [ ] 双击 `index.html` 能直接打开，无需安装依赖。
- [ ] 拖拽、缩放流畅，没有明显卡顿。
- [ ] 点击任意命名建筑能高亮并显示正确的信息卡。
- [ ] 搜索“图书馆”能定位到德旺图书馆。
- [ ] 分类筛选后，3D 场景和左侧列表同步变化。
- [ ] 换一台电脑按 README 操作仍能运行。

## 已知限制

- 地理几何来自 OSM 公开数据，精度受社区绘制质量影响；新建或改建建筑可能尚未收录，校园周边少量村道/在建道路不完整。
- 126 个背景建筑轮廓没有名称和交互信息卡；宿舍楼只对 OSM 有名称或能与厦大 API 唯一匹配的楼栋单独命名，其余合并为背景轮廓。
- 地下停车场和地下通道仍为示意，没有真实车位或管线测绘数据。
- 高度优先取 OSM `building:levels` × 4m，其余为类型估算，不是实测高度；`data/heights.csv` 可按名称覆盖。
- 屋顶目前是平顶 + 红瓦色，还没有坡屋顶、立面窗格等细节。
- 水面着色器和湖底地形均为程序化生成：3m 水深为示意值，湖底沟脊/浅滩是噪声模拟，不是实测水下测绘数据。
- 地形来自公开 DEM（z15 瓦片约 4.4m/像素），经过 0.8 倍垂直夸张与地物周边压平处理，不是测绘级地形；树木/灌木/花丛数量与位置在 OSM 林地基础上加入了程序化补充，不代表真实单株位置；锦鲤数量和游动路径为装饰性示意。

## 后续计划

- v2：路网 + Dijkstra 最短路径，起点终点导航和路线动画。
- v3：日夜光照切换、分享当前视角链接。
- 可选：失物招领模式（在地图上标记失物/招领信息）。
