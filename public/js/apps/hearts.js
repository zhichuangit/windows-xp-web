// 红心大战：四家、13 张牌、传三张、跟花色、红心与黑桃 Q 计分、全收红心 26 分。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { dialog } from '../shell/dialog.js';
import { newDeck, shuffle, cardNode } from './cards.js';

let counter = 0;

const NAMES = ['我', '左边的小明', '对面的小红', '右边的小刚'];
const SEAT_POS = [
  { left: '50%', top: '78%', tx: '-50%' },
  { left: '8%', top: '38%', tx: '-50%' },
  { left: '50%', top: '4%', tx: '-50%' },
  { left: '92%', top: '38%', tx: '-50%' },
];

export function open() {
  const stage = el('div', { class: 'cardstage', style: { background: '#0d5c3a' } });
  const body = el('div', { class: 'xp-window-body', style: { padding: '0', display: 'flex' } }, stage);
  const info = el('div', {
    style: {
      position: 'absolute', left: '50%', top: '26%', transform: 'translateX(-50%)',
      color: '#eafff3', font: '11px var(--xp-font)', textAlign: 'center', textShadow: '0 1px 2px #000',
    },
  });
  stage.append(info);

  const win = runtime.wm.open({
    id: `ht-${++counter}`,
    appId: `ht-${counter}`,
    title: '红心大战',
    icon: 'hearts',
    w: 720,
    h: 640,
    minW: 620,
    minH: 520,
    body,
    statusbar: [{ text: '本局得分：0' }, { text: '', grow: true }],
    menubar: [
      { label: '游戏(G)', items: () => [
        { label: '新游戏(N)', accel: 'F2', onClick: () => newGame() },
        { separator: true },
        { label: '退出(X)', onClick: () => win.close() },
      ] },
      { label: '帮助(H)', items: () => [
        { label: '玩法说明', onClick: () => dialog({ title: '红心大战', message: '每张红心 1 分，黑桃 Q 13 分，分数越低越好。\n\n· 开局把三张牌传给对家（本版简化：向左传）\n· 有该花色必须跟，没有才能垫牌\n· 红心被「打破」之前不能主动出红心\n· 收齐全部 13 张红心 + 黑桃 Q 可以让其他三家各得 26 分', icon: 'hearts' }) },
        { label: '关于(A)', onClick: () => dialog({ title: '关于红心大战', message: 'Microsoft (R) Windows (R) 红心大战\n版本 5.1 (Build 2600)', icon: 'hearts' }) },
      ] },
    ],
  });

  let hands = [[], [], [], []];
  let taken = [[], [], [], []];
  let trick = [];
  let leader = -1;
  let turn = 0;
  let phase = 'pass';       // pass | play | done
  let picked = new Set();
  let heartsBroken = false;
  let scores = [0, 0, 0, 0];
  let round = 0;
  let busy = false;

  const seats = SEAT_POS.map((pos, i) => {
    const node = el('div', {
      style: {
        position: 'absolute', left: pos.left, top: pos.top, transform: `translate(${pos.tx}, -50%)`,
        textAlign: 'center', color: '#eafff3', font: '11px var(--xp-font)', pointerEvents: 'none',
      },
    },
    el('div', { class: 'seat-name', text: NAMES[i] }),
    el('div', { class: 'seat-cards', style: { font: '10px var(--xp-font)', color: '#bfe9d3' } }));
    stage.append(node);
    return node;
  });

  const trickLayer = el('div', { style: { position: 'absolute', left: '50%', top: '44%', transform: 'translate(-50%,-50%)', width: '300px', height: '180px' } });
  stage.append(trickLayer);

  const handLayer = el('div', { style: { position: 'absolute', left: '0', right: '0', bottom: '6px', height: '90px' } });
  stage.append(handLayer);

  const actions = el('div', { style: { position: 'absolute', right: '12px', bottom: '104px', display: 'flex', gap: '6px' } });
  stage.append(actions);

  const scoreBox = el('div', {
    style: {
      position: 'absolute', right: '10px', top: '10px', background: 'rgba(0,0,0,.42)', color: '#dff3e8',
      font: '10px var(--xp-font)', padding: '6px 9px', borderRadius: '3px', lineHeight: '1.7', pointerEvents: 'none',
    },
  });
  stage.append(scoreBox);

  // ------------------------------------------------------------ 开局
  function newGame() {
    const deck = shuffle(newDeck(1));
    hands = [[], [], [], []];
    taken = [[], [], [], []];
    trick = [];
    picked.clear();
    heartsBroken = false;
    phase = 'pass';
    round++;
    deck.forEach((card, i) => hands[i % 4].push(card));
    hands.forEach((h) => h.sort((a, b) => a.suit.localeCompare(b.suit) || a.rank - b.rank));
    leader = -1;
    turn = 0;
    busy = false;
    info.textContent = '选择三张牌传给左边的小明，然后点「传牌」';
    render();
  }

  // ------------------------------------------------------------ 渲染
  function render() {
    trickLayer.replaceChildren();
    handLayer.replaceChildren();
    actions.replaceChildren();

    seats.forEach((seat, i) => {
      seat.querySelector('.seat-cards').textContent = `剩 ${hands[i].length} 张${taken[i].length ? `　已吃 ${taken[i].length}` : ''}`;
    });

    // 桌面上的牌
    const offsets = [[-52, 46], [-96, -6], [0, -52], [96, -6]];
    trick.forEach((play, i) => {
      const node = cardNode(play.card, { faceUp: true, w: 58, h: 79 });
      node.style.left = `${150 + offsets[i][0]}px`;
      node.style.top = `${90 + offsets[i][1]}px`;
      node.style.fontSize = '10px';
      trickLayer.append(node);
    });

    // 自己的手牌
    const hand = hands[0];
    const total = hand.length;
    const cardW = 58;
    const avail = Math.min(Math.max(stage.clientWidth - 30, 560), 860);
    const gap = total > 1 ? Math.min(40, (avail - cardW) / (total - 1)) : 0;
    const startX = (Math.max(stage.clientWidth, 640) - (cardW + gap * (total - 1))) / 2;
    hand.forEach((card, i) => {
      const node = cardNode(card, { faceUp: true, w: cardW, h: 79 });
      node.style.left = `${startX + i * gap}px`;
      node.style.top = `${picked.has(card.id) ? 2 : 10}px`;
      node.style.fontSize = '10px';
      node.style.cursor = 'pointer';
      if (picked.has(card.id)) node.classList.add('hl');
      node.addEventListener('click', () => onHandClick(card));
      handLayer.append(node);
    });

    if (phase === 'pass') {
      actions.append(el('button', { class: 'sr-btn', style: { width: 'auto', padding: '0 10px' }, text: `传牌（${picked.size}/3）`, onclick: passCards }));
    }

    const mine = scores[0];
    scoreBox.innerHTML = `第 ${round} 局<br>我：${mine}<br>` +
      NAMES.slice(1).map((n, i) => `${n.split('的')[1] || n}：${scores[i + 1]}`).join('<br>') +
      `<br>场内：${trick.length} 张`;
    win.setStatus([{ text: `本局得分：${mine}` }, { text: heartsBroken ? '红心已破' : '红心未破', grow: true }]);
  }

  // ------------------------------------------------------------ 传牌
  function onHandClick(card) {
    if (phase === 'pass') {
      if (picked.has(card.id)) picked.delete(card.id);
      else if (picked.size < 3) picked.add(card.id);
      render();
      return;
    }
    if (phase !== 'play' || turn !== 0 || busy) return;
    if (!legalPlay(card)) return;
    playCard(0, card);
  }

  function passCards() {
    if (picked.size !== 3) { info.textContent = '要选三张牌才能传。'; return; }
    const passing = hands[0].filter((c) => picked.has(c.id));
    hands[0] = hands[0].filter((c) => !picked.has(c.id));
    picked.clear();
    // 三家各挑三张最差的给我，我收到的牌平均分给……简化：从左家接收三张
    const give = passing;
    const take = hands[1].splice(0, 3);
    hands[1].push(...give);
    hands[0].push(...take);
    hands[0].sort((a, b) => a.suit.localeCompare(b.suit) || a.rank - b.rank);
    phase = 'play';
    leader = hands.findIndex((h) => h.some((c) => c.rank === 2 && c.suit === '♣'));
    if (leader < 0) leader = 0;
    turn = leader;
    info.textContent = leader === 0 ? '你先出牌（持有 ♣2）' : `${NAMES[leader]} 先出牌`;
    render();
    if (turn !== 0) setTimeout(aiTurn, 700);
  }

  // ------------------------------------------------------------ 规则
  function legalPlay(card) {
    if (!trick.length) {
      if (card.suit === '♥' && !heartsBroken && hands[0].some((c) => c.suit !== '♥')) return false;
      return true;
    }
    const led = trick[0].card.suit;
    if (card.suit === led) return true;
    return !hands[0].some((c) => c.suit === led);
  }

  function playCard(player, card) {
    busy = true;
    const hand = hands[player];
    hand.splice(hand.indexOf(card), 1);
    trick.push({ player, card });
    if (card.suit === '♥') heartsBroken = true;
    render();

    if (trick.length === 4) {
      setTimeout(resolveTrick, 650);
      return;
    }
    turn = (player + 1) % 4;
    if (turn !== 0) setTimeout(aiTurn, 620);
    else { busy = false; info.textContent = '轮到你出牌'; render(); }
  }

  function resolveTrick() {
    const led = trick[0].card.suit;
    let best = 0;
    trick.forEach((play, i) => {
      if (play.card.suit === led && play.card.rank > trick[best].card.rank) best = i;
    });
    const winner = trick[best].player;
    taken[winner].push(...trick.map((t) => t.card));
    trick = [];
    info.textContent = `${NAMES[winner]} 赢下这一墩`;
    render();
    setTimeout(() => {
      if (hands.every((h) => !h.length)) { scoreRound(); return; }
      leader = winner;
      turn = winner;
      if (turn !== 0) { busy = true; setTimeout(aiTurn, 600); }
      else { busy = false; info.textContent = '轮到你出牌'; render(); }
    }, 700);
  }

  function aiTurn() {
    if (phase !== 'play') return;
    const p = turn;
    if (p === 0) return;
    const hand = hands[p];
    if (!hand.length) return;
    const led = trick.length ? trick[0].card.suit : null;
    let pool = hand;
    if (led) {
      const follow = hand.filter((c) => c.suit === led);
      if (follow.length) pool = follow;
    } else if (!heartsBroken) {
      const safe = hand.filter((c) => c.suit !== '♥');
      if (safe.length) pool = safe;
    }
    // 跟牌出最小的；垫牌先甩黑桃 Q 和大牌
    let card;
    if (led) {
      card = pool.slice().sort((a, b) => a.rank - b.rank)[0];
      const qs = pool.find((c) => c.suit === '♠' && c.rank === 12);
      if (qs && pool.length > 1) card = qs;
    } else {
      card = pool.slice().sort((a, b) => a.rank - b.rank)[0];
    }
    playCard(p, card);
  }

  function scoreRound() {
    phase = 'done';
    let roundScores = [0, 0, 0, 0];
    taken.forEach((cards, i) => {
      roundScores[i] = cards.reduce((a, c) => a + (c.suit === '♥' ? 1 : 0) + (c.suit === '♠' && c.rank === 12 ? 13 : 0), 0);
    });
    const shooter = roundScores.findIndex((s) => s === 26);
    if (shooter >= 0) roundScores = roundScores.map((s, i) => (i === shooter ? 0 : 26));
    scores = scores.map((s, i) => s + roundScores[i]);
    render();
    const over = scores.some((s) => s >= 100);
    dialog({
      title: '本局结束',
      message: `本局：${roundScores.map((s, i) => `${NAMES[i]} ${s}`).join('，')}\n累计：${scores.map((s, i) => `${NAMES[i]} ${s}`).join('，')}` +
        (shooter >= 0 ? '\n\n有人全收红心，其他三家各加 26 分！' : '') + (over ? '\n\n有人超过 100 分，这盘结束了。' : ''),
      icon: 'hearts',
      buttons: [{ label: over ? '重新开始' : '下一局', value: 'next', primary: true }],
    }).then(() => { if (over) scores = [0, 0, 0, 0], round = 0; newGame(); });
  }

  const onKey = (e) => {
    if (win.wm.active !== win) return;
    if (e.key === 'F2') { e.preventDefault(); newGame(); }
  };
  document.addEventListener('keydown', onKey);
  win.spec.onBeforeClose = () => { clearTimeout(); document.removeEventListener('keydown', onKey); return true; };

  newGame();
  return win;
}
