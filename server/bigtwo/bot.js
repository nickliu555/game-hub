'use strict';

// ─────────────────────────────────────────────────────────────────────────
// Big Two — CPU decision logic. Pure functions over an explicit view of
// the table, so scripts/test-bigtwo-bot.js can self-play thousands of
// hands headlessly. The transport (./index.js) owns the think-time timers.
//
// Every play the bot returns is one of the combinations generated from its own
// hand and checked with the shared rules, so a bot can never be the reason an
// illegal play hits the table.
// ─────────────────────────────────────────────────────────────────────────

const rules = require('../../public/bigtwo/js/rules');

// How long a CPU "thinks" before acting, so the table reads as a real turn.
// `openingMs` is added when a CPU makes the very first play of a round.
const BOT_SETTINGS = Object.freeze({ playMs: 1700, jitterMs: 600, openingMs: 1500 });

const TWO = 15;
const ACE = 14;

/** Group a hand by rank value. */
function groupByRank(hand) {
  const groups = {};
  for (const c of rules.sortCards(hand)) {
    const v = rules.rankValue(c);
    (groups[v] = groups[v] || []).push(c);
  }
  return groups;
}

/** Every combination this hand can make (one representative per shape). */
function candidates(hand) {
  const groups = groupByRank(hand);
  const values = Object.keys(groups).map(Number).sort((a, b) => a - b);
  const out = [];

  for (const v of values) {
    const g = groups[v];
    out.push([g[0]]);
    if (g.length >= 2) out.push(g.slice(0, 2));
    if (g.length >= 3) {
      const t = g.slice(0, 3);
      out.push(t);
      for (const w of values) {
        if (w === v) continue;
        out.push(t.concat(groups[w][0]));
        if (groups[w].length >= 2 && w < 16) out.push(t.concat(groups[w].slice(0, 2)));
      }
    }
    if (g.length === 4) out.push(g.slice());
  }
  if (groups[16] && groups[17]) out.push(['BJ', 'RJ']);

  for (let s = 3; s <= ACE; s++) {
    for (let e = s; e <= ACE && groups[e]; e++) {
      const len = e - s + 1;
      if (len >= rules.MIN_STRAIGHT) {
        const run = [];
        for (let v = s; v <= e; v++) run.push(groups[v][0]);
        out.push(run);
      }
    }
    for (let e = s; e <= ACE && groups[e] && groups[e].length >= 2; e++) {
      if (e - s + 1 >= rules.MIN_PAIRS) {
        const run = [];
        for (let v = s; v <= e; v++) run.push(groups[v][0], groups[v][1]);
        out.push(run);
      }
    }
  }
  return out.map((cards) => ({ cards, combo: rules.classify(cards) })).filter((c) => c.combo);
}

/**
 * Lower is better. Sheds low cards in big groups, and hates splitting up a
 * pair/triple/bomb or spending a 2 or a joker on an ordinary play.
 */
function cost(cand, hand) {
  const have = rules.countRanks(hand);
  const used = rules.countRanks(cand.cards);
  let c = cand.combo.rank - cand.cards.length * 1.2;
  for (const k of Object.keys(used)) {
    const v = Number(k);
    if (used[k] < have[k]) c += have[k] === 4 ? 14 : (have[k] === 3 ? 4 : 3);
    if (v >= TWO && !rules.isBomb(cand.combo)) c += 6 * used[k];
  }
  if (cand.combo.type === 'bomb') c += 40;
  if (cand.combo.type === 'rocket') c += 50;
  return c;
}

function cheapest(list, hand) {
  let best = null;
  let bestCost = Infinity;
  for (const cand of list) {
    const c = cost(cand, hand);
    if (c < bestCost) { bestCost = c; best = cand; }
  }
  return best;
}

/**
 * The bot's move.
 * @param {object} view
 * @param {string[]} view.hand
 * @param {object|null} view.top        classify() of the play to beat, null on a lead
 * @param {number[]} view.opponents     cards left for every other player still in
 * @returns {string[]|null}             cards to play, or null to pass
 */
function choosePlay(view) {
  const hand = view.hand;
  let list = candidates(hand);
  if (view.top) list = list.filter((c) => rules.beats(c.combo, view.top));
  if (!list.length) return null;

  const out = list.find((c) => c.cards.length === hand.length);
  if (out) return out.cards;

  const danger = (view.opponents || []).some((n) => n <= 3);
  const plain = list.filter((c) => !rules.isBomb(c.combo));

  if (!view.top) {
    const best = cheapest(plain.length ? plain : list, hand);
    return best ? best.cards : null;
  }

  if (plain.length) {
    const best = cheapest(plain, hand);
    const spendsHigh = best.cards.some((c) => rules.rankValue(c) >= TWO);
    if (spendsHigh && hand.length > 8 && !danger) return null;
    return best.cards;
  }

  const bomb = cheapest(list, hand);
  if (danger || hand.length - bomb.cards.length <= 4) return bomb.cards;
  return null;
}

module.exports = {
  BOT_SETTINGS,
  candidates,
  choosePlay,
};
