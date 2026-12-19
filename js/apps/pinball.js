// 三维弹球（简化版）：重力、挡板、缓冲器、三个球，方向和力度全看手气。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { dialog } from '../shell/dialog.js';

let counter = 0;

const W = 400;
const H = 560;
const GRAVITY = 900;      // px/s²
const DT = 1 / 120;

export function open() {
  const canvas = el('canvas', { width: W, height: H, style: { display: 'block', margin: '0 auto', background: '#08111f' } });
  const stage = el('div', { class: 'cardstage', style: { background: '#0a1524', display: 'flex', justifyContent: 'center', padding: '6px' } }, canvas);
  const body = el('div', { class: 'xp-window-body', style: { padding: '0', display: 'flex' } }, stage);

  const win = runtime.wm.open({
    id: `pin-${++counter}`,
    appId: `pin-${counter}`,
    title: '三维弹球 - 太空军校生',
    icon: 'pinball',
    w: 436,
    h: 660,
    minW: 436,
    minH: 620,
    resizable: false,
    maximizable: false,
    body,
    statusbar: [{ text: '得分：0' }, { text: '球：3', grow: true }],
    menubar: [
      { label: '游戏(G)', items: () => [
        { label: '新游戏(N)', accel: 'F2', onClick: () => newGame() },
        { separator: true },
        { label: '退出(X)', onClick: () => win.close() },
      ] },
      { label: '帮助(H)', items: () => [
        { label: '操作说明', onClick: () => dialog({ title: '三维弹球', message: '空格 / 点击屏幕：发球\n← 左挡板　→ 右挡板\nA / D 也可以\n\n球掉进底部就少一条命，三条命用完结束。', icon: 'pinball' }) },
        { label: '关于(A)', onClick: () => dialog({ title: '关于三维弹球', message: 'Microsoft (R) Windows (R) 三维弹球\n太空军校生 · 版本 5.1 (Build 2600)', icon: 'pinball' }) },
      ] },
    ],
  });

  const ctx = canvas.getContext('2d');
  const state = {
    ball: null, balls: 3, score: 0, over: false, launched: false,
    left: 0, right: 0, // 挡板角度 0..1
    bumps: [{ x: 130, y: 190, r: 22, lit: 0 }, { x: 270, y: 190, r: 22, lit: 0 }, { x: 200, y: 275, r: 24, lit: 0 }],
    targets: [{ x: 70, y: 120, w: 18, h: 40, hit: 0 }, { x: 312, y: 120, w: 18, h: 40, hit: 0 }],
    walls: [],
    particles: [],
  };

  function buildWalls() {
    // 一条 U 形轨道：左右斜壁 + 顶部弧
    state.walls = [
      { x1: 26, y1: 470, x2: 40, y2: 130 },
      { x1: 40, y1: 130, x2: 90, y2: 62 },
      { x1: 90, y1: 62, x2: 310, y2: 62 },
      { x1: 310, y1: 62, x2: 360, y2: 130 },
      { x1: 360, y1: 130, x2: 374, y2: 470 },
      { x1: 26, y1: 470, x2: 120, y2: 500 },
      { x1: 374, y1: 470, x2: 280, y2: 500 },
    ];
  }

  function newBall() {
    state.ball = { x: 372, y: 92, vx: -40, vy: 0, r: 9 };
    state.launched = false;
  }

  function newGame() {
    state.score = 0;
    state.balls = 3;
    state.over = false;
    state.particles = [];
    buildWalls();
    newBall();
    win.setStatus([{ text: '得分：0' }, { text: '球：3', grow: true }]);
  }

  // ------------------------------------------------------------ 物理
  function flipperSegments() {
    const pivotL = { x: 132, y: 486 };
    const pivotR = { x: 268, y: 486 };
    const len = 58;
    const angL = (-32 + state.left * 46) * Math.PI / 180;   // 向下为 0，向左转
    const angR = (Math.PI + 32 - state.right * 46) * Math.PI / 180;
    return [
      { a: pivotL, b: { x: pivotL.x + Math.cos(angL) * len, y: pivotL.y - Math.sin(angL) * len }, side: 'L' },
      { a: pivotR, b: { x: pivotR.x + Math.cos(angR) * len, y: pivotR.y - Math.sin(angR) * len }, side: 'R' },
    ];
  }

  function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len2 = dx * dx + dy * dy || 1;
    let t = ((px - x1) * dx + (py - y1) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const cx = x1 + dx * t;
    const cy = y1 + dy * t;
    return { d: Math.hypot(px - cx, py - cy), cx, cy, t };
  }

  function step() {
    const ball = state.ball;
    if (!ball || state.over) return;
    if (!state.launched) {
      ball.x = 372;
      ball.y = 92;
      ball.vx = -30;
      ball.vy = 0;
      return;
    }
    ball.vy += GRAVITY * DT;
    ball.x += ball.vx * DT;
    ball.y += ball.vy * DT;

    // 侧壁
    const cxL = 26 + (ball.y - 470) * (14 / -340);
    if (ball.x - ball.r < cxL + 2) { ball.x = cxL + 2 + ball.r; ball.vx = Math.abs(ball.vx) * 0.72; }
    const cxR = 374 - (ball.y - 470) * (14 / -340);
    if (ball.x + ball.r > cxR - 2) { ball.x = cxR - 2 - ball.r; ball.vx = -Math.abs(ball.vx) * 0.72; }
    // 顶部弧
    if (ball.y - ball.r < 64) { ball.y = 64 + ball.r; ball.vy = Math.abs(ball.vy) * 0.7; }

    // 缓冲器
    for (const b of state.bumps) {
      const d = Math.hypot(ball.x - b.x, ball.y - b.y);
      if (d < b.r + ball.r) {
        const nx = (ball.x - b.x) / (d || 1);
        const ny = (ball.y - b.y) / (d || 1);
        ball.x = b.x + nx * (b.r + ball.r);
        ball.y = b.y + ny * (b.r + ball.r);
        const speed = Math.max(420, Math.hypot(ball.vx, ball.vy) * 1.1);
        ball.vx = nx * speed;
        ball.vy = ny * speed;
        b.lit = 1;
        addScore(100);
        burst(b.x, b.y, '#7fe0ff');
      } else if (b.lit > 0) b.lit -= DT * 3;
    }

    // 靶子
    for (const t of state.targets) {
      if (ball.x + ball.r > t.x && ball.x - ball.r < t.x + t.w && ball.y + ball.r > t.y && ball.y - ball.r < t.y + t.h) {
        ball.vx = -ball.vx * 0.85;
        ball.x += ball.vx * DT * 2;
        t.hit = 1;
        addScore(250);
        burst(t.x + t.w / 2, t.y + t.h / 2, '#ffd166');
      } else if (t.hit > 0) t.hit -= DT * 2;
    }

    // 挡板
    for (const seg of flipperSegments()) {
      const hit = distToSegment(ball.x, ball.y, seg.a.x, seg.a.y, seg.b.x, seg.b.y);
      if (hit.d < ball.r + 4) {
        const nx = (ball.x - hit.cx) / (hit.d || 1);
        const ny = (ball.y - hit.cy) / (hit.d || 1);
        ball.x = hit.cx + nx * (ball.r + 4);
        ball.y = hit.cy + ny * (ball.r + 4);
        const flap = seg.side === 'L' ? state.left : state.right;
        const power = 240 + flap * 620;
        ball.vx = nx * power * 0.55 + (seg.side === 'L' ? 90 : -90) * flap;
        ball.vy = ny * power - 200 * flap;
        if (flap > 0.2) burst(ball.x, ball.y, '#9fd8ff');
      }
    }

    // 底部
    if (ball.y - ball.r > H - 12) {
      state.balls--;
      state.score = Math.max(0, state.score - 100);
      win.setStatus([{ text: `得分：${state.score}` }, { text: `球：${state.balls}`, grow: true }]);
      if (state.balls <= 0) {
        state.over = true;
        dialog({ title: '游戏结束', message: `三条命都用完了。\n\n最终得分：${state.score}`, icon: 'pinball', buttons: [{ label: '再来一局', value: 'new', primary: true }, { label: '关闭', value: null }] })
          .then((v) => { if (v === 'new') newGame(); });
      } else {
        newBall();
      }
    }
    for (const p of state.particles) {
      p.x += p.vx * DT;
      p.y += p.vy * DT;
      p.life -= DT * 1.8;
    }
    state.particles = state.particles.filter((p) => p.life > 0);
  }

  function addScore(n) {
    state.score += n;
    win.setStatus([{ text: `得分：${state.score}` }, { text: `球：${state.balls}`, grow: true }]);
  }

  function burst(x, y, color) {
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2;
      state.particles.push({ x, y, vx: Math.cos(a) * 140, vy: Math.sin(a) * 140, life: 1, color });
    }
  }

  // ------------------------------------------------------------ 绘制
  function draw() {
    ctx.fillStyle = '#08111f';
    ctx.fillRect(0, 0, W, H);
    // 背景网格
    ctx.strokeStyle = 'rgba(80,160,220,.08)';
    for (let x = 0; x < W; x += 24) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 24) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    // 轨道：逐段画，别连成一整条（否则会多出一条穿过台面的斜线）
    ctx.strokeStyle = '#3d7fb5';
    ctx.lineWidth = 4;
    for (const w of state.walls) {
      ctx.beginPath();
      ctx.moveTo(w.x1, w.y1);
      ctx.lineTo(w.x2, w.y2);
      ctx.stroke();
    }

    // 靶子
    for (const t of state.targets) {
      ctx.fillStyle = t.hit > 0 ? '#ffe08a' : '#2c5f8a';
      ctx.fillRect(t.x, t.y, t.w, t.h);
      ctx.strokeStyle = '#8fd2ff';
      ctx.strokeRect(t.x + 0.5, t.y + 0.5, t.w - 1, t.h - 1);
    }

    // 缓冲器
    for (const b of state.bumps) {
      const g = ctx.createRadialGradient(b.x - 6, b.y - 6, 2, b.x, b.y, b.r);
      g.addColorStop(0, b.lit > 0 ? '#eaffff' : '#9fe0ff');
      g.addColorStop(1, b.lit > 0 ? '#2f9fd8' : '#1b5d8c');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#bfe9ff'; ctx.stroke();
    }

    // 挡板
    for (const seg of flipperSegments()) {
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(seg.a.x, seg.a.y); ctx.lineTo(seg.b.x, seg.b.y); ctx.stroke();
    }

    // 球
    const ball = state.ball;
    if (ball) {
      const g = ctx.createRadialGradient(ball.x - 3, ball.y - 3, 1, ball.x, ball.y, ball.r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.5, '#c9d8e6');
      g.addColorStop(1, '#5b6f82');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2); ctx.fill();
    }

    // 粒子
    for (const p of state.particles) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
    }
    ctx.globalAlpha = 1;

    if (!state.launched && !state.over) {
      ctx.fillStyle = 'rgba(220,240,255,.85)';
      ctx.font = '13px Tahoma, "宋体", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('按空格或点击屏幕发球', W / 2, 530);
    }
  }

  // ------------------------------------------------------------ 输入
  let raf = 0;
  let last = 0;
  let acc = 0;

  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (!last) last = now;
    let delta = Math.min(0.05, (now - last) / 1000);
    last = now;
    acc += delta;
    while (acc >= DT) { step(); acc -= DT; }
    // 挡板动画
    state.left = Math.max(0, state.left - delta * 6);
    state.right = Math.max(0, state.right - delta * 6);
    draw();
  }

  const launch = () => {
    if (state.over) return;
    if (!state.launched) { state.launched = true; state.ball.vx = -60; state.ball.vy = 120; }
  };

  canvas.addEventListener('pointerdown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    if (!state.launched) { launch(); return; }
    if (x < W / 2) state.left = 1; else state.right = 1;
  });
  canvas.addEventListener('pointerup', () => { /* 挡板自动回落 */ });

  const onKey = (e) => {
    if (win.wm.active !== win) return;
    if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') { state.left = 1; e.preventDefault(); }
    if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') { state.right = 1; e.preventDefault(); }
    if (e.key === ' ') { launch(); e.preventDefault(); }
    if (e.key === 'F2') { e.preventDefault(); newGame(); }
  };
  document.addEventListener('keydown', onKey);

  win.spec.onBeforeClose = () => {
    cancelAnimationFrame(raf);
    document.removeEventListener('keydown', onKey);
    return true;
  };

  newGame();
  raf = requestAnimationFrame(loop);
  return win;
}
