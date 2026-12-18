# 补齐记录：把审计里点名的怀旧应用都做出来

对应文档：`docs/missing-apps-audit.md`（缺口清单）。本文记录这一轮到底补了什么、怎么触发、还有哪些没做。

## 一、新增程序（36 个 app id）

### 游戏（`public/js/apps/cards.js` + 四个游戏 + 弹球）
| id | 名称 | 玩法要点 |
| --- | --- | --- |
| `solitaire` | 纸牌 | 发牌、点牌堆三张一发、拖拽移动、双击自动上收牌区、得分/时间/步数 |
| `freecell` | 空当接龙 | 4 个自由单元 + 4 个收牌区、点选移动或双击自动、撤销、选局号（1–1000000） |
| `spider` | 蜘蛛纸牌 | 一/两/四花色、发 10 列、同花顺自动收走、可撤销 |
| `hearts` | 红心大战 | 传三张、跟花色、红心破、全收 26 分 |
| `pinball` | 三维弹球 | 无头物理（重力+挡板+缓冲器）、3 球、得分 |

### 系统
| id | 名称 | 说明 |
| --- | --- | --- |
| `taskmgr` | 任务管理器 | 应用程序/进程/性能/联网/用户 5 个选项卡，CPU、内存曲线，结束进程真能关窗口 |
| `controlpanel` | 控制面板 | 9 个分类 24 个项目，全部能 launch 到对应 applet |
| `search` | 搜索 | 真的遍历虚拟文件系统（文件名 + 文件内容），双击结果可直接打开 |
| `mynetwork` | 我的网络位置 | WORKGROUP 下 4 台 2001 年的机器 |
| `addremove` | 添加或删除程序 | 10 个「已安装程序」，删除时提示文件正在使用 |
| `devicemgr` | 设备管理器 | 树形展开，2 个黄色感叹号设备 |
| `fonts` | 字体 | 13 个字体 + 选中预览 |
| `printers` | 打印机和传真 | 3 台打印机，其中一台永远在排队 |
| `useraccounts` | 用户账户 | 改图片/改密码/改名称 |
| `securitycenter` | 安全中心 | 防火墙、自动更新、病毒防护三行可点开关 |
| `winupdate` | Windows Update | 真的跑一遍进度条，最后「没有可用更新」 |
| `netconnections` | 网络连接 | 本地连接 / 1394 连接，双击看状态 |
| `inetoptions` | Internet 选项 | 7 个选项卡，主页地址可改 |
| `mouseprops` | 鼠标 属性 | 换指针方案（真的改桌面 cursor）、双击测试区 |
| `keyboardprops` | 键盘 属性 | 重复延迟/重复率/闪烁频率 |
| `folderoptions` | 文件夹选项 | 任务窗格、单击/双击打开 |
| `taskbarprops` | 任务栏属性 | 锁定/自动隐藏/显示时钟 |
| `speechprops` | 语音 属性 | 接了浏览器 SpeechSynthesis，真的能念出来 |
| `admtools` | 管理工具 | 任务管理器/事件查看器/服务/性能/计算机管理 |
| `diskcleanup` | 磁盘清理 | 扫描进度 + 可释放空间明细 |
| `eventviewer` `services` `perfmon` `compmgmt` | 事件查看器 / 服务 / 性能 / 计算机管理 | 列表可点；性能是实时折线图 |

### 应用
| id | 名称 | 说明 |
| --- | --- | --- |
| `wordpad` | 写字板 | contenteditable + 字体/字号/粗斜下划线/颜色/对齐/列表/撤销，字数行数统计，存到 localStorage |
| `volctrl` | 音量控制 | 6 路混音器，主音量会记到 localStorage，托盘图标跟着变 |
| `soundrec` | 录音机 | 有麦克风权限就真录（MediaRecorder），没权限退化成演示波形 |
| `outlook` | Outlook Express | 5 封 2001 年的邮件、预览窗格、写新邮件会进发件箱 |
| `messenger` | Windows Messenger | 登录页 → 联系人分组 → 双击开聊天窗口，联系人会自动回话 |
| `wmp9` | Windows Media Player 9 | 深色皮肤 + 可视化 + 播放列表 + 进度/跳转（无声演示） |
| `moviemaker` | Windows Movie Maker | 收藏夹拖到时间轴、双击删除、按时间轴自动播放 |

## 二、改造的既有模块
- `apps/displayprops.js`：从只有「桌面」可用，补齐 **主题 / 桌面 / 屏幕保护程序 / 外观 / 设置** 五个选项卡。
  - 主题：Luna 蓝、橄榄绿、银色、Windows 经典 —— 直接改 `--xp-title/--xp-taskbar/--xp-tray/--xp-select`，任务栏与所有窗口标题栏同步换色。
  - 屏幕保护程序：三维文字 / 飞越星空 / 字幕 / 神秘，可预览（全屏，动鼠标退出），并带「等待 N 分钟」空闲自动启动。
- `shell/taskbar.js`：托盘音量图标单击打开音量控制、双击静音；网络图标打开「本地连接 状态」。
- `shell/startmenu.js`：所有程序拆成 附件 / 通讯 / 游戏 / 系统工具 四组，注销改为进欢迎屏幕。
- `shell/desktop.js`：桌面新增 我的网络位置、Outlook Express、控制面板。
- `shell/fs.js`：WINDOWS 与 Program Files 里补了 write.exe / taskmgr.exe / control.exe / sndrec32.exe / sndvol32.exe / msimn.exe / msmsgs.exe / moviemk.exe，资源管理器与搜索都能找到。
- `shell/registry.js`：36 个新 id 全部注册；「运行」认得 write、msimn、msmsgs、wmplayer、moviemk、sndrec32、sndvol32、taskmgr、control、bsod 等老命令。
- 新增 `shell/session.js`：**欢迎屏幕**、**Windows 安全面板（Ctrl+Alt+Del）**、**蓝屏彩蛋**（运行 `bsod`）。
- 快捷键：`Ctrl+Alt+Del` 安全面板、`Ctrl+Shift+Esc` 任务管理器。
- 新增 `css/apps-more.css`（约 320 行）：以上所有程序的样式。

## 三、第二轮补做：回收站真实数据流（已完成）

- `shell/fs.js`：新增 `moveToRecycle / restoreFromRecycle / emptyRecycle / deleteFromRecycle / recycleEntries / recycleCount`。
  删除时记录 `item.originalParent` 与原路径，`deletedAt` 记删除时间；每次变更 `bus.emit('fs:change')`。
  预置两个「早先删掉」的文件，第一次打开回收站不是空的。
- `apps/explorer.js`：回收站里工具栏换成「还原 / 清空」，右键菜单与「文件」菜单按所在位置切换；
  每项下面多一行灰字「原位置」，过长自动省略号；监听 `fs:change` 自动重绘，关闭窗口时解绑。
- `shell/desktop.js`：桌面回收站图标随数量在 `recycle-empty` / `recycle-full` 之间切换，名字显示「回收站 (N)」。
- 实测链路：在我的文档删掉文件 → 我的文档少一项、桌面变「回收站 (3)」；打开回收站可见三项与原位置；
  还原一项 → 计数回落、文件回到我的文档；清空 → 弹确认框 → 显示「回收站是空的」、图标回到「回收站」。
- 顺手补了唯一缺失的图标 `public/icons/xp/{16,32,48,256}/add-remove.png`（此前首屏稳定 4 条 404，现在控制台零报错）。
- 截图：`docs/screenshots/recycle-bin.png`。

## 四、还没做的（下一轮候选）
1. Internet Explorer 的历史/收藏夹面板与「脱机工作」。
2. 我的电脑里驱动器属性（磁盘配额、碎片整理）。
3. 画图的打开/保存到虚拟文件系统（现在只在内存里）。
4. 音乐播放器的可视化接真频谱（现在 WMP9 是装饰性动画）。
