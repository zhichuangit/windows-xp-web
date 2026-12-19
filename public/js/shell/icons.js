// 图标表：全部来自 windows-xp-icons 高清包（1024×1024 重绘），
// 构建时用 tools/import-icons.ps1 缩成 256/48/32/16 四档。

const BASE = 'icons/xp';

export const ICONS = {
  myComputer: 'my-computer',
  myDocuments: 'my-documents',
  myNetwork: 'my-network-places',
  myMusic: 'my-music',
  myPictures: 'my-pictures',
  myVideos: 'my-videos',
  recycleEmpty: 'recycle-empty',
  recycleFull: 'recycle-full',
  ie: 'ie',
  notepad: 'notepad',
  paint: 'paint',
  calculator: 'calculator',
  minesweeper: 'minesweeper',
  solitaire: 'solitaire',
  wmp: 'wmp',
  mp3: 'mp3-player',
  // 千音爱听自己的图标：从 TTPlayer.exe（千千静听社区版 2026.11.28）的 RT_GROUP_ICON 抠出来的原图
  ttplayer: 'ttplayer',
  folder: 'folder',
  folderOpen: 'folder-open',
  folderNew: 'folder-new',
  driveLocal: 'drive-local',
  driveCd: 'drive-cd',
  driveFloppy: 'drive-floppy',
  desktop: 'desktop',
  controlPanel: 'control-panel',
  help: 'help',
  search: 'search',
  run: 'run',
  logout: 'logout',
  power: 'power',
  standby: 'standby',
  restart: 'restart',
  programs: 'programs',
  startPrograms: 'start-programs',
  systemProperties: 'system-properties',
  displayProperties: 'display-properties',
  taskManager: 'task-manager',
  audioFile: 'audio-file',
  audioCd: 'audio-cd',
  volume: 'volume',
  network: 'network',
  info: 'info',
  warning: 'warning',
  error: 'error',
  question: 'question',
  success: 'success',
  delete: 'delete',
  copy: 'copy',
  paste: 'paste',
  back: 'back',
  forward: 'forward',
  up: 'up',
  views: 'views',
  properties: 'properties',
  rename: 'rename',
  deleteFile: 'delete-file',
  sort: 'sort',
  pictureViewer: 'picture-viewer',
  wordpad: 'wordpad',
  cmd: 'cmd',
  windowsUpdate: 'windows-update',
  security: 'security-center',
  messenger: 'messenger',
  recent: 'recent',
  printers: 'printers',
  userAccounts: 'user-accounts',
  dateTime: 'date-time',
  addRemove: 'add-remove',
  audioDevices: 'audio-devices',
  mouse: 'mouse',
  keyboard: 'keyboard',
  fonts: 'fonts',
  favorites: 'favorites',
  email: 'email',
  outlook: 'outlook',
  movieMaker: 'movie-maker',
  journal: 'journal',
  document: 'document',
  textFile: 'text-file',
  txt: 'txt',
  driveZip: 'drive-zip',
  driveTape: 'drive-tape',
  shortcut: 'shortcut',
  freecell: 'freecell',
  hearts: 'hearts',
  spider: 'spider',
  pinball: 'pinball',
  // QQ2008：自绘的企鹅图标（原创，透明底四档）
  qq2008: 'qq2008',
  dnf: 'dnf',
  cf: 'cf',
};

// 只导出了这四档，其它尺寸往最近的上一档取，避免 22/24 这种尺寸去请求不存在的目录
const SIZES = [16, 32, 48, 256];

/** 取图标地址，name 可以是 ICONS 的键，也可以直接是文件名。 */
export function iconURL(name, size = 32) {
  const file = ICONS[name] || name;
  const pick = SIZES.find((s) => s >= size) || SIZES[SIZES.length - 1];
  return `${BASE}/${pick}/${file}.png`;
}

/** 直接产出 <img>，size 同时决定像素与显示尺寸。 */
export function iconImg(name, size = 32, cls = '') {
  const img = document.createElement('img');
  img.src = iconURL(name, size);
  img.width = size;
  img.height = size;
  img.alt = '';
  img.draggable = false;
  if (cls) img.className = cls;
  return img;
}

export function iconHTML(name, size = 32, cls = '') {
  return `<img src="${iconURL(name, size)}" width="${size}" height="${size}" alt="" class="${cls}">`;
}
