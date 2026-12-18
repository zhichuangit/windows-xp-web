# windows-xp-web · Windows XP 桌面版

把桌面版的「千千静听」连同它所在的那个年代一起搬进浏览器：打开页面就是一台装着 Windows XP 的电脑——Bliss 壁纸、桌面图标、绿色开始按钮、蓝色任务栏，还有我的电脑、记事本、画图、计算器、扫雷、命令提示符、IE、系统属性、图片查看器、帮助和支持一共十来个能用的程序。**播放器只是桌面上的一个程序**，双击图标或任务栏按钮就能打开，右键换 143 套 `.skn` 皮肤。

服务端仍然在**内存里**解析 `.skn`（zip + BMP/PNG + GBK XML），前端零框架、纯 ES Module + Canvas 2D：外壳用 DOM 复刻 Luna 蓝主题，播放器的每一块面板依旧严格按皮肤 XML 的坐标画在 canvas 上。

![桌面](docs/screenshots/desktop.png)

![我的电脑：按「文件 / 硬盘 / 可移动存储」分组](docs/screenshots/my-computer.png)

![几个程序](docs/screenshots/programs.png)

![开始菜单](docs/screenshots/start-menu.png)

![播放器没有外壳，皮肤自己就是窗口](docs/screenshots/player.png)

## 快速开始

```bash
cd windows-xp-web
node server/index.js          # 或 npm start
# 浏览器打开 http://localhost:5180
```

- 端口默认 5180，可用 `PORT=8080` 覆盖。
- 皮肤目录默认 `server/skins`，音乐目录默认 `server/music`，可分别用 `QY_SKIN_DIR` / `QY_MUSIC_DIR` 指向别处（例如直接指向 `../skin`）。
- 想直接落到某套皮肤：`http://localhost:5180/?skin=_Classic`（只影响播放器首个皮肤，之后仍按上次选择记忆）。
- 换肤后想重新扫描皮肤包：`POST /api/skins/rescan`。
- 自检皮肤是否能解析：`npm run check`（当前 143 套全部通过）。

## 目录

```
windows-xp-web/
├── server/                  零依赖 Node 服务：解析 .skn、下发素材、静态服务
│   ├── index.js             HTTP 服务与全部接口
│   ├── check-skins.js       皮肤解析自检
│   ├── lib/                 zip / BMP / PNG / GBK XML / skin 解析
│   ├── skins/               143 套 .skn（原样保存，不解压落盘）
│   └── music/               本地曲库（含一首测试音与歌词）
├── public/
│   ├── index.html           XP 桌面骨架：桌面 / 窗口层 / 任务栏 / 菜单层 / 对话框层
│   ├── css/
│   │   ├── xp.css           Luna 蓝主题外壳：窗口、标题栏、任务栏、开始菜单、菜单、对话框
│   │   ├── apps.css         各程序与关机面板、显示属性的样式
│   │   └── player.css       播放器窗口里的 stage / canvas / 菜单层 / 提示条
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
│           ├── player/      windows-xp-web（engine + model/render/audio/lyrics + 无边框窗口容器）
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
│           └── displayprops.js 显示 属性：换壁纸（真的会换，并且记住）
└── tools/import-icons.ps1    从 windows-xp-icons 高清包生成 4 档图标
```

## 桌面里有什么

| 位置 | 程序 | 能做什么 |
| --- | --- | --- |
| 桌面图标 | 我的电脑、我的文档、我的音乐、windows-xp-web、Internet Explorer、扫雷、回收站 | 单击选中、Ctrl 多选、双击打开、右键菜单（打开/资源管理器/属性） |
| 开始菜单 | 左栏固定项 + 常用程序 + 所有程序，右栏我的文档/图片/音乐/电脑/控制面板等 | 注销、关闭计算机（XP 那块三按钮关局面板 + 正在关机画面） |
| 任务栏 | 开始、快速启动、任务按钮、托盘（音量/网络/时钟） | 点任务按钮最小化/还原，右键有还原/最大化/关闭，时钟显示日期 |
| 资源管理器 | 我的电脑、各磁盘、Program Files、我的音乐、我的图片、共享文档 | 前进/后退/向上、地址栏、蓝色任务窗格、图标网格、状态栏计数 |
| windows-xp-web | 皮肤播放器 | 143 套皮肤、播放/暂停/上下曲、列表、歌词、均衡器、频谱；双击音乐文件直接开播 |
| 附件 | 记事本、画图、计算器、命令提示符 | 可保存内容（localStorage）、可导出 PNG、可执行几个老命令 |
| 系统 | 系统属性、显示 属性、帮助和支持、图片查看器、IE | 换壁纸、看硬件信息、看图片、装着能上网的浏览器 |

窗口行为对齐 XP：拖动标题栏移动、拉边框八向缩放、双击标题栏最大化/还原、最小化进任务栏、点任务栏切换、层级随激活变化、缩放时内容跟着排版。

桌面细节也按 XP 的度量走：图标格 76×72（32px 图标 + 两行 11px 标签 + 描边阴影）、任务栏 30px 高、开始菜单 384px 宽且头部 62px、程序行 26px、快捷启动区 22px 图标。**唯独播放器没有窗口外壳**，见下一节。

## 播放器：皮肤本身就是窗口

千千静听从来不给皮肤套一层系统窗口，所以这里也一样：播放器用的是**无边框窗口**（`wm.open({ frameless: true })`），没有 XP 标题栏、没有蓝色边框、没有八向缩放热区，皮肤直接坐在桌面上。

- 打开时按皮肤面板的**包围盒**把窗口缩到刚好装下，换肤后重新贴合；窗口位置摆在屏幕右侧，和托盘区的走势一致。
- 拖皮肤任意空白处（标题条、面板背景）就是拖整个窗口，和客户端拖窗口的手感一致；面板仍按 `Skin.xml` 摆位，按 7px 磁吸对齐。
- 皮肤上的「最小化」进任务栏、「关闭」直接退出程序；任务栏按钮、层级、失焦变灰走的还是 XP 窗口管理器那一套。
- 右键菜单画在 canvas 上、吃当前皮肤的配色，挂在一个 `position: fixed` 的独立菜单层里，所以菜单可以越出窗口边界而不被裁掉。
- 播放器成为"前台程序"时才响应快捷键，避免在记事本里打字时按空格误触播放。
- 控制台里留了个调试口：`__player.setSkin('皮肤 id')`、`__player.setZoom(1.25)`，方便逐套皮肤核对。

皮肤解析与还原的规则（坐标映射、四态按钮、九宫格拉伸、文字对比度修正、列表与歌词的行内像素位置、频谱几何）与上一版完全一致，这里不再重复；要看细节可以看 `public/js/apps/player/render.js`、`model.js` 与被移植的 `engine.js`。

## 图标与壁纸从哪来

- 图标：`windows-xp-icons` 的 1024×1024 高清重绘包，`tools/import-icons.ps1` 按 `System.Drawing` 高质量缩放生成 `256/48/32/16` 四档，文件名统一 kebab-case（`my-computer`、`recycle-empty`、`drive-local`…）。运行时会按请求尺寸就近取档，不会出现 404。
- 壁纸：AI 生成的「致敬 Bliss」原创风景图，压到 1920×1080 JPEG（约 300 KB），**不是**原版照片。
- 缺失的源图标只有两个（`Add or Remove Programs`、`MP3`），脚本会跳过并在最后列出来。

重新生成图标：

```powershell
pwsh -File tools/import-icons.ps1            # 默认读 WorkBuddy 里解压好的图标包
pwsh -File tools/import-icons.ps1 -Source <图标目录>
```

## 服务端接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 存活检查，返回已索引皮肤数量 |
| GET | `/api/skins` | 皮肤列表（含 id、名称、作者、版本、预览图地址） |
| POST | `/api/skins/rescan` | 重新扫描皮肤目录 |
| GET | `/api/skins/:id` | 单套皮肤的完整清单：窗口、元素 rect、素材表、配色、频谱配置 |
| GET | `/api/skins/:id/preview` | 预览图 PNG |
| GET | `/api/skins/:id/asset/:name` | 单个素材，BMP→PNG（按皮肤声明的透明键色抠图）后下发 |
| POST | `/api/skins/:id/reload` | 清掉该皮肤的内存缓存后重新解析 |
| GET | `/api/music` | 服务器曲库列表 |
| GET | `/media/:file` | 音频/歌词流，支持 Range |

**关键约束：皮肤包不会解压落盘。** zip 中央目录、BMP/PNG 解码、XML 解析、PNG 编码全部在内存里完成，素材按名字逐个转码并缓存（进程退出即释放）。磁盘上的 `.skn` 从头到尾保持原样。

前端只通过 `serveStatic` 拿 `public/` 下的文件，所以皮肤预览图放在 `public/img/skins/`，图标放在 `public/icons/xp/`。

## 浏览器限制与取舍

- **本地音乐**：网页拿不到任意路径的读取权限，本地文件走文件选择或拖放（`File` 直接解码播放），服务器曲库走 `/media/`。把文件/文件夹拖到桌面任意位置，播放器会接住并开播。
- **窗口层级的"总在最前"**：浏览器里装不出来，播放器菜单里这一项保留为开关，只影响它在窗口栈里是否保持在最上面。
- **"退出"**：网页里等价于关闭窗口，菜单里的退出会调用窗口的关闭按钮。
- **壁纸**：换成纯色/渐变后桌面背景立即变，刷新后仍然记得（存在 localStorage）。
- 桌面图标、窗口位置、播放器布局、皮肤选择都只存在 localStorage，换浏览器就是一台新机器。

## 数据来源

皮肤包来自 `QYMusic\skin`，原样复制到 `server/skins`，未做任何修改；解析规则参照 `QYMusic\src`（`skin.cpp`、`ui/skin_place.cpp`、`ui/window_snap.cpp`、`app.cpp`、`lyric_panel.h`、`list_place.cpp`）。图标来自 `windows-xp-icons`（第三方重绘，仅用于本地/演示用途）。
