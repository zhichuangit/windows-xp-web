// 程序注册表：桌面图标、开始菜单、资源管理器都通过 launch() 打开程序。
import { runtime } from './runtime.js';
import { dialog, promptBox, alertBox } from './dialog.js';
import { ICONS } from './icons.js';
import { sanitizeSessionArgs, saveWindowSessionSoon } from './window-session.js';

const LOADERS = {
  player: () => import('../apps/player/index.js'),
  explorer: () => import('../apps/explorer.js'),
  notepad: () => import('../apps/notepad.js'),
  calculator: () => import('../apps/calculator.js'),
  minesweeper: () => import('../apps/minesweeper.js'),
  ie: () => import('../apps/ie.js'),
  sysprops: () => import('../apps/sysprops.js'),
  viewer: () => import('../apps/viewer.js'),
  cmd: () => import('../apps/cmd.js'),
  paint: () => import('../apps/paint.js'),
  help: () => import('../apps/help.js'),
  displayprops: () => import('../apps/displayprops.js'),
  solitaire: () => import('../apps/solitaire.js'),
  freecell: () => import('../apps/freecell.js'),
  spider: () => import('../apps/spider.js'),
  hearts: () => import('../apps/hearts.js'),
  pinball: () => import('../apps/pinball.js'),
  taskmgr: () => import('../apps/taskmgr.js'),
  controlpanel: () => import('../apps/controlpanel.js'),
  search: () => import('../apps/search.js'),
  mynetwork: () => import('../apps/mynetwork.js'),
  wordpad: () => import('../apps/extras.js').then((m) => ({ open: m.wordpad })),
  volctrl: () => import('../apps/extras.js').then((m) => ({ open: m.volctrl })),
  soundrec: () => import('../apps/extras.js').then((m) => ({ open: m.soundrec })),
  outlook: () => import('../apps/extras.js').then((m) => ({ open: m.outlook })),
  messenger: () => import('../apps/extras.js').then((m) => ({ open: m.messenger })),
  wmp9: () => import('../apps/extras.js').then((m) => ({ open: m.wmp9 })),
  moviemaker: () => import('../apps/extras.js').then((m) => ({ open: m.moviemaker })),

  // 控制面板里的一堆小程序窗口，统一放在 applets.js / misc.js
  addremove: () => import('../apps/applets.js').then((m) => ({ open: m.addRemove })),
  devicemgr: () => import('../apps/applets.js').then((m) => ({ open: m.devicemgr })),
  fonts: () => import('../apps/applets.js').then((m) => ({ open: m.fontsApp })),
  printers: () => import('../apps/applets.js').then((m) => ({ open: m.printers })),
  useraccounts: () => import('../apps/applets.js').then((m) => ({ open: m.userAccounts })),
  securitycenter: () => import('../apps/applets.js').then((m) => ({ open: m.securityCenter })),
  winupdate: () => import('../apps/applets.js').then((m) => ({ open: m.winUpdate })),
  netconnections: () => import('../apps/applets.js').then((m) => ({ open: m.netConnections })),
  inetoptions: () => import('../apps/applets.js').then((m) => ({ open: m.inetOptions })),
  mouseprops: () => import('../apps/applets.js').then((m) => ({ open: m.mouseProps })),
  keyboardprops: () => import('../apps/applets.js').then((m) => ({ open: m.keyboardProps })),
  folderoptions: () => import('../apps/applets.js').then((m) => ({ open: m.folderOptions })),
  taskbarprops: () => import('../apps/applets.js').then((m) => ({ open: m.taskbarProps })),
  speechprops: () => import('../apps/applets.js').then((m) => ({ open: m.speechProps })),
  admtools: () => import('../apps/applets.js').then((m) => ({ open: m.admTools })),
  diskcleanup: () => import('../apps/applets.js').then((m) => ({ open: m.diskCleanup })),
  eventviewer: () => import('../apps/misc.js').then((m) => ({ open: m.eventviewer })),
  services: () => import('../apps/misc.js').then((m) => ({ open: m.services })),
  perfmon: () => import('../apps/misc.js').then((m) => ({ open: m.perfmon })),
  compmgmt: () => import('../apps/misc.js').then((m) => ({ open: m.compmgmt })),
  qq2008: () => import('../apps/qq2008.js'),
  dnf: () => import('../apps/dnf.js'),
  cf: () => import('../apps/cf.js'),
};

export const APP_INFO = {
  player: { name: '千千静听', icon: 'ttplayer' },
  explorer: { name: '资源管理器', icon: 'folder' },
  notepad: { name: '记事本', icon: 'notepad' },
  calculator: { name: '计算器', icon: 'calculator' },
  minesweeper: { name: '扫雷', icon: 'minesweeper' },
  ie: { name: 'Internet Explorer', icon: 'ie' },
  sysprops: { name: '系统属性', icon: 'systemProperties' },
  viewer: { name: '图片和传真查看器', icon: 'pictureViewer' },
  cmd: { name: '命令提示符', icon: 'cmd' },
  paint: { name: '画图', icon: 'paint' },
  help: { name: '帮助和支持', icon: 'help' },
  displayprops: { name: '显示 属性', icon: 'displayProperties' },
  solitaire: { name: '纸牌', icon: 'solitaire' },
  freecell: { name: '空当接龙', icon: 'freecell' },
  spider: { name: '蜘蛛纸牌', icon: 'spider' },
  hearts: { name: '红心大战', icon: 'hearts' },
  pinball: { name: '三维弹球', icon: 'pinball' },
  taskmgr: { name: 'Windows 任务管理器', icon: 'taskManager' },
  controlpanel: { name: '控制面板', icon: 'controlPanel' },
  search: { name: '搜索', icon: 'search' },
  mynetwork: { name: '我的网络位置', icon: 'myNetwork' },
  wordpad: { name: '写字板', icon: 'wordpad' },
  volctrl: { name: '音量控制', icon: 'volume' },
  soundrec: { name: '录音机', icon: 'audioDevices' },
  outlook: { name: 'Outlook Express', icon: 'outlook' },
  messenger: { name: 'Windows Messenger', icon: 'messenger' },
  wmp9: { name: 'Windows Media Player', icon: 'wmp' },
  moviemaker: { name: 'Windows Movie Maker', icon: 'movieMaker' },
  addremove: { name: '添加或删除程序', icon: 'addRemove' },
  devicemgr: { name: '设备管理器', icon: 'systemProperties' },
  fonts: { name: '字体', icon: 'fonts' },
  printers: { name: '打印机和传真', icon: 'printers' },
  useraccounts: { name: '用户账户', icon: 'userAccounts' },
  securitycenter: { name: 'Windows 安全中心', icon: 'security' },
  winupdate: { name: 'Windows Update', icon: 'windowsUpdate' },
  netconnections: { name: '网络连接', icon: 'network' },
  inetoptions: { name: 'Internet 选项', icon: 'ie' },
  mouseprops: { name: '鼠标 属性', icon: 'mouse' },
  keyboardprops: { name: '键盘 属性', icon: 'keyboard' },
  folderoptions: { name: '文件夹选项', icon: 'folder' },
  taskbarprops: { name: '任务栏和「开始」菜单 属性', icon: 'programs' },
  speechprops: { name: '语音 属性', icon: 'audioDevices' },
  admtools: { name: '管理工具', icon: 'taskManager' },
  diskcleanup: { name: '磁盘清理', icon: 'driveLocal' },
  eventviewer: { name: '事件查看器', icon: 'systemProperties' },
  services: { name: '服务', icon: 'programs' },
  perfmon: { name: '性能', icon: 'systemProperties' },
  compmgmt: { name: '计算机管理', icon: 'driveLocal' },
  qq2008: { name: 'QQ2008', icon: 'qq2008' },
  dnf: { name: '地下城与勇士', icon: 'dnf' },
  cf: { name: '穿越火线', icon: 'cf' },
};

export async function launch(id, args = {}) {
  if (id === 'run') return runDialog();
  if (id === 'bsod') return import('./session.js').then((m) => m.bsod('这个错误是故意让人看见的。'));
  if (id === 'welcome') return import('./session.js').then((m) => m.showWelcome());
  if (id === 'lock') return import('./session.js').then((m) => m.showLock());
  if (id === 'datetime') {
    return dialog({
      title: '日期和时间 属性',
      message: `当前时间：${new Date().toLocaleString('zh-CN')}\n时区：北京、重庆、香港、乌鲁木齐 (GMT+08:00)\n\n这台电脑的时间由浏览器提供，改不了。`,
      icon: 'dateTime',
    });
  }
  const loader = LOADERS[id];
  if (!loader) {
    return alertBox(`找不到程序「${id}」。`, 'Windows', 'error');
  }
  try {
    const mod = await loader();
    const win = await mod.open(args);
    // 记下重新打开这个窗口所需的程序 id 与参数，供刷新后的桌面会话恢复使用。
    if (win && win.spec && !win.__restore) {
      win.__restore = { appId: id, args: sanitizeSessionArgs(args) };
    }
    // open() 是异步的：会话防抖存档可能早于 __restore 落定，这里补一次，避免新开的窗口没进存档。
    if (win && win.spec) saveWindowSessionSoon();
    return win;
  } catch (err) {
    console.error(err);
    return alertBox(`程序启动失败：${err.message}`, 'Windows', 'error');
  }
}

// 「运行」对话框：认得几个老命令，其它一律报错
async function runDialog() {
  const value = await promptBox('请键入程序、文件夹、文档或 Internet 资源的名称，Windows 将为您打开它。', '', '运行');
  if (value == null) return null;
  const cmd = value.trim().toLowerCase().replace(/\.exe$/, '');
  const map = {
    notepad: 'notepad', calc: 'calculator', mspaint: 'paint', explorer: 'explorer',
    iexplore: 'ie', winmine: 'minesweeper', cmd: 'cmd', control: 'controlpanel',
    sysdm: 'sysprops', 'qy': 'player', 'qymusic': 'player', taskmgr: 'taskmgr',
    sol: 'solitaire', freecell: 'freecell', spider: 'spider', msconfig: 'sysprops',
    write: 'wordpad', wordpad: 'wordpad', msimn: 'outlook', msmsgs: 'messenger',
    wmplayer: 'wmp9', moviemk: 'moviemaker', sndrec32: 'soundrec', sndvol32: 'volctrl',
    bsod: 'bsod', winver: 'sysprops', qq: 'qq2008', qq2008: 'qq2008', dnf: 'dnf', cf: 'cf', crossfire: 'cf',
  };
  if (map[cmd]) return launch(map[cmd], cmd === 'explorer' ? { id: 'my-computer' } : {});
  if (/^https?:/.test(cmd)) return launch('ie', { url: value.trim() });
  return alertBox(`Windows 找不到文件“${value}”。请确定文件名是否正确后，再试一次。\n\n要搜索文件，请单击「开始」按钮，然后单击「搜索」。`, '运行', 'error');
}

export { ICONS };
