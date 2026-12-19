// QQ2008 —— 2008 年的聊天软件（致敬复刻）
// 画面结构逐块对着 docs/refs/qq2008/ 的 01(登录) 04(正在登录) 05/06(主面板) 08(聊天窗) 量出来重画：
// 246×545 主面板（标题栏 / 头像区 / 搜索条 / 左侧图标栏 / 分组条×10 / 好友列表 / 通讯录三横条 / 工具行 / 底部托盘条）、
// 330×306 登录窗、214×470 正在登录、400×385 聊天窗。素材全部原创（内联 SVG + 自绘企鹅图标 + AI 原创 QQ 秀立绘）。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { iconURL } from '../shell/icons.js';
import { showMenu } from '../shell/menu.js';
import { alertBox, promptBox, balloon } from '../shell/dialog.js';

const LS = { account: 'qq2008.account', status: 'qq2008.status', sign: 'qq2008.sign', nick: 'qq2008.nick', remember: 'qq2008.remember' };

// ------------------------------------------------------------------ 状态
const STATUS = {
  online: { label: '在线' }, qme: { label: 'Q我吧' }, busy: { label: '忙碌' }, away: { label: '离开' },
  silent: { label: '静音' }, invisible: { label: '隐身' }, offline: { label: '离线' },
};
const STATUS_ORDER = ['online', 'qme', 'busy', 'away', 'silent', 'invisible'];
const AUTO_REPLY_STATUS = new Set(['busy', 'away', 'silent']);

// 10 个分组：和参考图一样，分组条正好铺满列表上半屏
const GROUPS = [
  { name: '我的好友', open: true, friends: [
    { id: '10001', nick: '阿May', status: 'online', hue: 335, sign: '下班别找我', replies: ['在的', '刚吃完饭回来', '你桌面壁纸哪找的，怪好看的', '哈哈哈真的假的', '我先挂会儿机，听歌呢'] },
    { id: '10002', nick: '小明（网吧三号机）', status: 'online', hue: 205, sign: '通宵中，勿扰', replies: ['来了来了', '你先开一局', '这局地图我传你', '老板再加碗泡面', '回家记得把作业补了'] },
    { id: '10003', nick: '晴天', status: 'online', hue: 48, sign: '听着《七里香》写作业', replies: ['嗯？', '我在听千千静听', '这歌好听，传给你', '晚自习别迟到'] },
    { id: '10004', nick: '小D', status: 'qme', hue: 145, sign: 'Q我吧，快无聊死了', replies: ['陪我聊天！！', '在干嘛呀', '你猜我现在在干嘛', '哈哈哈哈笑死我了'] },
    { id: '10005', nick: '老猫', status: 'away', hue: 25, sign: '挂机中…', replies: ['【自动回复】不在', '刚回来', '你发这么多条我一条都没看见'] },
    { id: '10006', nick: '静静', status: 'offline', hue: 275, sign: '', replies: [] },
  ] },
  { name: '同学', open: false, friends: [
    { id: '20001', nick: '班长大人', status: 'online', hue: 100, sign: '作业写完了吗', replies: ['作业写完没？', '明天早自习要交', '别光顾着聊QQ', '我今天值日，先这样'] },
    { id: '20002', nick: '同桌小胖', status: 'busy', hue: 15, sign: '别吵，刷题呢', replies: ['……', '烦', '等下，这道题算完', '借我用用你的修正带'] },
    { id: '20003', nick: '林同学', status: 'online', hue: 190, sign: '打球去？', replies: ['走啊，球场见', '三缺一，就差你了', '我带了新球鞋', '输了请喝汽水'] },
    { id: '20004', nick: '小雯', status: 'invisible', hue: 310, sign: ' ', replies: ['在吗', '你怎么突然冒出来', '我以为你没上线'] },
  ] },
  { name: '死党', open: false, friends: [
    { id: '30001', nick: '阿杰', status: 'online', hue: 220, sign: 'CF 上线，运输船', replies: ['运输船！来来来', 'M4A1 我用狙击跟你换', '刚才那枪爆头看到没', '再来一局，就一局'] },
    { id: '30002', nick: '胖子', status: 'online', hue: 80, sign: 'DNF 格兰之森 4=1', replies: ['格兰之森4=1，就差你', '我狂战才刚刚20级', '翻牌翻出个粉装！', '赛丽亚的店又开门了'] },
    { id: '30003', nick: '大头', status: 'away', hue: 300, sign: '等会儿，千千静听在放歌', replies: ['等这首放完', '你也听这首？', '千千静听皮肤我换了套蓝色的'] },
  ] },
  { name: '家人', open: false, friends: [
    { id: '35001', nick: '老妈', status: 'online', hue: 355, sign: '记得穿秋裤', replies: ['吃饭了没？', '早点睡，别老对着电脑', '秋裤穿了没有', '给你留了排骨'] },
    { id: '35002', nick: '表哥', status: 'offline', hue: 250, sign: '', replies: [] },
  ] },
  { name: '同事', open: false, friends: [
    { id: '40001', nick: '张姐', status: 'online', hue: 355, sign: '报表发你了', replies: ['报表发你邮箱了', '下班前记得回我', '辛苦了'] },
    { id: '40002', nick: '老周', status: 'busy', hue: 240, sign: '开会中', replies: ['稍等，会开完回你', '这个月报表看了吗', '嗯'] },
    { id: '40003', nick: '实习生小林', status: 'offline', hue: 175, sign: '', replies: [] },
  ] },
  { name: '网友', open: false, friends: [
    { id: '45001', nick: '风之谷丶', status: 'online', hue: 165, sign: '灌水无罪', replies: ['顶一个', '楼主好人', '沙发！', '楼下怎么看'] },
    { id: '45002', nick: 'PCclub版主', status: 'offline', hue: 30, sign: '', replies: [] },
    { id: '45003', nick: '千千皮肤控', status: 'away', hue: 285, sign: '收集中…', replies: ['这套皮肤我也有', '我在收第 144 套', '打包发你？'] },
    { id: '45004', nick: '猫扑潜水员', status: 'offline', hue: 55, sign: '', replies: [] },
  ] },
  { name: '游戏战队', open: false, friends: [
    { id: '47001', nick: 'CF-狙击手阿龙', status: 'online', hue: 10, sign: '运输船 1=1', replies: ['运输船，上号！', 'A 点包给我', '烟雾弹掩护'] },
    { id: '47002', nick: 'CF-机枪老K', status: 'online', hue: 45, sign: '沙漠灰 爆破', replies: ['沙漠灰走中路', '我起 M4', '爆头！'] },
    { id: '47003', nick: 'DNF-狂战小刚', status: 'online', hue: 330, sign: '洛兰 4=1', replies: ['洛兰4=1，来不来', '翻牌翻到粉装', '疲劳值又没了'] },
    { id: '47004', nick: 'DNF-元素小美', status: 'busy', hue: 200, sign: '刷图中', replies: ['刷图中，勿扰', '差一件紫装'] },
    { id: '47005', nick: '替补小周', status: 'offline', hue: 120, sign: '', replies: [] },
  ] },
  { name: '老师', open: false, friends: [
    { id: '48001', nick: '王老师', status: 'offline', hue: 215, sign: '', replies: [] },
    { id: '48002', nick: '李老师', status: 'offline', hue: 95, sign: '', replies: [] },
  ] },
  { name: '陌生人', open: false, friends: [
    { id: '50001', nick: '陌生人_2046', status: 'offline', hue: 0, sign: '', replies: [] },
  ] },
  { name: '黑名单', open: false, friends: [
    { id: '60001', nick: '广告机器人', status: 'offline', hue: 0, sign: '', replies: [] },
  ] },
];

const EMOJI = ['😀', '😄', '😉', '😍', '😂', '😭', '😡', '😎', '👍', '🙏', '🎉', '❤️', '🍺', '🍜', '🌙', '☀️', '🐧', '💻', '🎵', '📻', '🚀', '🌧️', '🔥', '💤'];

const state = {
  win: null, root: null, stage: 'login',
  account: localStorage.getItem(LS.account) || '88888888',
  nickname: localStorage.getItem(LS.nick) || '小企鹅',
  sign: localStorage.getItem(LS.sign) || '听歌，写字，等放学。',
  status: localStorage.getItem(LS.status) || 'online',
  remember: localStorage.getItem(LS.remember) === '1',
  selGroup: 0, open: new Set([0]), listMode: 'groups', query: '',
  unread: new Set(), recent: [], chats: new Map(),
  trayBtn: null, timer: 0, scanTimer: 0,
};

// ------------------------------------------------------------------ 音效（WebAudio 合成）
let ac = null;
function audioCtx() {
  try {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    if (!ac) ac = new C();
    if (ac.state === 'suspended') ac.resume();
    return ac;
  } catch { return null; }
}
function tone(freq, at, dur, type = 'sine', vol = 0.1) {
  const c = audioCtx(); if (!c) return;
  const o = c.createOscillator(); const g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(c.destination); o.start(at); o.stop(at + dur + 0.03);
}
function soundMsg() { const c = audioCtx(); if (!c) return; const t = c.currentTime + 0.01; tone(1560, t, 0.08, 'triangle', 0.12); tone(1560, t + 0.13, 0.08, 'triangle', 0.12); tone(1180, t + 0.28, 0.15, 'triangle', 0.12); }
function soundLogin() { const c = audioCtx(); if (!c) return; const t = c.currentTime + 0.01; [660, 880, 1320].forEach((f, i) => tone(f, t + i * 0.085, 0.11, 'sine', 0.08)); }

// ------------------------------------------------------------------ 内联小图标（原创 SVG）
const svg = (html, cls = '') => el('span', { class: `qq-ico ${cls}`, html });

function statusSVG(id = 'online', size = 12) {
  const ring = (fill, inner) => `<svg width="${size}" height="${size}" viewBox="0 0 12 12"><circle cx="6" cy="6" r="5.3" fill="${fill}" stroke="rgba(0,0,0,.28)" stroke-width=".9"/>${inner}</svg>`;
  switch (id) {
    case 'online': return ring('#3fbf3f', '<path d="M3.3 6.2l1.8 1.9 3.6-4.1" stroke="#fff" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>');
    case 'qme': return ring('#f5c518', '<circle cx="4.3" cy="5" r=".9" fill="#7a4b00"/><circle cx="7.7" cy="5" r=".9" fill="#7a4b00"/><path d="M3.8 7.1q2.2 2 4.4 0" stroke="#7a4b00" stroke-width="1" fill="none" stroke-linecap="round"/>');
    case 'busy': return ring('#e8443a', '<rect x="3" y="5.2" width="6" height="1.6" rx=".8" fill="#fff"/>');
    case 'away': return ring('#f0a020', '<path d="M6 3v3.2l2 1.2" stroke="#fff" stroke-width="1.3" fill="none" stroke-linecap="round"/>');
    case 'silent': return ring('#e2e2e2', '<circle cx="6" cy="6" r="3.3" stroke="#e8443a" stroke-width="1.2" fill="none"/><path d="M3.9 8.1L8.1 3.9" stroke="#e8443a" stroke-width="1.2"/>');
    case 'invisible': return ring('#b6b6b6', '<path d="M3.4 6.2l1.8 1.8 3.4-3.6" stroke="#fff" stroke-width="1.4" fill="none" stroke-linecap="round"/>');
    default: return ring('#c4c4c4', '');
  }
}

// 好友头像：public/img/qq2008/avatars/ 下的原创头像（AI 原创生成，96×96）
const AV = {
  '10001': 'a01', '10002': 'a02', '10003': 'a03', '10004': 'a04', '10005': 'a05', '10006': 'a06',
  '20001': 'a07', '20002': 'a08', '20003': 'a09', '20004': 'a10',
  '30001': 'a11', '30002': 'a08', '30003': 'a02',
  '35001': 'a12', '35002': 'a11',
  '40001': 'a13', '40002': 'a07', '40003': 'a10',
  '45001': 'a09', '45002': 'a14', '45003': 'a15', '45004': 'a05',
  '47001': 'a11', '47002': 'a07', '47003': 'a04', '47004': 'a10', '47005': 'a02',
  '48001': 'a13', '48002': 'a12',
  '50001': 'a16', '60001': 'a16',
};
const MY_AVATAR = 'img/qq2008/avatars/me.png';
const avatarURL = (f) => `img/qq2008/avatars/${AV[f.id] || 'a01'}.png`;

const I = {
  plus: '<svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="6" fill="#4aa8f0" stroke="#1b6fc4"/><path d="M7 3.6v6.8M3.6 7h6.8" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>',
  dd: '<svg viewBox="0 0 16 16"><rect x=".5" y=".5" width="15" height="15" rx="2" fill="#e3f2ff" stroke="#6fa9dc"/><path d="M4 6l4 5 4-5z" fill="#2f8ae0"/></svg>',
  kb: '<svg viewBox="0 0 18 12"><rect x=".6" y="1" width="16.8" height="10" rx="1.6" fill="#dff1fd" stroke="#6fa9dc"/><g fill="#3f8fd6"><rect x="2.4" y="3" width="2" height="1.6"/><rect x="5.2" y="3" width="2" height="1.6"/><rect x="8" y="3" width="2" height="1.6"/><rect x="10.8" y="3" width="2" height="1.6"/><rect x="13.6" y="3" width="2" height="1.6"/><rect x="2.4" y="5.6" width="2" height="1.6"/><rect x="5.2" y="5.6" width="2" height="1.6"/><rect x="8" y="5.6" width="2" height="1.6"/><rect x="10.8" y="5.6" width="2" height="1.6"/><rect x="13.6" y="5.6" width="2" height="1.6"/><rect x="4.4" y="8" width="9.2" height="1.5"/></g></svg>',
  lock: '<svg viewBox="0 0 14 14"><path d="M4.4 6.4V4.3a2.6 2.6 0 015.2 0v2.1" fill="none" stroke="#e08a00" stroke-width="1.5"/><rect x="2.4" y="6.2" width="9.2" height="7" rx="1.2" fill="#f7a821" stroke="#b86a00"/><circle cx="7" cy="9.4" r="1.2" fill="#fff2c8"/></svg>',
  shieldSm: '<svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="6" fill="#fff" stroke="#4a9e3f"/><path d="M7 2.4l3.4 1.3v2.9c0 2-1.4 3.2-3.4 3.9-2-.7-3.4-1.9-3.4-3.9V3.7z" fill="#6fc24a"/><path d="M7 4.3v4M5 6.3h4" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/></svg>',
  shieldBig: '<svg viewBox="0 0 34 36"><path d="M17 1.6l14.4 5.2v10.6c0 8.2-5.6 13.8-14.4 16.6C8.2 31.2 2.6 25.6 2.6 17.4V6.8z" fill="#7cc94a" stroke="#3f8f22" stroke-width="1.4"/><path d="M17 4.4l11.4 4.1v8.9c0 6.8-4.6 11.4-11.4 13.8-6.8-2.4-11.4-7-11.4-13.8V8.5z" fill="#5cbc3c"/><path d="M9.8 17.6l5 5 9.6-10.2" stroke="#fff" stroke-width="3.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  cloud: '<svg viewBox="0 0 46 38"><defs><linearGradient id="qqwc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#e4f4fd"/><stop offset="1" stop-color="#9ccbe8"/></linearGradient></defs><path d="M34 21a7 7 0 00-3.6-12.8A10 10 0 0011.6 11 7.4 7.4 0 009 25.4h24.6z" fill="url(#qqwc)" stroke="#7fb3d6" stroke-width=".9"/><g stroke="#6fb8e8" stroke-width="1.5" stroke-linecap="round"><path d="M12 27l-1.5 5"/><path d="M18 27l-1.5 5"/><path d="M24 27l-1.5 5"/><path d="M30 27l-1.5 5"/><path d="M36 27l-1.5 5"/></g></svg>',
  star: '<svg viewBox="0 0 16 16"><path d="M8 1.3l2.1 4.3 4.7.7-3.4 3.3.8 4.7L8 12.1l-4.2 2.2.8-4.7L1.2 6.3l4.7-.7z" fill="#fbd132" stroke="#c98a00" stroke-width="1" stroke-linejoin="round"/></svg>',
  mail: '<svg viewBox="0 0 16 12"><rect x=".7" y=".8" width="14.6" height="10.4" rx="1.2" fill="#ffe27a" stroke="#c99400" stroke-width="1"/><path d="M1.4 1.8L8 6.8l6.6-5" fill="none" stroke="#c99400" stroke-width="1"/></svg>',
  gift: '<svg viewBox="0 0 16 16"><path d="M3.2 5.6h9.6l.9 8.2a1 1 0 01-1 1.1H3.3a1 1 0 01-1-1.1z" fill="#ffcc33" stroke="#b97a00" stroke-width="1"/><path d="M5.4 5.6c0-3 1-4.4 2.6-4.4s2.6 1.4 2.6 4.4" fill="none" stroke="#b97a00" stroke-width="1.2"/><path d="M8 5.6v9.2" stroke="#e09a00" stroke-width="1"/></svg>',
  help: '<svg viewBox="0 0 16 16"><rect x="1" y="1" width="14" height="14" rx="3" fill="#ff9d1e" stroke="#c26a00"/><path d="M6 6.3a2 2 0 113.3 1.5c-.8.6-1.3 1-1.3 2" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/><circle cx="8" cy="12.1" r="1.1" fill="#fff"/></svg>',
  // 左侧栏图标（24）
  r_gavel: '<svg viewBox="0 0 24 24"><g transform="rotate(-40 12 12)"><rect x="3.5" y="4.5" width="17" height="7" rx="1.6" fill="#ffd23c" stroke="#c98a00"/><rect x="10.4" y="11.5" width="3.2" height="10.5" rx="1" fill="#f0b020" stroke="#c98a00"/></g></svg>',
  r_note: '<svg viewBox="0 0 24 24"><rect x="3" y="3.5" width="16" height="18" rx="1.8" fill="#bfe3fb" stroke="#3f86c8"/><path d="M6 8h8M6 11h8M6 14h5" stroke="#3f86c8" stroke-width="1.2"/><g transform="rotate(-42 14 17)"><rect x="5" y="15.2" width="15" height="3.4" rx="1" fill="#ffd23c" stroke="#c98a00"/></g><circle cx="19.2" cy="5.2" r="2.2" fill="#58c23a" stroke="#2f8f1f"/></svg>',
  r_globe: '<svg viewBox="0 0 24 24"><circle cx="11" cy="9.5" r="7.6" fill="#4aa8f0" stroke="#1b6fc4"/><path d="M3.6 9.5h14.8M11 2c-3 2.6-3 12 0 15M11 2c3 2.6 3 12 0 15" stroke="#c9ecff" fill="none" stroke-width="1"/><path d="M7.5 14.2l3.6-3.2h10.4l-1.9 9H4.6z" fill="#ffd23c" stroke="#c98a00"/></svg>',
  r_sphere: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#3f7fe0" stroke="#1e56b0"/><ellipse cx="9" cy="8.2" rx="4.4" ry="2.6" fill="#a9d4ff" opacity=".85"/><path d="M5 15a9 9 0 0014-1" fill="none" stroke="#7fb8f8" stroke-width="1.4"/></svg>',
  r_monitor: '<svg viewBox="0 0 24 24"><rect x="2.5" y="3.5" width="19" height="15" rx="2.2" fill="#e8f4ff" stroke="#3f86c8" stroke-width="1.6"/><path d="M8 10.2h8M12 10.2v4.8" stroke="#2f7fd0" stroke-width="2.4" stroke-linecap="round"/><rect x="8" y="19.2" width="8" height="2.4" rx="1" fill="#3f86c8"/></svg>',
  // 底部工具行（24）
  t_msg: '<svg viewBox="0 0 24 24"><rect x="6" y="2.5" width="13" height="17" rx="1.6" fill="#fff" stroke="#5f93c4" stroke-width="1.3"/><path d="M9 6.5h7M9 9.5h7M9 12.5h4" stroke="#7fa8d0" stroke-width="1.2"/><path d="M2 13.5l6 2 2.6-6.4 2.4 5.6-4 3z" fill="#f5a623" stroke="#b9700a" stroke-width="1"/></svg>',
  t_zone: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="14" rx="9" ry="6" fill="#ffb13c" stroke="#c97400"/><circle cx="12" cy="10" r="5.4" fill="#222" stroke="#000"/><circle cx="12" cy="11.4" r="3.6" fill="#fff"/><circle cx="10.4" cy="10" r=".9" fill="#111"/><circle cx="13.6" cy="10" r=".9" fill="#111"/><path d="M10.2 12.2l1.8 1 1.8-1-1.8 2z" fill="#ff8c00"/></svg>',
  t_globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="#2f7fe0" stroke="#124f9e"/><path d="M4 10c4-3.6 9-4.4 16-1.6M3 14.6c5-1.8 11-1 18 1.4" fill="none" stroke="#8fd0ff" stroke-width="2"/><ellipse cx="10" cy="8" rx="4" ry="2" fill="#bfe6ff" opacity=".7"/></svg>',
  t_game: '<svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 108.4 12.2L12 12l8.4-3.2A9 9 0 0012 3z" fill="#ffd23c" stroke="#c98a00"/><circle cx="9.6" cy="8" r="1.3" fill="#7a4b00"/><path d="M12 12l7.6 2.6" stroke="#c98a00" stroke-width="1.2"/></svg>',
  t_pet: '<svg viewBox="0 0 24 24"><circle cx="6.6" cy="6.6" r="3.2" fill="#e8a020" stroke="#a86a00"/><circle cx="17.4" cy="6.6" r="3.2" fill="#e8a020" stroke="#a86a00"/><circle cx="12" cy="12.6" r="8.6" fill="#ffd23c" stroke="#c98a00"/><circle cx="9" cy="11" r="1.2" fill="#5a3a00"/><circle cx="15" cy="11" r="1.2" fill="#5a3a00"/><path d="M10.2 15q1.8 1.8 3.6 0" stroke="#5a3a00" stroke-width="1.3" fill="none" stroke-linecap="round"/></svg>',
  t_music: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.6" fill="#4fc24a" stroke="#238a20"/><path d="M10 16.6V8l6-1.6v8.4" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/><circle cx="8.4" cy="16.8" r="2" fill="#fff"/><circle cx="14.4" cy="15.2" r="1.8" fill="#fff"/></svg>',
  t_video: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.6" fill="#ff9d1e" stroke="#b96800"/><path d="M9 7.6l8 4.4-8 4.4z" fill="#fff"/></svg>',
  // 聊天工具栏（22）
  c_voice: '<svg viewBox="0 0 22 22"><rect x="8" y="2.2" width="6" height="10.2" rx="3" fill="#ffd23c" stroke="#b97a00" stroke-width="1.1"/><path d="M5 10.4a6 6 0 0012 0M11 16.4v2.8M8 19.6h6" stroke="#1b4f9c" fill="none" stroke-width="1.7" stroke-linecap="round"/><path d="M5.4 6.4a9 9 0 0111.2 0" stroke="#3f8fe0" fill="none" stroke-width="1.4" stroke-linecap="round"/></svg>',
  c_file: '<svg viewBox="0 0 22 22"><path d="M1.6 5h6l2 2.4h10.8v11H1.6z" fill="#ffd23c" stroke="#c98a00" stroke-width="1.1"/><path d="M7.5 13.2h7M11.6 10l3.4 3.2-3.4 3.2" fill="none" stroke="#1b6fc4" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  c_sms: '<svg viewBox="0 0 22 22"><rect x="5.4" y="1.6" width="11.2" height="18.8" rx="2.6" fill="#4aa8f0" stroke="#1b6fc4" stroke-width="1.2"/><rect x="7.4" y="4" width="7.2" height="5.4" rx=".8" fill="#d9f1ff"/><circle cx="9" cy="13.6" r="1.1" fill="#fff"/><circle cx="13" cy="13.6" r="1.1" fill="#fff"/><rect x="8.6" y="16.2" width="4.8" height="1.4" rx=".7" fill="#bfe3ff"/></svg>',
  c_invite: '<svg viewBox="0 0 22 22"><path d="M2.6 20c.4-5 3.6-7.6 8.4-7.6s8 2.6 8.4 7.6z" fill="#58b84a" stroke="#2f7d2a" stroke-width="1.1"/><circle cx="11" cy="7.2" r="5" fill="#ffe1c4" stroke="#b97a00" stroke-width="1.1"/><path d="M6.4 6c.6-3.2 2.6-4.4 4.6-4.4s4 1.2 4.6 4.4c-1.4-1.6-2.9-2.2-4.6-2.2s-3.2.6-4.6 2.2z" fill="#5a3a1a"/><path d="M19 3.6v4.2M16.9 5.7h4.2" stroke="#e8443a" stroke-width="1.6" stroke-linecap="round"/></svg>',
  // 聊天格式条（16）
  f_smile: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#ffd23c" stroke="#c98a00"/><circle cx="5.6" cy="6.4" r="1" fill="#5a3a00"/><circle cx="10.4" cy="6.4" r="1" fill="#5a3a00"/><path d="M4.8 9.2q3.2 3.4 6.4 0" fill="none" stroke="#5a3a00" stroke-width="1.3" stroke-linecap="round"/></svg>',
  f_magic: '<svg viewBox="0 0 16 16"><circle cx="7" cy="9" r="6" fill="#ff9d3c" stroke="#b95a00"/><circle cx="5" cy="8" r="1" fill="#5a2a00"/><circle cx="9" cy="8" r="1" fill="#5a2a00"/><path d="M4.6 11q2.4 2.2 4.8 0" fill="none" stroke="#5a2a00" stroke-width="1.2" stroke-linecap="round"/><path d="M12.6 1.2l.8 1.8 1.8.8-1.8.8-.8 1.8-.8-1.8-1.8-.8 1.8-.8z" fill="#ffe24a" stroke="#c98a00" stroke-width=".5"/></svg>',
  f_pic: '<svg viewBox="0 0 16 16"><rect x="1" y="2" width="14" height="12" rx="1.5" fill="#d9f1ff" stroke="#3f86c8"/><circle cx="5" cy="6" r="1.6" fill="#ffd23c"/><path d="M2.2 12.6l3.6-3.6 2.6 2.4 2.2-2 3.2 3.2z" fill="#58b84a"/></svg>',
  f_shake: '<svg viewBox="0 0 16 16"><rect x="4" y="5" width="8" height="8" rx="1.2" fill="#ffd23c" stroke="#c98a00"/><path d="M2 4l1.6 1.6M14 4l-1.6 1.6M1 8.6l1.8.4M15 8.6l-1.8.4" stroke="#e8443a" stroke-width="1.5" stroke-linecap="round"/></svg>',
  f_hist: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.6" fill="#e8f4ff" stroke="#3f86c8" stroke-width="1.3"/><path d="M8 4v4.2l2.8 1.6" fill="none" stroke="#1b4f9c" stroke-width="1.5" stroke-linecap="round"/></svg>',
  f_shot: '<svg viewBox="0 0 16 16"><rect x="1.4" y="3.4" width="13.2" height="9.4" rx="1.6" fill="#4aa8f0" stroke="#1b6fc4"/><circle cx="8" cy="8" r="2.8" fill="#d9f1ff" stroke="#1b6fc4"/></svg>',
  // 底栏
  d_spk: '<svg viewBox="0 0 24 22"><path d="M1.6 7.6h4.2l5-4v14.8l-5-4H1.6z" fill="#e9f6ff" stroke="#1b6fc4" stroke-width="1.3" stroke-linejoin="round"/><path d="M14.2 6.8a5.4 5.4 0 010 8.4M17 4a9 9 0 010 14" fill="none" stroke="#1b4f9c" stroke-width="1.7" stroke-linecap="round"/></svg>',
  d_mag: '<svg viewBox="0 0 22 22"><circle cx="8.6" cy="8.6" r="6" fill="#cfeaff" stroke="#1b6fc4" stroke-width="1.9"/><path d="M13.2 13.2l5.2 5.2" stroke="#f0a020" stroke-width="3.4" stroke-linecap="round"/><path d="M6 6.4a3.6 3.6 0 012.6-1.6" stroke="#fff" stroke-width="1.4" fill="none" stroke-linecap="round"/></svg>',
  d_penguin: '<svg viewBox="0 0 26 28"><path d="M13 2.4c-4.4 0-7.6 3.4-7.6 8 0 1.8.4 3.3 1.1 4.6-1.7 1.6-2.8 3.9-2.8 6.3 0 3.3 2.6 5.2 9.3 5.2s9.3-1.9 9.3-5.2c0-2.4-1.1-4.7-2.8-6.3.7-1.3 1.1-2.8 1.1-4.6 0-4.6-3.2-8-7.6-8z" fill="#46b9dc" stroke="#1d88ae" stroke-width="1.3"/><path d="M13 8.2c-2.5 0-4.3 2-4.3 4.8 0 2.9 1.8 4.6 4.3 4.6s4.3-1.7 4.3-4.6c0-2.8-1.8-4.8-4.3-4.8z" fill="#8fe0f2" opacity=".8"/></svg>',
};

// ------------------------------------------------------------------ 窗口外壳（拖动 + 自绘标题栏）
function dragWindow(win, handle) {
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button, input, textarea')) return;
    const sx = e.clientX; const sy = e.clientY;
    const ox = win.el.offsetLeft; const oy = win.el.offsetTop;
    try { handle.setPointerCapture(e.pointerId); } catch { /* 合成事件没有捕获 */ }
    const move = (ev) => {
      const area = win.wm.workArea();
      win.el.style.left = `${Math.min(Math.max(ox + ev.clientX - sx, -win.el.offsetWidth + 70), area.w - 60)}px`;
      win.el.style.top = `${Math.min(Math.max(oy + ev.clientY - sy, 0), area.h - 28)}px`;
    };
    const up = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
  });
}

// 标题栏：文字 + 右侧按钮（min / plus|max / close）
function titleBar(win, { text = '', acct = '', kind = 'login', icon = false, plus = false, onClose, onMax, onPlus } = {}) {
  const bar = el('div', { class: `qq-title qq-title-${kind}` });
  if (icon) bar.append(el('img', { class: 'qq-tb-ico', src: iconURL('qq2008', 16), alt: '', draggable: 'false' }));
  bar.append(el('span', { class: 'qq-tb-text', text }));
  if (acct) bar.append(el('span', { class: 'qq-tb-acct', text: acct }));
  const caps = el('span', { class: 'qq-caps' });
  const mk = (cls, title, fn, glyph = '') => {
    const b = el('button', { class: `qq-cap ${cls}`, title }, el('i', { text: glyph }));
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    b.addEventListener('click', (e) => { e.stopPropagation(); fn?.(); });
    return b;
  };
  caps.append(mk('qq-cap-min', '最小化', () => win.minimize()));
  if (plus) caps.append(mk('qq-cap-plus', '展开/收起全部好友', () => onPlus?.()));
  else caps.append(mk(`qq-cap-max${onMax ? '' : ' disabled'}`, onMax ? '最大化' : '最大化（不可用）', onMax ? () => onMax() : null, ''));
  caps.append(mk('qq-cap-close', '关闭', () => (onClose ? onClose() : win.close())));
  bar.append(caps);
  dragWindow(win, bar);
  return bar;
}

function applyWinSize(win, w, h) {
  const area = win.wm.workArea();
  win.setBounds({ w, h });
  const x = Math.min(Math.max(win.el.offsetLeft, 0), Math.max(0, area.w - w));
  const y = Math.min(Math.max(win.el.offsetTop, 0), Math.max(0, area.h - h));
  win.setBounds({ x, y });
}

// ------------------------------------------------------------------ 托盘企鹅
function ensureTray() {
  if (state.trayBtn) return;
  const tb = runtime.taskbar;
  if (!tb || !tb.tray) return;
  const btn = el('button', { class: 'tray-btn qq-tray', title: 'QQ2008' },
    el('img', { src: iconURL('qq2008', 16), width: 16, height: 16, alt: '' }));
  btn.addEventListener('click', () => {
    const win = state.win; if (!win) return;
    if (win.state !== 'min' && win.wm.active === win) win.minimize();
    else win.restore();
  });
  btn.addEventListener('contextmenu', (e) => {
    e.preventDefault(); e.stopPropagation();
    showMenu(e.clientX, e.clientY, [
      ...STATUS_ORDER.map((id) => ({ label: STATUS[id].label, checked: state.status === id, onClick: () => setStatus(id) })),
      { separator: true },
      { label: '打开主面板', onClick: () => state.win?.restore() },
      { separator: true },
      { label: '退出 QQ2008', onClick: exitApp },
    ]);
  });
  const clock = tb.clock;
  if (clock && clock.parentNode) clock.parentNode.insertBefore(btn, clock);
  else tb.tray.append(btn);
  state.trayBtn = btn;
  syncTray();
}

function syncTray() {
  const btn = state.trayBtn; if (!btn) return;
  const unread = state.unread.size;
  btn.classList.toggle('qq-tray-blink', unread > 0);
  btn.title = `QQ2008：${STATUS[state.status]?.label || '在线'}${unread ? `（${unread} 个联系人发来消息）` : ''}`;
}

let loginPickHook = null; // 登录窗里那行「状态：◉ 在线 ▼」的刷新钩子（不重绘整个登录窗，免得把正在输入的帐号弄丢）
function setStatus(id) {
  if (!STATUS[id]) return;
  state.status = id;
  localStorage.setItem(LS.status, id);
  syncTray();
  loginPickHook?.();
  if (state.stage === 'main' && state.win) renderMain(state.win);
}

function cleanup() {
  clearTimeout(state.timer); clearTimeout(state.scanTimer);
  for (const chat of Array.from(state.chats.values())) { chat.closed = true; chat.cleanupDoc?.(); chat.win?.close(); }
  state.chats.clear(); state.unread.clear();
  state.trayBtn?.remove(); state.trayBtn = null;
  state.win = null; state.root = null; state.stage = 'login'; state.query = '';
  state.repaintMain = null; loginPickHook = null;
}

function exitApp() { state.win?.close(); }

function minimizeToTray() {
  state.win?.minimize();
  balloon('QQ2008', 'QQ2008 还在运行，点右下角的小企鹅就能回来。', 4000);
}

// ================================================================== 登录窗（330 × 306）
function renderLogin(win) {
  if (!win) return;
  state.stage = 'login';
  win.setTitle('QQ用户登录');
  applyWinSize(win, 330, 306);

  const accountInput = el('input', { class: 'qq-input qq-l-account', value: state.account, maxlength: '12', spellcheck: 'false', autocomplete: 'off', placeholder: '请在这儿输入qq帐号' });
  const passInput = el('input', { class: 'qq-input qq-l-pass', type: 'password', value: '123456', maxlength: '16' });
  const remember = el('input', { type: 'checkbox', class: 'qq-l-checkbox' });
  remember.checked = state.remember;

  const pick = el('button', { class: 'qq-stat-pick', title: '选择登录状态' });
  const paintPick = () => pick.replaceChildren(svg(statusSVG(state.status, 13)), el('span', { class: 'qq-stat-txt', text: STATUS[state.status].label }), el('i', { class: 'qq-tri' }));
  loginPickHook = paintPick;
  paintPick();
  pick.addEventListener('click', () => {
    const r = pick.getBoundingClientRect();
    showMenu(r.left, r.bottom + 1, STATUS_ORDER.map((id) => ({ label: STATUS[id].label, checked: state.status === id, onClick: () => setStatus(id) })));
  });

  const shieldLine = el('span', { class: 'qq-shield-line', text: '未发现能够盗取QQ号码的木马病毒。' });

  const doLogin = () => {
    const acct = accountInput.value.trim();
    if (!acct) { alertBox('请输入QQ帐号。', 'QQ2008', 'warning'); accountInput.focus(); return; }
    if (!passInput.value) { alertBox('请输入QQ密码。', 'QQ2008', 'warning'); passInput.focus(); return; }
    state.account = acct;
    localStorage.setItem(LS.account, acct);
    localStorage.setItem(LS.status, state.status);
    state.remember = remember.checked;
    if (remember.checked) localStorage.setItem(LS.remember, '1'); else localStorage.removeItem(LS.remember);
    audioCtx();
    startLoggingIn(win);
  };

  const scanBtn = el('button', {
    class: 'qq-btn qq-btn-scan',
    onclick: () => {
      shieldLine.textContent = '正在查杀木马，请稍候…'; shieldLine.classList.add('busy');
      clearTimeout(state.scanTimer);
      state.scanTimer = setTimeout(() => {
        shieldLine.textContent = '未发现能够盗取QQ号码的木马病毒。'; shieldLine.classList.remove('busy');
        alertBox('未发现能够盗取QQ号码的木马病毒。\n\n（这台机器只装了 143 套千千静听皮肤，干净得很）', 'QQ2008 木马查杀', 'success');
      }, 1000);
    },
  }, svg(I.shieldSm, 'qq-scan-ico'), '查杀木马');

  const setBtn = el('button', {
    class: 'qq-btn qq-btn-set', text: '设置↓',
    onclick: (e) => {
      const r = setBtn.getBoundingClientRect();
      showMenu(r.left, r.bottom + 2, [
        { label: '登录设置…', onClick: () => alertBox('登录设置里只有一个选项：记住上次的帐号。', 'QQ2008 设置', 'info') },
        { label: '网络设置…', onClick: () => alertBox('网络设置：不使用代理，直接连接。\n（2008 年的 ADSL，512K 包月）', 'QQ2008 设置', 'info') },
        { separator: true },
        { label: '清除登录记录', onClick: () => { localStorage.removeItem(LS.account); state.account = '88888888'; accountInput.value = '88888888'; } },
      ]);
    },
  });

  // 腾讯网 logo：彩色圆环 + 字
  const tcLogo = el('div', { class: 'qq-tc' },
    svg('<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.6" fill="none" stroke="#e8443a" stroke-width="2" stroke-dasharray="10 4"/><circle cx="8" cy="8" r="6.6" fill="none" stroke="#3f8fe0" stroke-width="2" stroke-dasharray="10 4" stroke-dashoffset="-7"/><circle cx="8" cy="8" r="6.6" fill="none" stroke="#4fc24a" stroke-width="2" stroke-dasharray="10 4" stroke-dashoffset="-14"/><circle cx="8" cy="8" r="2.6" fill="#ffd23c"/></svg>', 'qq-tc-ring'),
    el('span', { class: 'qq-tc-txt' }, el('b', { text: '腾讯网' }), el('i', { text: 'qq.com' })));

  const root = state.root;
  root.replaceChildren(el('div', { class: 'qq-win qq-login' },
    titleBar(win, { kind: 'login', icon: true, text: 'QQ用户登录', onClose: () => win.close() }),
    el('div', { class: 'qq-banner' },
      el('img', { class: 'qq-mascot', src: iconURL('qq2008', 48), alt: '', draggable: 'false' }),
      el('div', { class: 'qq-logo2008' }, el('b', { text: 'QQ' }), el('i', { text: '2008' })),
      tcLogo,
      el('div', { class: 'qq-slogan', text: '群聚精彩  共享盛事' })),
    el('div', { class: 'qq-form' },
      el('div', { class: 'qq-lrow' },
        el('label', { class: 'qq-llabel', text: 'qq帐号' }),
        el('i', { class: 'qq-tri qq-tri-dark' }),
        svg(I.plus, 'qq-lplus'),
        el('span', { class: 'qq-inputwrap' }, accountInput, svg(I.dd, 'qq-inputdd')),
        el('button', { class: 'qq-link qq-l-link1', text: '申请帐号', onclick: () => alertBox('现在申请不了新帐号。\n\n用默认的 88888888 就挺好。', 'QQ2008', 'info') })),
      el('div', { class: 'qq-lrow' },
        el('label', { class: 'qq-llabel', text: 'qq密码' }),
        svg(I.kb, 'qq-lkb'),
        el('span', { class: 'qq-inputwrap' }, passInput, svg(I.lock, 'qq-inputlock')),
        el('button', { class: 'qq-link qq-l-link2', text: '忘了密码?', onclick: () => alertBox('密码提示：\n\n“就是默认那六位。”', 'QQ2008', 'question') })),
      el('div', { class: 'qq-lrow qq-lrow3' },
        el('span', { class: 'qq-l-lbl3', text: '状态：' }), pick,
        el('label', { class: 'qq-l-check' }, remember, el('span', { text: '自动登录' })))),
    el('div', { class: 'qq-lbtns' },
      scanBtn, setBtn,
      el('button', { class: 'qq-btn qq-btn-login', text: '登录', onclick: doLogin })),
    el('div', { class: 'qq-shieldbox' },
      svg(I.shieldBig, 'qq-shield-big'),
      el('div', { class: 'qq-shield-body' },
        shieldLine,
        el('button', { class: 'qq-link qq-shield-set', text: '木马查杀设置 ▼', onclick: () => alertBox('木马查杀设置：\n☑ 登录前自动查杀\n☑ 发现木马立刻提示', 'QQ2008 设置', 'info') })))));

  passInput.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') doLogin(); });
  accountInput.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') passInput.focus(); });
  setTimeout(() => { passInput.focus(); passInput.select(); }, 80);
}

// ================================================================== 正在登录（214 × 470）
function startLoggingIn(win) {
  state.stage = 'logging';
  win.setTitle('QQ2008');
  applyWinSize(win, 214, 470);
  const back = () => { clearTimeout(state.timer); renderLogin(win); };

  state.root.replaceChildren(el('div', { class: 'qq-win qq-logging' },
    titleBar(win, { kind: 'plain', text: 'QQ2008', onClose: back }),
    el('div', { class: 'qq-logpart' },
      el('div', { class: 'qq-logpanel' },
        el('div', { class: 'qq-trio' },
          el('img', { src: 'img/qq2008/penguins-trio.png', alt: '', draggable: 'false' }),
          el('div', { class: 'qq-trio-site' }, el('span', { text: 'www.qq.com' }), el('sup', { text: '®' }))),
        el('div', { class: 'qq-progress' }, el('i')),
        el('div', { class: 'qq-logging-tip', text: '正在登录' }),
        el('button', { class: 'qq-btn qq-logging-cancel', text: '取消登录', onclick: back })))));

  clearTimeout(state.timer);
  state.timer = setTimeout(() => enterMain(win), 1700);
}

function enterMain(win) {
  state.stage = 'main';
  win.setTitle('QQ2008');
  applyWinSize(win, 246, 545);
  ensureTray(); syncTray();
  renderMain(win);
  soundLogin();
  balloon('QQ2008', `欢迎回来，${state.nickname}（${state.account}）`, 4500);
}

// ================================================================== 主面板（246 × 545）
function renderMain(win) {
  if (!win) return;
  state.stage = 'main';
  const root = state.root;
  const status = STATUS[state.status] || STATUS.online;

  // ---- 头像区
  const hdr = el('div', { class: 'qq-hdr' });
  hdr.append(el('div', {
    class: 'qq-avatar', title: '查看我的资料（双击改签名）',
    onclick: () => showProfile(state.nickname, state.account, state.sign),
  }, el('img', { src: MY_AVATAR, alt: '', draggable: 'false' })));

  const me = el('div', { class: 'qq-me' });
  const line1 = el('div', { class: 'qq-me-line1' });
  line1.append(el('span', { class: 'qq-nick', text: state.nickname, title: state.nickname }));
  const statusBtn = el('button', {
    class: 'qq-status-btn', title: '更改状态',
    onclick: (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      showMenu(r.left, r.bottom + 1, STATUS_ORDER.map((id) => ({ label: STATUS[id].label, checked: state.status === id, onClick: () => setStatus(id) })));
    },
  }, el('span', { text: `[${status.label}]` }), el('i', { class: 'qq-tri qq-tri-dark' }));
  line1.append(statusBtn);
  me.append(line1);

  const lv = el('div', { class: 'qq-me-icons' });
  for (const [glyph, title] of [[I.star, '等级'], [I.mail, '未读邮件'], [I.gift, '礼物'], [I.help, '帮助']]) {
    const b = el('span', { class: 'qq-lv', title, onclick: () => {
      if (title === '等级') alertBox('QQ 等级：1 个太阳 1 个月亮 2 颗星星（12 级）\n\n升级还需活跃 4 天。', 'QQ2008 - 我的等级', 'info');
      else if (title === '未读邮件') alertBox('没有未读邮件。', 'QQ2008 - 邮箱', 'info');
      else if (title === '礼物') alertBox('还没有人送你礼物。\n\n（发了工资记得请自己吃顿好的）', 'QQ2008 - 礼物', 'info');
      else alertBox('QQ2008 帮助：\n· 双击好友昵称开聊天窗口\n· 点分组条切换分组\n· 右键可以切状态、改签名、退出', 'QQ2008 - 帮助', 'info');
    } }, svg(glyph, `qq-lv-ico qq-lv-${title}`), el('span', { class: 'qq-lv-num', text: '0' }));
    lv.append(b);
  }
  me.append(lv);
  hdr.append(me);
  hdr.append(svg(I.cloud, 'qq-weather'));
  hdr.lastChild.title = '天气：小雨 12℃~18℃';

  // ---- 搜索条
  const search = el('input', { class: 'qq-search-input', placeholder: '搜索我的好友...', value: state.query, spellcheck: 'false' });
  const searchBox = el('div', { class: 'qq-search' },
    svg('<svg viewBox="0 0 18 18"><circle cx="7.6" cy="7.6" r="5.4" fill="#dff1ff" stroke="#3f8fe0" stroke-width="1.8"/><path d="M11.8 11.8l4.4 4.4" stroke="#3f8fe0" stroke-width="2.2" stroke-linecap="round"/></svg>', 'qq-search-mag'),
    el('i', { class: 'qq-tri qq-tri-blue' }),
    search);

  // ---- 主体：左图标栏 + 白色面板
  const rail = el('div', { class: 'qq-rail' });
  const railItems = [
    ['penguin', 'QQ好友'], ['gavel', '群/讨论组'], ['note', 'QQ空间'], ['globe', '网络硬盘'],
    ['note', '备忘录'], ['note', 'QQ游戏'], ['sphere', '手机QQ'], ['monitor', '面板'],
  ];
  railItems.forEach(([name, title], i) => {
    const cls = `qq-rail-btn${i === 0 ? ' on' : ''}${i === 8 ? ' ' : ''}`;
    const inner = name === 'penguin' ? el('img', { src: iconURL('qq2008', 24), alt: '', draggable: 'false' }) : svg(I[`r_${name}`], 'qq-rail-svg');
    const b = el('div', { class: cls, title, onclick: () => {
      if (i === 0) { state.listMode = 'groups'; state.query = ''; search.value = ''; renderMain(win); return; }
      const tips = {
        1: '群/讨论组：还没加群。\n\n（同学群里 99+ 条消息，回头再说）',
        2: 'QQ空间：\n\n“今天也要听着千千静听写作业。”\n\n（空间只装修了一句签名）',
        3: '网络硬盘：空的。\n\n2008 年的网速，传一首歌要十分钟。',
        4: '备忘录：\n\n· 周六 网吧 三号机\n· 带 U 盘\n· 还阿杰 5 块钱',
        5: 'QQ游戏：还没装。\n\n先玩桌面上的纸牌、扫雷、红心大战吧。',
        6: '手机QQ：没绑定手机。\n\n（短信一毛一条，舍不得）',
        7: '面板设置：不用设了，这样挺好。',
      };
      alertBox(tips[i] || '（还没做）', `QQ2008 - ${title}`, 'info');
    } }, inner);
    rail.append(b);
  });
  const up = el('button', { class: 'qq-rail-arrow up', title: '向上滚动列表', onclick: () => treeEl.scrollBy({ top: -60, behavior: 'smooth' }) });
  const down = el('button', { class: 'qq-rail-arrow down', title: '向下滚动列表', onclick: () => treeEl.scrollBy({ top: 60, behavior: 'smooth' }) });
  rail.append(up, down);

  // ---- 白色面板：整棵「分组 → 好友」树在一个滚动区里，点分组条就地展开/收起（原版 QQ 2008 的树形列表）
  const panel = el('div', { class: 'qq-panel' });
  const treeEl = el('div', { class: 'qq-tree' });
  const lowerEl = el('div', { class: 'qq-lower' });

  const mkRow = (f) => {
    const off = f.status === 'offline';
    const row = el('div', { class: `qq-frow${off ? ' off' : ''}`, title: `${f.nick}（${f.id}）· ${STATUS[f.status]?.label || ''}${f.sign ? '\n' + f.sign : ''}` },
      el('img', { class: 'qq-fav', src: avatarURL(f), alt: '', draggable: 'false' }),
      el('span', { class: 'qq-fnick', text: f.nick }));
    row.addEventListener('dblclick', () => openChat(f));
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault(); e.stopPropagation();
      showMenu(e.clientX, e.clientY, [
        { label: '发送即时消息', bold: true, onClick: () => openChat(f) },
        { label: '查看资料', onClick: () => showProfile(f.nick, f.id, f.sign, f.status) },
        { separator: true },
        { label: '删除好友', disabled: true },
      ]);
    });
    return row;
  };
  const fnBar = (label, info) => el('div', { class: 'qq-gbar qq-gbar-fn', text: label, title: label, onclick: () => alertBox(info, 'QQ2008', 'info') });

  let recentBtn = null;
  const paint = () => {
    const q = state.query.trim().toLowerCase();
    const all = GROUPS.flatMap((g) => g.friends);
    treeEl.replaceChildren();
    const empty = (text) => treeEl.append(el('div', { class: 'qq-empty', text }));

    if (q) {
      // 搜索：把命中的好友平铺出来
      const rows = all.filter((f) => f.nick.toLowerCase().includes(q) || f.id.includes(q));
      if (!rows.length) empty('没有找到符合条件的好友');
      rows.forEach((f) => treeEl.append(mkRow(f)));
    } else if (state.listMode === 'recent') {
      const rows = state.recent.map((id) => all.find((f) => f.id === id)).filter(Boolean);
      if (!rows.length) empty('暂无最近联系人');
      rows.forEach((f) => treeEl.append(mkRow(f)));
    } else {
      // 分组树：点一下分组条 → 该组的好友紧跟在它下面展开，其它分组顺次往下排
      GROUPS.forEach((g, i) => {
        const total = g.friends.length;
        const online = g.friends.filter((f) => f.status !== 'offline' && f.status !== 'invisible').length;
        const open = state.open.has(i);
        const text = g.name === '黑名单' ? g.name : `${g.name} (${online}/${total})`;
        const b = el('div', {
          class: `qq-gbar${open ? ' on' : ''}`, text, title: `${g.name}（点击${open ? '收起' : '展开'}）`,
          onclick: () => {
            state.selGroup = i; state.listMode = 'groups'; state.query = ''; search.value = '';
            if (state.open.has(i)) state.open.delete(i); else state.open.add(i);
            paint();
            b.scrollIntoView({ block: 'nearest' });
          },
        });
        b.addEventListener('contextmenu', (e) => {
          e.preventDefault(); e.stopPropagation();
          showMenu(e.clientX, e.clientY, [
            { label: open ? '收起分组' : '展开分组', bold: true, onClick: () => { if (open) state.open.delete(i); else state.open.add(i); paint(); } },
            { label: '查看群资料', onClick: () => alertBox(`${g.name}：${total} 人，${online} 人在线。`, 'QQ2008 - 分组', 'info') },
            { label: '重命名分组', disabled: true },
          ]);
        });
        treeEl.append(b);
        if (open) {
          const box = el('div', { class: 'qq-grows' });
          if (!g.friends.length) box.append(el('div', { class: 'qq-empty', text: '这个分组里还没有人' }));
          g.friends.forEach((f) => box.append(mkRow(f)));
          treeEl.append(box);
        }
      });
      // 参考图里「通讯录」「QQ群」是接在 10 个分组条下面的第 11、12 条
      treeEl.append(
        fnBar('通讯录', '通讯录是空的。\n\n2008 年的人还没养成把手机号存进 QQ 的习惯。'),
        fnBar('QQ群', 'QQ群：\n· 高二（3）班  （42/100）\n· CF 运输船爱好者  （188/200）\n· 千千静听皮肤交流  （36/100）\n\n（群还没建好，只能看看名字）'));
    }
    recentBtn?.classList.toggle('on', state.listMode === 'recent' && !q);
  };

  recentBtn = el('button', { class: 'qq-lbar', text: '最近联系人', onclick: () => { state.listMode = state.listMode === 'recent' ? 'groups' : 'recent'; state.query = ''; search.value = ''; paint(); treeEl.scrollTop = 0; } });
  lowerEl.append(recentBtn);
  state.repaintMain = paint;
  paint();
  // 标题栏「＋」：全部展开 / 全部收起
  const toggleAll = () => {
    if (state.open.size >= GROUPS.length) state.open.clear();
    else GROUPS.forEach((_, i) => state.open.add(i));
    state.listMode = 'groups'; state.query = ''; search.value = '';
    paint(); treeEl.scrollTop = 0;
  };
  const bar = titleBar(win, { kind: 'main', text: 'QQ2008-', acct: state.account, plus: true, onPlus: toggleAll, onClose: minimizeToTray });

  panel.append(treeEl, lowerEl);
  const body = el('div', { class: 'qq-body' }, rail, panel);

  search.addEventListener('input', () => { state.query = search.value; paint(); });
  search.addEventListener('keydown', (e) => { if (e.key === 'Escape') { state.query = ''; search.value = ''; paint(); } });
  searchBox.addEventListener('click', (e) => { if (e.target === searchBox || e.target.closest('.qq-ico, .qq-tri')) search.focus(); });

  // ---- 底部工具行
  const tools = el('div', { class: 'qq-tools' });
  const toolDefs = [
    ['t_msg', '消息管理器', () => alertBox('消息管理器：\n\n所有聊天记录都在各自的聊天窗口里。', 'QQ2008', 'info')],
    ['t_zone', 'QQ空间', () => alertBox('你的 QQ 空间：\n\n“听歌，写字，等放学。”\n\n（空间只装修了一句签名）', 'QQ2008', 'info')],
    ['t_globe', 'QQ游戏/浏览器', () => alertBox('QQ游戏大厅还没装。\n\n先玩桌面上的纸牌、扫雷、红心大战吧。', 'QQ2008', 'info')],
    ['t_game', 'QQ游戏', () => alertBox('QQ游戏大厅还没装。\n\n先玩桌面上的纸牌、扫雷、红心大战吧。', 'QQ2008', 'info')],
    ['t_pet', 'QQ宠物', () => alertBox('你的 QQ 宠物还没有领养。', 'QQ2008', 'info')],
    ['t_music', 'QQ音乐', () => alertBox('想听歌？把文件拖到桌面上的播放器里吧。', 'QQ2008', 'info')],
    ['t_video', 'QQ直播', () => alertBox('QQ直播还没装。\n\n（网速不够，看一会儿就卡）', 'QQ2008', 'info')],
  ];
  toolDefs.forEach(([ic, title, fn]) => tools.append(el('button', { class: 'qq-toolbtn', title, onclick: fn }, svg(I[ic], 'qq-tool-svg'))));

  // ---- 底部托盘条
  const dock = el('div', { class: 'qq-dock' },
    el('button', { class: 'qq-dock-tab', title: state.nickname, onclick: () => document.querySelector('.qq-avatar')?.click() }, svg(I.d_penguin, 'qq-dock-penguin')),
    el('button', { class: 'qq-dock-btn qq-dock-spk', title: '声音', onclick: () => alertBox('音量：开。\n\n“滴滴滴”就是从这里发出来的。', 'QQ2008', 'info') }, svg(I.d_spk, 'qq-dock-ico')),
    el('button', { class: 'qq-dock-btn qq-dock-mag', title: '查找', onclick: () => search.focus() }, svg(I.d_mag, 'qq-dock-ico')),
    el('button', { class: 'qq-find', text: '查找', onclick: () => search.focus() }),
    el('i', { class: 'qq-grip' }));

  const mainEl = el('div', { class: 'qq-win qq-main' }, bar, hdr, searchBox, body, tools, dock);

  // 右键菜单（空白处）：状态 + 退出（分组条 / 好友行各自有右键菜单并已 stopPropagation）
  mainEl.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.qq-frow')) return;
    e.preventDefault();
    showMenu(e.clientX, e.clientY, [
      ...STATUS_ORDER.map((id) => ({ label: STATUS[id].label, checked: state.status === id, onClick: () => setStatus(id) })),
      { separator: true },
      { label: '修改个性签名', onClick: () => changeSign(win) },
      { label: '退出 QQ2008', onClick: exitApp },
    ]);
  });

  root.replaceChildren(mainEl);
  syncTray();
  // 签名：放在头像区下方? 参考图里签名不占行，挂到昵称 title 上；双击头像区空白可改
  me.addEventListener('dblclick', () => changeSign(win));
  function changeSign(w) {
    promptBox('个性签名：', state.sign, 'QQ2008 - 修改个性签名').then((v) => {
      if (v == null) return;
      state.sign = v.trim().slice(0, 40);
      localStorage.setItem(LS.sign, state.sign);
      renderMain(w);
    });
  }
}

function showProfile(nick, id, sign, status) {
  const lines = [`QQ 号码：${id}`, `昵称：${nick}`, `个性签名：${sign || '（空）'}`];
  if (status) lines.push(`当前状态：${STATUS[status]?.label || status}`);
  lines.push('', 'QQ 等级：1 太阳 1 月亮 2 星星（12 级）');
  alertBox(lines.join('\n'), `${nick} - 个人资料`, 'info');
}

// ================================================================== 聊天窗口（400 × 385）
function openChat(friend) {
  const exist = state.chats.get(friend.id);
  if (exist) { exist.win.restore(); setTimeout(() => exist.input.focus(), 30); return exist; }

  state.unread.delete(friend.id); syncTray();
  state.recent = [friend.id, ...state.recent.filter((x) => x !== friend.id)].slice(0, 12);

  const log = el('div', { class: 'qq-log' });
  const input = el('textarea', { class: 'qq-chatinput', spellcheck: 'false' });
  const chat = { friend, win: null, el: null, log, input, closed: false, lastReply: '', autoReplied: false };

  const stamp = (d = new Date()) => [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');

  chat.append = (who, text, mine) => {
    const line = el('div', { class: `qq-line${mine ? ' me' : ''}`, title: stamp() },
      el('img', { class: 'qq-line-ico', src: mine ? MY_AVATAR : avatarURL(friend), alt: '', draggable: 'false' }),
      el('span', { class: 'qq-line-nick', text: `${who}：` }),
      el('span', { class: 'qq-line-text', text }));
    log.append(line);
    log.scrollTop = log.scrollHeight;
  };
  chat.sys = (text) => { log.append(el('div', { class: 'qq-line-sys', text })); log.scrollTop = log.scrollHeight; };

  chat.sys(`—— 与 ${friend.nick} 的聊天记录 ——`);
  if (friend.status !== 'offline') chat.append(friend.nick, friend.replies[0] || '在吗？', false);

  const shout = () => {
    if (!chat.el) return;
    chat.el.classList.remove('qq-shake'); void chat.el.offsetWidth; chat.el.classList.add('qq-shake');
    setTimeout(() => chat.el?.classList.remove('qq-shake'), 560);
  };

  const send = () => {
    const text = input.value.trim(); if (!text) return;
    input.value = '';
    pop.classList.remove('open');
    chat.append(state.nickname, text, true);
    scheduleReply(chat);
  };
  input.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return; // 输入法选词时按回车不要发送
    if (e.key === 'Enter' && !e.altKey) { e.preventDefault(); send(); }
  });

  // 表情浮层
  const emojiPop = el('div', { class: 'qq-emojis' }, EMOJI.map((ch) => {
    const b = el('button', { class: 'qq-emoji', text: ch });
    b.addEventListener('click', () => { input.value += ch; input.focus(); pop.classList.remove('open'); });
    return b;
  }));
  const pop = emojiPop;
  const toggleEmoji = () => emojiPop.classList.toggle('open');
  // 点浮层外面或按 Esc 收起表情面板
  const onDocDown = (e) => { if (emojiPop.classList.contains('open') && !emojiPop.contains(e.target)) emojiPop.classList.remove('open'); };
  const onDocKey = (e) => { if (e.key === 'Escape') emojiPop.classList.remove('open'); };
  document.addEventListener('pointerdown', onDocDown, true);
  document.addEventListener('keydown', onDocKey, true);
  chat.cleanupDoc = () => { document.removeEventListener('pointerdown', onDocDown, true); document.removeEventListener('keydown', onDocKey, true); };

  // 菜单栏：聊天 | 娱乐 | 应用 | 工具
  const menuRow = el('div', { class: 'qq-chatmenu' });
  ['聊天', '娱乐', '应用', '工具'].forEach((label, i) => {
    const btn = el('button', { class: `qq-cm${i === 0 ? ' on' : ''}`, text: label });
    btn.addEventListener('click', () => {
      const r = btn.getBoundingClientRect();
      showMenu(r.left, r.bottom + 1, chatMenuItems(label, chat, shout));
    });
    menuRow.append(btn);
  });

  // 工具栏：语音▼ / 传文件 / 短信 / 邀请
  const tbtn = (ic, label, arrow, fn) => {
    const b = el('button', { class: 'qq-ctb', onclick: fn }, svg(I[ic], 'qq-ctb-ico'), el('span', { text: label }), arrow ? el('i', { class: 'qq-caret' }) : null);
    return b;
  };
  const toolbar = el('div', { class: 'qq-chattools' },
    tbtn('c_voice', '语音', true, () => alertBox('对方没有麦克风。\n（其实 2008 年的网吧耳机也不太灵）', 'QQ2008 - 语音', 'info')),
    tbtn('c_file', '传文件', false, () => alertBox('“阿杰”试图向您发送文件：\n\nCF运输船点位图.doc（12.5KB）\n\n已拒绝。', 'QQ2008 - 传文件', 'info')),
    tbtn('c_sms', '短信', false, () => alertBox('短信：还没有绑定手机。\n（短信一毛一条，舍不得）', 'QQ2008 - 短信', 'info')),
    tbtn('c_invite', '邀请', false, () => alertBox('邀请好友一起语音？\n\n对方不在线。', 'QQ2008 - 邀请', 'info')));

  // 格式条（输入框上方的小图标）
  const fmt = el('div', { class: 'qq-fmt' },
    el('button', { class: 'qq-fmtbtn qq-fmtA', title: '字体', text: 'A', onclick: () => alertBox('字体就用宋体 12 号，2008 年的人都用这个。', 'QQ2008 - 字体', 'info') }),
    el('button', { class: 'qq-fmtbtn', title: '表情', onclick: toggleEmoji }, svg(I.f_smile)),
    el('button', { class: 'qq-fmtbtn', title: '魔法表情', onclick: () => alertBox('魔法表情要彩钻，咱们没有。', 'QQ2008', 'info') }, svg(I.f_magic)),
    el('i', { class: 'qq-caret qq-fmt-caret' }),
    el('i', { class: 'qq-fmtsep' }),
    el('button', { class: 'qq-fmtbtn', title: '发送图片', onclick: () => alertBox('发图片得先把照片传到自己 QQ 空间的相册里。\n\n（2008 年的照片，手机拍一张才 30 万像素）', 'QQ2008 - 发送图片', 'info') }, svg(I.f_pic)),
    el('button', { class: 'qq-fmtbtn', title: '窗口抖动', onclick: () => { chat.sys('您发送了一个窗口抖动。'); shout(); } }, svg(I.f_shake)),
    el('button', { class: 'qq-fmtbtn', title: '聊天记录', onclick: () => chat.sys('（消息记录就是上面这些）') }, svg(I.f_hist)),
    el('button', { class: 'qq-fmtbtn', title: '截图', onclick: () => alertBox('截图功能得等 QQ 带截图的时候才有。', 'QQ2008', 'info') }, svg(I.f_shot)));

  const foot = el('div', { class: 'qq-chatfoot' },
    el('span', { class: 'qq-hint', text: '按Ctrl+Enter键发送消息' }),
    el('button', { class: 'qq-sbtn', text: '关闭(C)', onclick: () => chat.win?.close() }),
    el('button', { class: 'qq-sbtn qq-send', onclick: send }, el('span', { text: '发送(S)' }), el('i', { class: 'qq-caret qq-send-caret' })));

  // 右侧 QQ 秀
  const side = el('div', { class: 'qq-chatright' },
    el('div', { class: 'qq-sidecap' }, el('i', { class: 'qq-tri qq-tri-blue' }), el('span', { text: '对方形象' }), el('b', { text: '»' })),
    el('div', { class: 'qq-show' }, el('img', { src: 'img/qq2008/qqshow-male.png', alt: '', draggable: 'false' })),
    el('div', { class: 'qq-sidemid' },
      svg('<svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="5" fill="#ff9ec4" stroke="#d0608c"/><circle cx="7" cy="7" r="2" fill="#ffe27a"/></svg>'),
      svg('<svg viewBox="0 0 14 14"><path d="M7 1.4l1.8 3.7 4 .6-2.9 2.8.7 4L7 10.6l-3.6 1.9.7-4L1.2 5.7l4-.6z" fill="#ffd23c" stroke="#c98a00" stroke-width=".7"/></svg>')),
    el('div', { class: 'qq-sidecap' }, el('i', { class: 'qq-tri qq-tri-blue' }), el('span', { text: '我的形象' }), el('b', { text: '»' })),
    el('div', { class: 'qq-show qq-show-me' }, el('img', { src: 'img/qq2008/qqshow-female.png', alt: '', draggable: 'false' })));

  const host = el('div', { class: 'qq-host' });
  const chatEl = el('div', { class: 'qq-win qq-chat' },
    el('div', { class: 'qq-title qq-title-chat' }),  // 占位，等 cwin 建好换成真标题栏
    menuRow, toolbar,
    el('div', { class: 'qq-chatmain' },
      el('div', { class: 'qq-chatleft' }, log, fmt, input, foot),
      side),
    emojiPop);
  chat.el = chatEl;
  host.append(chatEl);
  // 点一下聊天窗任意位置就把这个小窗的未读消掉（任务栏/其它方式激活窗口不一定经过 onActivate）
  const clearUnread = () => { if (state.unread.delete(friend.id)) syncTray(); };
  chatEl.addEventListener('pointerdown', clearUnread);

  const cwin = runtime.wm.open({
    id: `qq-chat-${friend.id}`, appId: 'qq2008', title: friend.nick, icon: 'qq2008',
    w: 400, h: 385, minW: 360, minH: 320, frameless: true, maximizable: true, body: host,
    onActivate: () => { clearUnread(); emojiPop.classList.remove('open'); },
    onClose: () => { chat.closed = true; chat.cleanupDoc?.(); state.chats.delete(friend.id); if (state.unread.delete(friend.id)) syncTray(); },
  });
  chat.win = cwin;
  const realTitle = titleBar(cwin, { kind: 'chat', icon: true, text: `与 ${friend.nick} 聊天中`, onMax: () => cwin.toggleMax(), onClose: () => cwin.close() });
  chatEl.querySelector('.qq-title').replaceWith(realTitle);

  state.chats.set(friend.id, chat);
  state.repaintMain?.(); // 「最近联系人」列表跟着更新
  setTimeout(() => input.focus(), 80);
  return chat;
}

function chatMenuItems(label, chat, shout) {
  if (label === '聊天') return [
    { label: '查看消息记录', onClick: () => chat.sys('（消息记录就是上面这些）') },
    { label: '清空聊天记录', onClick: () => chat.log.replaceChildren() },
    { separator: true },
    { label: '关闭窗口', onClick: () => chat.win?.close() },
  ];
  if (label === '娱乐') return [
    { label: '发送窗口抖动', onClick: () => { chat.sys('您发送了一个窗口抖动。'); shout(); } },
    { label: '魔法表情', disabled: true },
    { label: '涂鸦', disabled: true },
  ];
  if (label === '应用') return [
    { label: 'QQ 空间', onClick: () => alertBox('你的 QQ 空间：\n\n“听歌，写字，等放学。”', 'QQ2008', 'info') },
    { label: 'QQ 游戏', onClick: () => alertBox('QQ 游戏大厅还没装。', 'QQ2008', 'info') },
  ];
  return [
    { label: '字体设置…', onClick: () => alertBox('字体就用宋体 12 号，2008 年的人都用这个。', 'QQ2008 - 字体', 'info') },
    { label: '语音视频…', disabled: true },
    { separator: true },
    { label: '屏幕截图', disabled: true },
  ];
}

// 收到一条消息
function receive(chat, text) {
  if (chat.closed) return;
  chat.append(chat.friend.nick, text, false);
  soundMsg();
  const win = chat.win;
  const active = win && win.state !== 'min' && runtime.wm.active === win;
  if (!active) {
    state.unread.add(chat.friend.id); syncTray();
    balloon('QQ2008', `${chat.friend.nick}：${text}`, 3800);
    chat.el?.classList.add('qq-flash');
    setTimeout(() => chat.el?.classList.remove('qq-flash'), 1250);
  }
}

function scheduleReply(chat) {
  const f = chat.friend;
  if (chat.closed) return;
  if (f.status === 'offline') { setTimeout(() => { if (!chat.closed) chat.sys('对方处于离线状态，消息将通过服务器转发。'); }, 600); return; }
  if (AUTO_REPLY_STATUS.has(state.status) && !chat.autoReplied) {
    chat.autoReplied = true;
    setTimeout(() => { if (!chat.closed) chat.sys('【自动回复】我现在有事不在，一会儿再联系你。'); }, 350);
  }
  const pool = (f.replies && f.replies.length) ? f.replies : ['嗯嗯', '好的', '哈哈'];
  let reply = pool[Math.floor(Math.random() * pool.length)];
  if (reply === chat.lastReply && pool.length > 1) reply = pool[(pool.indexOf(reply) + 1) % pool.length];
  chat.lastReply = reply;
  setTimeout(() => receive(chat, reply), 700 + Math.random() * 1300);
}

// ================================================================== 入口
export function open() {
  if (state.win) { state.win.restore(); return state.win; }
  const area = runtime.wm.workArea();
  const host = el('div', { class: 'qq-host' });
  const win = runtime.wm.open({
    id: 'qq2008', appId: 'qq2008', title: 'QQ用户登录', icon: 'qq2008',
    w: 330, h: 306, minW: 214, minH: 240, frameless: true,
    x: Math.max(16, Math.round((area.w - 330) / 2)),
    y: Math.max(16, Math.round((area.h - 306) / 2 - 44)),
    body: host,
    onClose: () => cleanup(),
  });
  state.win = win; state.root = host; state.stage = 'login';
  state.query = ''; state.listMode = 'groups'; state.selGroup = 0; state.open = new Set([0]);
  renderLogin(win);
  return win;
}

export function close() { exitApp(); }