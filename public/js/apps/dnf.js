// DNF 地下城与勇士 —— 2008 年网吧里的横版格斗（致敬复刻）
// 800×600：选择角色 → 载入 → 赛丽亚旅馆 → 格兰之森 → 洛兰（横版战斗）→ 通关翻牌 → SSS 结算。
// 背景与立绘全部为原创 AI 生成（public/img/dnf/），界面与特效用 CSS/DOM 重画；音效 WebAudio 合成。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';

const IMG = {
  bgSelect: 'img/dnf/bg-select.jpg', bgLoading: 'img/dnf/bg-loading.jpg', bgSerias: 'img/dnf/bg-serias.jpg',
  bgTown: 'img/dnf/bg-town.jpg', bgDungeon: 'img/dnf/bg-dungeon.jpg',
  hero: 'img/dnf/hero.png', goblin: 'img/dnf/goblin.png', serias: 'img/dnf/serias.png',
};

const CHARS = [
  { lv: 69, name: '小楼听夜雨', cls: '月之女皇', hue: 280, sat: 1.1 },
  { lv: 46, name: 'TK·时代', cls: '元素爆破师', hue: 200, sat: 1.15 },
  { lv: 22, name: '美纳斯之吻', cls: '枪炮师', hue: 35, sat: 1.1 },
  { lv: 63, name: '维纳斯之吻', cls: '银月', hue: 325, sat: 1.05 },
  { lv: 33, name: '上帝右手丶', cls: '剑魂', hue: 0, sat: 1 },
  { lv: 26, name: '死灵魅影', cls: '死灵术士', hue: 255, sat: 1.15 },
  { lv: 31, name: 'Mr.雅典娜', cls: '漫游枪手', hue: 130, sat: 1.1 },
];

const SERIAS_LINES = [
  '您好！我叫赛丽亚。我来到这里，是为了帮助那些有困难的冒险家。',
  '欢迎来到地下城与勇士！外面的世界很危险，请一定要保重身体。',
  '格兰之森的洛兰一带最近有很多哥布林出没，去那里练练手吧。',
  '累了就回旅馆歇一歇，这里永远为您留着一盏灯。',
];
const SIGN_LINES = [
  '喂，新来的？去洛兰练练手吧，那里的哥布林跑得比谁都快。',
  '好剑要配好手。等你从洛兰深处回来，再来找我聊聊。',
];

const state = { win: null, root: null, stage: 'select', sel: 4, timers: [], raf: 0, keys: new Set(), dialog: null, f: null, char: CHARS[4] };

// ------------------------------------------------------------------ 小工具
const later = (fn, ms) => { const id = setTimeout(() => { state.timers = state.timers.filter((t) => t !== id); fn(); }, ms); state.timers.push(id); return id; };
function clearTimers() {
  state.timers.forEach(clearTimeout); state.timers = [];
  if (state.raf) { cancelAnimationFrame(state.raf); state.raf = 0; }
  state.dialog = null;
  if (state.f && state.f.cleanup) { state.f.cleanup.forEach((fn) => { try { fn(); } catch {} }); state.f.cleanup = []; }
}
function toast(text) {
  const t = el('div', { class: 'dnf-toast', text });
  state.root.append(t);
  setTimeout(() => t.remove(), 1900);
}

// ------------------------------------------------------------------ 音效（WebAudio 合成）
let ac = null;
function actx() { try { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; if (!ac) ac = new C(); if (ac.state === 'suspended') ac.resume(); return ac; } catch { return null; } }
function tone(freq, at, dur, type = 'square', vol = 0.06, slide = 0) {
  const c = actx(); if (!c) return;
  const o = c.createOscillator(); const g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, at); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), at + dur);
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(c.destination); o.start(at); o.stop(at + dur + 0.02);
}
function noise(at, dur, vol = 0.08) {
  const c = actx(); if (!c) return;
  const n = Math.floor(c.sampleRate * dur); const buf = c.createBuffer(1, n, c.sampleRate); const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = c.createBufferSource(); src.buffer = buf; const g = c.createGain(); const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
  g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(hp).connect(g).connect(c.destination); src.start(at);
}
const sfx = {
  click() { const c = actx(); if (c) tone(880, c.currentTime, 0.05, 'square', 0.05, -300); },
  slash() { const c = actx(); if (!c) return; const t = c.currentTime; noise(t, 0.12, 0.11); tone(1300, t, 0.09, 'sawtooth', 0.04, -800); },
  hit() { const c = actx(); if (!c) return; const t = c.currentTime; noise(t, 0.08, 0.14); tone(180, t, 0.09, 'square', 0.1, -90); },
  hurt() { const c = actx(); if (!c) return; const t = c.currentTime; tone(220, t, 0.14, 'sawtooth', 0.09, -140); },
  coin() { const c = actx(); if (!c) return; const t = c.currentTime; tone(1320, t, 0.07, 'square', 0.05); tone(1760, t + 0.07, 0.12, 'square', 0.05); },
  fanfare() { const c = actx(); if (!c) return; const t = c.currentTime; [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.11, 0.18, 'triangle', 0.08)); },
  flip() { const c = actx(); if (!c) return; tone(520, c.currentTime, 0.06, 'triangle', 0.06, 500); },
  open() { const c = actx(); if (!c) return; const t = c.currentTime; [392, 523, 659].forEach((f, i) => tone(f, t + i * 0.09, 0.14, 'triangle', 0.07)); },
};

// ------------------------------------------------------------------ HUD
function buildHUD(mode) {
  const hp = el('div', { class: 'dnf-orb hp' }, el('span', { text: '100%' }));
  const mp = el('div', { class: 'dnf-orb mp' }, el('span', { text: '100%' }));
  const exp = el('i'); const hpBar = el('i'); const mpBar = el('i');
  const lv = el('div', { class: 'dnf-hud-lv', html: `Lv.<b>${state.char.lv}</b> ${state.char.cls}` });
  const cdd = el('div', { class: 'cd off' });
  const slots = [
    el('div', { class: 'dnf-slotbox', html: '1' }),
    el('div', { class: 'dnf-slotbox', html: '2' }),
    el('div', { class: 'dnf-slotbox', html: '3' }),
  ];
  const sk = [
    el('div', { class: 'dnf-slotbox', title: '普通攻击（X / J / 鼠标左键）', html: '⚔<span class="k">X</span>' }, cdd),
    el('div', { class: 'dnf-slotbox', title: '崩山击（C）', html: '💥<span class="k">C</span>' }),
    el('div', { class: 'dnf-slotbox', title: '裂波斩（V，冷却中不可用）', html: '🌊<span class="k">V</span>' }),
    el('div', { class: 'dnf-slotbox', title: '后跳（未学习）', html: '·<span class="k">Z</span>' }),
    el('div', { class: 'dnf-slotbox', title: '跃翔（未学习）', html: '·<span class="k">空格</span>' }),
    el('div', { class: 'dnf-slotbox', title: 'Buff（未学习）', html: '·<span class="k">B</span>' }),
  ];
  const mid = el('div', { class: 'dnf-hud-mid' },
    el('div', { class: 'dnf-hud-hp' }, hpBar), el('div', { class: 'dnf-hud-mp' }, mpBar),
    el('div', { class: 'dnf-hud-row' }, ...slots, ...sk),
    el('div', { class: 'dnf-expbar' }, exp));
  // 中间圆盘：回城 / 菜单按钮
  const menuBtn = el('div', { class: 'cbtn', style: 'left:-13px;top:34px', title: '菜单（返回选择角色）', text: '≡', onclick: (e) => { e.stopPropagation(); sfx.click(); renderSelect(); } });
  const center = el('div', { class: 'dnf-hud-center' },
    el('div', { class: 'lvl', text: mode === 'fight' ? 'Lv.' + state.char.lv : 'Lv.' + state.char.lv }),
    menuBtn);
  const hud = el('div', { class: 'dnf-hud' }, hp, mp, lv, mid, center);
  const api = {
    el: hud, set(hpPct, mpPct, expPct) {
      hp.style.setProperty('--loss', Math.max(0, 100 - hpPct) + '%');
      mp.style.setProperty('--loss', Math.max(0, 100 - mpPct) + '%');
      hpBar.style.width = Math.max(0, hpPct) + '%'; mpBar.style.width = Math.max(0, mpPct) + '%';
      exp.style.width = Math.max(0, Math.min(100, expPct)) + '%';
    },
  };
  return api;
}

// ------------------------------------------------------------------ 选择角色
function renderSelect() {
  clearTimers(); state.stage = 'select';
  const stage = el('div', { class: 'dnf-stage' }, el('img', { class: 'dnf-bg', src: IMG.bgSelect, alt: '' }));
  stage.append(el('div', { class: 'dnf-select-title', text: '选择角色' }));
  stage.append(el('div', { class: 'dnf-select-tip', text: '通过连接贝尔峡谷地区的任意城镇，可以获得额外的频道经验值。' }));
  const slots = el('div', { class: 'dnf-slots' });
  const paintSel = () => {
    slots.querySelectorAll('.dnf-slot').forEach((s, i) => s.classList.toggle('on', i === state.sel));
  };
  CHARS.forEach((c, i) => {
    const img = el('img', { src: IMG.hero, alt: '', style: `filter:hue-rotate(${c.hue}deg) saturate(${c.sat})` });
    const s = el('div', { class: 'dnf-slot', title: `${c.cls} · Lv.${c.lv} ${c.name}` },
      el('div', { class: 'dnf-slot-pad' }, img),
      el('div', { class: 'dnf-slot-lv', html: `Lv.${c.lv} <b>${c.name}</b>` }),
      el('div', { class: 'dnf-slot-cls', text: c.cls }));
    s.addEventListener('click', () => { state.sel = i; paintSel(); sfx.click(); });
    s.addEventListener('dblclick', () => { state.sel = i; sfx.open(); goLoading(); });
    slots.append(s);
  });
  stage.append(el('div', { class: 'dnf-select-frame' }, slots));
  const btn = (text, cls, fn) => { const b = el('button', { class: `dnf-btn ${cls || ''}`, text }); b.addEventListener('click', () => { sfx.click(); fn(); }); return b; };
  stage.append(el('div', { class: 'dnf-select-btns' },
    btn('创建角色', '', () => toast('角色栏已满，无法继续创建新角色。')),
    btn('删除', '', () => toast('无法删除：该角色身上还有未领取的邮件。')),
    btn('游戏开始', 'green', () => { sfx.open(); goLoading(); }),
    btn('选择频道', '', () => toast('当前频道：ch15 格兰之森（普通）')),
    btn('结束游戏', '', () => state.win.close())));
  paintSel();
  state.root.replaceChildren(stage);
  state.root.classList.remove('dnf-fade'); void state.root.offsetWidth; state.root.classList.add('dnf-fade');
}

// ------------------------------------------------------------------ 载入
function goLoading() {
  clearTimers(); state.stage = 'loading';
  state.char = CHARS[state.sel];
  const fill = el('div', { class: 'dnf-loading-fill' });
  const stage = el('div', { class: 'dnf-stage dnf-loading' },
    el('img', { class: 'dnf-bg', src: IMG.bgLoading, alt: '' }),
    el('div', { class: 'dnf-loading-name', text: '洛兰' }),
    el('div', { class: 'dnf-loading-tipbar' },
      el('div', { class: 'dnf-loading-tip', text: '只能在地下城内按快捷键' }),
      el('div', { class: 'dnf-loading-bar' }, fill)));
  state.root.replaceChildren(stage);
  let p = 0;
  const tick = () => {
    if (state.stage !== 'loading') return;
    p = Math.min(100, p + 4 + Math.random() * 6);
    fill.style.width = p + '%';
    if (p >= 100) later(() => { if (state.stage === 'loading') renderRoom(); }, 220);
    else later(tick, 55);
  };
  later(tick, 90);
}

// ------------------------------------------------------------------ NPC 对话框
function openDialog(name, lines, portrait, onDone) {
  closeDialog();
  const img = el('img', { class: 'dnf-dialog-portrait', src: portrait || IMG.serias, alt: '' });
  const txt = el('div', { class: 'dnf-dialog-text' });
  const box = el('div', { class: 'dnf-dialog' }, img, el('div', { class: 'dnf-dialog-name', text: name }), txt, el('div', { class: 'dnf-dialog-next', text: '空格 / 单击 继续' }));
  let i = 0;
  const show = () => { txt.textContent = lines[i]; };
  state.dialog = {
    next() {
      i++;
      if (i >= lines.length) { closeDialog(); onDone?.(); return; }
      sfx.click(); show();
    },
  };
  box.addEventListener('click', (e) => { e.stopPropagation(); state.dialog?.next(); });
  show();
  state.root.querySelector('.dnf-stage').append(box);
}
function closeDialog() { state.dialog = null; state.root.querySelector('.dnf-dialog')?.remove(); }

// ------------------------------------------------------------------ 赛丽亚旅馆
function renderRoom() {
  clearTimers(); state.stage = 'room';
  const hero = el('img', { class: 'dnf-hero', src: IMG.hero, alt: '', style: 'left:366px;top:250px;height:232px;filter:drop-shadow(0 4px 3px rgba(0,0,0,.5))' });
  const ring = el('div', { class: 'dnf-footring', style: 'left:398px;top:462px;width:118px;height:30px' });
  const nameTag = el('div', { class: 'dnf-npc-name', style: 'left:490px;top:228px;transform:none', text: `Lv.${state.char.lv} ${state.char.name}` });
  const serias = el('div', { class: 'dnf-npc', style: 'left:606px;top:256px;width:138px' },
    el('img', { src: IMG.serias, alt: '' }),
    el('div', { class: 'dnf-npc-name', style: 'top:-4px', text: '赛丽亚' }));
  serias.addEventListener('click', (e) => { e.stopPropagation(); sfx.click(); openDialog('赛丽亚·克鲁敏', SERIAS_LINES, IMG.serias); });
  const log = el('div', { class: 'dnf-roomlog' },
    el('p', { text: '欢迎来到地下城与勇士！' }),
    el('p', { text: '通关[格兰之森]的任意地下城，可以获得额外的频道经验值加成。' }),
    el('p', { text: '新的一天祝您开心快乐，感谢您与勇士的相伴。' }),
    el('p', { text: `当前角色可以穿戴Lv.60及以下的装备。` }),
    el('p', { text: '公会公告：愉悦的小伙伴们' }),
    el('p', { text: '公会出勤情况41/293人（下一目标100人，可获得额外公会经验值）' }),
    el('p', { text: '赛丽亚的旅店 仓库 / 邮件箱' }));
  const depot = el('div', { class: 'dnf-hotspot', style: 'left:56px;top:352px', text: '仓库' });
  depot.addEventListener('click', (e) => { e.stopPropagation(); sfx.click(); toast('仓库里空空如也，只积了一层灰。'); });
  const go = el('div', { class: 'dnf-hotspot', style: 'left:16px;top:246px', text: '格兰之森' });
  go.addEventListener('click', (e) => { e.stopPropagation(); sfx.open(); renderTown(); });
  const hud = buildHUD('room'); hud.set(100, 100, 67);
  const stage = el('div', { class: 'dnf-stage' },
    el('img', { class: 'dnf-bg', src: IMG.bgSerias, alt: '' }),
    ring, hero, nameTag, serias, log, depot, go,
    el('div', { class: 'dnf-chan', text: 'ch15 格兰之森' }),
    el('div', { class: 'dnf-fatigue', html: '疲劳值：<b>156</b>' }),
    hud.el);
  state.root.replaceChildren(stage);
  // 进房间自动招呼一次（不挡操作）
  later(() => { if (state.stage === 'room' && !state.dialog) toast('点击「赛丽亚」可以对话，点击左侧「格兰之森」出发。'); }, 500);
}

// ------------------------------------------------------------------ 格兰之森（城镇）
function renderTown() {
  clearTimers(); state.stage = 'town';
  const hero = el('img', { class: 'dnf-hero', src: IMG.hero, alt: '', style: 'left:330px;top:286px;height:216px;filter:drop-shadow(0 4px 3px rgba(0,0,0,.5))' });
  const ring = el('div', { class: 'dnf-footring', style: 'left:358px;top:482px;width:118px;height:30px' });
  const nameTag = el('div', { class: 'dnf-npc-name', style: 'left:452px;top:268px;transform:none', text: `Lv.${state.char.lv} ${state.char.name}` });

  // 告示牌
  const sign = el('div', { class: 'dnf-sign' },
    el('div', { class: 'dnf-sign-row' }, el('span', { text: '◀ 赫顿玛尔' }), el('span', { class: 'arrow', text: '' })),
    el('div', { class: 'dnf-sign-row main', title: '洛兰（洛兰深处）', onclick: () => { sfx.open(); enterDungeon(); } }, el('span', { text: '⚔ 洛兰' }), el('span', { class: 'arrow', text: '▶' })),
    el('div', { class: 'dnf-sign-row' }, el('span', { text: '阿法利亚营地' }), el('span', { class: 'arrow', text: '▼' })));

  // NPC 林纳斯（铁匠）
  const linas = el('div', { class: 'dnf-npc', style: 'left:118px;top:318px;width:88px' },
    el('img', { src: IMG.hero, alt: '', style: 'filter:hue-rotate(30deg) saturate(.55) brightness(.82) contrast(1.05)' }),
    el('div', { class: 'dnf-npc-name', style: 'top:-4px', text: '林纳斯' }));
  linas.addEventListener('click', (e) => {
    e.stopPropagation(); sfx.click();
    const x = 96, y = 246; const lines = SIGN_LINES;
    const b = el('div', { class: 'dnf-bubble', style: `left:${x}px;top:${y}px`, text: lines[Math.floor(Math.random() * lines.length)] });
    linas.append(b); setTimeout(() => b.remove(), 2600);
  });
  // 传送门（回旅馆）
  const portal = el('div', { class: 'dnf-hotspot', style: 'left:180px;top:300px', title: '回赛丽亚旅馆', text: '梦境之树 · 旅馆' });
  portal.addEventListener('click', (e) => { e.stopPropagation(); sfx.open(); renderRoom(); });

  // 小地图
  const mm = el('div', { class: 'dnf-minimap' },
    el('h4', { text: '艾尔文防线' }),
    el('div', { class: 'dnf-mapgrid' },
      el('div', { class: 'dnf-mapcell', text: '赫顿玛尔' }),
      el('div', { class: 'dnf-mapcell on', text: '艾尔文防线' }),
      el('div', { class: 'dnf-mapcell', text: '暗黑城' }),
      el('div', { class: 'dnf-mapcell blue', text: '洛兰' }),
      el('div', { class: 'dnf-mapcell', text: '幽暗密林' }),
      el('div', { class: 'dnf-mapcell', text: '雷鸣废墟' }),
      el('div', { class: 'dnf-mapcell', text: '猛毒雷鸣' }),
      el('div', { class: 'dnf-mapcell', text: '冰霜幽暗' })),
    el('div', { class: 'dnf-maprow', text: '阿法利亚营地' }));
  const act = el('div', { class: 'dnf-activity', text: '活动' });
  act.addEventListener('click', () => { sfx.click(); toast('活动：周末攻城战 · 疲劳值燃烧 进行中'); });
  const hud = buildHUD('town'); hud.set(100, 100, 67);
  const stage = el('div', { class: 'dnf-stage' },
    el('img', { class: 'dnf-bg', src: IMG.bgTown, alt: '' }),
    ring, hero, nameTag, linas, portal,
    el('div', { class: 'dnf-chan', text: 'ch15 枫叶70' }),
    el('div', { class: 'dnf-fps', text: '帧数：60' }),
    sign, mm, act, hud.el);
  state.root.replaceChildren(stage);
  later(() => { if (state.stage === 'town') toast('点击右侧告示牌「洛兰 ▶」进入地下城。'); }, 400);
}

// ------------------------------------------------------------------ 洛兰 · 横版战斗
function enterDungeon() {
  clearTimers(); state.stage = 'fight';
  const st = state.f = {
    hp: 100, maxhp: 100, mp: 100, maxmp: 100, px: 170, py: 486, face: 1,
    combo: 0, comboT: 0, kills: 0, total: 10, gold: 0, exp: 0, expMax: 500,
    start: performance.now(), endAt: 0, enemies: [], attack: 0, swing: 0, hitDone: true, cdC: 0,
    dead: false, clearing: false, paused: false, hurtT: 0, lastT: 0, firstHit: 0, dmgTaken: 0, cleanup: [],
  };
  const fight = el('div', { class: 'dnf-fight' },
    el('img', { class: 'dnf-bg', src: IMG.bgDungeon, alt: '' }));
  const topbar = el('div', { class: 'dnf-topbar' },
    el('div', { class: 'ev', text: 'Event' }),
    el('div', { class: 'msg', text: '队伍经验值奖励活动进行中。' }),
    el('div', { class: 'loc', html: '洛兰深处 - <b>普通级</b>' }));
  const targetImg = el('img', { src: IMG.goblin, alt: '' });
  const targetName = el('div', { class: 'tn', text: 'Lv.2 哥布林' });
  const targetFill = el('i');
  const target = el('div', { class: 'dnf-target' }, el('div', { class: 'tp' }, targetImg), el('div', { class: 'tinfo' }, targetName, el('div', { class: 'tbar' }, targetFill)));
  const comboB = el('b'); const comboTxt = el('span');
  const combo = el('div', { class: 'dnf-combo off' }, comboB, '连击!!', comboTxt);
  const rateEl = el('div', { class: 'dnf-rate' });
  const hint = el('div', { class: 'dnf-keys-hint', html: '<b>方向键 / WASD</b> 移动　<b>X / J / 鼠标左键</b> 普通攻击　<b>C</b> 崩山击' });

  // 主角
  const heroEl = el('div', { class: 'dnf-ent hero' }, el('div', { class: 'dnf-ename', text: `Lv.${state.char.lv} ${state.char.name}` }), el('img', { src: IMG.hero, alt: '' }));
  // 脚下黄圈
  const ring = el('div', { class: 'dnf-footring', style: 'width:92px;height:24px;z-index:3' });
  const hud = buildHUD('fight');

  fight.append(topbar, target, combo, rateEl, ring, heroEl, hint, hud.el);
  state.root.replaceChildren(fight);

  const kind = (cls) => { const d = el('div', { class: cls }); fight.append(d); return d; };
  const place = (elm, x, y, w, h) => { elm.style.transform = `translate(${Math.round(x - w / 2)}px, ${Math.round(y - h)}px)`; };

  const updateHud = () => {
    const hpPct = Math.max(0, st.hp / st.maxhp * 100), mpPct = Math.max(0, st.mp / st.maxmp * 100);
    hud.el.querySelectorAll('.dnf-orb')[0].style.setProperty('--loss', (100 - hpPct) + '%');
    hud.el.querySelectorAll('.dnf-orb')[1].style.setProperty('--loss', (100 - mpPct) + '%');
    hud.el.querySelectorAll('.dnf-hud-hp i')[0].style.width = hpPct + '%';
    hud.el.querySelectorAll('.dnf-hud-mp i')[0].style.width = mpPct + '%';
    hud.el.querySelectorAll('.dnf-expbar i')[0].style.width = Math.min(100, st.exp / st.expMax * 100) + '%';
  };

  const showDmg = (x, y, text, cls = '') => {
    const d = el('div', { class: `dnf-dmg ${cls}`, text: String(text), style: `left:${Math.round(x + (Math.random() * 26 - 13))}px;top:${Math.round(y)}px` });
    fight.append(d); setTimeout(() => d.remove(), 720);
  };
  const spark = (x, y, cls = 'dnf-hitspark') => { const d = el('div', { class: cls, style: `left:${x}px;top:${y}px` }); fight.append(d); setTimeout(() => d.remove(), 380); };

  const spawn = () => {
    const fromLeft = Math.random() < 0.45;
    const y = 410 + Math.random() * 110;
    const x = fromLeft ? -30 : 830;
    const e = { x, y, hp: 42, maxhp: 42, dead: false, atkT: 0.8 + Math.random() * 0.8, hurt: 0, flip: !fromLeft, spd: 58 + Math.random() * 18 };
    const dom = el('div', { class: 'dnf-ent goblin' },
      el('div', { class: 'dnf-ename red', text: 'Lv.2 哥布林' }),
      el('div', { class: 'dnf-gob-bar' }, el('i')),
      el('img', { src: IMG.goblin, alt: '' }));
    if (e.flip) dom.classList.add('flip');
    e.el = dom; e.bar = dom.querySelector('.dnf-gob-bar i');
    fight.insertBefore(dom, combo);
    st.enemies.push(e);
  };

  const doAttack = () => {
    if (st.dead || st.paused || st.attack > 0) return;
    st.attack = 0.26; st.hitDone = false; sfx.slash();
    // 挥砍特效
    const sw = kind('dnf-swing');
    sw.style.left = st.px + st.face * 46 + 'px'; sw.style.top = st.py - 56 + 'px';
    setTimeout(() => sw.remove(), 300);
  };
  const doSkillC = () => {
    if (st.dead || st.paused || st.cdC > 0 || st.attack > 0) return;
    if (st.mp < 16) { showDmg(st.px, st.py - 130, 'MP不足', 'hurt'); return; }
    st.cdC = 4; st.mp -= 16; st.attack = 0.36; st.hitDone = true; sfx.slash();
    const cx = st.px + st.face * 50, cy = st.py - 50;
    const b = kind('dnf-burst'); b.style.left = cx + 'px'; b.style.top = cy + 'px'; setTimeout(() => b.remove(), 420);
    let any = false;
    for (const e of st.enemies) {
      if (e.dead) continue;
      if (Math.hypot(e.x - cx, (e.y - 40) - cy) < 150) {
        any = true;
        const dmg = 34 + Math.floor(Math.random() * 12);
        hitEnemy(e, dmg, true);
      }
    }
    updateHud();
  };

  const hitEnemy = (e, dmg, crit) => {
    if (e.dead) return;
    e.hp -= dmg; e.hurt = 0.12;
    if (!st.firstHit) st.firstHit = performance.now();
    e.el.classList.add('hurt'); setTimeout(() => e.el.classList.remove('hurt'), 110);
    spark(e.x, e.y - 44);
    showDmg(e.x, e.y - 78, dmg, crit ? 'crit' : '');
    sfx.hit();
    if (e.hp <= 0) {
      e.dead = true;
      e.el.classList.add('die');
      e.el.style.setProperty('--tx', (Math.random() * 40 - 20) + 'px');
      e.el.style.setProperty('--ty', (Math.random() * 8 - 4) + 'px');
      const dom = e.el; setTimeout(() => dom.remove(), 480);
      st.kills++; st.gold += 12; st.exp = Math.min(st.expMax, st.exp + 40);
      st.combo++; st.comboT = 2.0;
      combo.classList.remove('off', 'pop'); comboB.textContent = st.combo; void combo.offsetWidth; combo.classList.add('pop');
      showDmg(e.x, e.y - 100, '金币 +12', 'coin'); sfx.coin();
      updateHud();
      if (st.kills >= st.total) { st.clearing = true; later(() => { if (state.f === st) finishFight(); }, 700); }
    } else {
      st.combo++; st.comboT = 1.6;
      combo.classList.remove('off', 'pop'); comboB.textContent = st.combo; void combo.offsetWidth; combo.classList.add('pop');
    }
  };

  // 攻击判定
  const resolveHit = () => {
    st.hitDone = true;
    const reach = st.face > 0 ? [st.px - 6, st.px + 104] : [st.px - 104, st.px + 6];
    for (const e of st.enemies) {
      if (e.dead) continue;
      if (e.x >= reach[0] && e.x <= reach[1] && Math.abs(e.y - st.py) < 56) {
        const crit = Math.random() < 0.22;
        const base = 15 + Math.floor(Math.random() * 8);
        hitEnemy(e, crit ? Math.round(base * 1.8) : base, crit);
      }
    }
  };

  // 键盘 & 鼠标
  const inFight = () => state.f === st && state.stage === 'fight' && runtime.wm.active === state.win && !state.dialog;
  const onKeyDown = (e) => {
    if (!inFight()) return;
    const k = e.key.toLowerCase();
    if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '].includes(k)) e.preventDefault();
    state.keys.add(k);
    if (k === 'x' || k === 'j') doAttack();
    if (k === 'c') doSkillC();
  };
  const onKeyUp = (e) => { state.keys.delete(e.key.toLowerCase()); };
  const onClick = (e) => { if (!inFight()) return; if (e.target.closest('.dnf-overlay, .dnf-result, .dnf-hud')) return; doAttack(); };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  fight.addEventListener('mousedown', onClick);
  st.cleanup.push(() => window.removeEventListener('keydown', onKeyDown), () => window.removeEventListener('keyup', onKeyUp));

  // 开场先放两只
  spawn(); spawn(); spawn();
  updateHud();

  const step = (now) => {
    if (state.f !== st) return;
    const dt = Math.min(0.05, (now - (st.lastT || now)) / 1000); st.lastT = now;
    if (!st.paused) update(dt);
    updateDom();
    state.raf = requestAnimationFrame(step);
  };
  const update = (dt) => {
    const k = state.keys;
    // 计时
    const elapsed = (performance.now() - st.start) / 1000;
    // 主角
    if (!st.dead) {
      let mx = 0, my = 0;
      if (k.has('arrowleft') || k.has('a')) mx -= 1;
      if (k.has('arrowright') || k.has('d')) mx += 1;
      if (k.has('arrowup') || k.has('w')) my -= 0.62;
      if (k.has('arrowdown') || k.has('s')) my += 0.62;
      if (mx || my) { st.px = Math.max(34, Math.min(766, st.px + mx * 185 * dt)); st.py = Math.max(392, Math.min(530, st.py + my * 150 * dt)); if (mx) st.face = mx > 0 ? 1 : -1; }
      // 回蓝
      st.mp = Math.min(st.maxmp, st.mp + 3 * dt);
      if (st.attack > 0) { st.attack -= dt; if (!st.hitDone && st.attack <= 0.13) resolveHit(); }
      if (st.cdC > 0) st.cdC = Math.max(0, st.cdC - dt);
      if (st.hurtT > 0) { st.hurtT -= dt; if (st.hurtT <= 0) heroEl.classList.remove('hit'); }
    }
    // 连击衰减
    if (st.comboT > 0) { st.comboT -= dt; if (st.comboT <= 0) { st.combo = 0; combo.classList.add('off'); } }
    // 小怪
    let alive = 0;
    for (const e of st.enemies) {
      if (e.dead) continue;
      alive++;
      const dx = st.px - e.x, dy = st.py - e.y;
      e.flip = dx < 0;
      if (!st.dead && !st.clearing) {
        const dist = Math.abs(dx);
        if (dist > 46) e.x += Math.sign(dx) * e.spd * dt;
        if (Math.abs(dy) > 4) e.y += Math.sign(dy) * e.spd * 0.6 * dt;
        if (dist <= 52 && Math.abs(dy) < 38) {
          e.atkT -= dt;
          if (e.atkT <= 0) {
            e.atkT = 1.5 + Math.random() * 0.4;
            const dmg = 5 + Math.floor(Math.random() * 3);
            st.hp = Math.max(0, st.hp - dmg); st.dmgTaken += dmg; st.hurtT = 0.2;
            st.combo = 0; st.comboT = 0; combo.classList.add('off');
            heroEl.classList.add('hit'); showDmg(st.px, st.py - 128, dmg, 'hurt'); sfx.hurt();
            updateHud();
            if (st.hp <= 0) { st.dead = true; heroEl.classList.add('dead'); later(() => showDefeat(), 600); }
          }
        }
      }
    }
    // 补怪
    if (!st.clearing && !st.dead) {
      const need = Math.min(3, st.total - st.kills) - alive;
      for (let i = 0; i < need; i++) spawn();
    }
  };
  const updateDom = () => {
    place(heroEl, st.px, st.py, 98, 120);
    heroEl.classList.toggle('flip', st.face < 0);
    ring.style.transform = `translate(${Math.round(st.px - 46)}px, ${Math.round(st.py - 12)}px)`;
    let nearest = null, nd = 1e9;
    for (const e of st.enemies) {
      if (e.dead) continue;
      place(e.el, e.x, e.y, 66, 80);
      e.el.classList.toggle('flip', e.flip);
      e.bar.style.width = Math.max(0, e.hp / e.maxhp * 100) + '%';
      const d = Math.abs(e.x - st.px) + Math.abs(e.y - st.py);
      if (d < nd) { nd = d; nearest = e; }
    }
    if (nearest && !st.clearing) { target.classList.add('on'); targetFill.style.width = Math.max(0, nearest.hp / nearest.maxhp * 100) + '%'; }
    else target.classList.remove('on');
    // 右下评分：时间越快、失误越少越高
    const t = ((st.endAt || performance.now()) - st.start) / 1000;
    const p1 = Math.min(99, Math.round(100 - Math.max(0, t - 20) * 0.9));
    const p2 = Math.min(99, Math.round(100 - st.dmgTaken * 1.6));
    rateEl.innerHTML = `<b>${p1}%</b> 连击杀伤率<br><b>${p2}%</b> 被击数<br><b>${st.kills}</b>/<span>${st.total}</span> 击杀<br>${rateLetter(p1, p2)} 评分`;
    // 技能冷却显示
    const cdEl = hud.el.querySelectorAll('.dnf-slotbox .cd')[0];
    cdEl.classList.toggle('off', st.cdC <= 0);
    cdEl.textContent = st.cdC > 0 ? Math.ceil(st.cdC) : '';
  };
  state.raf = requestAnimationFrame(step);
}

function rateLetter(p1, p2) {
  const s = (p1 + p2) / 2;
  if (s >= 94) return 'S'; if (s >= 86) return 'A'; if (s >= 72) return 'B'; if (s >= 55) return 'C'; return 'D';
}

// ------------------------------------------------------------------ 阵亡
function showDefeat() {
  const st = state.f; if (!st) return;
  staleDebuffFix();
  const ov = el('div', { class: 'dnf-overlay' },
    el('div', { class: 'dnf-clear-title', style: 'color:#ff8a7a', text: '您已经阵亡' }),
    el('div', { class: 'dnf-flip-sub', text: '冒险家倒在了洛兰的草地上……' }));
  const b1 = el('button', { class: 'dnf-btn', text: '重新挑战' }); const b2 = el('button', { class: 'dnf-btn', text: '返回城镇' });
  b1.addEventListener('click', () => { sfx.click(); enterDungeon(); });
  b2.addEventListener('click', () => { sfx.click(); renderTown(); });
  ov.append(el('div', { style: 'display:flex;gap:12px;margin-top:16px' }, b1, b2));
  state.root.querySelector('.dnf-fight')?.append(ov);
}
function staleDebuffFix() {}

// ------------------------------------------------------------------ 通关 → 翻牌
function finishFight() {
  const st = state.f; if (!st || st.paused) return;
  st.paused = true; st.endAt = performance.now();
  const clearSec = Math.round((st.endAt - st.start) / 1000);
  const firstSec = st.firstHit ? ((st.firstHit - st.start) / 1000) : 0;
  const hpPct = st.hp / st.maxhp;
  const rank = (hpPct >= 0.7 && clearSec <= 48) ? 'SSS' : (hpPct >= 0.5 && clearSec <= 70) ? 'SS' : clearSec <= 95 ? 'S' : 'A';
  sfx.fanfare();
  // 翻牌奖励
  const rewards = [
    { type: 'gold', name: '金币', ico: '🪙', gold: 21291 },
    { type: 'item', name: '生锈的里维斯绑腿', ico: '🛡', gold: 0 },
    { type: 'empty', name: '空气', ico: '×', gold: 0 },
    { type: 'gold', name: '金币', ico: '🪙', gold: 8650 },
  ].sort(() => Math.random() - 0.5);
  const ov = el('div', { class: 'dnf-overlay' });
  ov.append(el('div', { class: 'dnf-clear-title', text: '通关成功!!' }), el('div', { class: 'dnf-flip-sub', text: '翻牌：从四张卡片中翻开一张（只能翻一张）' }));
  const cards = el('div', { class: 'dnf-cards' });
  const btnNext = el('button', { class: 'dnf-btn green', text: '查看结算', style: 'display:none' });
  const flipped = { done: false };
  rewards.forEach((rw, i) => {
    const front = el('div', { class: 'dnf-card-face dnf-card-front' + (rw.type === 'empty' ? ' empty' : '') },
      el('div', { class: 'dnf-card-ico', text: rw.ico }),
      el('div', { class: 'dnf-card-name', text: rw.name }),
      rw.gold ? el('div', { class: 'dnf-card-gold', text: `+${rw.gold}金币` }) : el('div', { class: 'dnf-card-gold', text: '+0金币' }));
    const card = el('div', { class: 'dnf-card' }, el('div', { class: 'dnf-card-in' }, el('div', { class: 'dnf-card-face dnf-card-back', text: '?' }), front));
    card.addEventListener('click', () => {
      if (flipped.done) return;
      flipped.done = true; card.classList.add('flipped'); sfx.flip();
      if (rw.gold) st.gold += rw.gold;
      cards.querySelectorAll('.dnf-card').forEach((c, j) => { if (j !== i) c.style.opacity = '.55'; });
      later(() => { btnNext.style.display = ''; }, 450);
    });
    cards.append(card);
  });
  btnNext.addEventListener('click', () => { sfx.click(); showResult({ rank, clearSec, firstSec, rewards, picked: flipped.done }); });
  ov.append(cards, btnNext);
  state.root.querySelector('.dnf-fight')?.append(ov);
  state.flipState = { ov, rewards };
}

// ------------------------------------------------------------------ 结算面板
function showResult({ rank, clearSec, firstSec, rewards }) {
  const st = state.f;
  const ov = state.flipState?.ov; if (ov) ov.remove();
  const ts = Math.max(1, st.kills);
  const killExp = 1582 + Math.round(ts * 12.6); const clearExp = 1319;
  const pts = 93203 + Math.round((100 - Math.min(99, clearSec)) * 10);
  const m = Math.floor(clearSec / 60), s = clearSec % 60;
  const rankText = { SSS: '征服者', SS: '屠戮者', S: '勇士', A: '冒险家' }[rank] || '冒险家';
  const b1 = el('button', { class: 'dnf-btn green', text: '再次挑战' });
  const b2 = el('button', { class: 'dnf-btn', text: '返回城镇' });
  const b3 = el('button', { class: 'dnf-btn', text: '选择角色' });
  const b4 = el('button', { class: 'dnf-btn', text: '关闭游戏' });
  b1.addEventListener('click', () => { sfx.click(); enterDungeon(); });
  b2.addEventListener('click', () => { sfx.click(); renderTown(); });
  b3.addEventListener('click', () => { sfx.click(); renderSelect(); });
  b4.addEventListener('click', () => { sfx.click(); state.win.close(); });

  const left = el('div', { class: 'dnf-result-left' },
    el('div', { class: 'dnf-result-rank' },
      el('div', { class: `dnf-rankbadge r-${rank.toLowerCase()}`, text: rank }),
      el('div', { class: 'dnf-result-rankname', html: `评分 · ${rankText}<small>地下城：洛兰深处 — 普通级</small>` })),
    el('div', { class: 'dnf-statlist' },
      el('div', { class: 'k', text: '评价点数' }), el('div', { class: 'v', html: `+${pts}<em>99%</em>` }),
      el('div', { class: 'k', text: '通关时间' }), el('div', { class: 'v', text: `${m}分${s}秒 ${Math.floor(Math.random() * 90 + 10)}` }),
      el('div', { class: 'k', text: '最佳纪录' }), el('div', { class: 'v new', html: `<em>新!</em>${m}分${s}秒` }),
      el('div', { class: 'k', html: '杀怪经验值<i>!</i>' }), el('div', { class: 'v', html: `+${killExp}<em>${st.kills} 只哥布林</em>` }),
      el('div', { class: 'k', html: '通关经验值奖励<i>!</i>' }), el('div', { class: 'v', text: `+${clearExp}` }),
      el('div', { class: 'k', html: '击杀数 / 被击数' }), el('div', { class: 'v', text: `${st.kills} 杀 / 受伤 ${st.dmgTaken}` }),
      el('div', { class: 'k', text: '消耗疲劳值' }), el('div', { class: 'v', text: '1 点' })),
    el('div', { class: 'dnf-result-btns' }, b1, b2, b3, b4));

  const right = el('div', { class: 'dnf-result-right' },
    el('h5', { text: '翻牌奖励' }),
    el('div', { class: 'dnf-reward' },
      ...rewards.map((rw) => el('div', { html: `${rw.ico} ${rw.name}<span>${rw.gold ? '+' + rw.gold + ' 金币' : ''}</span>` })),
      el('div', { html: `拾取金币<span>+${st.gold}</span>` }),
      el('div', { html: `获得经验<span>+${killExp + clearExp}</span>` }),
      el('div', { html: `用时<span>${m}分${s}秒</span>` })));

  const result = el('div', { class: 'dnf-result' }, left, right);
  state.root.querySelector('.dnf-fight')?.append(result);
}

// ------------------------------------------------------------------ 全局键盘（对话框 / 菜单）
function onGlobalKey(e) {
  if (!state.win || runtime.wm.active !== state.win) return;
  const k = e.key;
  if (state.dialog && (k === ' ' || k === 'Enter')) { e.preventDefault(); state.dialog.next(); return; }
  if (state.stage === 'select' && k === 'Enter') { e.preventDefault(); sfx.open(); goLoading(); }
}
window.addEventListener('keydown', onGlobalKey);

// ================================================================== 入口
export function open() {
  if (state.win) { state.win.restore(); return state.win; }
  const host = el('div', { class: 'dnf-host' });
  const root = el('div', { class: 'dnf' });
  host.append(root);
  const area = runtime.wm.workArea();
  const win = runtime.wm.open({
    id: 'dnf', appId: 'dnf', title: '地下城与勇士', icon: 'dnf',
    w: 806, h: 629, resizable: false, maximizable: false, minimizable: true,
    x: Math.max(8, Math.round((area.w - 806) / 2)), y: Math.max(4, Math.round((area.h - 629) / 2 - 18)),
    body: host,
    onActivate: () => { /* 激活后仅键盘生效 */ },
    onClose: () => { clearTimers(); state.win = null; state.root = null; state.f = null; state.stage = 'select'; },
  });
  state.win = win; state.root = root; state.sel = 4; state.char = CHARS[4];
  window.__dnf = state; // 调试 / 冒烟用
  renderSelect();
  return win;
}