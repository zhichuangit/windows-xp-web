# windows-xp-web · Windows XP 桌面版

把桌面版的「千千静听」连同它所在的那个年代一起搬进浏览器：打开页面就是一台装着 Windows XP 的电脑——Bliss 壁纸、桌面图标、绿色开始按钮、蓝色任务栏，还有我的电脑、记事本、画图、计算器、扫雷、命令提示符、IE、系统属性、图片查看器、帮助和支持一共十来个能用的程序。**播放器只是桌面上的一个程序**，双击图标或任务栏按钮就能打开，右键换 143 套 `.skn` 皮肤。

**纯静态架构**：浏览器端直接解析 `.skn`（zip 解压 + BMP/ICO/PNG 解码 + GBK XML + 抠色），前端零框架、纯 ES Module + Canvas 2D，不需要任何 Node 常驻服务即可部署。外壳用 DOM 复刻 Luna 蓝主题，播放器的每一块面板依旧严格按皮肤 XML 的坐标画在 canvas 上。

![桌面](docs/screenshots/desktop.png)

![我的电脑：按「文件 / 硬盘 / 可移动存储」分组](docs/screenshots/my-computer.png)

![几个程序](docs/screenshots/programs.png)

![开始菜单](docs/screenshots/start-menu.png)

![播放器没有外壳，皮肤自己就是窗口](docs/screenshots/player.png)

## 快速开始

```bash
cd windows-xp-web
npm run prepare:static        # 把皮肤包、曲库复制进 public/ 并生成静态索引
npm start                     # 或直接 node tools/serve-static.js
# 浏览器打开 http://localhost:5180
```

**纯静态部署**：执行 `npm run prepare:static` 后，把整个 `public/` 目录上传到任意静态托管（GitHub Pages、Netlify、Vercel、Nginx、对象存储/CDN）即可，不需要 Node 运行时。页面里所有资源都走相对路径，放在子目录下也能正常工作。

- 端口默认 5180，可用 `PORT=8080` 覆盖。
- 皮肤源目录默认 `skins/`，音乐源目录默认 `music/`，构建时也可用 `QY_SKIN_DIR` / `QY_MUSIC_DIR` 指向别处（例如直接指向 `../skin`）；构建产物默认写入 `public/skins`、`public/music`，已加入 `.gitignore`。
- **在线音乐仓**：`音乐窗` 页签展示独立在线曲库与歌单，与 `本地管理` 的本地音乐、以及桌面播放器的「默认播放列表」完全分开（独立队列，不写入本地曲库，也不混入播放列表窗）。主站只保存注册表 `public/music-stores.json`，按分类指向多个纯静态仓库 `music-store-0001` ~ `music-store-0006`（`https://zhichuangit.github.io/music-store-XXXX/`），每个仓库含 `catalog.json` 与 `audio/v1/*.ogg`；音频统一为 48kHz 双声道 Opus（`.ogg`，20kbps VBR）。曲目由 `node tools/build-music-stores.js` 从 `E:\music-store-originals\raw` 的原始 MP3 转码生成，**原始 MP3 始终保留**。
- 想直接落到某套皮肤：`http://localhost:5180/?skin=_Classic`（只影响播放器首个皮肤，之后仍按上次选择记忆）。
- 增删 `.skn` 或歌曲后重新执行 `npm run prepare:static` 即可刷新索引，不再有运行时的扫描/重载接口。
- 浏览器要求：支持 `DecompressionStream` 的现代浏览器（Chrome 80+ / Edge 80+ / Firefox 113+ / Safari 16.4+）。
- 仓库里已无任何 Node 后端代码：`tools/build-static.js` 只在构建期做文件复制和文件名扫描，皮肤名称/作者/内容全部由浏览器运行时解析 `.skn` 得到。

## 目录

```
windows-xp-web/
├── tools/
│   ├── build-static.js      静态构建：复制 .skn/本地曲库，生成 skins、music 索引
│   ├── build-music-stores.js 原始 MP3 转码为 Opus，按分类生成 6 个 music-store 仓库与主站注册表
│   └── serve-static.js      本地预览用的零依赖静态服务器（支持音频 Range）
├── skins/                   皮肤源目录（143 套 .skn，不入库）
├── music/                   本地默认播放列表曲库源目录（不入库）
├── public/
│   ├── skins/               构建产物：.skn、index.json（不入库）
│   ├── music/               构建产物：本地音频、歌词、index.json（不入库）
│   ├── music-stores.json    在线音乐仓注册表（指向各 music-store-XXXX GitHub Pages 仓库）
│   ├── index.html           XP 桌面骨架：桌面 / 窗口层 / 任务栏 / 菜单层 / 对话框层
│   ├── css/
│   │   ├── xp.css           Luna 蓝主题外壳：窗口、标题栏、任务栏、开始菜单、菜单、对话框
│   │   ├── apps.css         各程序与关机面板、显示属性的样式
│   │   └── player.css       播放器窗口里的 stage / canvas / 菜单层 / 提示条
│   │   ├── qq2008.css       QQ2008：登录窗 / 正在登录 / 主面板 / 聊天窗样式
│   │   ├── dnf.css          DNF：选择角色 / 载入 / 旅馆 / 城镇 / 战斗 HUD / 翻牌 / 结算 样式（含 Fusion 像素字体）
│   │   └── cf.css           穿越火线：登录器 / 仓库 / 房间 / 载入 / 运输船战斗 HUD / 结算 样式
│   ├── icons/xp/{256,48,32,16}/   85 个图标 × 4 档尺寸
│   ├── img/                 Bliss 致敬版壁纸 + 皮肤预览图
│   └── js/
│       ├── shell/           桌面外壳
│       │   ├── main.js      boot：装配 wm / 桌面 / 开始菜单 / 任务栏，再打开播放器
│       │   ├── wm.js        Win + WindowManager：拖动、八向缩放、最小/最大、Z 序
│       │   ├── taskbar.js   开始按钮、快速启动、任务按钮、托盘（音量/网络/时钟）
│       │   ├── startmenu.js XP 双栏开始菜单、所有程序、注销与关机
│       │   ├── desktop.js   桌面图标、选中、右键菜单、显示属性入口
│       │   ├── menu.js      右键菜单（子菜单、勾选、视口翻转）
│       │   ├── dialog.js    消息框 / 输入框 / 气球提示
│       │   ├── fs.js        虚拟文件系统（我的电脑、C/D 盘、Program Files、我的音乐…）
│       │   ├── icons.js     图标表与尺寸回退
│       │   ├── runtime.js   单例：wm / launch / taskbar
│       │   └── registry.js  程序注册表 + 运行对话框
│       └── apps/
│           ├── player/      windows-xp-web（engine + skn-parser/model/render/audio/lyrics + 无边框窗口容器）
│           ├── explorer.js  我的电脑 / 我的文档 / 我的图片 / 我的音乐 / 回收站
│           ├── notepad.js   记事本：菜单、另存、打开虚拟磁盘 txt
│           ├── calculator.js 计算器（标准型，键盘可用）
│           ├── minesweeper.js 扫雷：三档难度、首点安全、插旗、计时
│           ├── paint.js     画图：铅笔/刷子/橡皮、24 色、另存 PNG
│           ├── cmd.js       命令提示符：help/dir/cd/ver/date/time/echo/start/ipconfig
│           ├── ie.js        IE：起始页与经典「无法显示网页」
│           ├── sysprops.js  系统属性：常规/计算机名/硬件/高级
│           ├── viewer.js    图片和传真查看器：缩放、左右切换
│           ├── help.js      帮助和支持中心
│           ├── displayprops.js 显示 属性：换壁纸（真的会换，并且记住）
│           ├── qq2008.js    QQ2008：登录窗→正在登录→主面板→聊天窗→托盘企鹅
│           ├── dnf.js       地下城与勇士：选择角色→载入→赛丽亚旅馆→格兰之森→洛兰战斗→翻牌→结算
│           └── cf.js        穿越火线：登录器（大区）→仓库（换武器）→房间（背包/聊天/准备）→载入→运输船战斗→结算
└── tools/import-icons.ps1    从 windows-xp-icons 高清包生成 4 档图标
```

## 桌面里有什么

| 位置 | 程序 | 能做什么 |
| --- | --- | --- |
| 桌面图标 | 我的电脑、我的文档、我的音乐、windows-xp-web、Internet Explorer、扫雷、回收站 | 单击选中、Ctrl 多选、双击打开、右键菜单（打开/资源管理器/属性）；空白处右键可新建文件夹/文本文档，新建的桌面项目刷新后保留 |
| 开始菜单 | 左栏固定项 + 常用程序 + 所有程序，右栏我的文档/图片/音乐/电脑/控制面板等 | 注销、关闭计算机（XP 那块三按钮关局面板 + 正在关机画面） |
| 任务栏 | 开始、快速启动、任务按钮、托盘（音量/网络/时钟） | 点任务按钮最小化/还原，右键有还原/最大化/关闭，时钟显示日期 |
| 资源管理器 | 我的电脑、各磁盘、Documents and Settings\Administrator\桌面、Program Files、我的音乐、我的图片、共享文档 | 前进/后退/向上、地址栏、蓝色任务窗格、图标网格、状态栏计数；新建文件夹/文本文档、重命名（F2）、剪切/复制/粘贴（Ctrl+X/C/V）、删除到回收站（Delete）、还原/清空回收站，文件系统改动保存在 localStorage |
| windows-xp-web | 皮肤播放器 | 143 套皮肤、播放/暂停/上下曲、列表、歌词、均衡器、频谱；双击音乐文件直接开播 |
| 附件 | 记事本、画图、计算器、命令提示符 | 记事本可打开虚拟磁盘 txt，保存/另存为直接写回虚拟文件系统；画图可保存到「我的图片」（可被图片查看器打开），也支持导出 PNG 到本机；计算器、命令提示符可用 |
| 系统 | 系统属性、显示 属性、帮助和支持、图片查看器、IE | 换壁纸、看硬件信息、看图片、装着能上网的浏览器 |
| QQ2008 | 桌面图标 / 开始菜单→所有程序→通讯 / Program Files\Tencent\QQ2008\QQ.exe / 运行 `qq` | 登录窗→正在登录→主面板（6 组好友、搜索、折叠、状态切换、改签名）→双击好友开聊天窗（表情、闪屏、自动回复）→关闭最小化到托盘企鹅。素材全部原创重绘，提示音 WebAudio 合成 |
| 地下城与勇士 | 桌面图标 / 开始菜单→所有程序 / Program Files\地下城与勇士\DNF.exe / 运行 `dnf` | 800×600：选择角色（7 个角色）→ 载入 → 赛丽亚旅馆（对话、仓库）→ 格兰之森（小地图、告示牌、NPC）→ 洛兰横版战斗（方向键/WASD 移动，X/J/左键普攻，C 崩山击，10 只哥布林、连击、伤害数字、HP/MP 球）→ 通关翻牌四选一 → S~SSS 评分结算。背景与立绘为原创 AI 生成，界面/音效代码绘制与合成 |
| 穿越火线 | 桌面图标 / 开始菜单→所有程序 / Program Files\穿越火线\crossfire.exe / 运行 cf | 800×600 视觉 v2 版（对照 2008 原版参考图重制）：枪金属登录器（火焰 LOGO+斜切按钮、原创横幅+V0.2.0、灰色公告区带公告/活动/新闻页签、电信 12 区+网通 6 区三列表格（大区名称/版本/网络状态，绿字/【新】/【停机】/蓝底选中行/经典滚动条）、↑↓ 选区和 Enter 确认、绿色斜纹「开始」+连接进度条）→ 大厅个人仓库（顶部导航+设置弹窗、玩家信息卡与经验条、4 格已装备栏、10 张横条武器卡单击看参数预览 / 双击或按钮装备、未拥有灰显、切换装备不丢滚动、角色/道具/投掷/皮肤空态页签）→ 房间（房间信息、三张地图缩略、三套背包、潜伏者/保卫者各 8 人带军衔/VIP/房主标、空位点邀、聊天分普通/战队/私聊且 BOT 回话、准备→取消→再准备 3-2-1 倒计时）→ 载入（俯视图、双方名单、轮换贴士、百分比进度）→ 运输船团队竞技（1/2/3 切主武器/沙鹰/军刀、AK/M4/AWM 各有第一人称枪身、AWM 右键开镜、R 换弹、后坐力间隔、爆头 +150、枪口焰/弹壳/命中标/飘字/击杀播报、双杀~超神连杀字、3 连杀 ACE、低血呼吸红边+心跳、敌人会还击、阵亡 1.8 秒复活、Esc 暂停/继续/返回、先到 20 杀或 90 秒结束）→ 战绩结算（双方 9 名在场玩家六列战绩表、本人高亮、经验条动画与 GP 奖励）→ 再来一局 / 返回大厅 / 返回登录器。背景、武器、士兵立绘为原创 AI 生成，音效 WebAudio 合成 |

窗口行为对齐 XP：拖动标题栏移动、拉边框八向缩放、双击标题栏最大化/还原、最小化进任务栏、点任务栏切换、层级随激活变化、缩放时内容跟着排版。

桌面细节也按 XP 的度量走：图标格 76×72（32px 图标 + 两行 11px 标签 + 描边阴影）、任务栏 30px 高、开始菜单 384px 宽且头部 62px、程序行 26px、快捷启动区 22px 图标。**唯独播放器没有窗口外壳**，见下一节。

## 播放器：皮肤本身就是窗口

千千静听从来不给皮肤套一层系统窗口，所以这里也一样：播放器用的是**无边框窗口**（`wm.open({ frameless: true })`），没有 XP 标题栏、没有蓝色边框、没有八向缩放热区，皮肤直接坐在桌面上。

- **默认就是完整 2×2 四窗**：首次打开主窗口、播放列表、歌词秀、均衡器四扇窗口齐全（按皮肤的摆位紧贴排好），整组居中；不再默认藏起均衡器。
- **每块面板是一扇真正的窗口**（`wm.open({ frameless: true, taskbar: false })`）：主窗、歌词秀、播放列表、均衡器各有自己的画布和命中表，拖哪扇就只动哪扇——拖子窗口即把它从主窗口**拆出去**，独立停在任何位置。
- **吸附成组**：子窗口拖到贴着主窗口（四边或对角，误差 14px 内）松手就吸回去；吸附状态下拖主窗口会带着这一组成组的子窗口一起走，已经拆出去的子窗口原地不动。再拖回主窗口旁边又会重新吸住。
- 打开时按可见面板的**包围盒**把整组居中，换肤后重新按新皮肤的摆位贴齐；皮肤上的面板开关 / 关闭按钮就是开关对应的子窗口；最小化主窗时子窗口一起藏起，关主窗口时子窗口一起关掉。
- 皮肤上的「最小化」进任务栏、「关闭」直接退出程序；只有主窗口占一个任务栏按钮，子窗口不占。右键菜单画在 canvas 上、吃当前皮肤的配色，挂在一个 `position: fixed` 的独立菜单层里，所以菜单可以越出窗口边界而不被裁掉。
- 播放器成为"前台程序"时才响应快捷键，避免在记事本里打字时按空格误触播放。
- 控制台里留了个调试口：`__player.setSkin('皮肤 id')`、`__player.setZoom(1.25)`，方便逐套皮肤核对。

皮肤解析与还原的规则（坐标映射、四态按钮、九宫格拉伸、文字对比度修正、列表与歌词的行内像素位置、频谱几何）与上一版完全一致，这里不再重复；要看细节可以看 `public/js/apps/player/render.js`、`model.js`、`skn-parser.js` 与被移植的 `engine.js`。

## 图标与壁纸从哪来

- 图标：`windows-xp-icons` 的 1024×1024 高清重绘包，`tools/import-icons.ps1` 按 `System.Drawing` 高质量缩放生成 `256/48/32/16` 四档，文件名统一 kebab-case（`my-computer`、`recycle-empty`、`drive-local`…）。运行时会按请求尺寸就近取档，不会出现 404。
- 壁纸：AI 生成的「致敬 Bliss」原创风景图，压到 1920×1080 JPEG（约 300 KB），**不是**原版照片。
- 缺失的源图标只有两个（`Add or Remove Programs`、`MP3`），脚本会跳过并在最后列出来。

重新生成图标：

```powershell
pwsh -File tools/import-icons.ps1            # 默认读 WorkBuddy 里解压好的图标包
pwsh -File tools/import-icons.ps1 -Source <图标目录>
```

## 静态数据与解析流程

纯静态部署没有运行时接口，浏览器只读取 `public/` 下的静态文件：

| 文件 | 说明 |
| --- | --- |
| `/skins/index.json` | 皮肤列表（构建时只扫文件名生成：id、file、`.skn` 相对地址；名称/作者由前端按需从皮肤包读取） |
| `/skins/<file>.skn` | 原始皮肤包，浏览器用 `skn-parser.js` 现场解压解析（zip store/deflate、GBK/UTF-8 XML、BMP/ICO/PNG 解码、键色抠透明） |
| `/skins/<file>.skn.xml` | 可选的窗口清单（7 套皮肤有），解析时按需 `fetch` |
| `/music/index.json`、`/music/*` | 桌面播放器「默认播放列表」的静态本地曲库（与音乐窗在线音乐完全分开） |
| `/music-stores.json` | 在线音乐仓注册表：列出 6 个 `music-store-XXXX` GitHub Pages 仓库地址与显示名称，音乐窗按需读取各仓 `catalog.json` |

`tools/build-static.js` 只做文件复制和文件名扫描，不依赖任何后端代码；页面运行时不请求任何 `/api/` 或 `/media/`。打开皮肤菜单时，前端按当前页异步读取每套 `.skn` 里的 `Skin.xml` 补全名称与作者，避免构建期解析。

### 在线音乐仓（music-store-XXXX）

- `music-store-0001` 香港男声、`0002` 香港女声、`0003` 港乐组合/对唱、`0004` 宝岛男声、`0005` 宝岛女声、`0006` 宝岛组合/对唱；每个仓库都是可独立访问的纯静态站点，包含 `index.html`、`catalog.json` 与 `audio/v1/*.ogg`（48kHz 双声道 Opus 20kbps VBR，平均约 0.6MB/首）。
- `node tools/build-music-stores.js` 读取 `E:\music-store-originals\songs.json`、`work-dl\done.json` 与 `raw\*.mp3`，转码到 `E:\music-stores\music-store-XXXX\`，同时更新主站 `public/music-stores.json`；原始 MP3 不删除。可加 `--workers 6`、`--force`、`--limit N`。
- 主站与各音乐仓同属 `zhichuangit.github.io` 同源，`fetch` 与 `<audio>` 跨路径调用不存在跨域问题；单个仓库保持在 1GB 以下。

**关键约束：皮肤包不会解压落盘。** 浏览器在内存里流式解压、解码位图和生成 `ImageBitmap`，切肤后随模型一起释放；磁盘上的 `.skn` 从头到尾保持原样。皮肤卡片预览图在 `public/img/skins/` 也有一份展示用静态图，桌面图标在 `public/icons/xp/`。

## 浏览器限制与取舍

- **本地音乐**：网页拿不到任意路径的读取权限，本地文件走文件选择或拖放（`File` 直接解码播放），站点曲库走 `music/index.json` 里的静态音频地址。把文件/文件夹拖到桌面任意位置，播放器会接住并开播。
- **窗口层级的"总在最前"**：浏览器里装不出来，播放器菜单里这一项保留为开关，只影响它在窗口栈里是否保持在最上面。
- **"退出"**：网页里等价于关闭窗口，菜单里的退出会调用窗口的关闭按钮。
- **壁纸**：换成纯色/渐变后桌面背景立即变，刷新后仍然记得（存在 localStorage）。
- 桌面图标、窗口位置、播放器布局、皮肤选择都只存在 localStorage，换浏览器就是一台新机器。

## 数据来源

皮肤包来自 `QYMusic\skin`，原样复制到 `skins/`，未做任何修改；解析规则参照 `QYMusic\src`（`skin.cpp`、`ui/skin_place.cpp`、`ui/window_snap.cpp`、`app.cpp`、`lyric_panel.h`、`list_place.cpp`）。图标来自 `windows-xp-icons`（第三方重绘，仅用于本地/演示用途）。
