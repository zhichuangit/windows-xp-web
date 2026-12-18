# 千音爱听 Web 版 · 调试浏览器实测审计（第三轮）

> 方法：内置调试 AI 浏览器（`browserId: bib`）打开 `http://localhost:5180/?debug=1`，通过主世界桥（注入 inline `<script>` + `document.documentElement.dataset.bridge` 回传）直接操作 `window.__player` / `window.__xp`，逐项"复现 → 改代码 → 刷新复验"。
> 皮肤 XML 一律以 `.skn` 包内 `Skin.xml` 为准（`tools/_skin-dump.js`、`tools/_selimg-scan.js`、`tools/_tag-scan.js`）。
> 配套回归：`node tools/_cdp.js`（44 步）；143 套皮肤渲染冒烟：`node tools/_smoke_skins.js`（0 控制台报错）。

条目编号规则：**A** = 本轮实测发现并已修；**B** = 实测确认正常的检查项；**C** = 实测确认尚未实现的缺口。

---

## A. 本轮浏览器实测发现并修复（21 项）

| # | 现象（实测） | 根因（代码/皮肤 XML） | 修复 |
| --- | --- | --- | --- |
| A1 | Let's Seven 播放列表当前行出现巨大 "PL" 字、"1千音爱听 - 测试音" 双影叠字 | 该皮肤 `<playlist selected_image="playlist_selected.bmp">` 声明了图名，但包里**没有**这张素材；`SkinModel.assetUrl()` 的"状态后缀回退"把 `_selected` 去掉后命中 `playlist.bmp`（工具栏 4 帧 20×15 的 "PL" 图标条 80×15），再按整行拉宽 → 4 个 "PL" 被放大压在歌名上 | 新增 `SkinModel.imageExact()`（只认名字精确命中的素材，`loadImage` 记录 `entry.exact`）；选中行改用 `imageExact`，取不到图时退回主题色淡底高亮 |
| A2 | 点播放列表工具栏第 4 个按钮「排序」会把整个播放列表**清空** | `TOOLBAR_ACTIONS = ['add','remove','sort','clear','shuffle','import','mute']`，而皮肤烘焙的图标顺序是「添加/删除/列表/排序/查找/编辑/模式」（对照 `_Blue Dawn`、`Let's Seven`、`TTP Classic` 的工具条位图逐格确认） | 改为 `['add','remove','list','sort','find','edit','mode']`，并补 `list`（切换列表窗）、`find`（定位到正在播放的那行）、`edit`（弹出当前曲目信息）三个动作 |
| A3 | 31 首以上的长列表，靠后的行时长一直显示 `00:00` | `primeDuration(6)` 只在载入时探测前 6 首；滚动后新出现的行没人探测 | 新增 `primeVisibleDurations()`：按"可见窗口 + 往下两屏"补探测，每 700ms 最多 2 首（并发上限仍受 `_probes < 4` 约束） |
| A4 | 未探测到/探测失败的行显示 `00:00`，看起来像 0 秒的坏文件 | 行内直接用 `formatTime(track.duration)` | 行内改判 `track.duration > 0 ? formatTime(...) : '--:--'` |
| A5 | 三位序号时 `100.` 与歌名贴死（"100.歌手…" 没有间隔） | `numberW` 写死 `max(16, 18*scale)`，不随位数量宽 | `numberW` 改为按最宽序号（`String(tracks.length)+'.'`）实测宽度 + 6 |
| A6 | 超过 1 小时的曲目时长列压到歌名 | `durW` 写死 `max(30, px*2.6)` | 改为再取 `measureText('00:00:00').width + 6` 的下限 |
| A7 | 62 分钟的曲子在列表/信息板显示成 `62:33` | `formatTime()` 只有 mm:ss 分支 | 加小时位，>1h 输出 `h:mm:ss`（列表已实测显示 `1:02:33`） |
| A8 | Shift 连选圈错一片 | 锚点取 `[...selection].pop()`，即选中集里序号最大的行，不是"上次点的那行" | 新增 `this.selAnchor`，每次单击/Ctrl 单击记录；Shift 时以它为锚，并对越界锚点做保护 |
| A9 | 右键菜单方向键只滚动不选，回车无反应 | 菜单里 `ArrowUp/Down` 调 `menuWheel()`（滚动条位移），`hover` 永远是 -1；没有 Enter 分支 | 新增 `moveMenuHover()`（跳过分隔行/禁用行，走到可视区外整屏滚一行）与 `activateMenuHover()`，键盘接入 `ArrowUp/Down/Enter` |
| A10 | 特定皮肤选中行只铺了一条 8px 高的色带，下半截还是底色 | 选中行素材被按"平铺 + 只铺原图高度"处理 | 实测 64×8 / 184×14 / 300×17 这类素材都是纯色/渐变整条底图，改为整行拉伸（`tileSelectedRow` 直接 `drawImage` 铺满行矩形） |
| A11 | 声明了 `selected_image` 但包里没图的 30 套皮肤，当前行完全没有高亮 | `if (image) ... else if (isCurrent)` 是互斥链，取不到图就什么都不画 | 拆成 `rowImage` 预判：有精确素材画素材，否则走主题色淡底 |
| A12 | 迷你模式下每帧抛 `ReferenceError: infoEl is not defined`（白屏 + 控制台刷错） | `render.js drawMini` 用到 `infoEl` 但漏声明 | 补 `const infoEl = el(layout,'info') || el(layout,'title')` |
| A13 | 迷你条歌词糊在按钮/推子上（119 套里 63 套没有 info/title 槽） | 退化成整条跑马灯 | 新增 `miniFreeBox(panel)`：把已登记热区当占用段，取最宽空白，<56px 不画 |
| A14 | 桌面歌词压住任务栏 22px | 只按 `window.innerHeight` 夹位置 | 改为 `workArea()`（取 `#taskbar` 顶边），`applyBox/applyBoxTo` 统一使用，默认底边贴任务栏上方 8px |
| A15 | 改字号/切单双行时桌面歌词浮层跳位 | `measure()` 重算后未保持"居中 + 底边不动" | 记录 `prev{w,h,box}`，已拖动时按中心/底边反推新 x/y |
| A16 | 视口 resize 后桌面歌词宽度不重算 | `listen(window,'resize')` 只夹位置 | 改为 `if (this.visible) this.measure()` |
| A17 | `clamp` 上下限倒挂导致超宽文本被压到 220px | `maxTextW` 未按视口收敛 | `maxTextW = max(160, innerWidth-40)`，其余按 `min(220, maxTextW)` |
| A18 | 播放器窗口关掉（收进任务栏）后桌面歌词停住不动 | `loop()` 在 `!visible` 时直接 return | 新增隐藏分支：仍 `syncLyricIndex()+updateDeskLyric()`，用 66ms/400ms 定时器推进；`setVisible(true)`/`destroy()` 清定时器 |
| A19 | 桌面歌词右键菜单缺"回底部居中""关闭桌面歌词"，贴边时菜单跑出屏幕 | 菜单只有 9 项且未夹取 | 补 2 项（共 11），append 后按 `getBoundingClientRect()` 反向夹取 |
| A20 | 无歌词时桌面歌词显示"千音爱听 - 测试音"，带程序名前缀 | `currentTexts()` 直接拼 `getTitle()` | `.replace(/^千音爱听\s*[-－—]\s*/, '')` |
| A21 | 单帧图标被当四态切图（Spastel TT 两张图被切成 8 段） | `frameCount()` 只按宽度整除推断 | 增加 `framesReallyDiffer()` 像素校验（隔行隔列抽样 RGB 差异 >6 才算多态），`WeakMap` 缓存 |

补充修复（同轮，同类问题）：

| # | 现象 | 修复 |
| --- | --- | --- |
| A22 | 皮肤菜单重名（梦.破晓 / Short Eye / TTP Classic / HiFi 3.1 / 炫紫神话…） | `skinRows()` 先统计同名，重名加「（作者）」，仍重复再补「（文件名）」，143 行全部唯一 |
| A23 | `DELETE /api/health`、`POST /api/health` 返回 200 | `server/index.js` 顶部方法白名单（`GET/HEAD/POST` 之外 405 + `Allow` 头），三个 `/api/*` 的 POST 单独 405 |
| A24 | 播放器窗口能拖到只剩 60px 露在屏幕右边缘，标题栏抓不回来 | `index.js moveWindow` 的横向夹取从 `area.w - 60` 改为"至少留 `min(w,200)`px" |

---

## B. 浏览器实测确认正常（72 项）

**皮肤与渲染**

| # | 检查项 | 结论 |
| --- | --- | --- |
| B1 | 143 套皮肤逐套 `setSkin` + 渲染 | 0 渲染异常、0 空白画布（`_smoke_skins.js` 全绿） |
| B2 | 25 套带 `<desklrc_bar>` 的皮肤，13 个控件齐全 | 通过 |
| B3 | desklrc_bar 底图宽度 == 条宽（无精灵图拉伸） | 通过 |
| B4 | 工具条按钮图确有 4 帧差异（像素判定） | 通过 |
| B5 | 25 套条在默认字号、font 56 + 双行下都在视口内且距任务栏 ≥8px | 通过 |
| B6 | 皮肤切换后 canvases 无残留（69 → 68 节点） | 通过 |
| B7 | 皮肤菜单 12 页、当前皮肤打勾、滚轮/翻页 | 通过（实测第 2 页选中 "Let's Vista" 成功切换） |
| B8 | `select_image` 精确命中：炫紫神话 64×8 整行铺满 | 通过（修复后） |
| B9 | Let's Seven 当前行恢复干净（无 "PL"、无双影） | 通过（修复后） |
| B10 | 迷你模式信息槽：WMP10 迷你条不再有重影文字 | 通过 |
| B11 | 迷你条无信息槽皮肤不再把歌词糊在按钮上 | 通过 |
| B12 | `resize_rect` 九宫格映射：面板拉伸后元素跟手 | 通过 |
| B13 | 缩放 0.75 / 1 / 1.25 / 1.5 都在视口内 | 通过 |

**播放与音频**

| # | 检查项 | 结论 |
| --- | --- | --- |
| B14 | 空格播放/暂停 | 通过（`playing false→true`） |
| B15 | 上/下键音量 ±5（80 为上限，不再溢出） | 通过 |
| B16 | 左右键 seek ±5s | 通过 |
| B17 | `M` 静音/取消静音（连续两次都生效） | 通过 |
| B18 | `N`/`P` 上一首/下一首 | 通过（0 → 1） |
| B19 | 进度条点击 50% → `currentTime` 6s（12s 测试音） | 通过 |
| B20 | 音量条点击 25% → 25 | 通过 |
| B21 | `/media/*` HEAD 200、Range 206、MIME `audio/wav` | 通过 |
| B22 | 目录穿越请求 404 | 通过 |
| B23 | 均衡器 10 段竖推子点击 → `bands[i]` 生效（0 → 7.2 dB） | 通过 |
| B24 | 前置放大 10%/90% → +9.6 / -9.6 dB | 通过 |
| B25 | 「开启」按钮切 `eqOn`（true → false） | 通过 |
| B26 | 「重置」清空 bands + preamp 归零 | 通过 |
| B27 | 「配置」打开音效预设菜单 | 通过 |

**播放列表**

| # | 检查项 | 结论 |
| --- | --- | --- |
| B28 | 单击选行（`selection = [n]`） | 通过 |
| B29 | Ctrl 点选追加/反选（[4] → [4,1]） | 通过 |
| B30 | Shift 连选按锚点成段（[1..5]） | 通过（修复后） |
| B31 | 滚动到 98 后点第一行选中的是 98（行号含 scroll 偏移） | 通过 |
| B32 | 双击行播放对应曲目（→ index 98） | 通过 |
| B33 | 滚轮滚动列表（一格约 3 行），滚回正常 | 通过 |
| B34 | 滚动条箭头单击 ±1 行 | 通过 |
| B35 | 滚动条滑块拖动（scroll 1 → 20） | 通过 |
| B36 | 空列表显示 `static_tip` 提示（3 套皮肤） | 通过 |
| B37 | 工具栏「列表」切换列表窗显隐 | 通过（修复后） |
| B38 | 工具栏「查找」把当前曲目滚进可视区 | 通过（修复后） |
| B39 | 工具栏「编辑」弹出当前曲目信息 | 通过（修复后） |
| B40 | 工具栏「排序」只排序，不再清空列表 | 通过（修复后） |
| B41 | 工具栏 7 个热区位置与图标对应（hover/pressed 有视觉反馈） | 通过 |
| B42 | 行 hover 高亮（`pointer.hoverRow`） | 通过 |
| B43 | 54 个热区全部在画布内、无越界 | 通过 |
| B44 | 三位序号与超长时长排布（修复后无挤压） | 通过 |

**窗口与外壳**

| # | 检查项 | 结论 |
| --- | --- | --- |
| B45 | 拖皮肤空白处移动整个播放器窗口 | 通过 |
| B46 | 窗口位置夹取（修复后至少留 200px 可见） | 通过 |
| B47 | 迷你往返 325×618 → 340×28 → 325×618 | 通过 |
| B48 | 标题栏最小化/最小模式/关闭按钮各自行为正确 | 通过 |
| B49 | 列表窗「关闭」只关列表窗（不再整窗缩成迷你条） | 通过 |
| B50 | 歌词窗/均衡器窗关闭按钮只关自己 | 通过 |
| B51 | 层级：点击任一窗口置顶（zIndex 提升） | 通过 |

**桌面歌词**

| # | 检查项 | 结论 |
| --- | --- | --- |
| B52 | 工具条 13 个 tag 逐键点击均生效（next/list 因单曲无变化属正常） | 通过 |
| B53 | 无条皮肤兜底 6 键（play/prev/next/lines/lock/close）全生效 | 通过 |
| B54 | 拖动 / 越界夹取 / 锁定（锁定后不拖动但按钮仍可点） | 通过 |
| B55 | 持久化：box、font、lines、karaoke、lock、onTop 刷新后保留 | 通过 |
| B56 | 连开连关 20 轮 DOM 节点 69→68（无泄漏） | 通过 |
| B57 | 菜单连开连关 15 次节点 69→69 | 通过 |
| B58 | `runAction('exit')` 后 destroyed、deskLyric null、canvases 0、host 隐藏 | 通过 |
| B59 | 歌词面板里 desklrc 按钮能开关桌面歌词（32 套皮肤） | 通过 |
| B60 | 卡拉OK 逐字高亮随进度推进（墨量 693→779） | 通过 |
| B61 | 无歌词时退回曲名；`index=-1` 时显示曲名 + 「下一句」 | 通过 |
| B62 | 关窗后歌词仍推进（1.8s 内 lyricIndex 0→1） | 通过（修复后） |
| B63 | 超大字号 + 双行不越出可用工作区 | 通过（修复后） |
| B64 | 贴边右键菜单自动翻到浮层内侧 | 通过（修复后） |

**菜单 / 持久化 / 接口**

| # | 检查项 | 结论 |
| --- | --- | --- |
| B65 | 右键菜单 6 大类页面（主菜单/皮肤/音效/歌词偏移/信息/列表行）可进可退 | 通过 |
| B66 | 菜单方向键高亮 + 回车执行 + Esc 关闭 | 通过（修复后） |
| B67 | 菜单超高时整屏滚动、滚轮翻页 | 通过 |
| B68 | 刷新后恢复皮肤、音量、列表显隐、曲目 | 通过（`_Blue Dawn` / vol 42 / list false / 31 首） |
| B69 | `GET /api/health` 200、`/api/skins` 200、`/api/skins/:id/rescan` 200 | 通过 |
| B70 | `DELETE /api/health`、`POST /api/health` 405 且带 `Allow` | 通过 |
| B71 | `?debug=1` 时 `canvas.dataset` 输出 listGeo/time/duration/index/lyric 等 | 通过 |
| B72 | 四模式按钮（TTP Classic 的 `mode_single` 等）点击循环切换模式并换图（1 → 2） | 通过（单按钮循环语义，不是四个独立按钮） |
| B73 | 44 步无头回归（含桌面歌词 11 步）：errors 0 / warnings 0 / failedRequests 0 | 通过 |

---

## C. 实测确认尚未实现 / 待定（12 项）

| # | 缺口 | 现状与影响 |
| --- | --- | --- |
| C1 | 皮肤里的 `<browser_window>`（37 套带 `browser_backward/forward/refresh` 素材）完全不绘制 | 浏览器窗口没有对应的 `state.showBrowser`，那些素材/按钮不会出现；`backward/forward/refresh` 三个 tag 因此也没有动作 |
| C2 | 窗口"边缘拖拽改尺寸"未实现 | 皮肤给了 `resize_rect`，九宫格缩放已支持，但用户无法拖动边框把列表/歌词窗拉大（只能用整体缩放） |
| C3 | 面板在窗口内不能各自挪位 | 单画布布局，拖动任一窗口空白处移动的是整个播放器窗口 |
| C4 | 迷你条上的 `minibtn`（24 套皮肤）没有单独语义 | 已按"回完整窗口"接上 `compact`，但这批皮肤的迷你条本身是否真画了这个按钮未逐套核对 |
| C5 | `downloadbtn`、`startup`、`linktxt`、`refresh` 等"千千静听客户端专有"按钮无动作 | 素材存在但没有对应的 Web 行为 |
| C6 | 歌词双语（原文 + 译文）未做双行渲染 | 当前测试 lrc 无译文；解析层未保留副行 |
| C7 | 没有独立"查找"输入框 | 工具栏「查找」暂时做成"定位到正在播放的行" |
| C8 | 播放列表无"上移/下移/按歌手/按专辑排序"等客户端菜单项 | 只有按标题排序与随机打乱 |
| C9 | 拖出窗口的窗口位置没有跨会话记忆 | 只有皮肤/音量/显示状态/曲目持久化，窗口坐标每次重排 |
| C10 | 菜单没有二级快捷键提示（如 `Ctrl+O`） | 功能可用，文案里没标 |
| C11 | 移动端窗口（`mobile_window`，2 套皮肤）未绘制 | 与 C1 同类：没有对应面板 |
| C12 | 皮肤里 `waring/import/importok/importfinish/stopimport`（3 套）是导入流程素材，未走该流程 | 导入走自己的文件选择流程 |

---

## D. 复跑方式

```powershell
cd D:\ZhiChuangProj\digital-human\QYMusic\web-music
node tools/_cdp.js            # 44 步回归，errors/warnings/failedRequests 都应为 0
node tools/_smoke_skins.js    # 143 套皮肤渲染冒烟
node tools/_selimg-scan.js    # 43 套皮肤的 selected_image 声明与位图尺寸
node tools/_tag-scan.js       # 90 个皮肤元素标签的出现次数
node tools/_skin-dump.js "Let's Seven.skn"   # 看原始 Skin.xml
```
