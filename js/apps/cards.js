// 牌类游戏共用：一副牌、花色、牌面 DOM、确定性洗牌（空当接龙按局号复现）。
import { el } from '../shell/dom.js';

export const SUITS = ['♠', '♥', '♦', '♣'];
export const RED = new Set(['♥', '♦']);
export const RANKS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

let uid = 0;

/** 造牌：rank 1..13，suit 用花色符号。 */
export function makeCard(rank, suit, deck = 0) {
  return { id: `c${++uid}`, rank, suit, deck, up: false };
}

export function newDeck(decks = 1) {
  const out = [];
  for (let d = 0; d < decks; d++) {
    for (const suit of SUITS) {
      for (let rank = 1; rank <= 13; rank++) out.push(makeCard(rank, suit, d));
    }
  }
  return out;
}

export function isRed(card) { return RED.has(card.suit); }

export function shuffle(list, rnd = Math.random) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 微软 FreeCell 的发牌算法：同一个局号永远同一副牌。 */
export function msDeal(seed) {
  const deck = [];
  for (const suit of SUITS) for (let rank = 1; rank <= 13; rank++) deck.push(makeCard(rank, suit));
  let s = (seed | 0) || 1;
  for (let i = 0; i < 52; i++) {
    s = (s * 214013 + 2531011) % 2147483648;
    const j = (s >> 16) & 0x7fff;
    const k = j % (52 - i);
    [deck[i], deck[i + k]] = [deck[i + k], deck[i]];
  }
  return deck;
}

/** 一张牌：左上角点数+花色，右下角翻转，中间大花色。 */
export function cardNode(card, opts = {}) {
  const { faceUp = card.up, w = 71, h = 96 } = opts;
  const node = el('div', {
    class: `xp-card${faceUp ? (isRed(card) ? ' red' : ' black') : ' back'}`,
    style: w !== 71 || h !== 96 ? { width: `${w}px`, height: `${h}px` } : null,
    dataset: { id: card.id },
  });
  if (!faceUp) return node;
  const label = RANKS[card.rank];
  const corner = () => el('div', null, el('span', { text: label }), el('span', { text: card.suit }));
  node.append(
    el('div', { class: 'c-tl' }, corner()),
    el('div', { class: 'c-mid', text: card.suit }),
    el('div', { class: 'c-br' }, corner()),
    el('div', { class: 'sr-only', style: { display: 'none' }, text: `${label}${card.suit}` }),
  );
  return node;
}

/** 拖牌时跟着指针走的那一摞。 */
export function ghostFor(cards, x, y, offsetX, offsetY, step = 18) {
  const wrap = el('div', { class: 'xp-card ghost', style: { left: '0', top: '0', width: '0', height: '0', border: 'none', background: 'none', boxShadow: 'none' } });
  cards.forEach((card, i) => {
    const n = cardNode(card, { faceUp: true });
    n.classList.add('ghost');
    n.style.left = `${x - offsetX}px`;
    n.style.top = `${y - offsetY + i * step}px`;
    wrap.append(n);
  });
  return wrap;
}
