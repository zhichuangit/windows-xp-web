// 扫雷：初级 9×9 / 10 颗雷，左键翻开、右键插旗，笑脸重开。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { dialog } from '../shell/dialog.js';

let counter = 0;

const LEVELS = {
  beginner: { rows: 9, cols: 9, mines: 10, label: '初级' },
  intermediate: { rows: 16, cols: 16, mines: 40, label: '中级' },
  expert: { rows: 16, cols: 30, mines: 99, label: '高级' },
};

export function open(args = {}) {
  let level = LEVELS[args.level] || LEVELS.beginner;
  const grid = el('div', { class: 'mine-grid' });
  const counterEl = el('div', { class: 'mine-counter', text: '010' });
  const timerEl = el('div', { class: 'mine-counter', text: '000' });
  const face = el('button', { class: 'mine-face', text: '🙂', title: '重新开始' });
  const message = el('div', { class: 'mine-msg', text: '' });

  const body = el('div', { class: 'xp-window-body' },
    el('div', { class: 'mine' },
      el('div', { class: 'mine-panel' }, counterEl, face, timerEl),
      grid, message));

  const win = runtime.wm.open({
    id: `mine-${++counter}`,
    appId: `mine-${counter}`,
    title: '扫雷',
    icon: 'minesweeper',
    w: 200,
    h: 290,
    minW: 180,
    minH: 250,
    resizable: false,
    maximizable: false,
    body,
    menubar: [
      { label: '游戏(G)', items: () => [
        { label: '开局(N)', accel: 'F2', onClick: newGame },
        { separator: true },
        { label: '初级(B)', checked: level === LEVELS.beginner, onClick: () => startLevel('beginner') },
        { label: '中级(I)', checked: level === LEVELS.intermediate, onClick: () => startLevel('intermediate') },
        { label: '高级(E)', checked: level === LEVELS.expert, onClick: () => startLevel('expert') },
        { separator: true },
        { label: '退出(X)', onClick: () => win.close() },
      ] },
      { label: '帮助(H)', items: () => [
        { label: '玩法说明', onClick: () => dialog({ title: '扫雷', message: '左键翻开方格，右键插旗。\n数字表示周围八格里有几颗雷。\n翻开所有非雷方格即获胜。', icon: 'minesweeper' }) },
        { label: '关于扫雷(A)', onClick: () => dialog({ title: '关于扫雷', message: 'Microsoft (R) Windows (R) 扫雷\n版本 5.1 (Build 2600)\n\n雷是随机的，人生也是。', icon: 'minesweeper' }) },
      ] },
    ],
  });

  let state = null;
  let timerId = 0;
  let seconds = 0;
  let started = false;

  function fmt(n, digits = 3) {
    const s = Math.max(-99, n).toString();
    return n < 0 ? '-' + s.slice(1).padStart(digits - 1, '0') : s.padStart(digits, '0');
  }

  function startLevel(key) {
    level = LEVELS[key];
    newGame();
  }

  function newGame() {
    clearInterval(timerId);
    timerId = 0;
    seconds = 0;
    started = false;
    timerEl.textContent = '000';
    face.textContent = '🙂';
    message.textContent = '';
    state = {
      rows: level.rows,
      cols: level.cols,
      mines: level.mines,
      flags: 0,
      over: false,
      cells: Array.from({ length: level.rows * level.cols }, () => ({ mine: false, open: false, flag: false, count: 0 })),
    };
    counterEl.textContent = fmt(level.mines);
    render();
    sizeWindow();
  }

  function sizeWindow() {
    const cell = 18;
    const w = level.cols * cell + 32;
    const h = level.rows * cell + 122;
    grid.style.gridTemplateColumns = `repeat(${level.cols}, ${cell}px)`;
    grid.style.gridAutoRows = `${cell}px`;
    win.setBounds({ w: Math.max(196, w), h: Math.max(280, h) });
  }

  function cellAt(index) { return state.cells[index]; }

  function neighbors(index) {
    const r = Math.floor(index / state.cols);
    const c = index % state.cols;
    const out = [];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nr >= state.rows || nc < 0 || nc >= state.cols) continue;
        out.push(nr * state.cols + nc);
      }
    }
    return out;
  }

  function layMines(safeIndex) {
    const forbidden = new Set([safeIndex, ...neighbors(safeIndex)]);
    const pool = state.cells.map((_, i) => i).filter((i) => !forbidden.has(i));
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    for (const index of pool.slice(0, state.mines)) state.cells[index].mine = true;
    state.cells.forEach((cell, index) => {
      cell.count = neighbors(index).filter((n) => state.cells[n].mine).length;
    });
  }

  function tick() {
    if (timerId) return;
    timerId = setInterval(() => {
      seconds = Math.min(999, seconds + 1);
      timerEl.textContent = fmt(seconds);
    }, 1000);
  }

  function reveal(index) {
    const cell = cellAt(index);
    if (!cell || cell.open || cell.flag || state.over) return;
    cell.open = true;
    if (cell.mine) { lose(index); return; }
    if (cell.count === 0) {
      for (const n of neighbors(index)) {
        if (!state.cells[n].open && !state.cells[n].flag) reveal(n);
      }
    }
    checkWin();
  }

  function lose(hit) {
    state.over = true;
    clearInterval(timerId);
    timerId = 0;
    face.textContent = '😵';
    message.textContent = '踩雷了，按笑脸重来';
    state.cells.forEach((cell) => { if (cell.mine) cell.open = true; });
    const node = grid.children[hit];
    if (node) node.classList.add('mine-hit');
    render();
  }

  function checkWin() {
    const closed = state.cells.filter((c) => !c.open).length;
    if (closed === state.mines) {
      state.over = true;
      clearInterval(timerId);
      timerId = 0;
      face.textContent = '😎';
      message.textContent = `全部排清，用时 ${seconds} 秒`;
      state.cells.forEach((cell, i) => { if (cell.mine) { cell.flag = true; } });
      state.flags = state.mines;
      counterEl.textContent = fmt(0);
      render();
    }
  }

  function toggleFlag(index) {
    const cell = cellAt(index);
    if (!cell || cell.open || state.over) return;
    cell.flag = !cell.flag;
    state.flags += cell.flag ? 1 : -1;
    counterEl.textContent = fmt(state.mines - state.flags);
    render();
  }

  function render() {
    grid.replaceChildren();
    state.cells.forEach((cell, index) => {
      const btn = el('button', { class: 'mine-cell' });
      if (cell.open) {
        btn.classList.add('open');
        if (cell.mine) btn.textContent = '💥';
        else if (cell.count) { btn.textContent = String(cell.count); btn.classList.add(`n${cell.count}`); }
      } else if (cell.flag) {
        btn.textContent = '🚩';
        btn.classList.add('flag');
      }
      btn.addEventListener('mousedown', (e) => {
        if (state.over) return;
        if (e.button === 2) return;
        if (!started) { started = true; layMines(index); tick(); }
        reveal(index);
        render();
      });
      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (state.over) return;
        toggleFlag(index);
      });
      grid.append(btn);
    });
  }

  face.addEventListener('click', newGame);
  grid.addEventListener('contextmenu', (e) => e.preventDefault());
  const onKey = (e) => {
    if (win.wm.active !== win) return;
    if (e.key === 'F2') { e.preventDefault(); newGame(); }
  };
  document.addEventListener('keydown', onKey);
  win.spec.onBeforeClose = () => { clearInterval(timerId); document.removeEventListener('keydown', onKey); return true; };

  newGame();
  return win;
}
