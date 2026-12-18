// 蜘蛛纸牌：10 列、104 张牌，可搬同花顺，收齐 K→A 自动移出，三种难度。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { dialog } from '../shell/dialog.js';
import { newDeck, shuffle, cardNode, isRed } from './cards.js';

let counter = 0;
const CW = 60;
const CH = 82;
const COLW = 68;
const PAD = 8;
const TABLE_Y = 8;
const STEP_UP = 17;
const STEP_DOWN = 6;
const STOCK_Y = 452;

const colX = (c) => PAD + c * COLW;

const LEVELS = {
  1: { suits: ['♠'], label: '一种花色（简单）' },
  2: { suits: ['♠', '♥'], label: '两种花色（中等）' },
  4: { suits: ['♠', '♥', '♦', '♣'], label: '四种花色（困难）' },
};

export function open(args = {}) {
  const stage = el('div', { class: 'cardstage' });
  const field = el('div', { style: { position: 'relative' } });
  stage.append(field);
  const body = el('div', { class: 'xp-window-body', style: { padding: '0', display: 'flex' } }, stage);

  const win = runtime.wm.open({
    id: `sp-${++counter}`,
    appId: `sp-${counter}`,
    title: '蜘蛛纸牌',
    icon: 'spider',
    w: 704,
    h: 660,
    minW: 560,
    minH: 420,
    body,
    statusbar: [{ text: '' }, { text: '', grow: true }],
    menubar: [
      { label: '游戏(G)', items: () => [
        { label: '新游戏(N)', accel: 'F2', onClick: () => newGame(level) },
        { label: '发牌(D)', onClick: dealStock },
        { separator: true },
        { label: '一种花色', checked: level === 1, onClick: () => newGame(1) },
        { label: '两种花色', checked: level === 2, onClick: () => newGame(2) },
        { label: '四种花色', checked: level === 4, onClick: () => newGame(4) },
        { separator: true },
        { label: '撤销(U)', accel: 'Ctrl+Z', disabled: !history.length, onClick: undo },
        { separator: true },
        { label: '退出(X)', onClick: () => win.close() },
      ] },
      { label: '帮助(H)', items: () => [
        { label: '玩法说明', onClick: () => dialog({ title: '蜘蛛纸牌', message: '把同一花色从 K 到 A 依次叠好，整组顺子会自动收走。\n\n· 只能搬动同花色、连续递减的一摞牌\n· 点左上角牌堆发一轮（每列一张，空列不能发）\n· 收满八组即获胜', icon: 'spider' }) },
        { label: '关于(A)', onClick: () => dialog({ title: '关于蜘蛛纸牌', message: 'Microsoft (R) Windows (R) 蜘蛛纸牌\n版本 5.1 (Build 2600)', icon: 'spider' }) },
      ] },
    ],
  });

  let level = args.level || 1;
  let state = null;
  let history = [];
  let selected = null;
  let completed = [];
  let moves = 0;
  let score = 500;

  function newGame(lv) {
    level = lv;
    const suits = LEVELS[lv].suits;
    const deck = [];
    for (let copy = 0; copy < 8 / suits.length; copy++) {
      for (const suit of suits) {
        for (let rank = 1; rank <= 13; rank++) deck.push({ id: `s${deck.length}`, rank, suit, up: false });
      }
    }
    const mixed = shuffle(deck);
    state = { cols: Array.from({ length: 10 }, () => []), stock: [] };
    let i = 0;
    for (let c = 0; c < 10; c++) {
      const n = c < 4 ? 6 : 5;
      for (let k = 0; k < n; k++) {
        const card = mixed[i++];
        card.up = k === n - 1;
        state.cols[c].push(card);
      }
    }
    while (i < mixed.length) { const c = mixed[i++]; c.up = false; state.stock.push(c); }
    completed = [];
    history = [];
    selected = null;
    moves = 0;
    score = 500;
    win.setTitle(`蜘蛛纸牌 - ${LEVELS[lv].label}`);
    render();
  }

  function snapshot() {
    return JSON.stringify({ cols: state.cols, stock: state.stock, completed, moves, score });
  }
  function pushHistory() { history.push(snapshot()); if (history.length > 100) history.shift(); }
  function undo() {
    const prev = history.pop();
    if (!prev) return;
    const s = JSON.parse(prev);
    state.cols = s.cols; state.stock = s.stock; completed = s.completed; moves = s.moves; score = s.score;
    selected = null;
    render();
  }

  function sameSuitRun(col, start) {
    for (let i = start; i < col.length - 1; i++) {
      const a = col[i];
      const b = col[i + 1];
      if (!a.up || !b.up) return false;
      if (a.suit !== b.suit || a.rank !== b.rank + 1) return false;
    }
    return true;
  }

  function canDrop(col, card) {
    if (!col.length) return true;
    const top = col[col.length - 1];
    return top.rank === card.rank + 1;
  }

  function render() {
    field.replaceChildren();
    field.style.width = `${colX(9) + CW + PAD}px`;

    // 牌堆
    const stockSlot = el('div', { class: 'slot', style: { left: `${colX(9)}px`, top: `${STOCK_Y}px`, width: `${CW}px`, height: `${CH}px` } });
    stockSlot.addEventListener('click', dealStock);
    field.append(stockSlot);
    const rest = state.stock.length;
    for (let i = 0; i < Math.min(5, Math.ceil(rest / 10)); i++) {
      const back = cardNode({ suit: '♠', rank: 1 }, { faceUp: false, w: CW, h: CH });
      back.style.left = `${colX(9) - i * 3}px`;
      back.style.top = `${STOCK_Y + i * 2}px`;
      field.append(back);
    }
    field.style.minHeight = `${STOCK_Y + CH + 14}px`;

    let maxBottom = 400;
    state.cols.forEach((col, c) => {
      let y = TABLE_Y;
      if (!col.length) {
        const slot = el('div', { class: 'slot', style: { left: `${colX(c)}px`, top: `${TABLE_Y}px`, width: `${CW}px`, height: `${CH}px` } });
        slot.addEventListener('click', () => { if (selected) dropSelected({ kind: 'col', index: c }); });
        field.append(slot);
      }
      col.forEach((card, k) => {
        const node = cardNode(card, { faceUp: card.up, w: CW, h: CH });
        node.style.left = `${colX(c)}px`;
        node.style.top = `${y}px`;
        node.style.fontSize = '10px';
        if (selected && selected.kind === 'col' && selected.index === c && k >= selected.cardIndex) node.classList.add('hl');
        node.addEventListener('click', (e) => {
          e.stopPropagation();
          if (selected) { if (dropSelected({ kind: 'col', index: c })) return; }
          if (!card.up) return;
          if (!sameSuitRun(col, k)) return;
          selected = { kind: 'col', index: c, cardIndex: k };
          render();
        });
        field.append(node);
        maxBottom = Math.max(maxBottom, y + CH + 6);
        y += card.up ? STEP_UP : STEP_DOWN;
      });
    });

    // 已收的顺子
    completed.forEach((run, i) => {
      const node = cardNode(run[0], { faceUp: true, w: CW, h: CH });
      node.style.left = `${PAD + i * 14}px`;
      node.style.top = `${STOCK_Y + 4}px`;
      node.style.opacity = '.9';
      node.style.fontSize = '10px';
      field.append(node);
    });
    field.style.height = `${maxBottom + CH + 26}px`;
    win.setStatus([{ text: `得分：${score}` }, { text: `移动：${moves}　已完成：${completed.length}/8　剩余牌：${state.stock.length}`, grow: true }]);
  }

  function dealStock() {
    if (!state.stock.length) return;
    if (state.cols.some((c) => !c.length)) {
      dialog({ title: '蜘蛛纸牌', message: '有空列时不能发牌，请先把空列填上。', icon: 'warning' });
      return;
    }
    pushHistory();
    for (let c = 0; c < 10; c++) {
      const card = state.stock.pop();
      card.up = true;
      state.cols[c].push(card);
    }
    moves++;
    selected = null;
    render();
    checkComplete();
  }

  function dropSelected(target) {
    const sel = selected;
    if (!sel) return false;
    if (sel.index === target.index) { selected = null; render(); return true; }
    const src = state.cols[sel.index];
    const cards = src.slice(sel.cardIndex);
    if (!canDrop(state.cols[target.index], cards[0])) { selected = null; render(); return true; }
    pushHistory();
    src.splice(sel.cardIndex);
    state.cols[target.index].push(...cards);
    if (src.length && !src[src.length - 1].up) { src[src.length - 1].up = true; score += 10; }
    moves++;
    selected = null;
    render();
    checkComplete();
    return true;
  }

  function checkComplete() {
    for (let c = 0; c < 10; c++) {
      const col = state.cols[c];
      if (col.length < 13) continue;
      const run = col.slice(-13);
      const ok = run.every((card, i) => card.up && card.suit === run[0].suit && card.rank === 13 - i);
      if (!ok) continue;
      col.splice(col.length - 13);
      completed.push(run);
      score += 100;
      if (col.length && !col[col.length - 1].up) col[col.length - 1].up = true;
      render();
      if (completed.length === 8) {
        dialog({ title: '蜘蛛纸牌', message: `八组顺子全部收齐！\n\n得分：${score}\n移动：${moves} 次`, icon: 'spider', buttons: [{ label: '再来一局', value: 'new', primary: true }, { label: '关闭', value: null }] })
          .then((v) => { if (v === 'new') newGame(level); });
      }
      return checkComplete();
    }
  }

  const onKey = (e) => {
    if (win.wm.active !== win) return;
    if (e.key === 'F2') { e.preventDefault(); newGame(level); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
    if (e.key === 'Escape') { selected = null; render(); }
  };
  document.addEventListener('keydown', onKey);
  win.spec.onBeforeClose = () => { document.removeEventListener('keydown', onKey); return true; };

  newGame(level);
  return win;
}
