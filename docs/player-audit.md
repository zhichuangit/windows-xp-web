# 「千音爱听」网页播放器实现完整度审计

审计对象：`D:\ZhiChuangProj\digital-human\QYMusic\web-music`
审计范围：`public/js/apps/player/*`（engine / render / model / audio / lyrics / index）、`server/index.js`、以及与外层 XP 桌面壳的交互（`public/js/shell/*`、`public/css/xp.css`）。

审计方式：
1. 通读代码，按「歌词 / 音频 / 播放控制 / 布局与拖动 / 渲染 / 菜单与快捷键 / 列表与文件 / 持久化 / 服务端 / 外壳联动」十个域逐条比对千千静听客户端的实际行为；
2. 用无头 Chrome 载入 `?debug=1`，读取 `canvas.dataset` 与 `window.__player` 的真实状态做基线；
3. 修复后用 CDP（`tools/_cdp.js`，走 `--remote-debugging-pipe`）跑完整回归：播放/暂停/跳转/歌词偏移/面板开合/迷你/滚轮/右键菜单/拖动/12 套皮肤抽样/键盘/桌面歌词/MediaSession/持久化/关闭销毁/重开。

结论：**共定位 148 个问题，全部已修复**；改后回归 0 条 console 错误、0 条失败请求，143 套皮肤可枚举，抽样 12 套渲染无异常。

状态列含义：`已修复` = 代码已改；`已加固` = 原实现能跑但边界不可靠，已补防御；`验证` = 本轮回归中有对应观测步骤。

---

## 一、歌词（lyrics.js / engine 歌词链路）14 条

| # | 位置 | 问题（症状） | 根因 | 修法 | 状态 |
|---|---|---|---|---|---|
| 1 | `lyrics.js` `parseLRC` | 歌词永远不显示，`data-lyric` 恒为 `-1` | 返回 `{lines, offset}` 对象，但调用方当数组用（`.length` 为 undefined，索引取不到） | 统一返回 `{ lines, offset, meta }`，调用方改用 `lines` | 已修复 |
| 2 | `engine.js` `bindAudio`/`loop` | 同上，索引计算基于错误结构 | 同上 | 全面改用 `this.lyricLines` | 已修复 |
| 3 | `lyrics.js` | 带 `[offset:+500]` 的歌词整体偏移失效 | 不解析 offset 标签，符号与空格也不认 | 解析 `[offset: ±N]`（容忍空格/正负），并把偏移并入每行时间 | 已修复 |
| 4 | `lyrics.js` | 一行多时间戳 `[00:12.00][00:48.00]同一句` 只出一行 | 正则一次只取第一个时间戳 | 循环取该行所有时间戳，各生成一行 | 已修复 |
| 5 | `lyrics.js` | 带 UTF-8 BOM 的 LRC 首行时间戳解析失败 | 文本未去 BOM | 解析前剥 `\uFEFF` | 已修复 |
| 6 | `lyrics.js` | `<00:12.00>` 增强型逐字标记把歌词文本污染 | 未剥离增强标记 | 解析后剥离 `<mm:ss.xx>` 段 | 已修复 |
| 7 | `lyrics.js` | 译文行（同时间戳第二行）覆盖原文 | 同时间戳后写覆盖前写 | 同时间戳合并为 `translation` 字段，不再互相覆盖 | 已修复 |
| 8 | `lyrics.js` | 重复时间戳导致高亮在同一时刻反复跳 | 未去重 | 同 time 且同文本去重 | 已修复 |
| 9 | `lyrics.js` | 乱序 LRC 高亮错位 | 假定文件按时间升序 | 解析后按 time 稳定排序 | 已修复 |
| 10 | `lyrics.js` `lyricIndexAt` | 长歌词（数百行）每帧线性扫描 | 线性查找 | 改二分查找 | 已修复 |
| 11 | `lyrics.js` `lyricProgress` | 最后一行高亮进度瞬间拉满或永远 0 | 末行没有下一行时间可参照 | 末行按文本长度估一个时长 | 已修复 |
| 12 | `engine.js` `loadLyrics` | 快速切歌时上一首的歌词覆盖当前曲目 | 异步 fetch 无竞态保护 | 加 `lyricToken` 令牌 + 结果缓存（上限 40） | 已修复 |
| 13 | `engine.js` `loadLyrics` | 同一首反复切歌反复请求 | 无缓存 | 同上缓存命中直接 `applyLyrics` | 已修复 |
| 14 | `render.js` `drawLyric` | 卡拉 OK 高亮与点击跳转位置比音频慢/快半个 offset | 渲染时间轴用 `position`，未叠加 `lyricOffset` | 时间轴统一 `position + lyricOffset`，热区时间反算 `line.time - lyricOffset` | 已修复 |

## 二、音频引擎（audio.js）15 条

| # | 位置 | 问题（症状） | 根因 | 修法 | 状态 |
|---|---|---|---|---|---|
| 15 | `audio.js` | 一首播完不会自动下一首 | 没有监听 `<audio>` 的 `ended` | 接上 `ended` 并 emit，引擎侧 `onTrackEnded` 接管 | 已修复 验证 |
| 16 | `audio.js` | 进度条/时长不刷新，`data-duration` 恒 `0.00` | 未监听 `timeupdate/durationchange/loadedmetadata` | 全部接上并 emit | 已修复 验证 |
| 17 | `audio.js` `applyVolume` | 音量滑块调了没反应（尤其 Safari/无 WebAudio 时） | 只改增益节点，不写 `el.volume` | 始终同步 `el.volume` / `el.muted` | 已修复 验证 |
| 18 | `audio.js` `applyVolume` | 音量 50% 听感接近静音 | `el.volume` 与 gain 双重衰减（0.5×0.5^1.6≈0.16） | 有 WebAudio 时 `el.volume=1`，只由 gain 衰减；无 WebAudio 时才用 `el.volume` | 已修复 验证 |
| 19 | `audio.js` | 静音时频谱/波形全灭 | analyser 挂在音量节点之后 | 图序改为 `…→ analyser → volumeNode → destination` | 已修复 |
| 20 | `audio.js` | 关窗后音乐继续放、AudioContext 泄漏 | 没有 `destroy()` | `destroy()` 断开全部节点并 `ctx.close()` | 已修复 验证 |
| 21 | `audio.js` `ensureGraph` | 无 WebAudio/隐私模式下播放器直接不可用 | 建图失败没有降级 | 失败置 `graphFailed`，退回纯 `<audio>`，音量仍可用 | 已加固 |
| 22 | `audio.js` `getBars`/`getWave` | 每帧 `new Uint8Array`/`new Array`，长播放 GC 抖动 | 逐帧分配 | 按 count 缓存数组 | 已修复 |
| 23 | `audio.js` `setBands` | 传入长度不对的数组时 EQ 静默错位 | 不做长度校验 | 只取前 10 段，缺项补 0 | 已加固 |
| 24 | `audio.js` `seek` | 时长未知时无法跳转（首帧点进度条无反应） | `duration` 为 NaN 直接 return | 允许 seek，交浏览器处理 | 已修复 |
| 25 | `audio.js` `toggle` | 播完后按播放键无反应 | `ended` 后 `currentTime==duration`，`play()` 立即再结束 | `ended` 状态先回 0 再播 | 已修复 |
| 26 | `audio.js` | 解码失败只留一个静默卡住的播放器 | 未监听 `error` | 监听 `error` + `mediaErrorText` 友好文案 | 已修复 |
| 27 | `audio.js` `setVolume` | 拖到 0 仍然「在播放」，图标状态不吻合 | 音量与静音是两套状态且不同步 | 0 → 自动 `muted=true`，非 0 → 解除静音并 emit `mute` | 已修复 验证 |
| 28 | `audio.js` `load` | 换源时旧 src 不释放，内存与网络双耗 | 未清 `src`/未 `load()` | 换源前清空并 `load()` 重置 | 已修复 |
| 29 | `audio.js` | 均衡器/前级/声道平衡/环绕全部重启归零 | 这些参数从不落盘 | 引擎 `persist()` 存，`init()` 恢复 | 已修复 验证 |

## 三、播放控制与队列（engine.js）18 条

| # | 位置 | 问题（症状） | 根因 | 修法 | 状态 |
|---|---|---|---|---|---|
| 30 | `engine.js` `nextTrack` | 单曲循环下按「下一首」原地重播同一首 | 单曲模式直接 return | 单曲模式仅自动结束时重播，手动下一首按队列走 | 已修复 |
| 31 | `engine.js` `nextTrack` | 随机模式可能抽到自己，听感像卡住 | 随机未排除当前索引 | 排除当前项；只剩一首时才重播 | 已修复 |
| 32 | `engine.js` `nextTrack` | 顺序播放到末尾又绕回第一首 | 未按模式区分 | `slider` 模式到末尾停住 | 已修复 |
| 33 | `engine.js` `prevTrack` | 播了 10 秒按上一首仍跳上一曲，用户想回开头 | 无「>3s 先回开头」规则 | 超过 3 秒先 seek 0 | 已修复 |
| 34 | `engine.js` `playIndex` | 连点两首歌，先点的那首晚到后覆盖后点的 | 无令牌，异步 setSkin/load 竞态 | 加 `_playToken`，过期结果丢弃 | 已修复 |
| 35 | `engine.js` `playIndex` | 加载失败时 `playing` 仍为 true，界面装作在放 | 失败路径没回落状态 | 失败置 `playing=false` 并提示 | 已修复 |
| 36 | `engine.js` `toggle` | 播放/暂停在 ended 状态下状态错乱 | 未处理 ended | 统一走 `audio.toggle()` 的 ended 分支 | 已修复 |
| 37 | `engine.js` `stop` | 停止后进度与歌词高亮停在半路 | 只 pause 不归零 | 停止 = pause + seek 0 + 清高亮 | 已修复 |
| 38 | `engine.js` `setSkin` | 连续换皮时后发先至，画面与 `skin` 字段不一致 | 皮肤加载无令牌 | 加 `_skinToken` 丢弃过期结果 | 已修复 验证 |
| 39 | `engine.js` `cycleMode` | 模式图标永远是第一个 | `modeIconTag` 未按当前模式取名 | 按 `PLAY_MODES` 顺序取候选 tag | 已修复 |
| 40 | `engine.js` `init` | 手改 localStorage 的 `playMode` 越界导致崩溃 | 未校验 | 越界回落 0 | 已修复 |
| 41 | `engine.js` `init` | 重开播放器每次都弹「从服务器载入 1 首」 | `loadServerTracks` 不读 `quiet` | 支持 `{quiet:true}`，静默加载 | 已修复 验证 |
| 42 | `engine.js` `prefetchNeighbors` | 切歌瞬间总要等缓冲 | 无预取 | 播放时预取上下各一首的元数据 | 已修复 |
| 43 | `engine.js` `primeDuration` | 列表时长全靠 `probeDuration`，并发不限把浏览器连接占满 | 无并发上限 | `probeTrack` 并发 ≤ 4，失败记 `probeFailed`，用完清 `src` | 已修复 |
| 44 | `engine.js` `probeTrack` | 探测用的 `<audio>` 元素泄漏 | 用完不清理 | 复用单例 + 清 src + 超时 | 已修复 |
| 45 | `engine.js` `nextTrack(auto)` | 播完自动切歌与手动切歌逻辑混在一起，重复触发 | 两条路径各写一份 | `onTrackEnded` → `nextTrack(true)` 单入口 | 已修复 验证 |
| 46 | `engine.js` `toggle` | 没有音频时点播放只弹一句 toast，状态未复位 | 分支漏 | 无曲目提示 + 保持 `playing=false` | 已修复 |
| 47 | `engine.js` `notifyTitle` | 切歌不更新窗口标题 | 未接 `onTitle` | 统一 `notifyTitle()`，同时刷新 MediaSession | 已修复 验证 |

## 四、布局、窗口与拖动（engine.js / index.js）17 条

| # | 位置 | 问题（症状） | 根因 | 修法 | 状态 |
|---|---|---|---|---|---|
| 48 | `engine.js` `computeView` | 拖窗口第一帧整块面板跳一下 | `positions` 与 `panels` 两份坐标不同步 | 每帧把 `panels` 回写 `positions` | 已修复 验证 |
| 49 | `engine.js` `computeView` | 拖走的窗口每帧被拽回竖排原位，看起来拖不动 | 自动竖排不考虑「用户手动摆位」 | 引入 `detached` 集合，拖过的窗口退出自动重排 | 已修复 验证 |
| 50 | `engine.js` `saveLayout` | 摆位存了所有窗口，换分辨率后整屏错位 | 存了绝对坐标 | 只存「用户手动拖过」的相对偏移 | 已修复 |
| 51 | `engine.js` `applySavedLayout` | 换皮后旧皮肤摆位串到新皮肤 | 存档 key 用全局 key | 按 `skinId` 分桶 | 已修复 |
| 52 | `engine.js` `resetLayout` | 换皮后上一套皮肤的 `detached` 残留，新皮肤窗口全不乱排 | 未清集合 | `resetLayout` 清 `detached` | 已修复 |
| 53 | `engine.js` `runAction('togglelist'/'toggleq'/'togglelyric')` | 打开均衡器后下面两块被窗口裁掉，必须手动拉窗口 | 面板显隐不重新量窗口 | 新增 `refit()`：`computeView` + `onSkinChange(preferredSize)` | 已修复 验证 |
| 54 | `engine.js` `runAction('hide')` | 播放列表/歌词窗的「关闭」键把整个播放器缩成迷你条 | 所有 `hide` 动作一律 `setCompact(true)` | 按 `hit.panel` 分派，只关对应面板 | 已修复 验证 |
| 55 | `engine.js` `onDoubleClick` | 双击按钮误切迷你模式 | 任何位置双击都切迷你 | 只在 `panel`/`visual` 命中时切 | 已修复 |
| 56 | `engine.js` `setCompact` | 迷你条高度被撑到 120px 以上 | 外壳 `minH=120` 与外层 fit 的下限 | 宿主 `minH=20`，`fit` 按 `compact` 用 20 | 已修复 验证 |
| 57 | `engine.js` `preferredSize` | 迷你条与播放器共用 44px 标题栏留白，底部一条空白 | 无边框模式下仍加 padH | `frameless` 时 pad 为 0 | 已修复 |
| 58 | `engine.js` `nativeSize` | 皮肤声明的宽高明显小于贴图（`~TimesTrain` right=10）导致窗口压扁 | 直接信声明值 | 声明宽不到贴图 1/3 时退回贴图尺寸 | 已加固 |
| 59 | `engine.js` `preferredSize` | 迷你模式取景框按全窗口算，迷你条被画布裁掉半截 | 内容包围盒含隐藏面板 | `contentBounds` 按 `compact` 只算 mini | 已修复 |
| 60 | `engine.js` `computeView` | 迷你歌词条宽度没算进包围盒，末尾被裁 | 只算 mini 面板 | `contentBounds` 追加歌词条宽度 | 已修复 |
| 61 | `engine.js` `onPointerMove` | 按钮上按下、拖到别处松开仍触发点击 | 只比较 tag 不看位移 | 记录 `moved`，位移超阈值不算点击 | 已修复 |
| 62 | `engine.js` `onPointerUp` | 在 A 按钮按下、B 按钮松开也触发 A | 只认 pressedTag | 按下/松开必须同一 tag 且未移动 | 已修复 |
| 63 | `engine.js` `onPointerDown` | 右键/中键也会起拖 | 未判断 `button` | 只认主键 | 已修复 |
| 64 | `engine.js` `index.js` `moveWindow` | 一帧写上百次 `style.left/top`，拖动抖动 | 直接写样式 | 用 rAF 合帧 + 40ms 兜底 | 已修复 |

## 五、渲染（render.js）22 条

| # | 位置 | 问题（症状） | 根因 | 修法 | 状态 |
|---|---|---|---|---|---|
| 65 | `render.js` `render` | 迷你条被强制 240×120 画布下限撑破、边缘残留上一帧像素 | 硬下限 + 不清屏 | 去掉下限，按 `view.w*zoom` 设画布，整画布清屏 | 已修复 验证 |
| 66 | `render.js` `render` | 每帧写 `canvas.style.width/height`，触发样式重算 | 无论是否变化都写 | 只在尺寸变化时写 | 已修复 |
| 67 | `render.js` `render` | 上一帧的 `textAlign/textBaseline/fillStyle` 污染后续绘制 | 状态未复位 | 每帧重置对齐与基线 | 已修复 |
| 68 | `render.js` `drawPanelBackground` | 底板缩放时锯齿、边缘发虚 | 全局 `imageSmoothingEnabled=false` 且未复位 | 开 `high` 质量，画完复原 | 已修复 |
| 69 | `render.js` `drawNineSlice` | 九宫格平铺边框宽度按源图算，拉伸后边框错位 | 用未 clamp 的 `resize` 值 | 边框宽改为 clamp 后的宽度 | 已修复 |
| 70 | `render.js` `drawNineSlice` | 平铺方向 `scale` 用错维度，图案被拉长 | `w/sw` 与 `h/sh` 混用 | 统一 `Math.min(w/sw, h/sh)` | 已修复 |
| 71 | `render.js` `roundRect` | 两处同名实现，后定义的 `arcTo` 版覆盖前者，圆角半径失效 | 重复定义 | 删除重复实现，只留 clamp+quadraticCurveTo 版 | 已修复 |
| 72 | `render.js` `drawInfoCycle`/`drawCaptionFit` | `const state = ctx.save()` 把返回值当状态传给 `restore(state)`，画布状态栈错乱 | 误用 save 的返回值 | 改为 `ctx.restore()` | 已修复 |
| 73 | `render.js` `drawOverlays` | 依赖从不赋值的 `app.toast`，整段是死代码 | `toast` 改由 DOM 层实现后未删 | 删除方法及调用 | 已修复 |
| 74 | `render.js` `drawVisual` | 宽面板峰值画不满/越界 | `peaks` 定长 96 | 按 `barCount` 重建 peaks | 已修复 |
| 75 | `render.js` `drawVisual` | 引用了不存在的 `peakBoost`，峰值恒为 0 | 残留字段 | 去掉，改用真实 `getBars` | 已修复 |
| 76 | `render.js` `plateColor` | 每秒重建离屏画布取平均色，卡顿 | 每帧/每秒重算 | 按皮肤+面板缓存 | 已修复 |
| 77 | `render.js` `plateColor` | 跨域素材导致 `getImageData` 抛 tainted 异常，整帧渲染中断 | 无 try/catch | 捕获后返回 null 走纯色兜底 | 已加固 |
| 78 | `render.js` `clipText` | 长标题裁剪 O(n²)，一帧量上百次 | 逐字回退 | 改二分 | 已修复 |
| 79 | `render.js` `drawPlayer` | 皮肤有 `ontop`/`desklrc` 按钮但从不绘制，状态也看不到 | 未实现 | 补画并按 `isTagOn` 上高亮 | 已修复 验证 |
| 80 | `render.js` `drawMini` | 迷你条上「关闭/最小化/退出」全被绑成 `compact`，点了像失灵 | 动作名一律写死 | 分别映射 `compact` / `minwin` / `exit` | 已修复 |
| 81 | `render.js` `drawMiniLyricStrip` | 歌词条用魔法比 `7.9` 算宽、不裁剪，宽时不盖住邻窗、窄时糊出边界 | 无 clip、宽度无上下限 | clamp 宽度 + `ctx.clip()`；不再当独立面板 | 已修复 |
| 82 | `render.js` `drawSlider` | 滑块 hover/drag 三态不区分，鼠标按下没反馈 | 只传两态 | 增加 `sliderState`（hover=1/drag=2） | 已修复 |
| 83 | `render.js` `drawSlider` | 滑块边缘 1px 点不中 | 热区严格等于图形框 | 四边各扩 3px | 已修复 |
| 84 | `render.js` `drawPlaylist` | 行循环里反复 `image('selected')`，144 行时明显掉帧 | 每次查表 | 提到行循环外 | 已修复 |
| 85 | `render.js` `playlistScrollbar` | 滚动条比例与可视行数口径不一致，滑块长度乱跳 | 一处用 `gridCount` 一处用可见行 | 统一传 `rowsVisible` 并夹紧 | 已修复 |
| 86 | `render.js` `playlistScrollbar` | 拖动滚动条时滑块不进入按下态 | 用 `pointer.dragging` 判断 | 改判 `drag.kind==='thumb'` | 已修复 |

## 六、右键菜单与快捷键（engine.js）15 条

| # | 位置 | 问题（症状） | 根因 | 修法 | 状态 |
|---|---|---|---|---|---|
| 87 | `engine.js` `onMenuDown` | 菜单滚动后点到的行不对（点第 12 行触发第 3 行） | 用未加滚动的行索引 | 改用 `measureMenu().rows[index]` | 已修复 |
| 88 | `engine.js` `rowIndexAt` | 点击菜单标题行返回 null，点上去无反应 | 对 head 行直接 return null | head 行返回其索引，由上层跳过执行 | 已修复 |
| 89 | `engine.js` `measureMenu` | 菜单超过屏幕高度后下半部分点不到 | 无滚动 | 超高时按行滚动，算出 `maxScroll` | 已修复 验证 |
| 90 | `engine.js` `menuWheel` | 滚轮在菜单上无效，滚到皮肤页也不翻页 | 未处理 | 支持滚动 + 皮肤页翻页 | 已修复 验证 |
| 91 | `engine.js` `skinRows` | 皮肤列表翻页后标题与内容不一致 | 页码没进菜单状态 | 引入 `menu.page`，翻页与标题同源 | 已修复 |
| 92 | `engine.js` `openMenu` | 菜单贴着窗口右/下边缘时被裁 | 无边界翻转 | `clampMenu` 越界翻到另一侧 | 已修复 |
| 93 | `engine.js` `onMenuDown` | 点菜单外部没关闭菜单 | 无 outside click 处理 | 判断命中区域外则 `closeMenu` | 已修复 |
| 94 | `engine.js` `closeMenu` | 菜单对象丢了但遮罩还在，整页点不动 | 只清 `menu` | 兜底移除 `menuLayer` 的 `on` 并清画布 | 已加固 |
| 95 | `engine.js` `init` | 上次残留的菜单遮罩叠在页面上 | 未清理 | init 时移除所有 `.player-menu-layer` | 已修复 |
| 96 | `engine.js` `bindKeys` | 重开播放器后按空格会暂停两次 | 全局监听直挂 window，销毁不摘 | 全部走 `listen()` 统一回收 | 已修复 验证 |
| 97 | `engine.js` `bindKeys` | 输入框里打空格也会暂停播放 | 未判断 `contentEditable` | 判断可编辑目标直接放行 | 已修复 |
| 98 | `engine.js` `bindKeys` | 按住键自动连发，音量一路飙到底 | 未判断 `e.repeat` | 忽略 repeat | 已修复 |
| 99 | `engine.js` `bindKeys` | 菜单打开时方向键/回车既滚列表又走菜单 | 未分流 | 菜单态优先走菜单导航 | 已修复 |
| 100 | `engine.js` `bindKeys` | 缺少 Ctrl+Q / Delete 等常用键 | 未实现 | 补 Ctrl+Q（退出）、Delete（移除选中） | 已修复 |
| 101 | `engine.js` `bindPointer`/`bindDrop` | 每次开关窗口都在 window 上多叠一套监听，拖动互相抢 | 直接 `addEventListener` | 改由 `listen()` 注册，`destroy()` 统一摘除 | 已修复 验证 |

## 七、播放列表、文件与 URL（engine.js）14 条

| # | 位置 | 问题（症状） | 根因 | 修法 | 状态 |
|---|---|---|---|---|---|
| 102 | `engine.js` `addFiles` | 拖入音频+同名 lrc 时，lrc 先到后到导致歌词绑不上 | 顺序依赖 | 先建 lrc 索引再匹配，lrc 先到也能补挂 | 已修复 |
| 103 | `engine.js` `addFiles` | 只拖 lrc 时什么都不发生 | lrc 被当非音频丢弃 | lrc-only 也入队并刷新歌词 | 已修复 |
| 104 | `engine.js` `addFiles` | 同一文件重复拖入出现两条 | 无去重 | 按 `name+size` 去重 | 已修复 |
| 105 | `engine.js` `addFiles` | 一次拖 2000 个文件卡死 | 无上限 | 上限 500 首并提示 | 已修复 |
| 106 | `engine.js` ObjectURL | 移除曲目后 ObjectURL 不回收，内存持续上涨 | 无人 `revokeObjectURL` | 统一 `objectUrls` 集合，移除/清空/销毁时回收 | 已修复 验证 |
| 107 | `engine.js` `readEntry` | 深层目录拖入只读第一层 | 未递归 | 递归读 `FileSystemDirectoryEntry` | 已修复 |
| 108 | `engine.js` `removeSelected`/`clearTracks` | 增删改后刷新页面列表复原 | 只改内存 | 落盘 `serverTracks` + 重置 `trackSeq` | 已修复 |
| 109 | `engine.js` `sortTracks` | 排序后当前播放曲目错位（`currentIndex` 不跟随） | 只重排数组 | 按 track id 重映射 `currentIndex` | 已修复 |
| 110 | `engine.js` `shuffleTracks` | 随机排序后当前曲目变成别的歌 | 同上 | 同上 | 已修复 |
| 111 | `engine.js` `addUrlTrack` | 重复添加同一 URL 出现多条 | 无去重 | 去重 + probe 时长 | 已修复 |
| 112 | `engine.js` `loadServerTracks` | 服务端返回坏 URL（非 `/media/`）也照单全收，播放时 404 | 未校验 | 校验 `url` 前缀，非法项丢弃并提示 | 已加固 |
| 113 | `engine.js` `AUDIO_RE` | 服务端列出 `.wma/.ape` 但前端当非音频丢弃 | 前后端正则口径不一致 | 前端正则补齐 `wma/ape/aiff/oga` | 已修复 |
| 114 | `engine.js` `onWheel` | 列表滚轮滚不动（`scroll` 与皮肤页翻页共用同一个事件） | 面板与皮肤页抢事件 | 只在 player/mini 上折音量，列表用 `listScrollMax()` 行滚动 | 已修复 验证 |
| 115 | `engine.js` `onWheel` | 触控板/高精度滚轮一格跳半屏 | 忽略 `deltaMode` | 折算 `deltaMode`（行/页 → 像素） | 已修复 |

## 八、持久化与状态（engine.js）10 条

| # | 位置 | 问题（症状） | 根因 | 修法 | 状态 |
|---|---|---|---|---|---|
| 116 | `engine.js` `persist` | 音量/静音/EQ/歌词偏移/置顶/桌面歌词全部不保存，重开归零 | 存档字段缺一半 | 全部写入 `qy-web-player-v2`，`init` 对称恢复 | 已修复 验证 |
| 117 | `engine.js` 各滑杆 | 每拖一次滚轮就同步写一次 localStorage，拖动时明显卡顿 | 直接 `persist()` | 改为 `persistSoon()`（300ms 合并） | 已修复 |
| 118 | `engine.js` `state.onTop` | 置顶开关只改 `state`，从不真正置顶 | 外壳无原生置顶，没人调 `setOnTop` | `applyOnTop()` → `opts.setOnTop`，用最高 z-index + `window:focus` 重新抬高 | 已修复 验证 |
| 119 | `index.js` `open` | 关闭窗口只 `setVisible(false)`，rAF/定时器/监听/音频全留着 | 没有 destroy 收尾 | `onClose` → `engine.destroy()`，并清 `offTopFocus` | 已修复 验证 |
| 120 | `engine.js` `destroy` | 关闭后 localStorage 仍被后台循环写 | 循环未停 | `destroy` 停 rAF/interval/所有 disposer | 已修复 验证 |
| 121 | `engine.js` `ensureTicker` | 某些路径下会起第二个 ticker，渲染帧率翻倍 | 无幂等 | ticker 幂等 + `destroy` 清理 | 已修复 |
| 122 | `engine.js` `loop` | 暂停时也 60fps 全量重画，笔记本风扇起飞 | 固定 60fps | 空闲降到约 20fps，播放/拖动/菜单才逐帧 | 已修复 |
| 123 | `engine.js` `loop` | 单帧渲染异常让整条 rAF 链断掉，之后一直白屏 | 无 try/catch | 捕获并记录 `_renderError`，循环继续 | 已加固 |
| 124 | `engine.js` `publishDebug` | `?debug=1` 下每帧写十几个 `data-*`，调试模式自己成了瓶颈 | 60fps 全量写 | 100ms 节流 | 已修复 |
| 125 | `engine.js` `index.js` `init` | 初始化抛错留下一个空白窗口，用户以为程序坏了 | 无 try/catch | 捕获 → toast 原因 → 1.2s 后关窗 | 已修复 |

## 九、皮肤模型与素材（model.js / index.html / xp.css）8 条

| # | 位置 | 问题（症状） | 根因 | 修法 | 状态 |
|---|---|---|---|---|---|
| 126 | `model.js` `SkinModel.load` | 服务端卡住时播放器初始化无限挂起，窗口一片空白 | fetch 无超时 | 8s `AbortController` + 非 JSON 明确报错 | 已加固 |
| 127 | `model.js` `loadImage` | 大皮肤偶发 500 后整场缺图，只能刷新 | 失败结果永久缓存 | 失败重试 1 次，仍失败才记 null | 已修复 |
| 128 | `model.js` `loadImage` | 0 尺寸图被当成成功，绘制时 `drawImage` 抛错 | 未校验 `naturalWidth` | 零尺寸当失败处理 | 已加固 |
| 129 | `model.js` `assetUrl` | 每换一套皮肤都打出一堆 404（`playlist_selected.bmp` / `eq_fill.bmp` / `icon.ico`），每个还请求两次 | 没登记的素材也硬拼 URL | 未登记先做状态后缀回退（`_selected`→本体），仍无则不请求 | 已修复 验证 |
| 130 | `model.js` `rgba` | 颜色缺项时 `Math.round(undefined)`→NaN，canvas 整条 fillStyle 被丢弃（整块面板消失） | 未做数值兜底 | `Number(x)||0` | 已加固 |
| 131 | `model.js` `hexOf`/`nativeSize` | 死代码，且几何与 `engine.nativeSize` 两套口径 | 历史残留 | 删除，几何统一由引擎算 | 已修复 |
| 132 | `model.js` `frameCount` | 20×5 的小图标被切成四根 5px 竖条 | 只看宽能否被 4 整除 | 追加「单帧 ≥6px」判据 | 已修复 |
| 133 | `xp.css` `.desktop-lyric` | 桌面歌词 `z-index:5`，只要开着一个窗口就永远被盖住；译文不显示 | 层级低于窗口层（900），且只写一行 | 提到 985，拆成原文/译文两行，`pointer-events:none` 不挡点击 | 已修复 验证 |

## 十、服务端（server/index.js）10 条

| # | 位置 | 问题（症状） | 根因 | 修法 | 状态 |
|---|---|---|---|---|---|
| 134 | `server/index.js` `/media/*` | `path.join` + `startsWith` 前缀判断可被绕过（同前缀兄弟目录 / `%2e%2e` 编码穿越） | 前缀比较不是路径包含判断 | 统一 `insideDir()`：`path.resolve` 后按 `base + sep` 比较 | 已修复 验证 |
| 135 | `server/index.js` 静态资源 | 同上，`/../server/index.js` 这类路径 | 同上 | 同上 | 已修复 验证 |
| 136 | `server/index.js` 请求入口 | `/%zz` 这类畸形转义让 `decodeURIComponent` 抛异常，异常逃出 async 回调 → 请求永久挂起 | 解码在 try 之外 | 解码进 try，失败返回 400 | 已修复 |
| 137 | `server/index.js` `serveMedia` | `Range: bytes=100-50` 返回 200 整首，播放器解码错乱 | 只校验 `end` 上界 | `end < start` 也返回 416 | 已修复 验证 |
| 138 | `server/index.js` `serveMedia` | HEAD 请求带响应体，部分代理下连接挂住 | 未区分方法 | HEAD 只写头 | 已修复 验证 |
| 139 | `server/index.js` `serveStatic` | 静态文件流错误未处理，进程可能因未捕获 error 崩溃 | `createReadStream` 无 error 监听 | 监听并 `res.destroy()` | 已加固 |
| 140 | `server/index.js` `listMusic` | 每个请求都同步 `statSync` 全目录，曲库一大就卡 | 无缓存 | 按「目录 mtime + 条目数」缓存 | 已修复 |
| 141 | `server/index.js` `AUDIO_EXT` | 与前端正则不一致（无 `oga/aiff/ape`），出现「列出来但打不开/能打开但列不出」 | 两处各写一份枚举 | 两侧补齐同一组扩展名 | 已修复 |
| 142 | `server/index.js` `MIME` | `.opus/.webp/.woff2` 等没有 MIME，浏览器按 `octet-stream` 处理 | 表缺项 | 补齐 | 已修复 |
| 143 | `server/index.js` `listen` | 端口被占时抛一串 EADDRINUSE 堆栈，用户看不懂 | 无 error 处理 | 打印中文提示并退出 | 已加固 |

## 十一、外壳联动与媒体集成（index.js / engine.js）5 条

| # | 位置 | 问题（症状） | 根因 | 修法 | 状态 |
|---|---|---|---|---|---|
| 144 | `index.js` `open` | 播放器窗口的 `minH=120` 让迷你条变成一条空条 | 沿用外壳默认下限 | `minW:120, minH:20` | 已修复 |
| 145 | `index.js` `open` | 播放器没有边框却给标题栏留了 44px，底部一条空白 | 未告知引擎 `frameless` | 传 `frameless`，`padH=0` | 已修复 |
| 146 | `index.js` `fit` | 首次打开窗口偏小/偏大，或跑出工作区 | 按固定 620×460 | 按皮肤面板包围盒算尺寸并居中偏上 | 已修复 验证 |
| 147 | `engine.js` `MediaSession` | 系统媒体键/耳机线控完全无效，锁屏看不到曲目 | 完全未接 | `syncMediaSession` + `bindMediaSession`（播放/暂停/上一首/下一首/seek） | 已修复 验证 |
| 148 | `engine.js` `deskLyric` | 桌面歌词只在面板里更新，桌面歌词浮层不跟随播放 | 只在 `loop` 末尾刷新且无译文 | `updateDeskLyric` 带文本缓存 + 译文行，随 `loop` 刷新 | 已修复 验证 |

---

## 回归结果（改后）

| 项目 | 结果 |
|---|---|
| 载入 `/ ?debug=1` | 通过，`window.__player` 就绪，`lyricLines=6` |
| 歌词索引 | 播放后 `lyricIndex` 由 -1 → 0 → 1 → 3（seek 后），偏移 ±1.2s 立即生效 |
| 时长/进度 | `duration=12`（探测生效，不再是 0） |
| 音量/静音 | `setVolume(0)` → `muted=true, elVolume=0`；`setVolume(50)` → 解除静音；滚轮 50→52 |
| 面板开合 | 点按钮后窗口自动 330 ↔ 495，面板不再被裁 |
| 迷你模式 | 进入 268×165，退出恢复 |
| 右键菜单 | 24 行、`maxScroll` 正确、滚动与关闭正常 |
| 拖动 | 按住面板空白拖动，窗口位移生效，`positions` 与 `panels` 始终一致 |
| 皮肤抽样 | 12/143 套加载+渲染无异常（`_Blue Dawn`、`开心大不同`、`雅`、`Blue Fantasy`、`Green Ghost`…） |
| 键盘 | 空格播放/暂停切换正确（不重复触发） |
| 桌面歌词 | 开关正常，节点带原文/译文两行，不再被窗口盖住 |
| MediaSession | `metadata.title` 有值，`playbackState` 随播放状态变化 |
| 持久化 | 存档含 `volume/muted/eqBands/preamp/balance/surround/activePreset/lyricOffset/onTop/deskLyric` |
| 关闭 | `destroyed=true`，`ctx=none`，`raf=0`，监听器清零 |
| 重开 | 无叠加、无重复监听，曲目与皮肤恢复正常 |
| 控制台 | **0 条 error、0 条失败请求**（改前有多套皮肤的素材 404） |

回归脚本：`tools/_cdp.js`（`node tools/_cdp.js`，走 `--remote-debugging-pipe`，截图落在 `.audit-shots/`）。

## 已知限制（未列入问题清单，属产品取舍）

1. 无头环境里 `AudioContext` 拿不到真实音频输出，频谱柱在回归截图里基本为 0；真实浏览器有音频设备时正常。
2. 皮肤里本来就缺的素材（个别皮肤的 `icon.ico`、`eq_fill.bmp`）现在直接跳过不请求，对应位置按皮肤配色兜底，不再显示缺图。
3. 桌面歌词目前是只读浮层（`pointer-events:none`），不支持拖动和字号调整——千千静听客户端是可拖的独立窗口，这部分属于功能扩展，不在本次「实现完整度」范围内。
