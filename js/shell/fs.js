// 虚拟文件系统：资源管理器、记事本、播放器共用的一棵内存目录树。
// 没有真实磁盘权限，能访问的只有静态曲库（music/index.json）和项目自带的图片。
import { bus } from './dom.js';

// 时间统一落在 2001 年，资源管理器里看着才像那台机器。
const now = new Date(2001, 9, 25, 9, 14).getTime();

const node = (data) => ({ size: 0, modified: new Date(now - 86400000 * 3), ...data });
const folder = (id, name, icon, children = []) => node({ id, name, icon, kind: 'folder', children });

const tree = {
  'my-computer': node({
    id: 'my-computer', name: '我的电脑', icon: 'myComputer', kind: 'root',
    // 顺序照 XP 的分组：这台计算机上的文件 → 硬盘 → 可移动存储
    children: ['shared-docs', 'my-documents', 'drive-c', 'drive-a', 'drive-d'],
  }),
  'drive-a': node({
    id: 'drive-a', name: '3.5 软盘 (A:)', icon: 'driveFloppy', kind: 'drive', total: 1.44 * 1024 * 1024, children: [],
  }),
  'drive-c': node({
    id: 'drive-c', name: '本地磁盘 (C:)', icon: 'driveLocal', kind: 'drive',
    total: 8 * 1024 ** 3, free: 2.1 * 1024 ** 3,
    children: ['documents-settings', 'program-files', 'windows-dir', 'qy-dir'],
  }),
  'documents-settings': node({
    id: 'documents-settings', name: 'Documents and Settings', icon: 'folder', kind: 'folder',
    children: ['administrator-dir'],
  }),
  'administrator-dir': node({
    id: 'administrator-dir', name: 'Administrator', icon: 'folder', kind: 'folder',
    children: ['desktop-dir'],
  }),
  // 桌面上用户自己新建的文件夹、文本文档和保存的图片都挂在这里
  'desktop-dir': node({
    id: 'desktop-dir', name: '桌面', icon: 'folder', kind: 'folder', children: [],
  }),
  'drive-d': node({
    id: 'drive-d', name: '光盘驱动器 (D:)', icon: 'driveCd', kind: 'drive', children: [],
  }),
  'shared-docs': node({
    id: 'shared-docs', name: '共享文档', icon: 'folder', kind: 'folder',
    children: ['shared-music'],
  }),
  'shared-music': node({
    id: 'shared-music', name: '共享音乐', icon: 'myMusic', kind: 'folder', children: [],
  }),

  'program-files': node({
    id: 'program-files', name: 'Program Files', icon: 'folder', kind: 'folder',
    children: ['qy-dir', 'tencent-dir', 'dnf-dir', 'cf-dir', 'ie-dir', 'wmp-dir', 'games-dir', 'oe-dir', 'msn-dir', 'mm-dir'],
  }),
  'cf-dir': node({
    id: 'cf-dir', name: '穿越火线', icon: 'folder', kind: 'folder', children: ['cf-exe', 'cf-readme'],
  }),
  'cf-exe': node({
    id: 'cf-exe', name: 'crossfire.exe', icon: 'cf', kind: 'app', app: 'cf', size: 512 * 1024 * 1024,
  }),
  'cf-readme': node({
    id: 'cf-readme', name: '版本说明.txt', icon: 'txt', kind: 'file', ext: 'txt',
    content: '穿越火线 V0.2.0（致敬复刻）\n\n' +
      '登录器（选大区）→ 大厅 / 个人仓库（换武器、卸防具）→ 房间列表（三套背包、聊天、准备）→ 载入 → 运输船战斗 → 战绩结算。\n\n' +
      '· 鼠标左键 开火，R 换弹；头盔命中算爆头（+150 分），身体命中 +100 分\n' +
      '· 潜伏者 vs 保卫者，先击杀 20 人获胜，单局 90 秒\n' +
      '· 被 BOT 打空血会阵亡，1.8 秒后自动复活，死亡计入战绩\n' +
      '· 背景、武器、士兵立绘均为原创 AI 生成，枪声/音效 WebAudio 合成\n',
  }),
  'dnf-dir': node({
    id: 'dnf-dir', name: '地下城与勇士', icon: 'folder', kind: 'folder', children: ['dnf-exe', 'dnf-readme'],
  }),
  'dnf-exe': node({
    id: 'dnf-exe', name: 'DNF.exe', icon: 'dnf', kind: 'app', app: 'dnf', size: 1.86 * 1024 * 1024 * 1024,
  }),
  'dnf-readme': node({
    id: 'dnf-readme', name: '版本说明.txt', icon: 'txt', kind: 'file', ext: 'txt',
    content: '地下城与勇士（致敬复刻）\n\n' +
      '选择角色 → 载入 → 赛丽亚旅馆 → 格兰之森 → 洛兰（横版战斗）→ 翻牌 → 评分结算。\n\n' +
      '· 方向键 / WASD 移动，X / J / 鼠标左键 普通攻击，C 崩山击（耗 16 MP，冷却 4 秒）\n' +
      '· 清掉 10 只哥布林后通关，翻开一张卡片查看奖励\n' +
      '· 结算按血量和通关时间给 S / SS / SSS 评分\n' +
      '· 在赛丽亚旅馆点「赛丽亚」可以对话，点左侧「格兰之森」出门\n' +
      '· 背景与立绘均为原创 AI 生成，界面与音效由代码绘制/合成\n',
  }),
  'tencent-dir': node({
    id: 'tencent-dir', name: 'Tencent', icon: 'folder', kind: 'folder', children: ['qq2008-dir'],
  }),
  'qq2008-dir': node({
    id: 'qq2008-dir', name: 'QQ2008', icon: 'folder', kind: 'folder', children: ['qq2008-exe', 'qq2008-readme'],
  }),
  'qq2008-exe': node({
    id: 'qq2008-exe', name: 'QQ.exe', icon: 'qq2008', kind: 'app', app: 'qq2008', size: 21.4 * 1024 * 1024,
  }),
  'qq2008-readme': node({
    id: 'qq2008-readme', name: '版本说明.txt', icon: 'txt', kind: 'file', ext: 'txt',
    content: 'QQ2008 正式版（致敬复刻）\n\n' +
      '登录窗 → 正在登录 → 主面板 → 聊天窗口，全部在浏览器里重画了一遍。\n\n' +
      '· 默认帐号 88888888，密码随便填\n' +
      '· 主面板双击好友开聊天，对方会自己回你\n' +
      '· 关掉主面板只是最小化到右下角托盘，点小企鹅回来\n' +
      '· 右下角企鹅或主面板上点右键可以切状态（在线/忙碌/离开/隐身…）\n' +
      '· 忙碌、离开时有人找你，会自动回复一句\n',
  }),
  'oe-dir': node({
    id: 'oe-dir', name: 'Outlook Express', icon: 'folder', kind: 'folder', children: ['msimn-exe'],
  }),
  'msimn-exe': node({ id: 'msimn-exe', name: 'msimn.exe', icon: 'outlook', kind: 'app', app: 'outlook', size: 9.7 * 1024 * 1024 }),
  'msn-dir': node({
    id: 'msn-dir', name: 'Messenger', icon: 'folder', kind: 'folder', children: ['msmsgs-exe'],
  }),
  'msmsgs-exe': node({ id: 'msmsgs-exe', name: 'msmsgs.exe', icon: 'messenger', kind: 'app', app: 'messenger', size: 4.3 * 1024 * 1024 }),
  'mm-dir': node({
    id: 'mm-dir', name: 'Movie Maker', icon: 'folder', kind: 'folder', children: ['moviemk-exe'],
  }),
  'moviemk-exe': node({ id: 'moviemk-exe', name: 'moviemk.exe', icon: 'movieMaker', kind: 'app', app: 'moviemaker', size: 8.1 * 1024 * 1024 }),
  'qy-dir': node({
    id: 'qy-dir', name: 'windows-xp-web', icon: 'folder', kind: 'folder',
    children: ['qy-exe', 'qy-skins', 'qy-readme'],
  }),
  'qy-exe': node({
    id: 'qy-exe', name: 'windows-xp-web.exe', icon: 'ttplayer', kind: 'app', app: 'player',
    size: 3.6 * 1024 * 1024,
  }),
  'qy-skins': node({
    id: 'qy-skins', name: 'skin', icon: 'folder', kind: 'folder', children: ['skins-note'],
  }),
  'skins-note': node({
    id: 'skins-note', name: '皮肤包说明.txt', icon: 'txt', kind: 'file', ext: 'txt',
    content: '本目录下有 143 套 .skn 皮肤包，按客户端格式原样放在静态站点里。\n' +
      '在 windows-xp-web 窗口里点右键 →「皮肤」，即可分页浏览、切换。\n' +
      '皮肤里的位图（BMP/PNG）、Skin.xml、Playlist.xml 全部由浏览器在内存里解析，不会解压落盘。',
  }),
  'qy-readme': node({
    id: 'qy-readme', name: '关于 windows-xp-web.txt', icon: 'txt', kind: 'file', ext: 'txt',
    content: 'windows-xp-web · Web 版\n\n' +
      '把千千静听时代的 .skn 皮肤原样搬进浏览器：所有面板、按钮、滑杆、\n' +
      '频谱、播放列表和歌词都按皮肤 XML 的坐标画出来。\n\n' +
      '操作：\n' +
      '· 在播放器面板上点右键 → 换肤 / 开关窗口 / 缩放 / 迷你模式\n' +
      '· 把音乐文件或整个文件夹直接拖到窗口里\n' +
      '· 空格播放暂停，左右箭头快进后退，上下箭头调音量\n',
  }),
  'ie-dir': node({
    id: 'ie-dir', name: 'Internet Explorer', icon: 'folder', kind: 'folder', children: ['ie-exe'],
  }),
  'ie-exe': node({
    id: 'ie-exe', name: 'IEXPLORE.EXE', icon: 'ie', kind: 'app', app: 'ie', size: 93 * 1024,
  }),
  'wmp-dir': node({
    id: 'wmp-dir', name: 'Windows Media Player', icon: 'folder', kind: 'folder', children: ['wmp-exe'],
  }),
  'wmp-exe': node({
    id: 'wmp-exe', name: 'wmplayer.exe', icon: 'wmp', kind: 'app', app: 'player', size: 5.1 * 1024 * 1024,
  }),
  'games-dir': node({
    id: 'games-dir', name: '游戏', icon: 'folder', kind: 'folder',
    children: ['mine-exe', 'sol-exe', 'fc-exe', 'spider-exe', 'hearts-exe', 'pinball-exe'],
  }),
  'mine-exe': node({ id: 'mine-exe', name: 'winmine.exe', icon: 'minesweeper', kind: 'app', app: 'minesweeper', size: 119 * 1024 }),
  'sol-exe': node({ id: 'sol-exe', name: 'sol.exe', icon: 'solitaire', kind: 'app', app: 'solitaire', size: 356 * 1024 }),
  'fc-exe': node({ id: 'fc-exe', name: 'freecell.exe', icon: 'freecell', kind: 'app', app: 'freecell', size: 149 * 1024 }),
  'spider-exe': node({ id: 'spider-exe', name: 'spider.exe', icon: 'spider', kind: 'app', app: 'spider', size: 268 * 1024 }),
  'hearts-exe': node({ id: 'hearts-exe', name: 'hearts.exe', icon: 'hearts', kind: 'app', app: 'hearts', size: 121 * 1024 }),
  'pinball-exe': node({ id: 'pinball-exe', name: 'pinball.exe', icon: 'pinball', kind: 'app', app: 'pinball', size: 440 * 1024 }),

  'windows-dir': node({
    id: 'windows-dir', name: 'WINDOWS', icon: 'folder', kind: 'folder',
    children: ['notepad-exe', 'calc-exe', 'mspaint-exe', 'explorer-exe', 'winmine-exe', 'sysprops-exe',
      'write-exe', 'taskmgr-exe', 'control-exe', 'sndrec-exe', 'sndvol-exe'],
  }),
  'notepad-exe': node({ id: 'notepad-exe', name: 'notepad.exe', icon: 'notepad', kind: 'app', app: 'notepad', size: 69 * 1024 }),
  'calc-exe': node({ id: 'calc-exe', name: 'calc.exe', icon: 'calculator', kind: 'app', app: 'calculator', size: 114 * 1024 }),
  'mspaint-exe': node({ id: 'mspaint-exe', name: 'mspaint.exe', icon: 'paint', kind: 'app', app: 'paint', size: 341 * 1024 }),
  'explorer-exe': node({ id: 'explorer-exe', name: 'explorer.exe', icon: 'folderOpen', kind: 'app', app: 'explorer', args: { id: 'my-documents' }, size: 1013 * 1024 }),
  'winmine-exe': node({ id: 'winmine-exe', name: 'winmine.exe', icon: 'minesweeper', kind: 'app', app: 'minesweeper', size: 119 * 1024 }),
  'sysprops-exe': node({ id: 'sysprops-exe', name: 'sysdm.cpl', icon: 'systemProperties', kind: 'app', app: 'sysprops', size: 300 * 1024 }),
  'write-exe': node({ id: 'write-exe', name: 'write.exe', icon: 'wordpad', kind: 'app', app: 'wordpad', size: 216 * 1024 }),
  'taskmgr-exe': node({ id: 'taskmgr-exe', name: 'taskmgr.exe', icon: 'taskManager', kind: 'app', app: 'taskmgr', size: 132 * 1024 }),
  'control-exe': node({ id: 'control-exe', name: 'control.exe', icon: 'controlPanel', kind: 'app', app: 'controlpanel', size: 98 * 1024 }),
  'sndrec-exe': node({ id: 'sndrec-exe', name: 'sndrec32.exe', icon: 'audioDevices', kind: 'app', app: 'soundrec', size: 142 * 1024 }),
  'sndvol-exe': node({ id: 'sndvol-exe', name: 'sndvol32.exe', icon: 'volume', kind: 'app', app: 'volctrl', size: 88 * 1024 }),

  'my-documents': node({
    id: 'my-documents', name: '我的文档', icon: 'myDocuments', kind: 'folder',
    children: ['my-pictures', 'my-music', 'my-videos', 'doc-readme'],
  }),
  'my-pictures': node({
    id: 'my-pictures', name: '我的图片', icon: 'myPictures', kind: 'folder',
    children: ['pic-bluedawn', 'pic-classic', 'pic-dudu', 'pic-wallpaper'],
  }),
  'pic-bluedawn': node({ id: 'pic-bluedawn', name: 'Blue Dawn 皮肤.png', icon: 'pictureViewer', kind: 'file', ext: 'png', src: 'img/skins/preview-bluedawn.png', size: 155009, modified: new Date(now - 86400000 * 2) }),
  'pic-classic': node({ id: 'pic-classic', name: 'Classic 皮肤.png', icon: 'pictureViewer', kind: 'file', ext: 'png', src: 'img/skins/preview-classic.png', size: 61842, modified: new Date(now - 86400000 * 2) }),
  'pic-dudu': node({ id: 'pic-dudu', name: 'dudu 皮肤.png', icon: 'pictureViewer', kind: 'file', ext: 'png', src: 'img/skins/preview-dudu.png', size: 116379, modified: new Date(now - 86400000 * 4) }),
  'pic-wallpaper': node({ id: 'pic-wallpaper', name: 'Bliss.jpg', icon: 'pictureViewer', kind: 'file', ext: 'jpg', src: 'img/wallpaper-bliss.jpg', size: 302222, modified: new Date(now - 86400000 * 9) }),
  'my-music': node({
    id: 'my-music', name: '我的音乐', icon: 'myMusic', kind: 'folder', children: [],
  }),
  'my-videos': node({ id: 'my-videos', name: '我的视频', icon: 'myVideos', kind: 'folder', children: [] }),
  'doc-readme': node({
    id: 'doc-readme', name: '新手指南.txt', icon: 'txt', kind: 'file', ext: 'txt', size: 1024,
    content: '欢迎回到 2001 年。\n\n' +
      '桌面上的图标双击就能打开：\n' +
      '  我的电脑 —— 想看 C 盘里装了什么\n' +
      '  windows-xp-web —— 那个能换 143 套皮肤的播放器\n' +
      '  我的音乐   —— 站点曲库，双击即播\n' +
      '  扫雷       —— 别点到雷\n\n' +
      '窗口右上角三个按钮：最小化、最大化、关闭。\n' +
      '任务栏最右边是托盘，时钟在右下角。\n',
  }),
  'recycle-bin': node({
    id: 'recycle-bin', name: '回收站', icon: 'recycleEmpty', kind: 'recycle', children: ['trash-1', 'trash-2'],
  }),
  // 回收站里预先留两个「删掉的」文件，不然第一眼永远是空的
  'trash-1': node({
    id: 'trash-1', name: '旧作业.txt', icon: 'txt', kind: 'file', ext: 'txt', size: 2048,
    originalParent: 'my-documents', deletedAt: new Date(now - 86400000 * 1.2),
    content: '语文作业：我的暑假\n\n（这一份写错了，被丢进了回收站。）\n',
  }),
  'trash-2': node({
    id: 'trash-2', name: 'dudu 皮肤 - 副本.png', icon: 'pictureViewer', kind: 'file', ext: 'png',
    src: 'img/skins/preview-dudu.png', size: 116379,
    originalParent: 'my-pictures', deletedAt: new Date(now - 86400000 * 2.6),
  }),
};

const byId = new Map(Object.entries(tree));
const parentOf = new Map();
for (const item of Object.values(tree)) {
  for (const childId of item.children || []) {
    byId.set(childId, tree[childId] || byId.get(childId));
    parentOf.set(childId, item.id);
  }
}

// ------------------------------------------------------------ 用户文件持久化
// 浏览器刷新后用户新建/改名/剪切复制/保存的文档和画图都要还在；整棵虚拟目录树
// 都是普通对象，直接序列化进 localStorage。动态曲库节点在 loadMusicLibrary()
// 时还会按原 id 重新登记，不会丢。
const STORE_KEY = 'qy-vfs-v1';
let persistEnabled = false;

function reviveNode(raw) {
  const item = { ...raw };
  if (item.modified) item.modified = new Date(item.modified);
  if (item.deletedAt) item.deletedAt = new Date(item.deletedAt);
  return item;
}

function loadPersisted() {
  let raw;
  try { raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch { return; }
  if (!raw || !raw.nodes || !raw.parents || !raw.nodes['my-computer'] || !raw.nodes['recycle-bin']) return;
  byId.clear();
  for (const [id, item] of Object.entries(raw.nodes)) byId.set(id, reviveNode(item));
  parentOf.clear();
  for (const [id, pid] of Object.entries(raw.parents)) if (byId.has(id) && byId.has(pid)) parentOf.set(id, pid);
}

function persist() {
  if (!persistEnabled) return true;
  try {
    const nodes = {};
    for (const [id, item] of byId) nodes[id] = item;
    const parents = {};
    for (const [id, pid] of parentOf) parents[id] = pid;
    localStorage.setItem(STORE_KEY, JSON.stringify({ version: 1, nodes, parents }));
    return true;
  } catch {
    return false;
  }
}

loadPersisted();
persistEnabled = true;

const PROTECTED = new Set([
  'my-computer', 'drive-a', 'drive-c', 'drive-d', 'recycle-bin',
  'program-files', 'windows-dir', 'my-documents', 'my-pictures',
  'my-music', 'my-videos', 'shared-docs', 'shared-music',
]);

let userSeq = 0;
const newId = (tag = 'item') => `u-${tag}-${Date.now().toString(36)}-${++userSeq}`;

function splitExt(name) {
  const i = name.lastIndexOf('.');
  return i > 0 && i < name.length - 1 ? [name.slice(0, i), name.slice(i)] : [name, ''];
}

function uniqueChildName(parentId, desired, ignoreId = null) {
  const parent = byId.get(parentId);
  const raw = String(desired || '').trim();
  const base = raw || '新建文件夹';
  const [stem, ext] = splitExt(base);
  const used = new Set((parent?.children || [])
    .filter((cid) => cid !== ignoreId)
    .map((cid) => byId.get(cid)?.name?.toLowerCase())
    .filter(Boolean));
  if (!used.has(base.toLowerCase())) return base;
  for (let n = 2; n < 1000; n++) {
    const candidate = `${stem} (${n})${ext}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `${stem} (${Date.now()})${ext}`;
}

function canAttach(parentId) {
  const parent = byId.get(parentId);
  return !!parent && ['root', 'drive', 'folder'].includes(parent.kind) && parent.id !== 'recycle-bin';
}

function isDescendant(id, ancestorId) {
  // 沿父链往上找：判断 id 是不是 ancestorId 本身或它的子孙
  let cursor = id;
  while (cursor) {
    if (cursor === ancestorId) return true;
    cursor = parentOf.get(cursor);
  }
  return false;
}

function subtreeIds(id, out = []) {
  const node = byId.get(id);
  if (!node) return out;
  out.push(id);
  for (const cid of node.children || []) subtreeIds(cid, out);
  return out;
}

function purgeNode(id) {
  const node = byId.get(id);
  if (!node) return;
  for (const cid of [...(node.children || [])]) purgeNode(cid);
  byId.delete(id);
  parentOf.delete(id);
}

function validName(name) {
  const s = String(name || '').trim();
  if (!s) return '文件名不能为空。';
  if (/[\\/:*?"<>|]/.test(s)) return '文件名不能包含下列任何字符：\\ / : * ? " < > |';
  if (s === '.' || s === '..') return '这个名称保留给系统使用。';
  return null;
}

export function canModifyNode(id) { return !!byId.get(id) && !PROTECTED.has(id); }
export function isProtectedNode(id) { return PROTECTED.has(id); }

/** 在 parentId 下新建文件夹；名字重复会自动加 (2)、(3)。 */
export function createFolder(parentId, name = '新建文件夹') {
  if (!canAttach(parentId)) return null;
  const finalName = uniqueChildName(parentId, name || '新建文件夹');
  const id = newId('folder');
  const item = node({
    id, name: finalName, icon: 'folder', kind: 'folder', children: [],
    modified: new Date(),
  });
  byId.set(id, item);
  byId.get(parentId).children.push(id);
  parentOf.set(id, parentId);
  persist();
  bus.emit('fs:change', { type: 'create', id });
  return id;
}

/** 在 parentId 下新建文本文档，自动补 .txt 扩展名。 */
export function createTextFile(parentId, name = '新建文本文档.txt') {
  if (!canAttach(parentId)) return null;
  let wanted = String(name || '新建文本文档.txt').trim() || '新建文本文档.txt';
  if (!/\.[a-z0-9]+$/i.test(wanted)) wanted += '.txt';
  const finalName = uniqueChildName(parentId, wanted);
  const id = newId('txt');
  const item = node({
    id, name: finalName, icon: 'txt', kind: 'file', ext: 'txt',
    content: '', size: 0, modified: new Date(),
  });
  byId.set(id, item);
  byId.get(parentId).children.push(id);
  parentOf.set(id, parentId);
  persist();
  bus.emit('fs:change', { type: 'create', id });
  return id;
}

export function renameNode(id, newName) {
  const item = byId.get(id);
  if (!item) return { ok: false, message: '找不到这个项目。' };
  if (!canModifyNode(id)) return { ok: false, message: '这是系统项目，不能重命名。' };
  const bad = validName(newName);
  if (bad) return { ok: false, message: bad };
  const pid = parentOf.get(id);
  const wanted = String(newName).trim();
  const [stem, ext] = splitExt(wanted);
  const finalName = (item.kind === 'file' && item.ext && !ext) ? `${stem}.${item.ext}` : wanted;
  if (pid && uniqueChildName(pid, finalName, id).toLowerCase() !== finalName.toLowerCase()) {
    return { ok: false, message: '此位置已经存在同名文件或文件夹，请换一个名称。' };
  }
  item.name = finalName;
  item.modified = new Date();
  persist();
  bus.emit('fs:change', { type: 'rename', id });
  return { ok: true, name: finalName };
}

export function setNodeContent(id, content) {
  const item = byId.get(id);
  if (!item || item.kind !== 'file') return false;
  item.content = String(content);
  item.size = typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(item.content).length : item.content.length;
  item.modified = new Date();
  persist();
  bus.emit('fs:change', { type: 'update', id });
  return true;
}

/** 画图保存到「我的图片」：原图较大时 localStorage 可能放不下，失败时回滚节点。 */
export function createImageFile(parentId, name, dataUrl) {
  if (!canAttach(parentId)) return null;
  let wanted = String(name || '未命名.png').trim() || '未命名.png';
  if (!/\.[a-z0-9]+$/i.test(wanted)) wanted += '.png';
  const finalName = uniqueChildName(parentId, wanted);
  const id = newId('img');
  const item = node({
    id, name: finalName, icon: 'pictureViewer', kind: 'file', ext: 'png',
    src: dataUrl, size: Math.round(String(dataUrl).length * 0.75), modified: new Date(),
  });
  byId.set(id, item);
  byId.get(parentId).children.push(id);
  parentOf.set(id, parentId);
  if (!persist()) {
    byId.delete(id);
    parentOf.delete(id);
    byId.get(parentId).children = byId.get(parentId).children.filter((cid) => cid !== id);
    return null;
  }
  bus.emit('fs:change', { type: 'create', id });
  return id;
}

export function setNodeImage(id, dataUrl) {
  const item = byId.get(id);
  if (!item || item.kind !== 'file') return false;
  const oldSrc = item.src;
  item.src = dataUrl;
  item.size = Math.round(String(dataUrl).length * 0.75);
  item.modified = new Date();
  if (!persist()) {
    item.src = oldSrc;
    return false;
  }
  bus.emit('fs:change', { type: 'update', id });
  return true;
}

export function moveNode(id, newParentId) {
  const item = byId.get(id);
  if (!item) return { ok: false, message: '找不到要移动的项目。' };
  if (!canModifyNode(id)) return { ok: false, message: '这是系统项目，不能移动。' };
  if (!canAttach(newParentId)) return { ok: false, message: '不能移动到该位置。' };
  const oldParentId = parentOf.get(id);
  if (oldParentId === newParentId) return { ok: true, id };
  if (isDescendant(newParentId, id)) return { ok: false, message: '不能把文件夹移动到它自己里面。' };
  const oldParent = byId.get(oldParentId);
  if (oldParent) oldParent.children = oldParent.children.filter((cid) => cid !== id);
  const finalName = uniqueChildName(newParentId, item.name);
  item.name = finalName;
  item.modified = new Date();
  byId.get(newParentId).children.push(id);
  parentOf.set(id, newParentId);
  persist();
  bus.emit('fs:change', { type: 'move', id });
  return { ok: true, id, name: finalName };
}

function cloneSubtree(srcId, destParentId, nameOverride = null) {
  const src = byId.get(srcId);
  if (!src) return null;
  const id = newId('copy');
  const copy = { ...src, id, name: nameOverride || src.name, modified: new Date() };
  delete copy.originalParent;
  delete copy.deletedAt;
  if (src.children) copy.children = [];
  byId.set(id, copy);
  parentOf.set(id, destParentId);
  for (const cid of src.children || []) {
    const cidCopy = cloneSubtree(cid, id);
    if (cidCopy) copy.children.push(cidCopy);
  }
  return id;
}

export function copyNode(id, newParentId) {
  const src = byId.get(id);
  if (!src) return { ok: false, message: '找不到要复制的项目。' };
  if (!canAttach(newParentId)) return { ok: false, message: '不能复制到该位置。' };
  if (isDescendant(newParentId, id)) return { ok: false, message: '不能把文件夹复制到它自己里面。' };
  const [stem, ext] = splitExt(src.name);
  const desired = `${stem} - 副本${ext}`;
  const finalName = uniqueChildName(newParentId, desired);
  const newIdValue = cloneSubtree(id, newParentId, finalName);
  if (!newIdValue) return { ok: false, message: '复制失败。' };
  byId.get(newParentId).children.push(newIdValue);
  persist();
  bus.emit('fs:change', { type: 'copy', id: newIdValue });
  return { ok: true, id: newIdValue, name: finalName };
}

// 动态节点（曲库、图片等）也登记进来，供 explorer 用 id 打开
export function registerNode(item, parentId) {
  byId.set(item.id, item);
  if (parentId) {
    const parent = byId.get(parentId);
    if (parent && !parent.children.includes(item.id)) parent.children.push(item.id);
    parentOf.set(item.id, parentId);
  }
  return item;
}

export function getNode(id) { return byId.get(id) || null; }

export function childrenOf(id) {
  const item = byId.get(id);
  if (!item) return [];
  return (item.children || []).map((childId) => byId.get(childId)).filter(Boolean);
}

export function parentIdOf(id) { return parentOf.get(id) || null; }

export function pathOf(id) {
  const parts = [];
  let cursor = id;
  while (cursor) {
    const item = byId.get(cursor);
    if (!item) break;
    parts.unshift(item.name);
    cursor = parentOf.get(cursor);
  }
  return parts.join('\\');
}

/** 把静态曲库挂到「我的音乐」和「共享音乐」下。 */
export async function loadMusicLibrary() {
  try {
    const res = await fetch('music/index.json', { cache: 'no-store' });
    const data = await res.json();
    const tracks = data.tracks || data.music || [];
    const list = tracks.map((track, i) => {
      const name = track.name || track.title || track.file || `曲目 ${i + 1}`;
      return registerNode({
        id: `track-${i}`, name, icon: 'audioFile', kind: 'file', ext: 'mp3',
        url: track.url || `music/${encodeURIComponent(track.file || name)}`,
        size: track.size || 0, modified: new Date(now - 86400000 * (i + 1)),
        lrc: track.lrc || null,
      }, 'my-music');
    });
    for (const track of list) {
      registerNode({ ...track, id: `shared-${track.id}` }, 'shared-music');
    }
    return list;
  } catch {
    return [];
  }
}

export function recycleCount() {
  return (byId.get('recycle-bin')?.children || []).length;
}

// ------------------------------------------------------------ 回收站
const RECYCLE = 'recycle-bin';
const trash = () => byId.get(RECYCLE);

/** 删除到回收站：从原目录摘下来，记下原来的位置和删除时间。 */
export function moveToRecycle(id) {
  const item = byId.get(id);
  if (!item || id === RECYCLE) return false;
  const pid = parentOf.get(id);
  const parent = byId.get(pid);
  if (!parent || pid === RECYCLE) return false;
  // 系统盘和回收站本身不许删
  if (['my-computer', 'drive-c', 'drive-a', 'drive-d'].includes(id)) return false;
  const idx = parent.children.indexOf(id);
  if (idx < 0) return false;
  parent.children.splice(idx, 1);
  item.originalParent = pid;
  item.deletedAt = new Date();
  trash().children.push(id);
  parentOf.set(id, RECYCLE);
  persist();
  bus.emit('fs:change', { type: 'delete', id });
  return true;
}

export function restoreFromRecycle(id) {
  const item = byId.get(id);
  if (!item) return false;
  const pid = item.originalParent;
  const parent = pid ? byId.get(pid) : null;
  if (!parent) return false;
  const bin = trash();
  bin.children = bin.children.filter((c) => c !== id);
  if (!parent.children.includes(id)) parent.children.push(id);
  parentOf.set(id, pid);
  delete item.originalParent;
  delete item.deletedAt;
  persist();
  bus.emit('fs:change', { type: 'restore', id });
  return true;
}

export function emptyRecycle() {
  const bin = trash();
  if (!bin) return 0;
  const ids = [...bin.children];
  for (const id of ids) purgeNode(id);
  bin.children = [];
  persist();
  bus.emit('fs:change', { type: 'empty' });
  return ids.length;
}

/** 只删掉回收站里的某几项（右键永久删除单个文件用）。 */
export function deleteFromRecycle(ids) {
  const bin = trash();
  if (!bin) return 0;
  const list = Array.isArray(ids) ? ids : [ids];
  let n = 0;
  for (const id of list) {
    if (!bin.children.includes(id)) continue;
    purgeNode(id);
    bin.children = bin.children.filter((c) => c !== id);
    n += 1;
  }
  persist();
  bus.emit('fs:change', { type: 'delete', id: list[0] });
  return n;
}

/** 回收站里的条目，带上原位置，给资源管理器当列用。 */
export function recycleEntries() {
  return childrenOf(RECYCLE).map((item) => ({
    ...item,
    originalPath: item.originalParent ? pathOf(item.originalParent) : '（未知位置）',
    deletedAt: item.deletedAt || item.modified,
  }));
}
