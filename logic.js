/* atelier-pairs — pure logic. Shared by the browser UI (classic script, exposes window.AtelierPairs) and the Node tests (CommonJS require). No dependencies. */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.AtelierPairs = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

/**
 * atelier-pairs — pure game logic for the memory-card matching game.
 *
 * No DOM, no timers, no storage here: every function is a pure
 * function of its inputs so the rules can be unit-tested in Node.
 * The browser UI in app.js renders whatever this module returns.
 */

/** Geometric glyph ids available for decks (12 distinct glyphs). */
const GLYPH_IDS = [
  'circle',
  'square',
  'triangle',
  'diamond',
  'star',
  'hexagon',
  'cross',
  'crescent',
  'heart',
  'pentagon',
  'ring',
  'bolt',
];

/** Mismatch reveal delay (ms) the UI honours while input is locked. */
const MISMATCH_DELAY_MS = 650;

/**
 * Deterministic PRNG (mulberry32). Same seed -> same sequence, so an
 * identical board can be replayed or unit-tested reliably.
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Build a fresh game state for `pairCount` pairs.
 *
 * @param {number} pairCount number of pairs (6, 8 or 12)
 * @param {number} [seed] when provided, the shuffle is deterministic
 * @returns {object} game state
 */
function createDeck(pairCount, seed) {
  if (!Number.isInteger(pairCount) || pairCount < 1 || pairCount > GLYPH_IDS.length) {
    throw new RangeError(`pairCount must be an integer between 1 and ${GLYPH_IDS.length}`);
  }
  const rand = seed === undefined ? Math.random : mulberry32(seed);
  // Pick the first `pairCount` glyphs, two cards each, then Fisher-Yates.
  const glyphs = GLYPH_IDS.slice(0, pairCount);
  const deck = [];
  for (const glyphId of glyphs) {
    deck.push({ id: `${glyphId}-a`, glyphId, state: 'hidden' });
    deck.push({ id: `${glyphId}-b`, glyphId, state: 'hidden' });
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return {
    deck,
    pairCount,
    moves: 0,
    streak: 0,
    maxStreak: 0,
    matchedPairs: 0,
    /** ids of the two currently revealed, not-yet-resolved cards */
    pending: [],
    startedAtMs: null,
    elapsedSec: 0,
    complete: false,
  };
}

/**
 * Pure reducer: flip one card.
 *
 * Ignores clicks on matched / already-revealed cards and any flip while
 * two cards are pending resolution. Revealing the 2nd card of a pair
 * counts one move and evaluates the match immediately.
 *
 * @param {object} gameState
 * @param {string} cardId
 * @returns {object} new game state (input is never mutated)
 */
function flipCard(gameState, cardId) {
  const card = gameState.deck.find((c) => c.id === cardId);
  if (!card) return gameState;
  if (card.state !== 'hidden') return gameState;
  if (gameState.pending.length >= 2) return gameState;
  if (gameState.complete) return gameState;

  const deck = gameState.deck.map((c) =>
    c.id === cardId ? { ...c, state: 'revealed' } : c,
  );
  const pending = [...gameState.pending, cardId];

  let next = { ...gameState, deck, pending };
  if (pending.length === 2) {
    next = { ...next, moves: gameState.moves + 1 };
    const [firstId, secondId] = pending;
    const first = gameState.deck.find((c) => c.id === firstId);
    const second = card;
    if (first.glyphId === second.glyphId) {
      const matchedDeck = deck.map((c) =>
        c.id === firstId || c.id === secondId ? { ...c, state: 'matched' } : c,
      );
      const streak = gameState.streak + 1;
      const matchedPairs = gameState.matchedPairs + 1;
      next = {
        ...next,
        deck: matchedDeck,
        pending: [],
        streak,
        maxStreak: Math.max(gameState.maxStreak, streak),
        matchedPairs,
        complete: matchedPairs === gameState.pairCount,
      };
    }
    // Mismatch: cards stay 'revealed' in `pending` until the UI calls
    // resolveMismatch() after the 650 ms reveal delay.
  }
  return next;
}

/**
 * Flip the two non-matching open cards back to 'hidden' and reset the
 * combo streak to 0. No-op when nothing is pending.
 *
 * @param {object} gameState
 * @returns {object} new game state
 */
function resolveMismatch(gameState) {
  if (gameState.pending.length !== 2) return gameState;
  const pendingSet = new Set(gameState.pending);
  return {
    ...gameState,
    deck: gameState.deck.map((c) =>
      pendingSet.has(c.id) ? { ...c, state: 'hidden' } : c,
    ),
    pending: [],
    streak: 0,
  };
}

/**
 * Move-efficiency score for a finished (or in-progress) game.
 *
 * - Base: perfect play needs exactly `pairCount` moves; every extra
 *   move costs efficiency.
 * - Time: the par time is 12 s per pair; slower play scales the score
 *   down, never below the floor.
 * - Streak: the best combo streak adds a bonus of up to 10 points.
 *
 * @param {{moves:number, pairCount:number, elapsedSec:number, maxStreak:number}} input
 * @returns {{score:number, stars:1|2|3}} score 0–100, stars 1–3
 */
function calculateScore({ moves, pairCount, elapsedSec, maxStreak }) {
  const safeMoves = Math.max(moves, pairCount);
  const moveEfficiency = pairCount / safeMoves; // 1.0 for perfect play
  const parSec = pairCount * 12;
  const timeFactor = Math.max(0.35, Math.min(1, parSec / Math.max(elapsedSec, 1)));
  const streakBonus = Math.min(10, (maxStreak / Math.max(pairCount, 1)) * 10);
  const score = Math.round(
    Math.min(100, Math.max(0, moveEfficiency * 70 * timeFactor + 20 * timeFactor + streakBonus)),
  );
  const stars = score >= 85 ? 3 : score >= 65 ? 2 : 1;
  return { score, stars };
}

/**
 * True iff every card has state 'matched'.
 *
 * @param {object} gameState
 * @returns {boolean}
 */
function isGameComplete(gameState) {
  return gameState.deck.length > 0 && gameState.deck.every((c) => c.state === 'matched');
}

/** Format seconds as mm:ss. */
function formatMMSS(totalSec) {
  const s = Math.max(0, Math.floor(totalSec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Pick the better of two best-records for a board size. Lower moves
 * wins; on a tie, the faster time wins. `null` means "no record yet".
 * Used by the UI when persisting the localStorage leaderboard.
 *
 * @param {{moves:number, seconds:number}|null} prev
 * @param {{moves:number, seconds:number}} next
 * @returns {{moves:number, seconds:number}}
 */
function betterRecord(prev, next) {
  if (!prev) return next;
  if (next.moves < prev.moves) return next;
  if (next.moves > prev.moves) return prev;
  return next.seconds < prev.seconds ? next : prev;
}

  return { GLYPH_IDS, MISMATCH_DELAY_MS, mulberry32, createDeck, flipCard, resolveMismatch, calculateScore, isGameComplete, formatMMSS, betterRecord };
});
