# 千音爱听 Web 版 · 皮肤 XML 读取审计

审计对象：`QYMusic/web-music`（网页版播放器）+ `QYMusic/src`（Windows 客户端与 mac 版，作为参考实现）
样本：`web-music/server/skins` 下 143 个 `.skn` 全部可解析，其中 7 套带 `.skn.xml` 清单
方法：写脚本把 143 套皮肤里所有 XML 元素/属性做全量普查，再逐项对照网页版代码实际读了哪些、画了哪些

---

## 0. 结论速览

1. **窗体尺寸没按 XML 摆**（P0，76 套皮肤的 119 处窗口受影响）：网页版对带 `resize_rect` 的列表窗/歌词窗，用的是**九宫格源贴图尺寸**，而不是 `<xxx_window position>` 声明的窗体矩形。客户端 `NativePanelSize` 正好相反。最夸张的 `orange` 歌词窗只有 283×122（客户端 283×366）。
2. **迷你条漏画 6 类元素**（P0）：`icon`(115)、`visual`(48)、`volume`(23)、`playlist`(12)、`equalizer`(2)、`stereo`/`status`(3) 全部没画，迷你模式下没有音量条、没有频谱、没有"切回列表"按钮。
3. **`browser_window`（音乐窗）整段未实现**（P0，37 套）：`close/backward/forward/refresh/startup/linktxt/downloadbtn/minibtn` 一个都没渲染。
4. **受控清单里的 `*Visible` / `ListShowState` 没生效**（P0）：WMP10、orange 等内置皮肤声明"均衡器默认打开"，网页版永远按 `showEq:false` 起步。
5. **配色层漏读 4 个关键字段**（P1）：`Playlist.xml` 的 `color_number`(95)、`color_duration`(95)、`color_seltext`(1)、`color`(7)；`Visual.xml` 的 `textcolor`(51)、`font`(48)、`blurscopecolor`(94)、`spectrumtopcolor0`(5)；`lyric_window/mini_border` 的渐变边框(40) 也没实现。

---

## 1. 参考实现怎么读皮肤 XML

`.skn` 就是一个 zip，客户端全程在内存里解，不解压到磁盘（`src/skin.cpp` `BuildSkin`）。包里有四类配置：

| 文件 | 内容 | 客户端读取位置 |
| --- | --- | --- |
| `Skin.xml` | 6 个窗：`player_window` / `playlist_window` / `lyric_window` / `equalizer_window` / `mini_window` / `browser_window`。每窗 = 背景贴图 + `resize_rect` 九宫格 + `resize_tile` + `position`（窗体默认矩形）+ 子元素矩形表（按 tag 索引） | `skin.cpp:1094-1107` `ParseSkinPanel` |
| `Playlist.xml` / `Lyric.xml` / `Visual.xml` | 列表/歌词/频谱的配色与 LOGFONT 字体 | `skin.cpp:1000` 附近 `LoadExtraXmlColors` |
| `<皮肤名>.skn.xml` | 四窗默认矩形 + `EqualizerVisible`/`PlayListVisible`/`LyricVisible`/`ListShowState` | `skin.cpp:1072-1092` |
| 根节点属性 | `transparent_color` 抠色（默认洋红） | `skin.cpp:1063-1068` |

**尺寸规则（关键，`app.cpp:3101 NativePanelSize`）**：清单矩形 → `Skin.xml` 窗口标签自己的 `position` → 贴图尺寸。并且在用 `position` 之前有一道"写坏保护"：声明宽/高不到贴图宽/高的 1/3 就判定矩形写错（`~TimesTrain` 的 `position="0,73,10,205"`），退回贴图尺寸。客户端注释写得很直接：

> `<playlist_window position="0,157,327,381">` 就是"列表窗默认 327×224"，只按 `playlist_skin.bmp` 的 327×124 算会矮一半。

**素材索引规则**：客户端按**文件名词干**索引（`skin->Image(L"scrollbar_bar")`），所以 `<scrollbar bar_image="...">` 这类元素属性 Windows 版并不真读；**mac 版（`mac_app.mm:5393/5661`）才按 XML 读 `buttons_image / thumb_image / bar_image`**。这解释了为什么 `<scrollbar>` 元素被 125 套皮肤声明却几乎没人用：名字不叫 `scrollbar_bar.bmp` 的皮肤就落空。

**贴图回退**：XML 里的 `image` 缺失/解不出时，客户端退回 `player_skin.bmp` / `playlist_skin.bmp` / `lyric_skin.bmp` / `eq_skin.bmp` / `mini-player.bmp` / `browser_skin.bmp|skn_bro.bmp`（`skin.cpp:1110-1119`）。

---

## 2. Web 版现在的管线

```
server/lib/skin.js  ──  .skn → JSON（panels / colors / windowRects / assets）
        ↓
public/js/apps/player/model.js   ── 取皮肤、算素材 URL、切帧规则
        ↓
public/js/apps/player/engine.js  ── 面板尺寸/摆位/命中/拖动
        ↓
public/js/apps/player/render.js  ── 逐窗绘制
```

解析层（`skin.js:201 parsePanel`）本来已经把**每个元素的全部属性**原样存进 `elements[tag].attrs`，也就是说属性并没有在服务端被丢掉——**绝大多数遗漏发生在"读到了但没人用"和"渲染器只认固定 tag 名"这一层**。

---

## 3. 遗漏清单

### P0：直接影响窗口大小与可用性

| 配置 | 声明量 | 网页版 | 客户端 | 后果 |
| --- | --- | --- | --- | --- |
| `<xxx_window position>`（窗体默认矩形） | `playlist_window` 143、`lyric_window` 143、`equalizer_window` 131 | 有 `resize_rect` 时改用贴图尺寸（`engine.js:293-295`） | `NativePanelSize` 优先用它 | **76 套皮肤 119 处尺寸偏差**，列表窗矮一半、歌词窗被压扁 |
| `<mini_window>` 的 `icon` / `visual` / `volume` / `playlist` / `equalizer` / `stereo` / `status` | 115 / 48 / 23 / 12 / 2 / 2 / 1 | 都不画（`render.js:1345 drawMini`） | 部分画 | 迷你模式缺音量、缺频谱、缺切列表按钮 |
| `<browser_window>` 整段 | 37 套（各按钮 36、`minibtn` 24、`downloadbtn` 25） | 完全不实现 | 有音乐窗 | 点"音乐窗"按钮没有对应窗口 |
| `.skn.xml` 的 `EqualizerVisible` / `PlayListVisible` / `LyricVisible` / `ListShowState` | 7 套内置皮肤 | 未读（`engine.js` 里 `showEq:false` 写死） | `skin.cpp:1089-1091` 真读 | 切到 WMP10/orange 时窗口初始状态不对 |

### P1：配色与视觉细节

| 配置 | 声明量 | 网页版 | 客户端 | 后果 |
| --- | --- | --- | --- | --- |
| `Playlist.xml color_number` | 95 | 未读，序号列用 `color_text` | 未读（用用户配色） | 序号列本该比标题淡一档，现在同色 |
| `Playlist.xml color_duration` | 95 | 未读，时长列用 `color_text` | 未读 | 时长列同上 |
| `Playlist.xml color_seltext` / `color` | 1 / 7 | 未读 | 未读 | 选中行文字色丢失 |
| `lyric_window/mini_border left_top_color/right_bottom_color` | 40 | 未实现（画一条白色 12% 线替代） | 未读 | 歌词区边框渐变缺失 |
| `Visual.xml textcolor` / `font` | 51 / 48 | 未读 | 读了（`textcolor`） | 频谱区文字色/字体不对 |
| `Visual.xml blurscopecolor` | 94（全量） | 未读 | 读了 | 模糊光晕颜色用的是自定义色而不是皮肤色 |
| `Visual.xml spectrumtopcolor0` | 5 | 未读 | 未读 | 第二套频谱配色取不到 |
| 窗口级 `transparent_color` | `browser_window` 34、`playlist_window` 1、`mini_window` 1 | 只认根节点 | 只认根节点 | 逐窗抠色失效 |
| `equalizer_window eeq_interval`（皮肤原版拼写错误） | 3 | 只认 `eq_interval` | 只认 `eq_interval` | 这 3 套 EQ 推子间距重叠 |

### P2：单项/少数皮肤

| 配置 | 声明量 | 说明 |
| --- | --- | --- |
| 图标条切帧阈值 | 23 处（`button.bmp 20x5`、`mini_1.bmp` 等 8 种） | 网页版 `w%4==0 && w>=8` 即判 4 帧，客户端要求 `w/4>=6`（`skin.cpp:476`）。20×5 的贴图被切成 5px 竖条 |
| `icon="*.ico"` | 68 处 | 服务端只解 PNG/BMP，`.ico` 一律 404 → 播放器画内置音符 |
| `<scrollbar bar_image/thumb_image/buttons_image/align/thumb_resize_center>` | 125 套，其中 **15 套素材名与写死词干不符** | 网页版写死 `scrollbar_bar.bmp`（`render.js:971-973`）。`TTP Classic` 声明的是 `scrollbar_bar1.bmp`+`thumb.bmp`，于是列表滚动条用了另一张图（`scrollbar_bar.bmp` 在这套里是别的用途） |
| `toolbar hot_image` | 71 | 只用白色叠加代替悬浮/按下态贴图 |
| `playlist splitter_bar_image` / `splitter_arrow_image` | 7 | 左右分栏分隔条不画 |
| `playlist static_tip`（含 `color/font_size/bkgnd/align`） | 3 | 空列表提示语直接不画 |
| `player_window toolbar` / `play_mini` / `pause_mini` / `login` / `login_name` / `vip_gray/gold/white` | 3 / 1 / 1 / 2 / 2 / 2·1·1 | 未绘制 |
| `equalizer_window title` | 10（9 带图） | EQ 标题牌没画 |
| `playlist/lyric/equalizer icon` | 1 / 2 / 1 | 子窗图标没画 |
| `title0` / `open0` / `lyric0` 别名 | 2 / 2 / 2 | `close0`、`ontop0` 已在 `skin.js:parsePanel` 里做了别名，剩下这几个没做 |
| `playlist_window hilight` | 33 | 未读（客户端也没读） |
| `lyric_window position0` / `resize_rect0` | 2 | 未读，那 2 套歌词窗尺寸不对 |
| `info/stereo/status bkgnd` | 36 / 23 / 22 | 未读；网页版改用"取贴图底色再算对比色"，方向更稳，但皮肤声明的底色被忽略 |
| `led color` / `led algin`(笔误) | 2 / 4 | 未读 |
| `stereo/status color2`、`info clolor`(笔误)、`mini icon icon1`、`play/pause position2/image2` | 各 1 | 未读 |
| `flash_mode / frame_count / frame_interval`（全元素光效） | 1 套皮肤 | 未读（客户端也未读） |
| 同名 tag 重复声明 | 如 `070209151316z` 有 2 个 `<visual>` | 服务端保留**第一个**（`skin.js:parsePanel`），客户端按覆盖保留**最后一个** |
| 声明了但包里没有的素材 | `open.bmp` 7、`ontop.bmp` 6、`stop.bmp` 5、`mute.bmp` 3 … | 静默跳过，按钮整颗消失；客户端有内置兜底 |

---

## 4. 三个 P0 的证据

### 4.1 窗体尺寸（最大一处）

`engine.js:277-280` 的注释写的是对的（"贴图尺寸只是九宫格的源尺寸，不能直接当窗宽窗高"），但紧接着 291-295 行又反过来了：

```js
// 可拉伸窗口（带 resize 九宫格）：declared 是皮肤大图里那一格的尺寸（268x165），
// 不是窗口高度。照它摆会把播放列表/歌词窗拉出几十像素空白，默认尺寸取贴图本身。
if (layout.resize && bw > 0 && bh > 0) {
  return { w: bw, h: bh };
}
```

这和 `app.cpp:3122-3123` 的结论直接冲突（客户端明确说"只按 327×124 算会矮一半"）。全量比对后 119 处不一致，节选：

| 皮肤 | 窗 | 网页版 | 客户端 |
| --- | --- | --- | --- |
| orange | lyric | 283×122 | 283×366 |
| TTP Classic | playlist | 327×124 | 327×224 |
| Let's Seven | playlist / lyric | 322×156 / 322×156 | 322×235 / 322×202 |
| HiFi | lyric | 157×34 | 261×116 |
| Classic | playlist / lyric | 268×90 / 268×60 | 268×165 / 268×165 |
| 开心大不同 | lyric | 284×143 | 287×347 |
| 顽皮 | lyric | 275×116 | 275×348 |
| Thebes | playlist / lyric | 287×114 / 287×82 | 287×235 / 287×202 |
| 080117143340z | playlist | 347×133 | 694×160 |

修法：删掉 `engine.js:293-295` 这个分支（保留 296 行往后的 `declared` + 1/3 保护），即与客户端逻辑完全一致。**一行改动，覆盖 76 套皮肤。**

> 注意：因为只有 7 套带 `.skn.xml`，其余 136 套全部走 `Skin.xml` 的 `position`，所以这条路径才是主路径。

### 4.2 迷你条漏画

`render.js:1345-1393 drawMini` 只画了 `prev/play/pause/next/stop/open/mute/minimode/minimize/exit/close/lyric + led + info + progress`。而 119 套皮肤在 `mini_window` 里声明了：`icon`(115)、`visual`(48)、`volume`(23)、`playlist`(12)、`equalizer`(2)、`stereo`(2)、`status`(1)、`browser`(1)。也就是说 23 套迷你条上那个音量推子完全没渲染，却仍占着皮肤图上的位置。

### 4.3 音乐窗未实现 + 清单显隐未读

`browser_window` 在服务端已经解析进 `windows.browser`（含 6 个按钮的矩形和 `browser` 内容区），但 `engine.js`/`render.js` 从未引用；`windowRects.visible`（`parseManifest` 已经产出）也没有任何消费方，切肤时 `showEq/showPlaylist` 用的还是入口处写死的默认值。

---

## 5. 建议修复顺序

| 优先级 | 改动点 | 文件 | 成本 |
| --- | --- | --- | --- |
| 1 | 删掉 `nativeSize` 里的 `layout.resize` 早退分支 | `engine.js:291-295` | 6 行 |
| 2 | `mini` 补画 `icon/visual/volume/playlist/equalizer/stereo/status`（`visual` 直接复用 `drawVisual`） | `render.js:drawMini` | ~60 行 |
| 3 | 读 `.skn.xml` 的 `*Visible` 作为初始显隐 | `engine.js:init/setSkin` | ~10 行 |
| 4 | 读 `color_number` / `color_duration` / `color_seltext` / `color`，序号列/时长列分开上色 | `skin.js:readColors` + `render.js:drawPlaylist` | ~15 行 |
| 5 | `mini_border` 渐变边框 + `Visual.xml textcolor/font/blurscopecolor` | `skin.js` + `render.js:drawLyric/drawVisual` | ~30 行 |
| 6 | `<scrollbar>` 元素驱动滚动条（含 `thumb_resize_center`、`align`、15 套命名不一致的皮肤） | `render.js:playlistScrollbar` | ~40 行 |
| 7 | 切帧阈值改 `w/4>=6`；`.ico` 支持（或至少识别并退回内置图标） | `model.js:217-238`、`skin.js:decodeImage` | 小 |
| 8 | 别名补全 `title0/open0/lyric0`；`eeq_interval` 兼容；窗口级 `transparent_color` | `skin.js:parsePanel` | 小 |
| 9 | 音乐窗 `browser_window` 整体实现 | 新 render 分支 | 大，建议单独立项 |

第 1、2、4、8 项都属于"读到了但没用"的低风险改动，改完立竿见影；第 9 项是功能缺失，不是配置漏读。

---

## 6. 附：可复跑的审计脚本

放在 `web-music/tools/`，全部只读皮肤包，不写任何文件：

| 脚本 | 作用 |
| --- | --- |
| `_scan_skin_xml.js` | 全量普查 Skin.xml / Playlist.xml / Lyric.xml / Visual.xml 的标签与属性出现次数（输出见 `_census.txt`） |
| `_scan_gaps.js` | 按现有渲染逻辑列出"声明了但没人画"的元素 + 引用缺失素材 + `.ico` 图标 |
| `_scan_size.js` | 逐套比对网页版与客户端给出的窗体尺寸 |
| `_scan_frames.js` | 找出会被误切成 4 帧的图标条 |
| `_scan_scrollbar.js` | 找出 `<scrollbar>` 素材名与写死词干不一致的皮肤 |
| `_dump_skin.js` / `_show_attr.js` / `_ls_pack.js` | 单套皮肤 XML/属性/包内文件速查 |

样例：`node tools/_scan_size.js`、`node tools/_scan_skin_xml.js`
