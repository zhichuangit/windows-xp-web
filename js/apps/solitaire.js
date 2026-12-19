// 纸牌（Klondike）：7 列牌桌 + 4 个收牌区，拖拽移动、双击自动上堆、撤销、发牌动画。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { dialog } from '../shell/dialog.js';
import { newDeck, shuffle, cardNode, ghostFor, isRed, RANKS } from './cards.js';

let counter = 0;

const CW = 71;
const CH = 96;
const GAP = 14;
const PAD = 8;
const TOP = 8;
const TABLE_Y = 116;
const STEP_UP = 19;
const STEP_DOWN = 4;

const colX = (c) => PAD + c * (CW + GAP);

export function open() {
  const stage = el('div', { class: 'cardstage' });
  const field = el('div', { style: { position: 'relative', width: '600px', height: '600px' } });
  stage.append(field);

  const body = el('div', { class: 'xp-window-body', style: { padding: '0', display: 'flex', flexDirection: 'column' } }, stage);

  const win = runtime.wm.open({
    id: `sol-${++counter}`,
    appId: `sol-${counter}`,
    title: '纸牌',
    icon: 'solitaire',
    w: 616,
    h: 640,
    minW: 480,
    minH: 380,
    body,
    statusbar: [{ text: '分数：0', grow: false }, { text: '时间：00:00', grow: true }],
    menubar: [
      { label: '游戏(G)', items: () => [
        { label: '发牌(D)', accel: 'F2', onClick: newGame },
        { label: '撤销(U)', accel: 'Ctrl+Z', disabled: !history.length, onClick: undo },
        { label: '自动完成', disabled: !state, onClick: autoFinish },
        { separator: true },
        { label: '发一张(A)', checked: drawCount === 1, onClick: () => { drawCount = 1; newGame(); } },
        { label: '发三张(T)', checked: drawCount === 3, onClick: () => { drawCount = 3; newGame(); } },
        { separator: true },
        { label: '退出(X)', onClick: () => win.close() },
      ] },
      { label: '帮助(H)', items: () => [
        { label: '玩法说明', onClick: () => dialog({ title: '纸牌', message: '把同花色的牌从 A 到 K 依次放进右上角四个收牌区。\n\n· 拖动牌可以移动，双击可自动上堆\n· 牌桌里按颜色交替、点数递减叠放\n· 空列只能放 K\n· 点左上角牌堆发牌，空了可以倒回去重发', icon: 'solitaire' }) },
        { label: '关于纸牌(A)', onClick: () => dialog({ title: '关于纸牌', message: 'Microsoft (R) Windows (R) 纸牌\n版本 5.1 (Build 2600)\n\n鼠标左键拖动，右键……没有右键。', icon: 'solitaire' }) },
      ] },
    ],
  });

  let state = null;
  let history = [];
  let drawCount = 1;
  let score = 0;
  let seconds = 0;
  let timerId = 0;
  let moves = 0;

  // ------------------------------------------------------------ 发牌
  function newGame() {
    const deck = shuffle(newDeck(1));
    state = { stock: [], waste: [], foundations: [[], [], [], []], tableau: [[], [], [], [], [], [], []] };
    let i = 0;
    for (let col = 0; col < 7; col++) {
      for (let n = 0; n <= col; n++) {
        const card = deck[i++];
        card.up = n === col;
        state.tableau[col].push(card);
      }
    }
    while (i < deck.length) { const c = deck[i++]; c.up = false; state.stock.push(c); }
    history = [];
    score = 0;
    moves = 0;
    seconds = 0;
    stopTimer();
    updateStatus();
    render();
  }

  function snapshot() {
    return JSON.stringify({
      stock: state.stock, waste: state.waste, foundations: state.foundations, tableau: state.tableau, score, moves,
    });
  }

  function pushHistory() {
    history.push(snapshot());
    if (history.length > 80) history.shift();
  }

  function undo() {
    const prev = history.pop();
    if (!prev) return;
    const s = JSON.parse(prev);
    state.stock = s.stock; state.waste = s.waste; state.foundations = s.foundations; state.tableau = s.tableau;
    score = s.score; moves = s.moves;
    updateStatus();
    render();
  }

  // ------------------------------------------------------------ 规则
  function canStackTableau(card, pile) {
    if (!pile.length) return card.rank === 13;
    const top = pile[pile.length - 1];
    return isRed(top) !== isRed(card) && card.rank === top.rank - 1;
  }

  function canStackFoundation(card, pile) {
    if (!pile.length) return card.rank === 1;
    const top = pile[pile.length - 1];
    return top.suit === card.suit && card.rank === top.rank + 1;
  }

  function foundationFor(card) {
    return state.foundations.findIndex((p) => canStackFoundation(card, p));
  }

  // ------------------------------------------------------------ 布局
  function pileRects() {
    const rects = [];
    for (let i = 0; i < 4; i++) rects.push({ kind: 'foundation', index: i, x: colX(3 + i), y: TOP });
    for (let c = 0; c < 7; c++) rects.push({ kind: 'tableau', index: c, x: colX(c), y: TABLE_Y });
    rects.push({ kind: 'stock', index: 0, x: colX(0), y: TOP });
    rects.push({ kind: 'waste', index: 0, x: colX(1), y: TOP });
    return rects.map((r) => ({ ...r, w: CW, h: CH }));
  }

  function pileCards(kind, index) {
    if (kind === 'stock') return state.stock;
    if (kind === 'waste') return state.waste;
    if (kind === 'foundation') return state.foundations[index];
    return state.tableau[index];
  }

  // ------------------------------------------------------------ 渲染
  function render() {
    field.replaceChildren();
    field.style.width = `${colX(6) + CW + PAD}px`;
    const minH = TABLE_Y + CH + 40;

    // 空位
    const slots = pileRects();
    for (const r of slots) {
      if (r.kind === 'stock' || r.kind === 'waste') continue;
      const isFoundation = r.kind === 'foundation';
      const pile = pileCards(r.kind, r.index);
      if (pile.length) continue;
      field.append(el('div', {
        class: `slot${isFoundation ? ' foundation' : ''}`,
        dataset: isFoundation ? { suit: ['♠', '♥', '♦', '♣'][r.index] } : {},
        style: { left: `${r.x}px`, top: `${r.y}px` },
      }));
    }

    // 牌堆（发牌区）
    const stockSlot = el('div', { class: 'slot', style: { left: `${colX(0)}px`, top: `${TOP}px` } });
    stockSlot.addEventListener('click', drawFromStock);
    field.append(stockSlot);
    if (state.stock.length) {
      const back = cardNode(state.stock[state.stock.length - 1], { faceUp: false });
      back.style.left = `${colX(0)}px`;
      back.style.top = `${TOP}px`;
      back.addEventListener('pointerdown', (e) => { e.preventDefault(); drawFromStock(); });
      field.append(back);
    }

    // 翻开的牌堆（最多摊 3 张）
    const shown = state.waste.slice(-drawCount);
    shown.forEach((card, i) => {
      const node = cardNode(card, { faceUp: true });
      node.style.left = `${colX(1) + i * 16}px`;
      node.style.top = `${TOP}px`;
      if (i === shown.length - 1) attachDrag(node, { kind: 'waste', index: 0 }, state.waste.length - 1);
      field.append(node);
    });

    // 收牌区
    state.foundations.forEach((pile, i) => {
      pile.forEach((card, k) => {
        if (k < pile.length - 3) return;
        const node = cardNode(card, { faceUp: true });
        node.style.left = `${colX(3 + i)}px`;
        node.style.top = `${TOP}px`;
        field.append(node);
      });
    });

    // 牌桌
    let maxBottom = minH;
    state.tableau.forEach((pile, col) => {
      let y = TABLE_Y;
      pile.forEach((card, k) => {
        const node = cardNode(card, { faceUp: card.up });
        node.style.left = `${colX(col)}px`;
        node.style.top = `${y}px`;
        if (card.up) attachDrag(node, { kind: 'tableau', index: col }, k);
        field.append(node);
        if (k === pile.length - 1) maxBottom = Math.max(maxBottom, y + CH + 8);
        y += card.up ? STEP_UP : STEP_DOWN;
      });
    });
    field.style.height = `${maxBottom}px`;
    updateStatus();
  }

  function updateStatus() {
    const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
    const ss = String(seconds % 60).padStart(2, '0');
    win.setStatus([{ text: `分数：${score}` }, { text: `移动：${moves}    时间：${mm}:${ss}`, grow: true }]);
  }

  // ------------------------------------------------------------ 拖动
  let drag = null;

  function attachDrag(node, pileRef, cardIndex) {
    node.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const pile = pileCards(pileRef.kind, pileRef.index);
      const card = pile[cardIndex];
      if (!card || !card.up) return;
      // 牌桌里只能拖连续的、已经翻开的一摞
      if (pileRef.kind === 'tableau') {
        const stack = pile.slice(cardIndex);
        if (stack.some((c) => !c.up)) return;
        if (!isValidRun(stack)) return;
      }
      e.preventDefault();
      e.stopPropagation();
      const moving = pile.slice(cardIndex);
      const offsetX = e.clientX - node.getBoundingClientRect().left;
      const offsetY = e.clientY - node.getBoundingClientRect().top;
      drag = { pileRef, cardIndex, moving, offsetX, offsetY, ghost: null, moved: false, startX: e.clientX, startY: e.clientY };
      document.addEventListener('pointermove', onDragMove);
      document.addEventListener('pointerup', onDragUp, { once: true });
    });

    node.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      const pile = pileCards(pileRef.kind, pileRef.index);
      if (pileRef.kind === 'tableau') {
        const stack = pile.slice(cardIndex);
        if (stack.length !== 1) return;
      }
      quickMove(pileRef, cardIndex);
    });
  }

  function onDragMove(e) {
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 4) return;
    drag.moved = true;
    if (!drag.ghost) {
      drag.ghost = ghostFor(drag.moving, e.clientX, e.clientY, drag.offsetX, drag.offsetY, STEP_UP);
      document.body.append(drag.ghost);
    }
    let i = 0;
    for (const node of drag.ghost.children) {
      node.style.left = `${e.clientX - drag.offsetX}px`;
      node.style.top = `${e.clientY - drag.offsetY + i * STEP_UP}px`;
      i++;
    }
  }

  function onDragUp(e) {
    document.removeEventListener('pointermove', onDragMove);
    const current = drag;
    drag = null;
    if (!current) return;
    current.ghost?.remove();
    if (!current.moved) { current.pileRef.kind === 'stock' && drawFromStock(); return; }
    const target = hitTest(e.clientX, e.clientY, current);
    if (target) tryMove(current.pileRef, current.cardIndex, target);
  }

  function hitTest(x, y, current) {
    const rect = field.getBoundingClientRect();
    const px = x - rect.left;
    const py = y - rect.top;
    let best = null;
    for (const r of pileRects()) {
      if (r.kind === 'stock' || r.kind === 'waste') continue;
      if (r.kind === current.pileRef.kind && r.index === current.pileRef.index) continue;
      // 竖向放宽到整列
      const hit = px >= r.x - 6 && px <= r.x + r.w + 6 && py >= r.y - 10 && py <= r.y + 220;
      if (hit) {
        const score2 = Math.abs(px - (r.x + CW / 2));
        if (!best || score2 < best.d) best = { r, d: score2 };
      }
    }
    return best ? { kind: best.r.kind, index: best.r.index } : null;
  }

  function isValidRun(stack) {
    for (let i = 0; i < stack.length - 1; i++) {
      const a = stack[i];
      const b = stack[i + 1];
      if (isRed(a) === isRed(b)) return false;
      if (a.rank !== b.rank + 1) return false;
    }
    return true;
  }

  // ------------------------------------------------------------ 移动
  function tryMove(from, cardIndex, to) {
    const src = pileCards(from.kind, from.index);
    const moving = src.slice(cardIndex);
    if (!moving.length) return false;
    const dst = pileCards(to.kind, to.index);
    const card = moving[0];

    if (to.kind === 'foundation') {
      if (moving.length !== 1) return false;
      if (!canStackFoundation(card, dst)) return false;
    } else if (to.kind === 'tableau') {
      if (!canStackTableau(card, dst)) return false;
    } else return false;

    pushHistory();
    src.splice(cardIndex, 1);
    dst.push(...moving);

    // 移走牌以后把下面那张翻开
    if (from.kind === 'tableau' && src.length) {
      const last = src[src.length - 1];
      if (!last.up) { last.up = true; score += 5; }
    }
    if (to.kind === 'foundation') score += 10;
    moves++;
    startTimer();
    render();
    checkWin();
    return true;
  }

  /** 双击：优先送收牌区，其次找可放的牌列。 */
  function quickMove(from, cardIndex) {
    const src = pileCards(from.kind, from.index);
    const card = src[cardIndex];
    if (!card) return;
    const fi = foundationFor(card);
    if (fi >= 0 && (from.kind !== 'tableau' || cardIndex === src.length - 1)) {
      if (tryMove(from, cardIndex, { kind: 'foundation', index: fi })) return;
    }
    for (let c = 0; c < 7; c++) {
      if (from.kind === 'tableau' && c === from.index) continue;
      const pile = state.tableau[c];
      if (pile.length && canStackTableau(card, pile)) {
        if (tryMove(from, cardIndex, { kind: 'tableau', index: c })) return;
      }
    }
  }

  function drawFromStock() {
    if (state.stock.length) {
      pushHistory();
      const n = Math.min(drawCount, state.stock.length);
      for (let i = 0; i < n; i++) {
        const card = state.stock.pop();
        card.up = true;
        state.waste.push(card);
      }
      moves++;
    } else if (state.waste.length) {
      pushHistory();
      while (state.waste.length) {
        const card = state.waste.pop();
        card.up = false;
        state.stock.push(card);
      }
      score = Math.max(0, score - 20);
    } else return;
    startTimer();
    render();
  }

  function autoFinish() {
    let guard = 0;
    let did = true;
    while (did && guard++ < 200) {
      did = false;
      const candidates = [];
      state.tableau.forEach((pile, c) => { if (pile.length) candidates.push({ kind: 'tableau', index: c, cardIndex: pile.length - 1 }); });
      if (state.waste.length) candidates.push({ kind: 'waste', index: 0, cardIndex: state.waste.length - 1 });
      for (const cand of candidates) {
        const src = pileCards(cand.kind, cand.index);
        const card = src[cand.cardIndex];
        const fi = foundationFor(card);
        if (fi >= 0) { did = tryMove(cand.kind === 'waste' ? cand : cand, cand.cardIndex, { kind: 'foundation', index: fi }); if (did) break; }
      }
    }
  }

  // ------------------------------------------------------------ 计时 / 胜利
  function startTimer() {
    if (timerId) return;
    timerId = setInterval(() => { seconds++; updateStatus(); }, 1000);
  }
  function stopTimer() { clearInterval(timerId); timerId = 0; }

  function checkWin() {
    if (!state.foundations.every((p) => p.length === 13)) return;
    stopTimer();
    winBounce();
  }

  function winBounce() {
    const cards = [];
    state.foundations.forEach((pile, i) => {
      pile.forEach((card) => cards.push({ card, x: colX(3 + i), y: TOP }));
    });
    const nodes = cards.map(({ card, x, y }) => {
      const node = cardNode(card, { faceUp: true });
      node.style.left = `${x}px`;
      node.style.top = `${y}px`;
      node.style.transition = 'transform 2.4s cubic-bezier(.3,.1,.6,1), opacity 2.4s';
      field.append(node);
      return node;
    });
    setTimeout(() => {
      nodes.forEach((node, i) => {
        const dx = (Math.random() - 0.5) * 520;
        const dy = 560 + Math.random() * 160;
        const rot = (Math.random() - 0.5) * 720;
        node.style.transform = `translate(${dx}px, ${dy}px) rotate(${rot}deg)`;
        node.style.opacity = '0';
        node.style.transitionDelay = `${(52 - i) * 12}ms`;
      });
    }, 220);
    setTimeout(() => {
      dialog({ title: '纸牌', message: `恭喜你赢了！\n\n分数：${score}\n移动：${moves} 次\n用时：${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`, icon: 'solitaire', buttons: [{ label: '再来一局', value: 'new', primary: true }, { label: '关闭', value: null }] })
        .then((v) => { if (v === 'new') newGame(); else render(); });
    }, 2900);
  }

  const onKey = (e) => {
    if (win.wm.active !== win) return;
    if (e.key === 'F2') { e.preventDefault(); newGame(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  };
  document.addEventListener('keydown', onKey);
  win.spec.onBeforeClose = () => { stopTimer(); document.removeEventListener('keydown', onKey); return true; };

  newGame();
  return win;
}

export { RANKS };
