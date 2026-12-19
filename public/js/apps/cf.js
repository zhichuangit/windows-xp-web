// 穿越火线 CF —— 2008 年的枪战网游（致敬复刻 · 细节强化版）
// 800×600：登录器（大区/公告/连接进度）→ 大厅仓库（横条武器卡 + 参数预览 + 局部刷新）→ 房间列表（军衔/房主/聊天频道/倒计时）
// → 载入（双方名单/俯视图/贴士）→ 运输船第一人称战斗（1/2/3 切枪、AWM 开镜、连杀/ACE/低血/暂停）→ 16 人战绩结算。
// 素材原创：public/img/cf/ 为 AI 生成原创图；界面、徽章、雷达、音效全部代码绘制 / WebAudio 合成。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';

const IMG = (n) => `img/cf/${n}.png`;

const SERVERS = {
  telecom: [
    ['广东电信四区', '0.1.5', '良好', true], ['湖南电信一区', '0.1.5', '较差', true], ['广东电信三区', '0.1.5', '良好', true],
    ['湖北电信一区', '0.1.5', '良好', false], ['湖北电信二区', '0.1.5', '良好', false], ['重庆电信一区', '0.1.5', '较差', false],
    ['四川电信一区', '0.1.5', '较差', false], ['福建电信一区', '0.1.5', '停机', false], ['浙江电信一区', '0.1.5', '良好', false],
    ['陕西电信一区', '0.1.5', '较差', false], ['上海电信一区', '0.1.5', '较差', false], ['上海电信二区', '0.1.5', '良好', false],
  ],
  unicom: [
    ['北京网通一区', '0.1.5', '良好', true], ['山东网通二区', '0.1.5', '良好', false], ['东北网通一区', '0.1.5', '较差', false],
    ['河南网通二区', '0.1.5', '良好', false], ['河北网通一区', '0.1.5', '良好', false], ['山西网通一区', '0.1.5', '较差', false],
  ],
};
// 大区延迟与负载（按名字哈希稳定生成）
function srvNet(name, st) { let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 997; const ping = st === '停机' ? 0 : 12 + h % 60; const load = st === '停机' ? 0 : Math.min(5, 1 + Math.floor(h % 5)); return { ping, load }; }

const WEAPONS = [
  { id: 'ak47', name: 'AK-47', slot: 'primary', kind: 'weapon', type: '步枪', desc: '威力大、后坐力大，点射更稳', price: '12000 GP', owned: true, st: { 威力: 86, 射速: 58, 精度: 72, 后坐力: 46, 便携: 70 } },
  { id: 'm4a1', name: 'M4A1', slot: 'primary', kind: 'weapon', type: '步枪', desc: '稳定连射、精度高，新手首选', price: '15000 GP', owned: true, st: { 威力: 74, 射速: 82, 精度: 84, 后坐力: 72, 便携: 74 } },
  { id: 'awm', name: 'AWM狙击枪', slot: 'primary', kind: 'weapon', type: '狙击枪', desc: '一枪一个，右键开镜、开镜更准', price: '8800 CF点/7天', owned: true, st: { 威力: 100, 射速: 18, 精度: 96, 后坐力: 30, 便携: 42 } },
  { id: 'm4camo', name: 'M4A1-迷彩', slot: 'primary', kind: 'weapon', type: '步枪', desc: '迷彩涂装，暂无获取途径', price: '—', owned: false, st: { 威力: 76, 射速: 84, 精度: 86, 后坐力: 74, 便携: 76 }, icon: 'm4a1' },
  { id: 'deagle', name: '沙漠之鹰', slot: 'secondary', kind: 'weapon', type: '手枪', desc: '副武器，单发威力大、换弹快', price: '8000 GP', owned: true, st: { 威力: 70, 射速: 40, 精度: 62, 后坐力: 44, 便携: 88 } },
  { id: 'knife', name: '尼泊尔军刀', slot: 'melee', kind: 'weapon', type: '近战', desc: '贴身一刀，无弹药限制', price: '6000 GP', owned: true, st: { 威力: 90, 射速: 60, 精度: 40, 后坐力: 100, 便携: 96 } },
  { id: 'grenade', name: '高爆手雷', slot: 'throw', kind: 'weapon', type: '投掷', desc: '范围伤害，战后结算不消耗', price: '3000 GP', owned: true, st: { 威力: 95, 射速: 10, 精度: 20, 后坐力: 100, 便携: 80 } },
  { id: 'shovel', name: '军用铁锹', slot: 'melee', kind: 'weapon', type: '近战', desc: '老兵的浪漫，暂无获取途径', price: '—', owned: false, st: { 威力: 92, 射速: 48, 精度: 35, 后坐力: 100, 便携: 70 }, icon: 'knife' },
  { id: 'armor', name: '防弹衣', slot: 'armor', kind: 'gear', type: '防具', desc: 'AC +100，先扣护甲再扣血', price: '3000 GP', owned: true, iconTxt: '🦺', st: { 防护: 80, 便携: 60 } },
  { id: 'helmet', name: '防弹头盔', slot: 'helmet', kind: 'gear', type: '防具', desc: '头部防护，减少爆头伤害', price: '2000 GP', owned: true, iconTxt: '🪖', st: { 防护: 70, 便携: 80 } },
];
const WMAP = Object.fromEntries(WEAPONS.map((w) => [w.id, w]));
const SLOT_CN = { primary: '主武器', secondary: '副武器', melee: '近战武器', throw: '投掷武器', armor: '防具', helmet: '防具' };
const BAGS = [
  { primary: 'ak47', secondary: 'deagle', melee: 'knife' },
  { primary: 'm4a1', secondary: 'deagle', melee: 'knife' },
  { primary: 'awm', secondary: 'deagle', melee: 'knife' },
];
// 战斗武器参数：弹药、备弹、两发间隔(秒)、枪声音色
const WDEF = {
  ak47: { mag: 30, res: 90, rate: 0.14, slot: 'primary', sound: 140, soundDur: 0.16 },
  m4a1: { mag: 30, res: 90, rate: 0.10, slot: 'primary', sound: 180, soundDur: 0.12 },
  awm: { mag: 5, res: 20, rate: 0.85, slot: 'primary', sound: 96, soundDur: 0.28, scope: true },
  deagle: { mag: 7, res: 35, rate: 0.30, slot: 'secondary', sound: 210, soundDur: 0.14 },
  knife: { slot: 'melee' },
};
const TEAM_T = [
  { n: '追风少年', me: true, lv: '下士', medal: '▲', vip: false, owner: true },
  { n: 'BOT-阿飞', lv: '中士', medal: '◆', vip: false }, { n: 'BOT-老K', lv: '上士', medal: '✦', vip: true },
  { n: '狙神小马', lv: '下士', medal: '▲', vip: false }, { n: '网吧五连坐', lv: '列兵', medal: '●', vip: false },
  { n: '', lv: '' }, { n: '', lv: '' }, { n: '', lv: '' },
];
const TEAM_B = [
  { n: 'BOT-铁头', lv: '少尉', medal: '❖', vip: true }, { n: 'BOT-大白', lv: '中士', medal: '◆', vip: false },
  { n: '夜雨声烦', lv: '上士', medal: '✦', vip: false }, { n: 'BOT-黑鹰', lv: '中尉', medal: '✪', vip: false },
  { n: '', lv: '' }, { n: '', lv: '' }, { n: '', lv: '' }, { n: '', lv: '' },
];
const GOAL = 20;      // 先到 20 杀获胜
const BATTLE_SEC = 90;
const COVER = [ // 敌人露头的掩体点（x 为脚底中心，y 为脚底，h 为身高像素）
  { x: 150, y: 448, h: 150 }, { x: 268, y: 470, h: 160 }, { x: 392, y: 438, h: 136 },
  { x: 520, y: 468, h: 158 }, { x: 648, y: 452, h: 148 }, { x: 706, y: 418, h: 128 }, { x: 86, y: 410, h: 124 },
];
const NEWS = {
  '公告': [
    ['2008-06-06', '【公告】穿越火线 V0.2.0 体验服 大区列表与版本说明'],
    ['2008-06-06', '新地图「运输船」正式上线：货轮甲板，集装箱与木箱交错，适合中近距离对枪。'],
    ['2008-06-05', '团队竞技模式：潜伏者 vs 保卫者，先击杀 20 人获胜，单局时长 90 秒。'],
    ['2008-06-04', '大厅「个人仓库」可切换主武器：AK-47 / M4A1 / AWM狙击枪，单击看参数，双击装备。'],
    ['2008-06-03', '战斗操作：鼠标左键开火，右键开镜（AWM），1/2/3 切换主武器/沙鹰/军刀，R 换弹，Esc 暂停。'],
    ['2008-06-02', '服务器状态：绿色「良好」可正常进入；红色「较差」可能掉线；标注【停机】的大区维护中。'],
    ['2008-06-01', '温馨提示：进入大区前请先在右侧选择大区，再点击绿色「开 始」按钮；也支持 ↑↓ 选择、Enter 确认。'],
    ['2008-05-30', '本程序为 2008 年网吧回忆的致敬复刻，全部素材原创生成，不包含任何官方图片与音频。'],
  ],
  '活动': [
    ['2008-06-06', '【活动】网吧集结号：活动期间每局结算 GP 双倍（示例活动，仅展示）。'],
    ['2008-06-01', '【活动】周末在线送 M4A1-迷彩 7 天体验卡（暂未开放领取）。'],
    ['2008-05-28', '【活动】新兵入伍礼：首次进入游戏赠送 15000 CF 点。'],
  ],
  '新闻': [
    ['2008-06-06', '【新闻】穿越火线体验服今日开服，电信四区全新开放。'],
    ['2008-06-05', '【新闻】运输船地图攻略：集装箱拐角是爆头位，注意雷达红点。'],
    ['2008-06-02', '【新闻】职业战队巡礼：潜伏者阵营本周胜率 52%。'],
  ],
};
const LOAD_TIPS = [
  '提示：瞄准头盔命中算爆头，得分更高；按 R 换弹。',
  '提示：数字键 1/2/3 切换主武器、沙鹰、军刀；AWM 右键开镜。',
  '提示：连杀 3 人获得 ACE 徽章，连杀会有额外提示音。',
  '提示：血量低于 30 会听到心跳声，找掩体后撤再反击。',
];
const CHAT_CH = ['普通', '战队', '私聊'];

const state = {
  win: null, root: null, stage: 'login', timers: [], raf: 0,
  tab: 'telecom', server: null, noticeTab: '公告', connecting: false,
  equipped: { primary: 'ak47', secondary: 'deagle', melee: 'knife', throw: 'grenade', armor: 'armor', helmet: 'helmet' },
  sel: 'ak47', lobbyTab: '武器',
  expPct: 38,
  bag: 0, ready: false, chatCh: '普通', roomChatCount: 0,
  b: null,
};

// ------------------------------------------------------------------ 工具 / 音效
const later = (fn, ms) => { const id = setTimeout(() => { state.timers = state.timers.filter((t) => t !== id); fn(); }, ms); state.timers.push(id); return id; };
function clearTimers() {
  state.timers.forEach(clearTimeout); state.timers = [];
  if (state.raf) { cancelAnimationFrame(state.raf); state.raf = 0; }
  state.b = null; state.connecting = false; state.ready = false;
}
function toast(text) {
  if (!state.root) return;
  const t = el('div', { class: `cf-toast${state.stage === 'login' ? ' low' : state.stage === 'lobby' ? ' bot' : ''}`, text });
  state.root.append(t); setTimeout(() => t.remove(), 1950);
}
let ac = null;
function actx() { try { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; if (!ac) ac = new C(); if (ac.state === 'suspended') ac.resume(); return ac; } catch { return null; } }
function tone(freq, at, dur, type = 'square', vol = 0.06, slide = 0) {
  const c = actx(); if (!c) return;
  const o = c.createOscillator(); const g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, at); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), at + dur);
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(c.destination); o.start(at); o.stop(at + dur + 0.02);
}
function noise(at, dur, vol = 0.1, hp = 600) {
  const c = actx(); if (!c) return;
  const n = Math.floor(c.sampleRate * dur); const buf = c.createBuffer(1, n, c.sampleRate); const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2);
  const src = c.createBufferSource(); src.buffer = buf; const g = c.createGain(); const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp;
  g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(f).connect(g).connect(c.destination); src.start(at);
}
const sfx = {
  click() { const c = actx(); if (c) tone(720, c.currentTime, 0.04, 'square', 0.045, -220); },
  shot(kind) {
    const c = actx(); if (!c) return; const t = c.currentTime;
    if (kind === 'knife') { noise(t, 0.1, 0.12, 1800); tone(520, t, 0.07, 'triangle', 0.06, -260); return; }
    const w = WDEF[kind] || WDEF.ak47; const heavy = kind === 'awm';
    noise(t, w.soundDur + 0.04, heavy ? 0.3 : 0.22, heavy ? 180 : 300);
    tone(w.sound, t, w.soundDur, 'sawtooth', heavy ? 0.16 : 0.12, -90);
    noise(t + 0.02, 0.05, 0.06, 2400);
  },
  hit() { const c = actx(); if (!c) return; const t = c.currentTime; tone(980, t, 0.05, 'square', 0.07); tone(1480, t + 0.03, 0.07, 'square', 0.05); },
  head() { const c = actx(); if (!c) return; const t = c.currentTime; tone(1568, t, 0.06, 'triangle', 0.09); tone(2093, t + 0.05, 0.14, 'triangle', 0.09); noise(t, 0.12, 0.1, 1200); },
  multi(n) { const c = actx(); if (!c) return; const t = c.currentTime; [784, 988, 1175, 1568].slice(0, Math.min(4, n)).forEach((f, i) => tone(f, t + i * 0.06, 0.12, 'square', 0.07)); },
  hurt() { const c = actx(); if (!c) return; const t = c.currentTime; tone(180, t, 0.16, 'sawtooth', 0.1, -110); },
  reload() { const c = actx(); if (!c) return; const t = c.currentTime; tone(340, t, 0.05, 'square', 0.07); tone(260, t + 0.16, 0.05, 'square', 0.07); tone(520, t + 1.15, 0.07, 'square', 0.07); },
  switch() { const c = actx(); if (!c) return; const t = c.currentTime; tone(420, t, 0.04, 'square', 0.06); tone(560, t + 0.07, 0.05, 'square', 0.06); },
  heart() { const c = actx(); if (!c) return; const t = c.currentTime; tone(62, t, 0.09, 'sine', 0.16, -18); tone(54, t + 0.16, 0.1, 'sine', 0.12, -14); },
  die() { const c = actx(); if (!c) return; const t = c.currentTime; tone(300, t, 0.4, 'sawtooth', 0.1, -240); },
  win() { const c = actx(); if (!c) return; const t = c.currentTime; [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.12, 0.2, 'triangle', 0.08)); },
  lose() { const c = actx(); if (!c) return; const t = c.currentTime; [392, 330, 262, 196].forEach((f, i) => tone(f, t + i * 0.15, 0.24, 'triangle', 0.08)); },
  tick() { const c = actx(); if (c) tone(880, c.currentTime, 0.07, 'square', 0.06); },
};
const btn = (text, cls, fn, title) => { const b = el('button', { class: `cf-btn ${cls || ''}`, text, title: title || '' }); b.addEventListener('click', (e) => { e.stopPropagation(); sfx.click(); fn(e); }); return b; };
const hashOf = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return Math.abs(h); };

// ================================================================== 登录器
function renderLogin() {
  clearTimers(); state.stage = 'login'; state.connecting = false;
  const stage = el('div', { class: 'cf-stage cf-metal cf-login' });

  const top = el('div', { class: 'cf-login-top' },
    el('div', { class: 'cf-logo', html: '穿越火线<small>CROSS FIRE</small>' }),
    el('div', { class: 'links' },
      ...['CF点充值', '荣誉系统', '战队系统', 'CF会员'].map((t) => { const c = el('span', { class: 'cf-chip', text: t }); c.addEventListener('click', () => toast(`「${t}」暂未开放，请登录游戏后在商城查看。`)); return c; })));

  // 左侧：横幅（运输船画面 + 斜切标题）+ 公告（页签 + 自动滚动）
  const noticeBody = el('div', { class: 'cf-notice-body' });
  const noticeTrack = el('div', { class: 'cf-notice-track' });
  noticeBody.append(noticeTrack);
  let scrollTimer = 0, scrollPaused = false;
  const paintNews = () => {
    noticeTrack.replaceChildren(...NEWS[state.noticeTab].map(([date, text]) => el('div', { class: 'cf-news' }, el('span', { class: 'dt', text: `[${date}]` }), el('span', { text }))));
    noticeBody.scrollTop = 0;
    if (scrollTimer) clearInterval(scrollTimer);
    scrollTimer = setInterval(() => {
      if (state.stage !== 'login' || scrollPaused) return;
      noticeBody.scrollTop += 1;
      if (noticeBody.scrollTop + noticeBody.clientHeight >= noticeBody.scrollHeight) noticeBody.scrollTop = 0;
    }, 70);
    state.timers.push(scrollTimer);
  };
  noticeBody.addEventListener('mouseenter', () => { scrollPaused = true; });
  noticeBody.addEventListener('mouseleave', () => { scrollPaused = false; });
  const noticeTabs = el('div', { class: 'cf-notice-tabs' });
  const paintNoticeTabs = () => {
    noticeTabs.replaceChildren(el('span', { class: 'lbl', text: '📢' }), ...Object.keys(NEWS).map((k) => {
      const t = el('div', { class: `t${state.noticeTab === k ? ' on' : ''}`, text: k });
      t.addEventListener('click', () => { sfx.click(); state.noticeTab = k; paintNoticeTabs(); paintNews(); });
      return t;
    }));
  };
  paintNoticeTabs(); paintNews();
  const banner = el('div', { class: 'cf-login-banner' }, el('img', { class: 'cf-bn-logo', src: 'img/cf/logo-official.png', alt: '' }), el('b', { text: 'CF CROSS FIRE' }), el('i', { text: 'MERCENARY FORCES · GLOBAL RISK' }));
  const notice = el('div', { class: 'cf-notice' }, noticeBody);
  stage.append(top, el('div', { class: 'cf-login-main' }, banner, el('em', { class: 'cf-ver', text: 'V0.2.0' }), noticeTabs, notice));

  // 右侧：注册 + 大区
  const reg = el('div', { class: 'cf-reg' },
    btn('注册帐号', 'blue cf-regbtn', () => toast('请前往官网注册 QQ 帐号后再登录游戏。')),
    btn('注册防沉迷', 'blue cf-regbtn', () => toast('防沉迷信息已提交（示例）。')));
  const list = el('div', { class: 'cf-srv-list' });
  const tabsEl = el('div', { class: 'cf-tabs' });
  const head = el('div', { class: 'cf-srv-head' }, el('span', { text: '大区名称' }), el('span', { text: '版本' }), el('span', { text: '网络状态' }));
  const rows = () => [...list.querySelectorAll('.cf-srv-row')];
  const paintServers = () => {
    tabsEl.replaceChildren(...[['telecom', '电信区'], ['unicom', '网通区']].map(([k, n]) => {
      const t = el('div', { class: `cf-tab${state.tab === k ? ' on' : ''}`, text: n });
      t.addEventListener('click', () => { sfx.click(); state.tab = k; state.server = null; paintServers(); });
      return t;
    }));
    list.replaceChildren();
    SERVERS[state.tab].forEach(([name, ver, st, isNew]) => {
      const down = st === '停机';
      const key = `${state.tab}:${name}`;
      const row = el('div', { class: `cf-srv-row${down ? ' down' : ''}${state.server === key ? ' on' : ''}`, title: down ? '该大区正在停机维护' : `点击选择 ${name}` },
        el('span', { class: 'nm' }, el('span', { text: name }), isNew ? el('i', { class: 'new', text: '【新】' }) : null, down ? el('i', { class: 'down-tag', text: '【停机】' }) : null),
        el('span', { class: 'ver', text: ver }),
        el('span', { class: `st ${st === '良好' ? 'good' : 'bad'}`, text: st }));
      row.dataset.key = key;
      row.addEventListener('click', () => {
        if (down) { toast(`${name}【停机】正在停机维护，请选择其他大区。`); return; }
        if (state.connecting) return;
        sfx.click(); state.server = key; rows().forEach((r) => r.classList.toggle('on', r.dataset.key === key));
      });
      list.append(row);
    });
  };
  paintServers();

  // 开始 + 连接进度
  const connFill = el('i'); const connTxt = el('span', { text: '' });
  const connEl = el('div', { class: 'cf-connect' }, connTxt, el('div', { class: 'cf-connect-bar' }, connFill));
  connEl.style.display = 'none';
  const start = btn('开 始', 'green big', () => {
    if (state.connecting) return;
    if (!state.server) { toast('请先在右侧选择一个大区（↑↓ 选择，Enter 确认）。'); return; }
    const [tab, name] = state.server.split(':');
    const info = SERVERS[tab].find((s) => s[0] === name);
    if (info && info[2] === '停机') { toast(`${name}【停机】正在停机维护，请选择其他大区。`); return; }
    state.connecting = true;
    start.textContent = '连接中…'; start.disabled = true;
    const row = rows().find((r) => r.dataset.key === state.server); row?.classList.add('connecting');
    connEl.style.display = 'flex'; connTxt.textContent = `正在连接 ${name} … 0%`; connFill.style.width = '0%';
    let p = 0;
    const tick = () => {
      if (state.stage !== 'login' || !state.connecting) return;
      p = Math.min(100, p + 9 + Math.random() * 14); connFill.style.width = p + '%'; connTxt.textContent = `正在连接 ${name} … ${Math.floor(p)}%`;
      if (p >= 100) { later(() => { if (state.stage === 'login') renderLobby(); }, 160); } else later(tick, 70);
    };
    later(tick, 80);
  });
  start.classList.add('cf-login-start');

  // 右侧：注册按钮 + 大区面板（页签 / 三列表格 / 开始）
  const startRow = el('div', { class: 'cf-start-row' }, start, connEl);
  const right = el('div', { class: 'cf-login-right' }, reg, el('div', { class: 'cf-srv-panel' }, tabsEl, el('div', { class: 'cf-srv-table' }, head, list), startRow));
  stage.append(right);
  const legal = el('div', { class: 'cf-login-legal' },
    el('img', { class: 'cf-penguin', src: '../img/qq2008/penguins-trio.png', alt: '' }),
    el('div', { class: 'cf-legal-txt', html: 'Copyright ©1998-2008 Tencent Inc. All Rights Reserved<br>Copyright ©NEOWIZ GAMES. All rights reserved.<br>Copyright ©2002-2008 SmileGate Inc. All rights reserved.' }),
    el('div', { class: 'cf-legal-logos' }, el('span', { class: 'l-tx', text: '腾讯游戏' }), el('span', { class: 'l-nw', text: 'neowiz' }), el('span', { class: 'l-sg', text: 'SmileGate' })));
  stage.append(legal);
  state.root.replaceChildren(stage);
  state._loginKey = (e) => {
    if (state.stage !== 'login' || state.connecting || runtime.wm.active !== state.win) return;
    const list2 = rows().filter((r) => !r.classList.contains('down'));
    if (!list2.length) return;
    const cur = list2.findIndex((r) => r.dataset.key === state.server);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); const d = e.key === 'ArrowDown' ? 1 : -1; const ni = cur < 0 ? (d > 0 ? 0 : list2.length - 1) : (cur + d + list2.length) % list2.length;
      state.server = list2[ni].dataset.key; sfx.click(); rows().forEach((r) => { r.classList.toggle('on', r.dataset.key === state.server); }); list2[ni].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') { e.preventDefault(); start.click(); }
  };
}

// ================================================================== 大厅仓库
function statRow(label, v) { return el('div', { class: 'pv-stat' }, el('span', { text: label }), el('div', { class: 'pv-bar' }, el('i', { style: `width:${v}%` }))); }
function pvIcon(w) { return w.kind === 'gear' ? el('div', { class: 'pv-emoji', text: w.iconTxt || '❔' }) : el('img', { src: IMG(w.icon || w.id), alt: w.name }); }

function renderLobby() {
  clearTimers(); state.stage = 'lobby';
  if (!state.sel || !WMAP[state.sel]) state.sel = 'ak47';
  const stage = el('div', { class: 'cf-stage cf-metal' });
  const nav = el('div', { class: 'cf-nav' },
    el('div', { class: 'cf-logo', html: '穿越火线' }),
    btn('兑换码', 'nv nv-purple', () => toast('兑换码输入框：CF-2008-8888（示例）已过期。')),
    btn('个人仓库', 'nv nv-green on', () => toast('当前就在个人仓库。')),
    btn('游戏商城', 'nv nv-orange', () => toast('商城维护中，GP 商城明天开放。')),
    btn('积分商城', 'nv nv-blue', () => toast('积分商城：你的积分 0，暂时换不了东西。')),
    btn('开始游戏', 'nv nv-red', () => { state.ready = false; state._counting = false; renderRoom(); }),
    el('div', { class: 'sp' }),
    el('div', { class: 'player' }, el('span', { class: 'medal gold', text: '▲' }), el('span', { class: 'pname', text: '追风少年' }), el('span', { class: 'pmeta', text: '下士 · 0.2.0 · ' + (state.server ? state.server.split(':')[1] : '广东电信四区') }), el('span', { class: 'pcoin', html: 'GP <b>35000</b>　CF点 <b>15000</b>' })),
    btn('⚙', 'gear-btn', () => openSettings(), '设置'));

  // ---------------- 左列
  const gearEl = el('div', { class: 'cf-gear' });
  const gearList = ['primary', 'secondary', 'melee', 'throw'];
  const armorLine = el('div', { class: 'cf-strip' });
  const left = el('div', { class: 'cf-lobby-left' },
    el('div', { class: 'cf-pinfo' },
      el('div', { class: 'avatar', text: '追' }),
      el('div', { class: 'meta' },
        el('div', { class: 'row1' }, el('b', { text: '追风少年' }), el('span', { class: 'medal gold', text: '▲' }), el('span', { class: 'lv', text: '下士 Lv.6' })),
        el('div', { class: 'row2', text: '杀敌 0 / 死亡 0　爆头 0　荣誉点 0' }),
        el('div', { class: 'row3' }, el('div', { class: 'exp', title: '经验 1300 / 2500' }, el('i', { style: `width:${state.expPct}%` }))))),
    el('div', { class: 'cf-strip cf-coin', html: '我的GP　<b>35000 GP</b>　<span>防弹衣 3000 GP</span>' }),
    el('div', { class: 'cf-strip cf-coin', html: '我的CF点　<b>15000 CF点</b>　<span>AWM 7 天 8800</span>' }),
    el('div', { class: 'cf-sub-tabs' }, ...['武器', '角色', '道具'].map((t, i) => el('div', { class: `t${i === 0 ? ' on' : ''}`, text: t, title: i ? '本页签仅作展示' : '' }))),
    el('div', { class: 'cf-strip cf-tip', text: '已装备（单击卡片看参数，双击装备）' }),
    gearEl,
    el('div', { class: 'cf-gear-gear', title: '防具在右侧仓库中点击「装备 / 卸下」' }, armorLine));
  stage.append(nav, left);

  // ---------------- 右侧仓库
  const tabsEl = el('div', { class: 'cf-panel-tabs' });
  const cardsEl = el('div', { class: 'cf-wh-cards' });
  const pvEl = el('div', { class: 'cf-preview' });
  const whBody = el('div', { class: 'cf-wh' }, cardsEl, pvEl);
  const right = el('div', { class: 'cf-lobby-right' }, tabsEl, whBody);
  stage.append(right);

  const cardMap = {};
  const paintTabs = () => {
    tabsEl.replaceChildren(...['武器', '角色', '道具', '投掷', '皮肤'].map((t) => {
      const d = el('div', { class: `t${state.lobbyTab === t ? ' on' : ''}`, text: t });
      d.addEventListener('click', () => { sfx.click(); state.lobbyTab = t; paintTabs(); paintTabBody(); });
      return d;
    }));
  };
  const paintGear = () => {
    gearEl.replaceChildren(...gearList.map((slot) => {
      const id = state.equipped[slot];
      if (!id) return el('div', { class: 'cf-gcard empty' }, el('span', { class: 'nm', text: '空' }));
      const w = WMAP[id];
      return el('div', { class: 'cf-gcard on', title: `${w.name}（${SLOT_CN[slot]}）` }, el('img', { src: IMG(w.icon || w.id), alt: w.name }), el('div', { class: 'gi' }, el('div', { class: 'nm', text: w.name }), el('div', { class: 'ty', text: SLOT_CN[slot] })));
    }));
    armorLine.innerHTML = `背包防具　<b>${state.equipped.armor ? WMAP[state.equipped.armor].name : '未穿戴'}</b> / <b>${state.equipped.helmet ? WMAP[state.equipped.helmet].name : '未穿戴'}</b>`;
  };
  const toggleEquip = (id) => {
    const w = WMAP[id];
    if (!w || !w.owned) { toast('该武器尚未拥有，无法装备。'); return; }
    if (state.equipped[w.slot] === id) {
      if (w.slot === 'armor' || w.slot === 'helmet') { state.equipped[w.slot] = null; toast(`已卸下：${w.name}`); }
      else toast(`${w.name} 已在装备中`);
    } else { state.equipped[w.slot] = id; toast(`已装备：${w.name}（${SLOT_CN[w.slot]}）`); }
    paintGear(); refreshCards(); paintPreview();
  };
  const paintPreview = () => {
    const w = WMAP[state.sel];
    if (!w) { pvEl.replaceChildren(); return; }
    const eq = state.equipped[w.slot] === w.id;
    const canToggle = w.slot === 'armor' || w.slot === 'helmet';
    let btnTxt = '装 备', disabled = false, cls = 'green';
    if (!w.owned) { btnTxt = '未拥有'; disabled = true; cls = ''; }
    else if (eq) { btnTxt = canToggle ? '卸 下' : '已装备'; disabled = !canToggle; cls = canToggle ? 'orange' : ''; }
    const b = el('button', { class: `cf-btn ${cls} pv-btn`, text: btnTxt });
    b.disabled = disabled;
    b.addEventListener('click', (e) => { e.stopPropagation(); sfx.click(); toggleEquip(w.id); });
    pvEl.replaceChildren(
      el('div', { class: 'pv-title', text: '武 器 预 览' }),
      el('div', { class: 'pv-img' }, pvIcon(w)),
      el('div', { class: 'pv-name', text: w.name }),
      el('div', { class: 'pv-type', text: `${w.type} · ${SLOT_CN[w.slot]}` }),
      el('div', { class: 'pv-desc', text: w.desc }),
      el('div', { class: 'pv-stats' }, ...Object.entries(w.st).map(([k, v]) => statRow(k, v))),
      el('div', { class: 'pv-price', html: `价格：<b>${w.price}</b>` }),
      b);
  };
  function refreshCards() {
    for (const w of WEAPONS) {
      const c = cardMap[w.id]; if (!c) continue;
      const eq = state.equipped[w.slot] === w.id;
      c.classList.toggle('on', eq && w.owned); c.classList.toggle('locked', !w.owned); c.classList.toggle('sel', state.sel === w.id);
      const bd = c.querySelector('.st'); bd.textContent = !w.owned ? '未拥有' : (eq ? '已装备' : '');
      bd.className = 'st' + (!w.owned ? ' lock' : eq ? ' eq' : '');
    }
  }
  function paintTabBody() {
    cardsEl.scrollTop = 0;
    if (state.lobbyTab !== '武器') {
      pvEl.style.display = 'none';
      const txt = state.lobbyTab === '角色' ? '角色栏：默认角色「潜伏者-新兵」，其它角色暂未开放。' : state.lobbyTab === '道具' ? '道具栏：无道具。防弹衣 / 防弹头盔 在「武器」页签里装备。' : state.lobbyTab === '投掷' ? '投掷栏：高爆手雷 ×1（在「武器」页签里查看）。' : '皮肤栏：暂无皮肤，M4A1-迷彩 尚未拥有。';
      cardsEl.replaceChildren(el('div', { class: 'cf-empty' }, el('b', { text: `「${state.lobbyTab}」` }), el('p', { text: txt })));
      return;
    }
    pvEl.style.display = '';
    cardsEl.replaceChildren();
    cardsEl.scrollTop = 0;
    for (const w of WEAPONS) {
      const card = el('div', { class: 'cf-wcard', title: `${w.name} — ${w.desc}（单击看参数，双击装备）` },
        el('div', { class: 'thumb' }, w.kind === 'gear' ? el('span', { class: 'emoji', text: w.iconTxt }) : el('img', { src: IMG(w.icon || w.id), alt: w.name })),
        el('div', { class: 'info' },
          el('div', { class: 'l1' }, el('b', { text: w.name }), el('em', { text: w.type })),
          el('div', { class: 'l2', text: w.desc }),
          el('div', { class: 'l3', text: `价格：${w.price}` })),
        el('span', { class: 'st' }));
      card.addEventListener('click', () => { sfx.click(); state.sel = w.id; refreshCards(); paintPreview(); });
      card.addEventListener('dblclick', () => { sfx.click(); state.sel = w.id; toggleEquip(w.id); });
      cardMap[w.id] = card; cardsEl.append(card);
    }
    refreshCards();
  }
  paintTabs(); paintGear(); paintTabBody(); paintPreview();
  state.root.replaceChildren(stage);
}

// 设置小弹窗（音量 / 说明）
function openSettings() {
  if (state.root.querySelector('.cf-settings')) return;
  const box = el('div', { class: 'cf-modal cf-settings' },
    el('div', { class: 'cf-modal-box' },
      el('h4', { text: '设置' }),
      el('p', { text: '音效：WebAudio 实时合成（枪声 / 命中 / 换弹 / 心跳 / 胜利号角），暂无音量滑条。' }),
      el('p', { text: '操作：鼠标左键开火，右键开镜（AWM），1/2/3 切换主武器 / 沙鹰 / 军刀，R 换弹，Esc 暂停或返回。' }),
      el('div', { class: 'cf-modal-btns' }, btn('关 闭', 'green', () => box.remove()))));
  box.addEventListener('click', (e) => { if (e.target === box) box.remove(); });
  state.root.append(box);
}

// ================================================================== 房间列表
function renderRoom() {
  clearTimers(); state.stage = 'room'; state.ready = false; state.roomChatCount = 0;
  const stage = el('div', { class: 'cf-stage cf-metal' });
  const nav = el('div', { class: 'cf-nav' },
    el('div', { class: 'cf-logo', html: '穿越火线' }),
    btn('超值礼包', 'nv nv-red', () => toast('超值礼包：已下架。')),
    btn('个人仓库', 'nv nv-green', () => { state.lobbyTab = '武器'; renderLobby(); }),
    btn('游戏商城', 'nv nv-orange', () => toast('商城维护中。')),
    btn('积分商城', 'nv nv-blue', () => toast('积分商城：你的积分 0。')),
    el('div', { class: 'sp' }),
    el('div', { class: 'player' }, el('span', { class: 'medal gold', text: '▲' }), el('span', { class: 'pname', text: '追风少年' }), el('span', { class: 'pmeta', text: '大区 1.0　全区20倍经验　20倍GP' })));
  stage.append(nav);

  // 左列：房间信息 + 背包
  const thumb = el('div', { class: 'cf-mapthumb' }, el('img', { src: 'img/cf/bg-transport.jpg', alt: '运输船' }), el('b', { text: '运输船' }), el('span', { class: 'roomno', text: '[3] 号房间' }));
  const miniMaps = el('div', { class: 'cf-minimaps' },
    el('div', { class: 'mm on', title: '运输船（当前）' }, el('img', { src: 'img/cf/bg-transport.jpg', alt: '' }), el('span', { text: '运输船' })),
    el('div', { class: 'mm', title: '沙漠-灰：敬请期待' }, el('div', { class: 'lock', text: '敬请期待' }), el('span', { text: '沙漠-灰' })),
    el('div', { class: 'mm', title: '黑色城镇：敬请期待' }, el('div', { class: 'lock', text: '敬请期待' }), el('span', { text: '黑色城镇' })));
  const infoRows = [['比赛类型', '团队竞技', true], ['地图名称', '运输船', false], ['目标击杀', `${GOAL} 杀`, false], ['回合', '13回合', false], ['可加入', '是', false], ['第三人称视角', '否', false], ['观战', '否', false]];
  const info = el('div', { class: 'cf-panelbox' },
    el('h5', { text: '房间信息' }), thumb, miniMaps,
    ...infoRows.map(([k, v, gold]) => el('div', { class: 'cf-info-row' }, el('span', { text: k }), el('b', { class: gold ? 'gold' : '', text: v }))));
  const bagList = el('div', { class: 'cf-bag-list' });
  const bagTabs = el('div', { class: 'cf-bag-tabs' });
  const BAG_DUR = ['1天 12小时', '永久', '永久'];
  const paintBag = () => {
    bagTabs.replaceChildren(...[0, 1, 2].map((i) => { const b = el('div', { class: `b${state.bag === i ? ' on' : ''}`, text: String(i + 1) }); b.addEventListener('click', () => { sfx.click(); state.bag = i; paintBag(); }); return b; }));
    const bag = BAGS[state.bag];
    const items = [[bag.primary, BAG_DUR[state.bag]], [bag.secondary, '永久'], [bag.melee, '永久']];
    bagList.replaceChildren(...items.map(([id, dur]) => {
      const w = WMAP[id];
      return el('div', { class: 'cf-bagitem', title: `${w.name} — ${w.desc}` }, el('img', { src: IMG(w.id), alt: w.name }),
        el('div', {}, el('div', { class: 'n', text: w.name }), el('div', { class: 'd', text: `${w.type} · ${dur}` })));
    }));
  };
  paintBag();
  const bag = el('div', { class: 'cf-panelbox', style: 'flex:1;min-height:0;display:flex;flex-direction:column' }, el('h5', { text: '背包 · 我的信息（与队友聊天）' }), bagTabs, bagList);
  stage.append(el('div', { class: 'cf-room-left' }, info, bag));

  // 右侧：横幅 + 玩家列表 + 操作 + 聊天
  const readyState = { b: false };
  const players = el('div', { class: 'cf-players' });
  const actionsEl = el('div', { class: 'cf-room-actions' });
  const bannerCount = el('span', { class: 'cnt', text: '5 / 16' });
  const bannerHost = el('span', { class: 'host', text: '房主：追风少年　团队竞技　目标 20 杀' });
  const banner = el('div', { class: 'cf-room-banner' }, bannerHost, el('b', { text: '玩家列表' }), bannerCount);

  const paintPlayers = () => {
    const col = (cls, title, names) => el('div', { class: `cf-team ${cls}` }, el('h6', { text: title }),
      ...names.map((p, i) => {
        if (!p.n) return el('div', { class: 'cf-prow empty', title: '点击邀请好友' }, el('span', { class: 'rk', text: String(i + 1) }), el('span', { class: 'nm', text: '空位（点击邀请）' }));
        const isMe = !!p.me;
        const isReady = isMe ? state.ready : (cls === 't' ? true : readyState.b);
        return el('div', { class: `cf-prow ${cls}${isMe ? ' me' : ''}${p.owner ? ' owner' : ''}` },
          el('span', { class: `medal${cls === 'b' ? ' blue' : ''}`, text: p.medal }),
          p.vip ? el('span', { class: 'vip', text: '♛', title: 'VIP 会员' }) : null,
          el('span', { class: 'nm', text: p.n + (isMe ? '（你）' : '') }),
          p.owner ? el('span', { class: 'ownertag', text: '房主' }) : null,
          el('span', { class: `tag${isReady ? ' ready' : ''}`, text: isReady ? '✔ 已准备' : '未准备' }));
      }));
    const full = TEAM_T.concat(TEAM_B).filter((p) => p.n).length;
    bannerCount.textContent = `${full} / 16`;
    players.replaceChildren(col('t', '潜伏者', TEAM_T), col('b', '保卫者', TEAM_B));
  };
  paintPlayers();

  const logEl = el('div', { class: 'cf-chatlog' });
  const chats = { '普通': [], '战队': [], '私聊': [] };
  const paintLog = () => {
    logEl.replaceChildren(...chats[state.chatCh].map((m) => el('div', { class: m.sys ? 'sys' : '', text: m.text })));
    logEl.scrollTop = logEl.scrollHeight;
  };
  const addLog = (text, sys, ch = '普通') => { chats[ch].push({ text, sys }); if (ch === state.chatCh) paintLog(); };
  addLog('您进入了 [3] 号房间（房主：追风少年）。', true);
  addLog('没有可邀请的玩家。', true);
  addLog('BOT-阿飞：运输船，冲！', false);
  addLog('BOT-铁头：这次我要爆你三个头。', false);
  addLog('【战队】BOT-老K：都进语音，听我指挥。', false, '战队');
  addLog('【战队】狙神小马：收到。', false, '战队');
  const chatTabs = el('div', { class: 'cf-chat-tabs' }, ...CHAT_CH.map((ch) => {
    const t = el('div', { class: `ct${state.chatCh === ch ? ' on' : ''}`, text: ch });
    t.addEventListener('click', () => { sfx.click(); state.chatCh = ch; chatTabs.querySelectorAll('.ct').forEach((x) => x.classList.toggle('on', x.textContent === ch)); paintLog(); });
    return t;
  }));
  const input = el('input', { type: 'text', placeholder: '按 Enter 发送消息…', maxlength: '40' });
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key !== 'Enter') return;
    const v = input.value.trim(); if (!v) return;
    input.value = ''; state.roomChatCount++;
    addLog(`追风少年：${v}`, false, state.chatCh);
    later(() => { if (state.stage === 'room') addLog(`BOT-大白：${['收到！', '别说了，开打吧。', '哈哈，等着看你战绩。', '说得对，运输船见真章。'][Math.floor(Math.random() * 4)]}`, false, state.chatCh); }, 600);
  });
  const sendBtn = btn('发送', '', () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  const chatbox = el('div', { class: 'cf-chatbox' }, chatTabs, logEl, el('div', { class: 'cf-chatinput' }, input, sendBtn));

  const paintActions = () => {
    const r = btn(state.ready ? '取消准备' : '准备', state.ready ? 'orange' : 'green', () => {
      if (state._counting) return;
      state.ready = !state.ready; sfx.click();
      paintPlayers(); paintActions();
      if (state.ready) { addLog('追风少年 已准备。', true); later(() => { if (state.stage === 'room' && state.ready && !state._counting) runCountdown(); }, 550); }
      else addLog('追风少年 取消准备。', true);
    });
    if (state.ready) r.classList.add('on');
    actionsEl.replaceChildren(
      btn('退出房间', '', () => { renderLobby(); }),
      btn('踢人', '', () => toast('请先选中要踢出的玩家。')),
      btn('邀请', '', () => toast('已向好友「阿May」发送邀请。')),
      el('div', { class: 'sp' }), r);
  };
  const runCountdown = () => {
    state._counting = true; readyState.b = true; paintPlayers();
    if (actionsEl.lastElementChild) actionsEl.lastElementChild.disabled = true;
    const cd = el('div', { class: 'cf-countdown' }, el('b', { text: '3' }), el('span', { text: '全员就绪，即将开始' }));
    state.root.append(cd);
    const seq = ['3', '2', '1', 'GO!'];
    let i = 0;
    const next = () => {
      if (state.stage !== 'room') { cd.remove(); state._counting = false; return; }
      if (i >= seq.length) { cd.remove(); state._counting = false; goLoading(); return; }
      cd.querySelector('b').textContent = seq[i]; cd.dataset.n = seq[i]; sfx.tick(); i++; later(next, 380);
    };
    next();
  };
  paintActions();
  players.addEventListener('click', (e) => { if (e.target.closest('.cf-prow.empty')) { sfx.click(); toast('已向好友「阿May」发送邀请。'); } });
  const right = el('div', { class: 'cf-room-right' }, banner, players, actionsEl, chatbox);
  stage.append(right);
  state.root.replaceChildren(stage);
}

// ================================================================== 载入
function goLoading() {
  clearTimers(); state.stage = 'loading'; state._counting = false;
  const fill = el('i'); const pctEl = el('span', { class: 'pct', text: '0%' });
  const tipEl = el('div', { class: 'cf-load-tip', text: LOAD_TIPS[0] });
  let tipI = 0; const tipTimer = setInterval(() => { if (state.stage !== 'loading') return; tipI = (tipI + 1) % LOAD_TIPS.length; tipEl.textContent = LOAD_TIPS[tipI]; }, 1100);
  state.timers.push(tipTimer);
  const roster = (arr) => arr.map((p, i) => p.n ? el('div', { class: `cf-lr-row${p.me ? ' me' : ''}` }, el('span', { class: 'idx', text: String(i + 1) }), el('span', { class: 'medal', text: p.medal }), el('span', { class: 'nm', text: p.n }), el('span', { class: 'lv', text: p.lv })) : null);
  const stage = el('div', { class: 'cf-stage cf-load-stage' },
    el('img', { class: 'cf-load-bg', src: 'img/cf/bg-transport.jpg', alt: '' }),
    el('div', { class: 'cf-load-top' },
      el('div', { class: 'cf-load-mini', title: '运输船 俯视图' }, el('i', { class: 'a' }), el('i', { class: 'b' }), el('i', { class: 'c' }), el('i', { class: 'd' }), el('span', { text: '运输船 · 俯视图' })),
      el('div', { class: 'cf-load-roster' },
        el('div', { class: 'cf-lr-col t' }, el('h5', { text: '潜伏者' }), ...roster(TEAM_T)),
        el('div', { class: 'cf-lr-col b' }, el('h5', { text: '保卫者' }), ...roster(TEAM_B)))),
    el('div', { class: 'cf-load-info' },
      el('h2', { text: '运输船' }), el('div', { class: 'mode', text: '团队竞技 · 潜伏者 vs 保卫者 · 先杀 20 人获胜 · 90 秒' }),
      tipEl,
      el('div', { class: 'cf-load-bar' }, fill, pctEl)));
  state.root.replaceChildren(stage);
  let p = 0;
  const tick = () => {
    if (state.stage !== 'loading') return;
    p = Math.min(100, p + 6 + Math.random() * 8); fill.style.width = p + '%'; pctEl.textContent = Math.floor(p) + '%';
    if (p >= 100) later(() => { if (state.stage === 'loading') renderBattle(); }, 220); else later(tick, 60);
  };
  later(tick, 80);
}

// ================================================================== 运输船战斗
function renderBattle() {
  clearTimers(); state.stage = 'battle';
  const bag = BAGS[state.bag];
  const prim = WMAP[bag.primary];
  const b = state.b = {
    primaryId: bag.primary, slot: 'primary', cur: prim,
    mags: { primary: { ammo: WDEF[bag.primary].mag, res: WDEF[bag.primary].res }, secondary: { ammo: WDEF.deagle.mag, res: WDEF.deagle.res } },
    hp: 100, maxhp: 100, ac: 100, maxac: 92, kills: 0, headshots: 0, deaths: 0, botKills: 0, shots: 0, hits: 0, score: 0,
    streak: 0, best: 0, timeLeft: BATTLE_SEC, reloadT: 0, reloading: false, dead: false, respawnT: 0,
    enemies: [], spawnT: 0.2, paused: false, lastT: 0, over: false, seq: 0, cool: 0, switchT: 0, scope: false, aceT: 0,
    heartT: 0, mouseX: 400, mouseY: 300,
  };

  const fight = el('div', { class: 'cf-fight' });
  const hurtEl = el('div', { class: 'cf-hurt' }); const lowEl = el('div', { class: 'cf-low' });
  const GUN_SRC = { ak47: IMG('gun-fp'), m4a1: IMG('gun-fp-m4'), awm: IMG('gun-fp-awm') };
  const gunEl = el('img', { class: 'cf-gun', src: GUN_SRC[bag.primary], alt: '' });
  const knifeEl = el('img', { class: 'cf-knife', src: IMG('knife'), alt: '' });
  const scopeEl = el('div', { class: 'cf-scope', style: '--sx:400px;--sy:300px' }, el('i', { class: 'sh' }), el('i', { class: 'sv' }), el('div', { class: 'scope-ring' }));
  fight.append(el('img', { class: 'bg', src: 'img/cf/bg-transport.jpg', alt: '' }), el('div', { class: 'cf-vignette' }), lowEl, hurtEl);

  const radar = el('div', { class: 'cf-radar' }, el('div', { class: 'me' }));
  const top = el('div', { class: 'cf-hud-top' },
    el('div', { class: 'cf-score' },
      el('span', { class: 't', text: '潜伏者' }), el('span', { class: 'n' }, el('b', { id: 'cf-st' })), el('span', { text: ':' }), el('span', { class: 'n' }, el('b', { id: 'cf-sb' })), el('span', { class: 'b', text: '保卫者' })));
  const clock = el('div', { class: 'cf-clock', text: '02:00' });
  const csr = el('div', { class: 'cf-cross' });
  const feed = el('div', { class: 'cf-feed' });
  const hpFill = el('i'); const acFill = el('i');
  const aceEl = el('div', { class: 'cf-ace', text: '★ ACE', style: 'display:none' });
  const bl = el('div', { class: 'cf-hud-bl' }, aceEl,
    el('div', { class: 'cf-vitals' },
      el('div', { class: 'cf-vit hp' }, el('span', { text: 'HP' }), el('div', { class: 'bar' }, hpFill)),
      el('div', { class: 'cf-vit ac' }, el('span', { text: 'AC' }), el('div', { class: 'bar' }, acFill))));
  const ammoEl = el('div', { class: 'ammo', html: '' });
  const wnameEl = el('div', { class: 'wname' });
  const reloadEl = el('div', { class: 'cf-reloading', text: '' });
  const br = el('div', { class: 'cf-hud-br' }, ammoEl, wnameEl, reloadEl);
  const danger = el('div', { class: 'cf-danger', text: '敌方士兵出现！' });
  fight.append(top, clock, radar, el('div', { class: 'cf-radar-label', text: '运输船 · 中央甲板' }), danger, feed, scopeEl, gunEl, knifeEl, csr, bl, br);
  state.root.replaceChildren(fight);

  const sT = top.querySelector('#cf-st'), sB = top.querySelector('#cf-sb');
  const paintScore = () => { sT.textContent = b.kills; sB.textContent = b.botKills; };
  const paintVitals = () => { hpFill.style.width = Math.max(0, b.hp) + '%'; acFill.style.width = Math.max(0, b.ac) + '%'; lowEl.classList.toggle('on', b.hp > 0 && b.hp < 30 && !b.dead); };
  const paintAmmo = () => {
    if (b.slot === 'melee') { ammoEl.innerHTML = '∞<small>近战</small>'; reloadEl.textContent = ''; return; }
    const m = b.mags[b.slot];
    ammoEl.innerHTML = `${m.ammo}<small>/ ${m.res}</small>`; reloadEl.textContent = b.reloading ? '换弹中…' : '';
  };
  const applyGun = () => {
    gunEl.className = 'cf-gun' + (b.slot === 'secondary' ? ' pistol' : '') + (b.slot === 'melee' || (b.slot === 'primary' && b.scope) ? ' hide' : '');
    if (b.slot === 'primary') gunEl.src = GUN_SRC[b.primaryId] || IMG('gun-fp');
    knifeEl.classList.toggle('on', b.slot === 'melee');
    scopeEl.classList.toggle('on', !!b.scope); csr.style.display = b.scope ? 'none' : '';
    wnameEl.textContent = b.slot === 'primary' ? b.cur.name : b.slot === 'secondary' ? '沙漠之鹰' : '尼泊尔军刀';
  };
  paintScore(); paintVitals(); paintAmmo(); applyGun();
  b.syncHud = () => { paintScore(); paintVitals(); paintAmmo(); applyGun(); };

  const floatText = (x, y, text, cls = '') => { const d = el('div', { class: `cf-float ${cls}`, text, style: `left:${x}px;top:${y}px` }); fight.append(d); setTimeout(() => d.remove(), 820); };
  const addFeed = (html) => { feed.prepend(el('div', { html })); while (feed.children.length > 4) feed.lastChild.remove(); };
  const muzzle = (x, y) => { const d = el('div', { class: 'cf-muzzle', style: `left:${x}px;top:${y}px` }); fight.append(d); setTimeout(() => d.remove(), 120); };
  const casing = () => {
    const c = el('div', { class: 'cf-shell', style: `left:${600 + Math.random() * 30}px;top:${330 + Math.random() * 20}px` });
    fight.append(c); setTimeout(() => c.remove(), 650);
  };
  const streakNames = ['', '', '双杀！', '三杀！', '四杀！', '五杀！', '超神！'];
  const showStreak = (n) => {
    const t = streakNames[Math.min(n, streakNames.length - 1)]; if (!t) return;
    const old = fight.querySelector('.cf-streak'); if (old) old.remove();
    const s = el('div', { class: 'cf-streak', text: t }); fight.append(s); setTimeout(() => s.remove(), 1100);
    sfx.multi(n);
  };

  const startReload = () => {
    if (b.reloading || b.dead || b.over || b.paused || b.slot === 'melee') return;
    const def = b.slot === 'primary' ? WDEF[b.primaryId] : WDEF.deagle; const m = b.mags[b.slot];
    if (m.ammo >= def.mag || m.res <= 0) return;
    b.reloading = true; b.reloadT = 1.4; sfx.reload(); paintAmmo();
  };
  const switchSlot = (slot) => {
    if (b.dead || b.over || b.paused || b.slot === slot || b.switchT > 0) return;
    b.slot = slot; b.reloading = false; b.reloadT = 0; b.switchT = 0.22; b.scope = false;
    b.cur = slot === 'primary' ? WMAP[b.primaryId] : slot === 'secondary' ? WMAP.deagle : WMAP.knife;
    sfx.switch(); applyGun(); paintAmmo();
  };
  const spawnEnemy = () => {
    const used = new Set(b.enemies.map((e) => e.cover));
    const free = COVER.map((_, i) => i).filter((i) => !used.has(i));
    if (!free.length) return;
    const ci = free[Math.floor(Math.random() * free.length)];
    const c = COVER[ci];
    const elite = (++b.seq) % 4 === 0;
    const name = elite ? '精英佣兵' : ['BOT-铁头', 'BOT-大白', 'BOT-黑鹰', '夜雨声烦'][Math.floor(Math.random() * 4)];
    const e = { id: b.seq, cover: ci, x: c.x, y: c.y, h: c.h, name, elite, dead: false, t: 0, fireAt: 0.95 + Math.random() * 0.9, fired: false, life: 2.6 + Math.random() * 0.8 };
    const dom = el('div', { class: `cf-ent${elite ? ' elite' : ''}`, dataset: { id: String(e.id) } },
      el('div', { class: 'en' }, name, el('b', { text: elite ? '精英' : 'BOT' })),
      el('div', { class: 'ebar' }, el('i')),
      el('img', { src: IMG(elite ? 'soldier-t' : 'soldier-bot'), alt: name }));
    const wpx = Math.round(c.h * (elite ? 124 : 126) / 280);
    dom.style.cssText = `left:${c.x - wpx / 2}px;top:${c.y - c.h}px;width:${wpx}px;height:${c.h}px;`;
    const dot = el('div', { class: `dot${elite ? ' elite' : ''}` });
    dot.style.left = Math.max(10, Math.min(90, 50 + (c.x - 400) / 9)) + '%';
    dot.style.top = Math.max(12, Math.min(88, 50 + (c.y - 450) / 5)) + '%';
    radar.append(dot); e.dot = dot;
    fight.insertBefore(dom, scopeEl);
    e.el = dom; b.enemies.push(e);
  };

  const killEnemy = (e, head, cx, cy, wname) => {
    e.dead = true; e.el.classList.add('dead', 'hit'); e.dot?.remove();
    const dom = e.el; setTimeout(() => dom.remove(), 420);
    b.enemies = b.enemies.filter((x) => x !== e);
    b.kills++; b.hits++; b.streak++; b.best = Math.max(b.best, b.streak);
    if (head) { b.headshots++; b.score += 150; } else b.score += 100;
    if (b.streak >= 3) { b.aceT = 5; aceEl.style.display = ''; }
    const hm = el('div', { class: `cf-hitmark big${head ? ' head' : ''}`, style: `left:${cx}px;top:${cy}px` });
    fight.append(hm); setTimeout(() => hm.remove(), 320);
    floatText(cx - 20, cy - 30, (head ? '爆头 +150' : '+100') + (e.elite ? ' 精英' : ''), head ? 'head' : '');
    if (head) sfx.head(); else sfx.hit();
    if (b.streak >= 2) showStreak(b.streak);
    addFeed(`<b>追风少年</b> [${wname}] ${head ? '<em>爆头</em> ' : ''}${e.name}`);
    paintScore();
    if (b.kills >= GOAL) finishBattle(true);
  };

  const shootAt = (cx, cy) => {
    if (b.paused || b.over || b.dead || b.switchT > 0 || b.cool > 0) return;
    const fr = fight.getBoundingClientRect(); const vx = cx + fr.left, vy = cy + fr.top;
    const slot = b.slot; const def = slot === 'primary' ? WDEF[b.primaryId] : slot === 'secondary' ? WDEF.deagle : WDEF.knife;
    const w = slot === 'primary' ? WMAP[b.primaryId] : slot === 'secondary' ? WMAP.deagle : WMAP.knife;
    if (slot === 'melee') {
      b.cool = 0.45; sfx.shot('knife');
      csr.classList.add('fire'); setTimeout(() => csr.classList.remove('fire'), 90);
      knifeEl.classList.add('swing'); setTimeout(() => knifeEl.classList.remove('swing'), 180);
      let hit = null;
      for (const e of [...b.enemies].reverse()) {
        if (e.dead) continue; const r = e.el.getBoundingClientRect();
        if (vx >= r.left - 70 && vx <= r.right + 70 && vy >= r.top - 30 && vy <= r.bottom + 30) { hit = e; break; }
      }
      if (hit) killEnemy(hit, false, cx, cy, w.name); else floatText(cx + 10, cy - 20, '挥空', '');
      return;
    }
    if (b.reloading) return;
    const mag = b.mags[slot];
    if (mag.ammo <= 0) { startReload(); return; }
    mag.ammo--; b.shots++; b.cool = def.rate;
    sfx.shot(slot === 'primary' ? b.primaryId : 'deagle');
    gunEl.classList.add('kick'); setTimeout(() => gunEl.classList.remove('kick'), 80);
    csr.classList.add('fire'); setTimeout(() => csr.classList.remove('fire'), 90);
    muzzle(cx, cy); casing(); paintAmmo();
    let hit = null, head = false;
    for (const e of [...b.enemies].reverse()) {
      if (e.dead) continue;
      const r = e.el.getBoundingClientRect(); const wpx = r.width, hpx = r.height;
      if (vx >= r.left + wpx * 0.16 && vx <= r.right - wpx * 0.16 && vy >= r.top && vy <= r.bottom) { hit = e; head = vy <= r.top + hpx * 0.27; break; }
    }
    if (hit) killEnemy(hit, head, cx, cy, w.name);
    if (mag.ammo <= 0) later(startReload, 140);
  };

  const hurtPlayer = (dmg) => {
    if (b.dead || b.over) return;
    if (b.ac > 0) { const a = Math.min(b.ac, Math.round(dmg * 0.6)); b.ac -= a; dmg -= a; }
    b.hp = Math.max(0, b.hp - dmg);
    hurtEl.classList.add('on'); setTimeout(() => hurtEl.classList.remove('on'), 140);
    sfx.hurt(); paintVitals();
    if (b.hp <= 0) {
      b.dead = true; b.respawnT = 1.8; b.deaths++; b.botKills++; b.scope = false; aceEl.style.display = 'none'; b.reloading = false;
      sfx.die(); paintScore(); applyGun(); paintAmmo();
      addFeed('<em>BOT-铁头</em> [M4A1] 追风少年');
      const dead = el('div', { class: 'cf-dead' }, el('h3', { text: '你已阵亡' }), el('p', { text: '正在等待复活…（Esc 暂停）' }));
      fight.append(dead); b.deadEl = dead;
      if (b.botKills >= GOAL) finishBattle(false);
    }
  };

  // ---------------- 输入
  fight.addEventListener('mousemove', (e) => {
    const r = fight.getBoundingClientRect(); b.mouseX = e.clientX - r.left; b.mouseY = e.clientY - r.top;
    csr.style.left = b.mouseX + 'px'; csr.style.top = b.mouseY + 'px';
    scopeEl.style.setProperty('--sx', b.mouseX + 'px'); scopeEl.style.setProperty('--sy', b.mouseY + 'px');
  });
  fight.addEventListener('mousedown', (e) => { if (e.button !== 0 || e.target.closest('.cf-modal')) return; const r = fight.getBoundingClientRect(); shootAt(e.clientX - r.left, e.clientY - r.top); });
  fight.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (b.paused || b.over || b.dead || b.slot !== 'primary' || b.primaryId !== 'awm') return;
    b.scope = !b.scope; sfx.click(); applyGun();
  });
  const pause = () => {
    if (b.over || b.paused) return;
    b.paused = true; b.scope = false; applyGun();
    if (fight.querySelector('.cf-pause')) return;
    const p = el('div', { class: 'cf-modal cf-pause' },
      el('div', { class: 'cf-modal-box' },
        el('h4', { text: '游戏暂停' }),
        el('p', { class: 'ptip', text: '按 Esc 继续游戏' }),
        el('div', { class: 'cf-modal-btns' },
          btn('继续游戏', 'green', () => resume()),
          btn('返回大厅', 'orange', () => renderLobby()),
          btn('返回登录器', '', () => renderLogin()))));
    fight.append(p);
  };
  const resume = () => { b.paused = false; fight.querySelector('.cf-pause')?.remove(); };
  const onKey = (e) => {
    if (state.stage !== 'battle' || runtime.wm.active !== state.win) return;
    const k = e.key.toLowerCase();
    if (k === 'escape') { e.preventDefault(); if (b.over) return; if (b.paused) resume(); else pause(); return; }
    if (b.paused || b.over || b.dead) return;
    if (k === 'r') startReload();
    else if (k === '1') switchSlot('primary');
    else if (k === '2') switchSlot('secondary');
    else if (k === '3') switchSlot('melee');
  };
  window.addEventListener('keydown', onKey);

  // ---------------- 主循环
  const step = (now) => {
    if (state.b !== b) return;
    const dt = Math.min(0.05, (now - (b.lastT || now)) / 1000); b.lastT = now;
    b.cool = Math.max(0, b.cool - dt);
    if (b.switchT > 0) b.switchT = Math.max(0, b.switchT - dt);
    if (b.aceT > 0) { b.aceT -= dt; if (b.aceT <= 0 && b.streak < 3) aceEl.style.display = 'none'; }
    if (!b.paused && !b.over) {
      if (b.reloading) {
        b.reloadT -= dt;
        if (b.reloadT <= 0) {
          const def = b.slot === 'primary' ? WDEF[b.primaryId] : WDEF.deagle; const m = b.mags[b.slot];
          const need = Math.min(def.mag - m.ammo, m.res); m.ammo += need; m.res -= need; if (m.res <= 0) m.res = def.res;
          b.reloading = false; paintAmmo();
        }
      }
      b.timeLeft = Math.max(0, b.timeLeft - dt);
      const mm = String(Math.floor(b.timeLeft / 60)).padStart(2, '0'), ss = String(Math.floor(b.timeLeft % 60)).padStart(2, '0');
      clock.textContent = `${mm}:${ss}`;
      if (b.hp < 30 && !b.dead) { b.heartT -= dt; if (b.heartT <= 0) { b.heartT = 0.95; sfx.heart(); } } else b.heartT = 0.3;
      if (b.timeLeft <= 0) { finishBattle(b.kills >= b.botKills); }
      else if (b.dead) {
        b.respawnT -= dt;
        if (b.respawnT <= 0) {
          b.dead = false; b.hp = b.maxhp; b.ac = b.maxac; b.deadEl?.remove(); paintVitals();
          addFeed('<b>追风少年</b> 已重新加入战斗');
        }
      } else {
        b.spawnT -= dt;
        if (b.spawnT <= 0 && b.enemies.length < 3) { spawnEnemy(); b.spawnT = 0.45 + Math.random() * 0.45; }
        for (const e of [...b.enemies]) {
          if (e.dead) continue;
          e.t += dt;
          if (!e.fired && e.t >= e.fireAt) { e.fired = true; hurtPlayer(8 + Math.floor(Math.random() * 8)); if (state.b !== b) return; }
          if (e.t >= e.life) {
            e.dead = true; e.el.classList.add('leave'); e.dot?.remove();
            const dom = e.el; setTimeout(() => dom.remove(), 300);
            b.enemies = b.enemies.filter((x) => x !== e);
          }
        }
      }
    }
    state.raf = requestAnimationFrame(step);
  };
  state.raf = requestAnimationFrame(step);
  later(() => { if (state.b === b) danger.remove(); }, 1800);
}

// ================================================================== 结算（16 人战绩表）
function botStats(name, team) {
  const h = hashOf(name + team); const base = team === 't' ? [6, 9, 2, 3, 24, 420] : [5, 9, 2, 3, 22, 400];
  const p = (i, span) => base[i] + (h >> (i * 4)) % span;
  return { n: name, kills: p(0, 9), deaths: p(1, 8), hs: p(2, 4), acc: p(4, 20), score: p(5, 420) };
}
function finishBattle(win) {
  const b = state.b; if (!b || b.over) return;
  b.over = true; b.paused = true; b.scope = false;
  const fight = state.root.querySelector('.cf-fight'); if (!fight) return;
  fight.querySelector('.cf-dead')?.remove();
  if (win) sfx.win(); else sfx.lose();
  const acc = b.shots ? Math.round(b.hits / b.shots * 100) : 0;
  const timeUsed = Math.round(BATTLE_SEC - b.timeLeft);
  const me = { n: '追风少年', kills: b.kills, deaths: b.deaths, hs: b.headshots, acc, score: b.score, me: true, team: 't', medal: '▲' };
  const rows = [me];
  for (const p of TEAM_T) if (p.n && !p.me) rows.push({ ...botStats(p.n, 't'), team: 't', medal: p.medal });
  rows.push({ sep: '保卫者' });
  const ebots = TEAM_B.filter((p) => p.n).map((p) => ({ ...botStats(p.n, 'b'), team: 'b', medal: p.medal, n: p.n }));
  const sum = ebots.reduce((s, x) => s + x.kills, 0);
  ebots[0].kills = Math.max(0, ebots[0].kills + (b.botKills - sum)); ebots[0].deaths = Math.max(0, b.deaths);
  rows.push(...ebots);
  const tableRows = rows.map((r) => {
    if (r.sep) return el('div', { class: 'cf-rt-sep' }, el('span', { text: '保卫者' }));
    const t = r.team || 't';
    return el('div', { class: `cf-rt-row ${t}${r.me ? ' me' : ''}` },
      el('span', { class: 'nm' }, el('i', { class: `medal${t === 'b' ? ' blue' : ''}`, text: r.medal }), r.n + (r.me ? '（你）' : '')),
      el('span', { text: String(r.kills) }), el('span', { text: String(r.deaths) }), el('span', { text: String(r.hs) }),
      el('span', { text: r.acc + '%' }), el('span', { class: 'sc', text: String(r.score) }));
  });
  // 经验 / GP
  const xpGain = b.kills * 30 + b.headshots * 15 + (win ? 400 : 100) + Math.floor(b.score / 10);
  const gpGain = Math.round(xpGain * 0.8);
  const fromPct = state.expPct; const toPct = Math.min(100, fromPct + xpGain / 60);
  state.expPct = toPct;
  const expFill = el('i', { style: `width:${fromPct}%` });
  later(() => { expFill.style.width = toPct + '%'; }, 120);

  const box = el('div', { class: 'cf-result-box' },
    el('h2', { class: win ? '' : 'lose', text: win ? '胜 利' : '失 败' }),
    el('div', { class: 'cf-result-score', html: `<b>潜伏者 ${b.kills}</b> : <b>${b.botKills}</b> <i>保卫者</i>　·　运输船 · 团队竞技　·　用时 ${timeUsed} 秒` }),
    el('div', { class: 'cf-rtable' },
      el('div', { class: 'cf-rt-head' }, el('span', { class: 'nm', text: '昵称' }), el('span', { text: '击杀' }), el('span', { text: '死亡' }), el('span', { text: '爆头' }), el('span', { text: '命中率' }), el('span', { text: '得分' })),
      el('div', { class: 'cf-rt-body' }, ...tableRows)),
    el('div', { class: 'cf-result-mine' },
      el('div', { class: 'msum', html: `你的战绩：击杀 <b>${b.kills}</b>　爆头 <b>${b.headshots}</b>　死亡 <b>${b.deaths}</b>　命中率 <b>${acc}%</b>　最高连杀 <b>${b.best}</b>` }),
      el('div', { class: 'mexp' }, el('div', { class: 'exp' }, expFill), el('span', { class: 'etxt', text: `经验 +${xpGain}　GP +${gpGain}` }))),
    el('div', { class: 'cf-result-btns' },
      btn('再来一局', 'green', () => goLoading()),
      btn('返回大厅', 'orange', () => { state.lobbyTab = '武器'; renderLobby(); }),
      btn('返回登录器', '', () => renderLogin())));
  fight.append(el('div', { class: 'cf-result' }, box));
}

// ================================================================== 入口 / 全局键盘
function onGlobalKey(e) {
  if (!state.win || runtime.wm.active !== state.win) return;
  if (state.stage === 'login') { state._loginKey?.(e); return; }
  if (state.stage === 'room' && e.key === 'Escape') { state._counting = false; renderLobby(); return; }
  if (state.stage === 'lobby' && e.key === 'Escape') { state.root.querySelector('.cf-settings')?.remove(); renderLogin(); }
}

export function open() {
  if (state.win) { state.win.restore(); return state.win; }
  const host = el('div', { class: 'cf-host' });
  const root = el('div', { class: 'cf' });
  host.append(root);
  const area = runtime.wm.workArea();
  const win = runtime.wm.open({
    id: 'cf', appId: 'cf', title: '穿越火线', icon: 'cf',
    w: 806, h: 629, resizable: false, maximizable: false, minimizable: true,
    x: Math.max(8, Math.round((area.w - 806) / 2)), y: Math.max(4, Math.round((area.h - 629) / 2 - 18)),
    body: host,
    onClose: () => { clearTimers(); state.win = null; state.root = null; state.stage = 'login'; state.server = null; state._counting = false; window.removeEventListener('keydown', onGlobalKey); },
  });
  state.win = win; state.root = root; state.tab = 'telecom'; state.server = null; state.bag = 0; state.lobbyTab = '武器'; state.noticeTab = '公告'; state.sel = 'ak47';
  state.equipped = { primary: 'ak47', secondary: 'deagle', melee: 'knife', throw: 'grenade', armor: 'armor', helmet: 'helmet' };
  window.__cf = state; // 调试 / 冒烟用
  window.addEventListener('keydown', onGlobalKey);
  renderLogin();
  return win;
}