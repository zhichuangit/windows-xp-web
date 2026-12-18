# 桌面歌词（desklrc_bar）专项审计与修复记录

本轮目标：把「桌面歌词」从一个只写文本的 `div` 做成**完整可用、并且外观由皮肤 `Skin.xml` 驱动**的浮层。
所有结论都来自 `node tools/_cdp.js` 真实无头浏览器回归（ERRORS 0 / FAILED 0），皮肤数据来自 `server/skins/*.skn` 实测。

## 0. 结论先看

- 143 套皮肤里 **25 套自带 `<desklrc_bar>`**，共 **325 个控件**（每套 13 个），本轮全部接入；其余 **118 套**走一套按皮肤配色自绘的兜底工具条。
- 桌面歌词现在具备：可视化工具条、可拖动、可锁定、字号/行数/卡拉OK/置顶、上/下一首、播放暂停、列表、设置、关闭、右键菜单、位置与设置持久化、换皮实时跟随、关闭窗口自动回收。
- 顺带修掉了迷你模式歌词条「挂在窗口右边」的老实现（它会撑大窗口并盖住相邻窗口），改成画进 `mini_window` 的信息槽。

## 1. 服务端解析（编号 1–10，均已修）

| # | 问题 | 修复 |
|---|---|---|
| 1 | `server/lib/skin.js` 的 `PANEL_SECTIONS` 只有 player/playlist/lyric/eq/mini/browser，**`<desklrc_bar>` 整节从未被解析**（143/143 套受影响） | 增加 `desklrc: 'desklrc_bar'` |
| 2 | 桌面歌词条的 `desklrc_bar.bmp` 与 13 个按钮贴图没进 `assets` 映射，前端按名取图必然 404 | `buildAssetMap` 遍历 panels 时自动登记（随第 1 条生效） |
| 3 | `<icon icon="TTPlayer.ico"/>` 只有 `icon` 属性，而 `buildAssetMap` 只认 `image` 与 `*_image` | 补 `add(child.attrs.icon)` |
| 4 | 逐面板 `transparent_color` 的抠色登记（`registerKey`）只覆盖已解析面板，桌面歌词条的洋红/纯蓝底不会被抠掉 | 同上，随第 1 条生效 |
| 5 | `SkinModel.preload()` 只预载 player/playlist/lyric/eq/mini 五个面板，桌面歌词一打开才现取 14 张图（25 套 × 14） | 预载列表加 `desklrc`/`browser`，并补 `attrs.icon` |
| 6 | `<desklrc_bar>` **没有 `position` 属性**，`declared` 恒为 null，尺寸只能取贴图宽高 | 明确以贴图尺寸为条尺寸，位置由前端自行定位并持久化 |
| 7 | 桌面歌词条曾被误当成「窗口」参与 `nativeSize`/`resetLayout` 的排布 | 确认这三处只遍历 player/playlist/eq/lyric，不会把条排进窗口列 |
| 8 | 25 套条的尺寸跨度极大：188×32、198×18、207×22、219×28、221×24、228×26、231×25、258×30、274×29、275×25、295×28、296×28、296×30、300×67 | 按贴图 1:1 绘制；仅当条宽超过视口时才整体等比缩小（`barScale`） |
| 9 | `manifest.xml` 的 `DesklrcVisible` 这类字段不存在于客户端清单，桌面歌词开关没有皮肤默认值 | 只认用户存档，不臆造皮肤字段 |
| 10 | 桌面歌词条素材是 PNG 与 BMP 混用（13 套 .bmp / 12 套 .png），解码分支没覆盖 | 走既有 `decodeImage`（BMP/PNG/ICO 三路），实测 25 套全部取图成功 |

## 2. 桌面歌词视图（编号 11–62，均已修）

### 2.1 结构与交互

| # | 问题 | 修复 |
|---|---|---|
| 11 | 旧实现只有一个 `div`，引擎每帧 `textContent = 一行字`，没有画布、没有工具条 | 新建 `public/js/apps/player/desklyric.js`：canvas 浮层 + DOM 设置菜单 |
| 12 | `#desktop-lyric` 的 CSS 是 `left:50%; transform:translateX(-50%)`，任何 `left/top` 定位都会被这条 transform 抵消，拖动出现偏移 | 去掉居中规则，改 `position:fixed` + 脚本写 `left/top` |
| 13 | `pointer-events:none`，整个浮层点不到 | 改 `pointer-events:auto`，仅锁定态下按钮仍可用、拖动禁用 |
| 14 | 无法拖动 | 按住非按钮区域拖动，`(指针 - 盒子)` 绝对偏移计算，避免累加误差 |
| 15 | 拖动没有边界，可以把歌词拖出屏幕再也找不回来 | `clamp` 到视口内（留 8px 边距），窗口 resize 后重新夹一次 |
| 16 | `setPointerCapture` 在合成事件/部分浏览器下抛 `NotFoundError`，一次异常就打断拖动 | `try/catch` 包裹 |
| 17 | 不能锁定位置 | `lock` 按钮/菜单/播放器菜单三处可切；锁定后拖动与 hover 反馈关闭，工具条降到 55% 透明度 |
| 18 | 锁定后没有任何解锁入口（`pointer-events:none` 会连自己都点不到） | 锁定**不**关闭指针事件，只禁用拖动；另外在播放器主菜单加了「桌面歌词设置…」页 |
| 19 | 不能调字号 | 画布滚轮 ±2px、右键菜单 ±2、播放器菜单 ±2，范围 14–56 |
| 20 | 字号无上下限，滚轮一路滚到 400px | `clamp(14, 56)` |
| 21 | 不能单/双行 | `lines` 按钮 + 菜单切换，第二行优先显示译文、其次下一句 |
| 22 | 译文（LRC `[翻译]`）在桌面歌词里丢失 | `currentTexts()` 返回 `trans`，第二行优先用译文 |
| 23 | 译文只出现在个别句子时窗口高度会突然长一截，看着一直在跳 | 只要这首歌有任意译文或开了双行，就把第二行高度预留出来 |
| 24 | 没有卡拉OK 逐字高亮 | 按 `lyricProgress(lines, index, time)` 裁矩形叠高亮色，`time = position + lyricOffset` |
| 25 | 卡拉OK 不用歌词偏移，手动校准过的偏移在桌面歌词上不生效 | 统一加 `engine.lyricOffset` |
| 26 | 长句被省略号截断，看不全 | 放不下时按行开始时间偏移走马灯（46px/s） |
| 27 | 深色皮肤给的正文色在壁纸上看不见 | 按感知亮度朝白色提亮（`readable()`），保证亮度 ≥140 |
| 28 | 文字没有描边/阴影，浅色壁纸下糊成一片 | `shadowColor rgba(0,0,0,.82)` + 按字号计算 blur |
| 29 | 悬停没有任何反馈 | 按钮 hover 取第 2 帧、条整体从 82% 提到 100% 不透明 |
| 30 | 10px 的小图标几乎点不中 | 命中热区统一外扩 2px |
| 31 | 皮肤把 `play` 与 `pause` 放在**同一个 rect**（如 Let's Seven 都是 `29,8,43,22`），两张都画会互相盖住 | 按播放状态只画其中一张，`hitButton` 同步过滤 |
| 32 | 四态条贴图取帧没有判据，1 帧图会被切成 4 条 | 复用 `spriteFrame`（宽能被 4 整除且单帧 ≥6px 才按四态切） |
| 33 | 工具条默认全不透明，挡住桌面 | 默认 82%，hover/拖动时 100%，锁定 55% |
| 34 | 置顶开关无效（固定 `z-index:985`，和窗口层 900 抢） | `onTop` 时 990、否则 8，随设置持久化 |
| 35 | 旧 CSS 的 `z-index:985` 仍低于部分外壳层 | 提到 990，并明确「桌面歌词在窗口之上、任务栏之下」 |
| 36 | 高 DPI 屏幕上文字发虚 | 画布按 `devicePixelRatio`（上限 2）放大，`ctx.setTransform(dpr…)` |
| 37 | 鼠标移出画布后 hover 状态残留 | `pointerleave` 清空 hover 并重绘 |
| 38 | 右键没有菜单 | 右键/`settings` 按钮打开浮层内菜单（字号、单双行、卡拉OK、锁定、置顶、回播放器） |
| 39 | 菜单按 Escape 不关 | 打开期间挂 `keydown` 捕获 Escape |
| 40 | 点歌词本体菜单不关（旧判断只看 `canvas` 一个 target） | 改为「点在菜单外就关」 |
| 41 | 点菜单外面时事件被菜单吞掉 | 用捕获阶段 `pointerdown` 关闭，不影响后续拖动 |
| 42 | `prev`/`next`/`list` 在浮层上无效 | 接 `engine.prevTrack()/nextTrack()/runAction('togglelist')` |
| 43 | 列表按钮开了列表但窗口没跟着长（面板被裁） | 走 `runAction('togglelist')` → `refit()` |
| 44 | 关闭按钮只是给 `div` 加 `hidden`，视图、监听器、画布都留着 | `close/return` 走 `engine.toggleDeskLyric(false)` → `dispose()` |
| 45 | `return` 按钮语义不明 | 定为「回到播放器」（收起桌面歌词），与 `close` 同路径但语义独立 |
| 46 | 锁定/解锁的 toast 在播放器窗口隐藏时看不到 | 桌面歌词自身工具条有 lock 状态帧，toast 仅作补充 |
| 47 | 暂停/播放状态变化时工具条图标不更新 | 每帧按 `state.playing && !paused` 重画，状态帧即时切换 |
| 48 | 时间推进不重绘，卡拉OK 停在一次绘制上 | `engine.loop` 每帧调 `update()`，内部 32ms 节流 |
| 49 | 关闭窗口（`onClose`）时浮层不销毁，全局监听器越开越多 | `engine.destroy()` 里 `deskLyric.dispose()` 并置 null |
| 50 | dispose 后 DOM 里残留 canvas 与菜单 | dispose 清 `canvas`、菜单、`className`，回归断言 `canvases=0 / menus=0` |
| 51 | 换皮肤后工具条不跟随（旧实现根本没工具条） | `setSkin()` 里 `deskLyric?.setSkin(skin)` → 重新量尺寸、重建按钮 |
| 52 | 换歌词后尺寸不重算，长句/译文把画布撑破 | `applyLyrics()` 里调 `deskLyric?.measure()` |
| 53 | 桌面歌词只在 `state` 里有个布尔，刷新就没了 | `persist()` 落盘 `deskLyricFont/Lines/Karaoke/Lock/OnTop/Box` |
| 54 | 重启后桌面歌词不自动恢复 | `init()` 末尾 `if (state.deskLyric) toggleDeskLyric(true)`（实测恢复字号 30、位置一致） |
| 55 | 未拖动过时 `persist` 会把 `deskLyricBox` 写成 null，存档位置被抹掉 | 构造时 `dragged = !!box`，只有真拖过才写坐标 |
| 56 | 拖动时每帧 `localStorage.setItem` 卡主线程 | 走 `persistSoon()`（300ms 合并） |
| 57 | 窗口 resize 后浮层可能越界 | `resize` 监听重新 `applyBox()` |
| 58 | 皮肤里 `icon` 控件的坐标是「屏幕外」（Remembrance -500、Spastel TT -1024）表示不显示，照画会得到看不见但能点到的热区 | 右/下边界 ≤0 的控件直接跳过 |
| 59 | `icon` 的图是 `TTPlayer.ico`，服务端只按 BMP/PNG/ICO 解码但不保证小尺寸可读 | 取不到图时画一枚音符矢量兜底 |
| 60 | 没有信息槽位、也没有 bar 的皮肤，歌词无处可放 | 兜底工具条 + 画布顶部文字区，宽度按最长行自适应（220px–视口-40） |
| 61 | 旧实现换行时不清缓存，暂停状态下桌面歌词停在上一句 | 保留 `_deskLyricText = null` 失效点（换歌/换皮/偏移变化） |
| 62 | 曾经每帧写 `textContent` 触发样式计算 | 现在只重绘画布，DOM 每帧零写入 |

## 3. 迷你模式歌词（编号 63–70，均已修）

| # | 问题 | 修复 |
|---|---|---|
| 63 | `drawMiniLyricStrip` 宽度用魔法数 `height * 7.9`，与皮肤无关 | 删除该函数，改为画进 `mini_window` 的 `info`/`led` 槽位 |
| 64 | 歌词条画在 `panel.x + panel.w`（窗口外），`contentBounds` 还要额外加宽，窗口被撑大 | `contentBounds` 去掉这段扩展；窗口宽度回到皮肤尺寸 |
| 65 | 挂在窗口右边的歌词条会盖住相邻窗口 | 不再有窗口外绘制 |
| 66 | `clip` 只裁了自己那块，滚动条/相邻面板仍可能被压 | 画布内绘制，天然不越界 |
| 67 | 没有 `info`/`led` 槽位的皮肤（部分 119 套）没有歌词 | 退化为画在窗口内顶部一条（marquee） |
| 68 | 迷你歌词不跟随皮肤的歌词字体/颜色 | 用 `colors.lyric.face` + `colors.lyric.highlight` |
| 69 | 迷你歌词不显示译文 | 迷你条只有一行，保持单行主歌词（记录为设计取舍） |
| 70 | 迷你歌词与曲名互相覆盖 | 有歌词时用歌词替换曲名，无歌词时回曲名 |

## 4. 皮肤 XML 数据体检（编号 71–84，逐条实测）

体检脚本：`node tools/_desklrc-audit2.js`（143 套、25 套带条、325 个控件全量核对）。

| # | 问题 | 结论 |
|---|---|---|
| 71 | `100902162902z` 的 `skn_dl.bmp` 没声明 `transparent_color` | 走皮肤根节点/默认洋红，实测无粉色残留 |
| 72 | `Mac TT 2009` 的 `icon` 控件 rect 是 `0x0` | 前端跳过（无图无热区） |
| 73 | `Remembrance` 的 `icon` rect 是 `-500,-500,-500,-500` | 跳过（第 58 条） |
| 74 | `Remembrance` 的 `return` 与 `close` 完全重叠 | 命中测试取后画的 `close`，视觉上两张图重叠（皮肤自身问题，记录） |
| 75 | `Spastel TT` 的 `icon` rect 是 `-1024,-1024,-1024,-1024` | 跳过 |
| 76 | 条右侧空白 >24px 的皮肤（部分小条） | 按钮按皮肤坐标绘制，右侧留白原样保留（不擅自居中重排） |
| 77 | 118 套皮肤没有 `<desklrc_bar>` | 走兜底工具条（6 个按钮：play/prev/next/lines/lock/close） |
| 78 | 118 套皮肤里也有 111 套的歌词窗没有 `desklrc` 按钮 | 只能从播放器主菜单开桌面歌词（记录） |
| 79 | 32 套歌词窗有 `desklrc` 按钮，可直接开关桌面歌词 | 已接（`ACTION_BY_TAG.desklrc`） |
| 80 | `<lyric_window hilight="#656565">` 只有 3 套写了 | 未用于桌面歌词（保留给歌词窗强调色） |
| 81 | `Lyric.xml` 只有 `textcolor/hilightcolor/bkgndcolor/font` 四个字段，**没有桌面歌词的字号/位置** | 桌面歌词字号/位置只能自行定义 + 持久化 |
| 82 | 95 套有 `Lyric.xml`，48 套没有 | 没有时用 palette 推导的配色兜底 |
| 83 | `Lyric.xml@line_gap` 只作用于歌词窗 | 桌面歌词行距按字号固定比例（1.34），保持视觉稳定 |
| 84 | 25 套条尺寸 188×18 ~ 300×67（见下表） | 1:1 绘制 + 超视口才缩放 |

### 带 `<desklrc_bar>` 的 25 套皮肤

| 皮肤 | 条尺寸 | 条图 | 控件数 |
|---|---|---|---|
| _Blue Dawn | 296x28 | desklrc_bar.bmp | 13 |
| 100902162902z | 188x32 | skn_dl.bmp | 13 |
| 100902162959z | 221x24 | desklrc_bar.bmp | 13 |
| 简单皮肤 | 300x67 | desklrc_bar.png | 13 |
| 绿色机械 | 209x28 | desklrc_bar.png | 13 |
| 梦.破晓 _2_ | 275x25 | desklrc_bar.bmp | 13 |
| 梦.破晓 | 275x25 | desklrc_bar.png | 13 |
| 梦.午夜 | 275x25 | desklrc_bar.png | 13 |
| 清萍侠客 | 274x29 | desklrc_bar.png | 13 |
| 雅 | 228x26 | desklrc_bar.bmp | 13 |
| 雅2 | 228x26 | desklrc_bar.bmp | 13 |
| 夜空 | 258x30 | desklrc_bar.png | 13 |
| Blue Dawn | 296x28 | desklrc_bar.bmp | 13 |
| Crystal | 295x28 | desklrc_bar.png | 13 |
| Jinni_Plus_ | 198x24 | desklrc_bar.png | 13 |
| Let_s Seven | 219x28 | desklrc_bar.bmp | 13 |
| Let_s Seven_原版_ | 219x28 | desklrc_bar.png | 13 |
| Let_s Web | 219x28 | desklrc_bar.bmp | 13 |
| Mac TT 2009 | 198x18 | desklrc_bar.bmp | 13 |
| Remembrance | 207x22 | desklrc_bar.bmp | 13 |
| Short Eye | 221x24 | desklrc_bar.png | 13 |
| Spastel TT | 201x23 | desklrc_bar.png | 13 |
| TTP Classic | 231x25 | desklrc_bar.bmp | 13 |
| TTP Classic_原版_ | 231x25 | desklrc_bar.png | 13 |
| TTPlayer 60 | 296x30 | desklrc_bar.bmp | 13 |

## 5. 回归覆盖（编号 85–108，已补进 `tools/_cdp.js`）

| # | 缺口 | 补的断言 |
|---|---|---|
| 85 | 桌面歌词专项一步都没有 | 拆成 8 个步骤（生成/播放/拖动/按钮矩阵/持久化/兜底/换皮/销毁） |
| 86 | 只校验 `textContent`，画布实现全测不到 | 断言画布尺寸、`skin.layout('desklrc')`、按钮 tag 列表 |
| 87 | 没验证拖动 | 合成 pointerdown/move/up，断言 `box` 与存档同步位移 (-30,-20) |
| 88 | 没验证锁定 | 锁定后再拖，断言坐标不变 |
| 89 | 没验证滚轮字号 | 断言 28→30 且落盘 |
| 90 | 没验证按钮矩阵 | 逐个 press play/lines/kalaok/ontop/lock×2/settings，断言状态翻转 |
| 91 | 没验证持久化 | 关→开，断言 font/lines/karaoke/box/onTop 完全一致 |
| 92 | 没验证兜底工具条 | 自动挑一套无 bar 皮肤，断言 6 个按钮且全为 fallback |
| 93 | 没验证换皮跟随 | 换到条宽 ≥280 的皮肤，断言 bar 尺寸/贴图/按钮重建 |
| 94 | 没验证销毁清理 | 关窗口后断言 `canvases=0 / menus=0 / view=null / hidden=true` |
| 95 | 没验证重启恢复 | 重开后断言 `deskLyric=true`、`font=30`、`hidden=false` |
| 96 | 没验证播放中渲染 | seek 6.2s 截图，断言当前行文本与画面 |
| 97 | 没验证 25 套条全部可用 | 逐套开一遍，断言 `bg=true`、`imgs≥8`、画布 >0（实测 25/25 通过，bad=[]） |
| 98 | 没验证菜单开合 | 断言 `menuOpen=true`、行数 10 |
| 99 | 没验证多行高度稳定 | 预留第二行高度，切行时画布高度不变 |
| 100 | 没验证 `destroy()` 后监听器回收 | 沿用 `listenersLeft=0` 断言 |
| 101 | 没验证 143 套抽样换皮不报错 | 沿用 12 套抽样，`renderError=null` |
| 102 | 没验证迷你模式窗口尺寸 | 沿用 compact 268×165 断言（不再被歌词条撑宽） |
| 103 | 没验证错误面 | 全流程 ERRORS 0 / warnings 0 / failedRequests 0 |
| 104 | 桌面歌词步骤在换皮之后，皮肤不确定 | 显式切到 `Let_s Seven` 再测 |
| 105 | 兜底皮肤不确定 | 运行时探测「没有 desklrc 面板」的第一套 |
| 106 | 销毁测试用 `p.destroy()`，会留下 index.js 的 win/engine 单例，下次 launch 只是 restore | 改走 `opts.onExit()` 真实关闭链路 |
| 107 | 重开断言可能读到旧实例（`window.__player` 还未替换） | 轮询 `!destroyed && skin && canvas` 后再断言 |
| 108 | 截图只有 9 张，桌面歌词无图 | 新增 `10-desklyric-skin / 11-desklyric-buttons / 12-desklyric-playing / 13-desklyric-skin2 / 14-desklyric-closed / 15-desklyric-bigbar` |

## 6. 已知未做（编号 109–114，明确记录）

| # | 项 | 原因 |
|---|---|---|
| 109 | 桌面歌词多显示器/跨屏拖放 | 浏览器环境没有多屏坐标，按视口处理 |
| 110 | `Remembrance` 的 `return`/`close` 重叠不做重排 | 重排会偏离皮肤原意，按皮肤坐标画 |
| 111 | 118 套无 `desklrc_bar` 皮肤的自绘条只有 6 个按钮 | 省略 settings（右键菜单已覆盖） |
| 112 | 迷你模式歌词只显示单行 | 迷你条高度 18–32px，双行不可读 |
| 113 | 桌面歌词暂不支持点击穿透（锁定态仍拦截鼠标） | 穿透后无法用鼠标解锁，改为「锁定只禁拖动」 |
| 114 | ICO 窗口图标不转 PNG，取不到时用矢量音符 | 仅为装饰位，避免为此引入 ICO→PNG 栅格化链路 |
