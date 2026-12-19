// 空当接龙：4 个存放格 + 4 个收牌区 + 8 列，按局号确定性发牌，点选移动、双击自动上堆。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { dialog, promptBox } from '../shell/dialog.js';
import { msDeal, cardNode, isRed, RANKS } from './cards.js';

let counter = 0;
const CW = 71;
const CH = 96;
const COLW = 81;
const PAD = 8;
const TOP = 8;
const TABLE_Y = 124;
const STEP = 20;

const colX = (c) => PAD + c * COLW;

export function open(args = {}) {
  const stage = el('div', { class: 'cardstage' });
  const field = el('div', { style: { position: 'relative', width: '660px', height: '560px' } });
  stage.append(field);
  const body = el('div', { class: 'xp-window-body', style: { padding: '0', display: 'flex' } }, stage);

  const win = runtime.wm.open({
    id: `fc-${++counter}`,
    appId: `fc-${counter}`,
    title: '空当接龙',
    icon: 'freecell',
    w: 676,
    h: 620,
    minW: 560,
    minH: 400,
    body,
    statusbar: [{ text: '局号 #1' }, { text: '', grow: true }],
    menubar: [
      { label: '游戏(G)', items: () => [
        { label: '新游戏(N)', accel: 'F2', onClick: () => newGame(gameNo) },
        { label: '选择局号(S)...', onClick: async () => {
          const v = await promptBox('请输入 1 到 1000000 之间的局号：', String(gameNo), '选择局号');
          if (v == null) return;
          const n = Math.max(1, Math.min(1000000, parseInt(v, 10) || 1));
          newGame(n);
        } },
        { label: '重新开局(R)', onClick: () => newGame(gameNo) },
        { separator: true },
        { label: '撤销(U)', accel: 'Ctrl+Z', disabled: !history.length, onClick: undo },
        { separator: true },
        { label: '退出(X)', onClick: () => win.close() },
      ] },
      { label: '帮助(H)', items: () => [
        { label: '玩法说明', onClick: () => dialog({ title: '空当接龙', message: '四个存放格每格只能放一张牌，牌桌按红黑交替、点数递减排列。\n\n· 单击选中一张牌或一摞牌，再单击目标位置放下\n· 双击可自动送到收牌区或存放格\n· 同一局号永远发出同一副牌', icon: 'freecell' }) },
        { label: '关于空当接龙(A)', onClick: () => dialog({ title: '关于空当接龙', message: 'Microsoft (R) Windows (R) 空当接龙\n版本 5.1 (Build 2600)\n\n1000000 局里，你赢过几局？', icon: 'freecell' }) },
      ] },
    ],
  });

  let state = null;
  let history = [];
  let gameNo = Math.max(1, args.number || Math.floor(Math.random() * 32000) + 1);
  let selected = null; // {kind,index,cardIndex}
  let moves = 0;

  function newGame(number) {
    gameNo = number;
    const deck = msDeal(gameNo);
    state = { free: [null, null, null, null], found: [[], [], [], []], cols: Array.from({ length: 8 }, () => []) };
    deck.forEach((card, i) => state.cols[i % 8].push(card));
    history = [];
    selected = null;
    moves = 0;
    win.setTitle(`空当接龙 - 第 ${gameNo} 局`);
    render();
  }

  function pushHistory() {
    history.push(JSON.stringify({ free: state.free, found: state.found, cols: state.cols, moves }));
    if (history.length > 120) history.shift();
  }

  function undo() {
    const prev = history.pop();
    if (!prev) return;
    const s = JSON.parse(prev);
    state.free = s.free; state.found = s.found; state.cols = s.cols; moves = s.moves;
    selected = null;
    render();
  }

  // ------------------------------------------------------------ 规则
  function runLen(col, start) {
    let n = 1;
    for (let i = start; i < col.length - 1; i++) {
      const a = col[i];
      const b = col[i + 1];
      if (isRed(a) === isRed(b) || a.rank !== b.rank + 1) return 0;
      n++;
    }
    return n;
  }

  function maxMove() {
    const freeCells = state.free.filter((c) => !c).length;
    const emptyCols = state.cols.filter((c) => !c.length).length;
    return (freeCells + 1) * Math.pow(2, Math.max(0, emptyCols));
  }

  function canDrop(col, card) {
    if (!col.length) return true;
    const top = col[col.length - 1];
    return isRed(top) !== isRed(card) && top.rank === card.rank + 1;
  }

  function canFound(pile, card) {
    if (!pile.length) return card.rank === 1;
    const top = pile[pile.length - 1];
    return top.suit === card.suit && top.rank === card.rank - 1;
  }

  // ------------------------------------------------------------ 渲染
  function render() {
    field.replaceChildren();
    field.style.height = `${TABLE_Y + CH + 260}px`;

    for (let i = 0; i < 4; i++) {
      const slot = el('div', { class: 'slot', style: { left: `${colX(i)}px`, top: `${TOP}px` } });
      slot.addEventListener('click', () => clickPile({ kind: 'free', index: i }));
      field.append(slot);
      const card = state.free[i];
      if (card) {
        const node = cardNode(card, { faceUp: true });
        node.style.left = `${colX(i)}px`;
        node.style.top = `${TOP}px`;
        if (selected && selected.kind === 'free' && selected.index === i) node.classList.add('hl');
        node.addEventListener('click', (e) => { e.stopPropagation(); clickCard({ kind: 'free', index: i }, 0); });
        node.addEventListener('dblclick', (e) => { e.stopPropagation(); autoMove({ kind: 'free', index: i }, 0); });
        field.append(node);
      }
    }

    for (let i = 0; i < 4; i++) {
      const pile = state.found[i];
      const slot = el('div', {
        class: 'slot foundation',
        dataset: { suit: ['♠', '♥', '♦', '♣'][i] },
        style: { left: `${colX(4 + i)}px`, top: `${TOP}px` },
      });
      slot.addEventListener('click', () => clickPile({ kind: 'found', index: i }));
      field.append(slot);
      if (pile.length) {
        const node = cardNode(pile[pile.length - 1], { faceUp: true });
        node.style.left = `${colX(4 + i)}px`;
        node.style.top = `${TOP}px`;
        field.append(node);
      }
    }

    state.cols.forEach((col, c) => {
      if (!col.length) {
        const slot = el('div', { class: 'slot', style: { left: `${colX(c)}px`, top: `${TABLE_Y}px` } });
        slot.addEventListener('click', () => clickPile({ kind: 'col', index: c }));
        field.append(slot);
      }
      col.forEach((card, k) => {
        const node = cardNode(card, { faceUp: true });
        node.style.left = `${colX(c)}px`;
        node.style.top = `${TABLE_Y + k * STEP}px`;
        if (selected && selected.kind === 'col' && selected.index === c && k >= selected.cardIndex) node.classList.add('hl');
        node.addEventListener('click', (e) => { e.stopPropagation(); clickCard({ kind: 'col', index: c }, k); });
        node.addEventListener('dblclick', (e) => { e.stopPropagation(); autoMove({ kind: 'col', index: c }, k); });
        field.append(node);
      });
    });

    win.setStatus([{ text: `局号 #${gameNo}` }, { text: `移动：${moves}　已收：${state.found.reduce((a, p) => a + p.length, 0)}/52`, grow: true }]);
  }

  // ------------------------------------------------------------ 选中与落子
  function clickCard(ref, k) {
    if (selected) {
      const done = dropSelected(ref, k);
      if (done) return;
    }
    let valid = true;
    if (ref.kind === 'col') valid = runLen(state.cols[ref.index], k) > 0;
    if (!valid) return;
    selected = { ...ref, cardIndex: k };
    render();
  }

  function clickPile(ref) {
    if (!selected) return;
    dropSelected(ref, ref.kind === 'col' ? state.cols[ref.index].length : 0);
  }

  function takeCards(ref, k) {
    if (ref.kind === 'free') return state.free[ref.index] ? [state.free[ref.index]] : [];
    if (ref.kind === 'found') return state.found[ref.index].slice(-1);
    return state.cols[ref.index].slice(k);
  }

  function dropSelected(ref, k) {
    const sel = selected;
    if (!sel) return false;
    if (sel.kind === ref.kind && sel.index === ref.index) { selected = null; render(); return true; }
    const cards = takeCards(sel, sel.cardIndex);
    if (!cards.length) { selected = null; render(); return true; }
    const card = cards[0];

    if (ref.kind === 'free') {
      if (cards.length !== 1 || state.free[ref.index]) { selected = null; render(); return true; }
      pushHistory();
      state.free[ref.index] = card;
      removeFrom(sel, sel.cardIndex, 1);
      finish();
      return true;
    }
    if (ref.kind === 'found') {
      if (cards.length !== 1 || !canFound(state.found[ref.index], card)) { selected = null; render(); return true; }
      pushHistory();
      state.found[ref.index].push(card);
      removeFrom(sel, sel.cardIndex, 1);
      finish();
      return true;
    }
    // 拖到牌列：需要落点合法，且摞数不超过可搬数
    if (!canDrop(state.cols[ref.index], card)) { selected = null; render(); return true; }
    const emptyTargets = (sel.kind === 'col' && !state.cols[sel.index].length) ? 1 : 0;
    if (cards.length > maxMove() && !(sel.kind === 'col' && sel.cardIndex === state.cols[sel.index].length - 1 && emptyTargets === 0)) {
      const limit = maxMove();
      if (cards.length > limit) { dialog({ title: '空当接龙', message: `一次只能移动 ${limit} 张牌（存放格与空列越多，可搬的越多）。`, icon: 'warning' }); selected = null; render(); return true; }
    }
    pushHistory();
    state.cols[ref.index].push(...cards);
    removeFrom(sel, sel.cardIndex, cards.length);
    finish();
    return true;
  }

  function removeFrom(ref, k, n) {
    if (ref.kind === 'free') state.free[ref.index] = null;
    else if (ref.kind === 'found') state.found[ref.index].splice(state.found[ref.index].length - n, n);
    else state.cols[ref.index].splice(k, n);
  }

  function finish() {
    selected = null;
    moves++;
    render();
    if (state.found.every((p) => p.length === 13)) {
      dialog({ title: '空当接龙', message: `第 ${gameNo} 局完成！\n\n移动 ${moves} 次。\n\n再来一局？`, icon: 'freecell', buttons: [{ label: '新游戏', value: 'new', primary: true }, { label: '关闭', value: null }] })
        .then((v) => { if (v === 'new') newGame(gameNo + 1); });
    }
  }

  /** 双击：先收牌区，再存放格，最后找牌列。 */
  function autoMove(ref, k) {
    const cards = takeCards(ref, k);
    if (!cards.length) return;
    const card = cards[0];
    if (cards.length === 1) {
      for (let i = 0; i < 4; i++) {
        if (canFound(state.found[i], card)) {
          pushHistory();
          state.found[i].push(card);
          removeFrom(ref, k, 1);
          finish();
          return;
        }
      }
      const free = state.free.findIndex((c) => !c);
      if (free >= 0 && ref.kind === 'col') {
        pushHistory();
        state.free[free] = card;
        removeFrom(ref, k, 1);
        finish();
        return;
      }
    }
    for (let i = 0; i < 8; i++) {
      if (ref.kind === 'col' && ref.index === i) continue;
      if (canDrop(state.cols[i], card) && (cards.length <= maxMove() || state.cols[i].length === 0)) {
        pushHistory();
        state.cols[i].push(...cards);
        removeFrom(ref, k, cards.length);
        finish();
        return;
      }
    }
  }

  const onKey = (e) => {
    if (win.wm.active !== win) return;
    if (e.key === 'F2') { e.preventDefault(); newGame(gameNo + 1); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
    if (e.key === 'Escape') { selected = null; render(); }
  };
  document.addEventListener('keydown', onKey);
  win.spec.onBeforeClose = () => { document.removeEventListener('keydown', onKey); return true; };

  newGame(gameNo);
  return win;
}

export { RANKS };
