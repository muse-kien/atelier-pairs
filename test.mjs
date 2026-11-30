import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createDeck, flipCard, resolveMismatch, calculateScore, isGameComplete, formatMMSS, betterRecord, MISMATCH_DELAY_MS, GLYPH_IDS } = require('./logic.js');
import assert from 'node:assert/strict';

let passed = 0;

function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    console.error(`FAIL  ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

function findPair(state) {
  const byGlyph = new Map();
  for (const card of state.deck) {
    if (!byGlyph.has(card.glyphId)) byGlyph.set(card.glyphId, []);
    byGlyph.get(card.glyphId).push(card.id);
  }
  for (const ids of byGlyph.values()) return ids;
  throw new Error('no pair found');
}

function findMismatch(state) {
  const first = state.deck[0];
  const second = state.deck.find((c) => c.glyphId !== first.glyphId);
  return [first.id, second.id];
}

/* ------------------------------------------------------------------ */
/* Acceptance test 1: createDeck(8, 42) — 16 cards, 8 glyphs x2,     */
/* deterministic order for the same seed.                              */
/* ------------------------------------------------------------------ */
check('createDeck(8, 42): 16 cards, 8 unique glyphs, each twice', () => {
  const state = createDeck(8, 42);
  assert.equal(state.deck.length, 16);
  const counts = new Map();
  for (const card of state.deck) {
    assert.equal(card.state, 'hidden');
    counts.set(card.glyphId, (counts.get(card.glyphId) ?? 0) + 1);
  }
  assert.equal(counts.size, 8);
  for (const n of counts.values()) assert.equal(n, 2);
  assert.equal(state.pairCount, 8);
  assert.equal(state.moves, 0);
  assert.equal(state.streak, 0);
  assert.equal(state.matchedPairs, 0);
});

check('createDeck with the same seed yields the exact same order', () => {
  const a = createDeck(8, 42).deck.map((c) => c.id);
  const b = createDeck(8, 42).deck.map((c) => c.id);
  assert.deepEqual(a, b);
});

check('createDeck with a different seed shuffles differently', () => {
  const a = createDeck(8, 42).deck.map((c) => c.id);
  const b = createDeck(8, 43).deck.map((c) => c.id);
  assert.notDeepEqual(a, b);
});

check('createDeck supports all three board sizes', () => {
  assert.equal(createDeck(6, 1).deck.length, 12);
  assert.equal(createDeck(8, 1).deck.length, 16);
  assert.equal(createDeck(12, 1).deck.length, 24);
  assert.throws(() => createDeck(0), RangeError);
  assert.throws(() => createDeck(13), RangeError);
});

/* ------------------------------------------------------------------ */
/* Acceptance test 2: matching flips mark both 'matched', moves +1,   */
/* streak +1; a third flip while a mismatch is open is a no-op until  */
/* resolveMismatch runs.                                               */
/* ------------------------------------------------------------------ */
check('flipping two matching cards marks both matched, moves+1, streak+1', () => {
  let state = createDeck(8, 42);
  const [a, b] = findPair(state);
  state = flipCard(state, a);
  assert.equal(state.deck.find((c) => c.id === a).state, 'revealed');
  assert.equal(state.moves, 0);
  state = flipCard(state, b);
  assert.equal(state.deck.find((c) => c.id === a).state, 'matched');
  assert.equal(state.deck.find((c) => c.id === b).state, 'matched');
  assert.equal(state.moves, 1);
  assert.equal(state.streak, 1);
  assert.equal(state.maxStreak, 1);
  assert.equal(state.matchedPairs, 1);
  assert.deepEqual(state.pending, []);
});

check('third flip while a mismatch is open is a no-op until resolveMismatch', () => {
  let state = createDeck(8, 42);
  const [a, b] = findMismatch(state);
  state = flipCard(state, a);
  state = flipCard(state, b);
  assert.equal(state.moves, 1);
  assert.equal(state.pending.length, 2);
  const third = state.deck.find((c) => c.state === 'hidden').id;
  const before = state;
  state = flipCard(state, third);
  assert.equal(state, before, 'flip during pending mismatch must return the same state');
  assert.equal(state.deck.find((c) => c.id === third).state, 'hidden');
  state = resolveMismatch(state);
  assert.equal(state.deck.find((c) => c.id === a).state, 'hidden');
  assert.equal(state.deck.find((c) => c.id === b).state, 'hidden');
  assert.equal(state.streak, 0);
  assert.deepEqual(state.pending, []);
  state = flipCard(state, third);
  assert.equal(state.deck.find((c) => c.id === third).state, 'revealed');
});

check('flipping a matched or already-revealed card is a no-op', () => {
  let state = createDeck(8, 42);
  const [a, b] = findPair(state);
  state = flipCard(state, a);
  const before = state;
  assert.equal(flipCard(state, a), before);
  state = flipCard(state, b);
  assert.equal(flipCard(state, a), state);
  assert.equal(flipCard(state, 'no-such-card'), state);
});

check('flipCard never mutates its input state', () => {
  const state = createDeck(8, 42);
  const snapshot = JSON.stringify(state);
  const [a] = findPair(state);
  flipCard(state, a);
  assert.equal(JSON.stringify(state), snapshot);
});

/* ------------------------------------------------------------------ */
/* Acceptance test 3: matching the final pair completes the game.     */
/* ------------------------------------------------------------------ */
check('matching the final pair sets isGameComplete to true', () => {
  let state = createDeck(6, 7);
  const byGlyph = new Map();
  for (const card of state.deck) {
    if (!byGlyph.has(card.glyphId)) byGlyph.set(card.glyphId, []);
    byGlyph.get(card.glyphId).push(card.id);
  }
  for (const ids of byGlyph.values()) {
    state = flipCard(state, ids[0]);
    state = flipCard(state, ids[1]);
  }
  assert.equal(state.matchedPairs, 6);
  assert.equal(isGameComplete(state), true);
  assert.equal(state.complete, true);
  assert.equal(state.moves, 6);
  assert.equal(state.streak, 6);
  assert.equal(state.maxStreak, 6);
});

check('isGameComplete is false on a fresh or partial board', () => {
  assert.equal(isGameComplete(createDeck(6, 7)), false);
  let state = createDeck(6, 7);
  const [a, b] = findPair(state);
  state = flipCard(state, a);
  state = flipCard(state, b);
  assert.equal(isGameComplete(state), false);
});

/* ------------------------------------------------------------------ */
/* Scoring + helpers.                                                  */
/* ------------------------------------------------------------------ */
check('calculateScore: perfect play scores 100 with 3 stars', () => {
  const { score, stars } = calculateScore({ moves: 8, pairCount: 8, elapsedSec: 30, maxStreak: 8 });
  assert.equal(score, 100);
  assert.equal(stars, 3);
});

check('calculateScore: sloppy play scores lower with fewer stars', () => {
  const good = calculateScore({ moves: 10, pairCount: 8, elapsedSec: 60, maxStreak: 5 });
  const bad = calculateScore({ moves: 40, pairCount: 8, elapsedSec: 600, maxStreak: 1 });
  assert.ok(good.score > bad.score);
  assert.ok(good.stars >= bad.stars);
  assert.equal(bad.stars, 1);
  assert.ok(bad.score >= 0 && bad.score <= 100);
});

check('calculateScore never leaves 0–100 or 1–3 stars', () => {
  for (const input of [
    { moves: 1, pairCount: 8, elapsedSec: 1, maxStreak: 8 },
    { moves: 500, pairCount: 8, elapsedSec: 9999, maxStreak: 0 },
    { moves: 8, pairCount: 8, elapsedSec: 0, maxStreak: 0 },
  ]) {
    const { score, stars } = calculateScore(input);
    assert.ok(score >= 0 && score <= 100, `score ${score} out of range`);
    assert.ok(stars >= 1 && stars <= 3, `stars ${stars} out of range`);
  }
});

check('formatMMSS formats minutes and seconds', () => {
  assert.equal(formatMMSS(0), '00:00');
  assert.equal(formatMMSS(65), '01:05');
  assert.equal(formatMMSS(600), '10:00');
});

check('betterRecord keeps the lower-moves record, ties broken by time', () => {
  assert.deepEqual(betterRecord(null, { moves: 10, seconds: 45 }), { moves: 10, seconds: 45 });
  assert.deepEqual(betterRecord({ moves: 12, seconds: 30 }, { moves: 10, seconds: 90 }), { moves: 10, seconds: 90 });
  assert.deepEqual(betterRecord({ moves: 10, seconds: 90 }, { moves: 12, seconds: 30 }), { moves: 10, seconds: 90 });
  assert.deepEqual(betterRecord({ moves: 10, seconds: 90 }, { moves: 10, seconds: 40 }), { moves: 10, seconds: 40 });
  assert.deepEqual(betterRecord({ moves: 10, seconds: 40 }, { moves: 10, seconds: 90 }), { moves: 10, seconds: 40 });
});

check('MISMATCH_DELAY_MS is 650 and 12 glyphs exist', () => {
  assert.equal(MISMATCH_DELAY_MS, 650);
  assert.equal(GLYPH_IDS.length, 12);
  assert.equal(new Set(GLYPH_IDS).size, 12);
});

console.log(`\n${passed} tests passed.`);
