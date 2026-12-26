'use strict';

// ─────────────────────────────────────────────────────────────────────────
// Big Two — deck helpers. No I/O, no state.
//
// A 54-card deck: the 52 standard cards plus the black ('BJ') and red ('RJ')
// jokers. Card ids double as the asset filenames shared with Hearts
// (public/hearts/assets/cards/). The combination rules live in
// public/bigtwo/js/rules.js so the phone labels plays exactly as the
// server judges them.
// ─────────────────────────────────────────────────────────────────────────

const rules = require('../../public/bigtwo/js/rules');

const SUITS = ['C', 'D', 'H', 'S'];

function buildDeck() {
  const deck = [];
  for (const suit of SUITS) for (const rank of rules.RANKS) deck.push(rank + suit);
  deck.push('BJ', 'RJ');
  return deck;
}

/** Mulberry32 — small, seedable, good enough for shuffling and bot jitter. */
function makeRng(seed) {
  let a = (seed >>> 0) || 0x9e3779b9;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates on a copy. */
function shuffle(cards, rng) {
  const out = cards.slice();
  const random = rng || Math.random;
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/**
 * Deal the whole deck round-robin into `count` sorted hands, starting at seat
 * `first`. 3 players get 18 each; with 4 the two seats dealt first get 14.
 */
function deal(rng, count, first) {
  const deck = shuffle(buildDeck(), rng);
  const hands = [];
  for (let i = 0; i < count; i++) hands.push([]);
  for (let i = 0; i < deck.length; i++) hands[((first || 0) + i) % count].push(deck[i]);
  return hands.map(rules.sortCards);
}

module.exports = {
  SUITS,
  buildDeck,
  makeRng,
  shuffle,
  deal,
  sortHand: rules.sortCards,
};
