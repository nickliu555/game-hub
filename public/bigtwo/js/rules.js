(function (root) {
  'use strict';

  // ───────────────────────────────────────────────────────────────────────
  // Big Two — combination rules, shared by the server (which enforces
  // them) and the phone (which labels the cards you have selected). Pure
  // functions only.
  //
  // A card is rank + suit ('3H', '10S', 'QD', '2C') or a joker: 'BJ' (black)
  // and 'RJ' (red). Suits never matter; ranks run
  //   3 4 5 6 7 8 9 10 J Q K A 2 BJ RJ
  //
  // Combinations:
  //   single · pair · triple · triple + 1 card · triple + a pair
  //   straight   5+ consecutive ranks, 3 up to A (no 2s, no jokers)
  //   pairs      3+ consecutive pairs, 3 up to A
  //   bomb       four of a kind — beats any non-bomb, higher bomb beats lower
  //   rocket     both jokers — beats everything
  // Anything else must match the type AND the length and be higher. A triple's
  // extra card / pair never counts — only the triple's rank is compared.
  // ───────────────────────────────────────────────────────────────────────

  const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
  const RANK_VALUE = {};
  RANKS.forEach(function (r, i) { RANK_VALUE[r] = i + 3; });
  RANK_VALUE.BJ = 16;
  RANK_VALUE.RJ = 17;
  const ACE = 14;
  const MIN_STRAIGHT = 5;
  const MIN_PAIRS = 3;

  function isJoker(card) { return card === 'BJ' || card === 'RJ'; }
  function rankOf(card) { return isJoker(card) ? card : card.slice(0, -1); }
  function suitOf(card) { return isJoker(card) ? null : card.slice(-1); }
  function rankValue(card) { return RANK_VALUE[rankOf(card)] || 0; }

  const NAME = { 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace', 15: '2', 16: 'Black Joker', 17: 'Red Joker' };
  const SHORT = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2' };
  function shortName(v) { return SHORT[v] || String(v); }
  function rankName(v) { return NAME[v] || String(v); }
  function plural(v) { return rankName(v) + 's'; }

  /** { value: count } for a set of cards. */
  function countRanks(cards) {
    const counts = {};
    for (let i = 0; i < cards.length; i++) {
      const v = rankValue(cards[i]);
      counts[v] = (counts[v] || 0) + 1;
    }
    return counts;
  }

  /** True if `values` (ascending, distinct) is an unbroken run that stops at A. */
  function isRun(values) {
    if (values[values.length - 1] > ACE) return false;
    for (let i = 1; i < values.length; i++) if (values[i] !== values[i - 1] + 1) return false;
    return true;
  }

  /**
   * What combination `cards` makes, or null if it isn't one.
   * @returns {{type:string, rank:number, length:number}|null}
   *   rank = the value compared when beating (the triple's rank for triples
   *   with an extra card, the top card for runs).
   */
  function classify(cards) {
    if (!Array.isArray(cards) || cards.length === 0) return null;
    const n = cards.length;
    const counts = countRanks(cards);
    const values = Object.keys(counts).map(Number).sort(function (a, b) { return a - b; });
    const make = function (type, rank) { return { type: type, rank: rank, length: n }; };

    if (n === 1) return make('single', values[0]);
    if (n === 2) {
      if (counts[16] === 1 && counts[17] === 1) return make('rocket', 17);
      if (values.length === 1) return make('pair', values[0]);
      return null;
    }
    if (n === 3) return values.length === 1 ? make('triple', values[0]) : null;
    if (n === 4) {
      if (values.length === 1) return make('bomb', values[0]);
      if (values.length === 2) {
        const t = values.find(function (v) { return counts[v] === 3; });
        if (t) return make('triple1', t);
      }
      return null;
    }
    if (n === 5 && values.length === 2) {
      const t = values.find(function (v) { return counts[v] === 3; });
      const p = values.find(function (v) { return counts[v] === 2; });
      // Two jokers are a rocket, never a pair, so they can't ride a triple.
      if (t && p && p < 16) return make('triple2', t);
    }
    if (n >= MIN_STRAIGHT && values.length === n && isRun(values)) {
      return make('straight', values[values.length - 1]);
    }
    if (n >= MIN_PAIRS * 2 && n % 2 === 0 && values.length === n / 2 &&
        values.every(function (v) { return counts[v] === 2; }) && isRun(values)) {
      return make('pairs', values[values.length - 1]);
    }
    return null;
  }

  function isBomb(combo) { return !!combo && (combo.type === 'bomb' || combo.type === 'rocket'); }

  /** Does `play` beat `top`? Both are classify() results; a null `top` is a free lead. */
  function beats(play, top) {
    if (!play) return false;
    if (!top) return true;
    if (play.type === 'rocket') return true;
    if (top.type === 'rocket') return false;
    if (play.type === 'bomb') return top.type !== 'bomb' || play.rank > top.rank;
    if (top.type === 'bomb') return false;
    return play.type === top.type && play.length === top.length && play.rank > top.rank;
  }

  /** Short, table-readable name for a combination, e.g. "Pair of 7s", "Straight 5–9". */
  function describe(combo) {
    if (!combo) return '';
    const r = combo.rank;
    switch (combo.type) {
      case 'single': return r >= 16 ? rankName(r) : 'Single ' + rankName(r);
      case 'pair': return 'Pair of ' + plural(r);
      case 'triple': return 'Triple ' + plural(r);
      case 'triple1': return 'Triple ' + plural(r) + ' + 1';
      case 'triple2': return 'Triple ' + plural(r) + ' + pair';
      case 'straight': return 'Straight ' + shortName(r - combo.length + 1) + '–' + shortName(r);
      case 'pairs': return 'Pairs ' + shortName(r - combo.length / 2 + 1) + '–' + shortName(r);
      case 'bomb': return 'Bomb · four ' + plural(r);
      case 'rocket': return 'Joker bomb';
      default: return '';
    }
  }

  /** What a follower has to match, e.g. "a pair" or "a 6-card straight". */
  function shapeName(combo) {
    if (!combo) return '';
    switch (combo.type) {
      case 'single': return 'a single';
      case 'pair': return 'a pair';
      case 'triple': return 'a triple';
      case 'triple1': return 'a triple + 1';
      case 'triple2': return 'a triple + pair';
      case 'straight': return 'a ' + combo.length + '-card straight';
      case 'pairs': return combo.length / 2 + ' pairs in a row';
      default: return 'a bomb';
    }
  }

  // Display order: by rank, then a fixed suit order so equal ranks sit together.
  const SUIT_ORDER = { D: 0, C: 1, H: 2, S: 3 };
  function sortCards(cards) {
    return cards.slice().sort(function (a, b) {
      const d = rankValue(a) - rankValue(b);
      if (d) return d;
      return (SUIT_ORDER[suitOf(a)] || 0) - (SUIT_ORDER[suitOf(b)] || 0);
    });
  }

  const api = {
    RANKS: RANKS,
    MIN_STRAIGHT: MIN_STRAIGHT,
    MIN_PAIRS: MIN_PAIRS,
    isJoker: isJoker,
    rankOf: rankOf,
    suitOf: suitOf,
    rankValue: rankValue,
    rankName: rankName,
    countRanks: countRanks,
    classify: classify,
    isBomb: isBomb,
    beats: beats,
    describe: describe,
    shapeName: shapeName,
    sortCards: sortCards,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BigTwoRules = api;
}(typeof window !== 'undefined' ? window : this));
