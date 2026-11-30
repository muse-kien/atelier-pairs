import {
  createDeck,
  flipCard,
  resolveMismatch,
  calculateScore,
  isGameComplete,
  formatMMSS,
  betterRecord,
  MISMATCH_DELAY_MS,
} from './logic.js';

/* 12 crisp monochrome geometric glyphs, drawn as inline SVG. */
const GLYPHS = {
  circle: '<circle cx="24" cy="24" r="14"/>',
  square: '<rect x="11" y="11" width="26" height="26"/>',
  triangle: '<polygon points="24,9 39,37 9,37"/>',
  diamond: '<polygon points="24,8 40,24 24,40 8,24"/>',
  star: '<polygon points="24,7 29,19 42,19 31.5,27 35,40 24,32 13,40 16.5,27 6,19 19,19"/>',
  hexagon: '<polygon points="24,7 38,15.5 38,32.5 24,41 10,32.5 10,15.5"/>',
  cross: '<path d="M24 10v28M10 24h28"/>',
  crescent: '<path d="M30 8a16 16 0 1 0 0 32 13 13 0 1 1 0-32z"/>',
  heart: '<path d="M24 40C12 30 8 22 10 16c1.5-4.5 8-6 11-2 1.5 2 3 4 3 4s1.5-2 3-4c3-4 9.5-2.5 11 2 2 6-2 14-14 24z"/>',
  pentagon: '<polygon points="24,7 40,19 34,39 14,39 8,19"/>',
  ring: '<circle cx="24" cy="24" r="14" stroke-width="5"/>',
  bolt: '<polygon points="27,6 14,27 22,27 20,42 35,20 26,20"/>',
};

const BOARD_COLUMNS = { 6: 4, 8: 4, 12: 6 };
const BEST_KEY = (pairCount) => `atelier-pairs-best-${pairCount}`;

const boardEl = document.getElementById('board');
const hudTime = document.getElementById('hud-time');
const hudMoves = document.getElementById('hud-moves');
const hudStreak = document.getElementById('hud-streak');
const hudProgress = document.getElementById('hud-progress');
const bestLine = document.getElementById('best-line');
const announcer = document.getElementById('announcer');
const victoryEl = document.getElementById('victory');

let state = null;
let pairCount = 8;
let timerId = null;
let startedAt = null;
let elapsedSec = 0;
let inputLocked = false;
let mismatchTimer = null;

function loadBest() {
  try {
    const raw = localStorage.getItem(BEST_KEY(pairCount));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveBest(record) {
  try {
    localStorage.setItem(BEST_KEY(pairCount), JSON.stringify(record));
  } catch {
    /* storage unavailable (private mode) — game still works */
  }
}

function startTimer() {
  stopTimer();
  startedAt = Date.now();
  elapsedSec = 0;
  timerId = setInterval(() => {
    elapsedSec = Math.floor((Date.now() - startedAt) / 1000);
    hudTime.textContent = formatMMSS(elapsedSec);
  }, 250);
}

function stopTimer() {
  if (timerId !== null) clearInterval(timerId);
  timerId = null;
}

function newGame() {
  clearTimeout(mismatchTimer);
  inputLocked = false;
  state = createDeck(pairCount);
  elapsedSec = 0;
  hudTime.textContent = '00:00';
  stopTimer();
  victoryEl.hidden = true;
  renderBoard();
  updateHud();
  updateBestLine();
  announce(`New ${pairCount}-pair board. ${state.deck.length} cards, all face down.`);
}

function colsFor(pairs) {
  return BOARD_COLUMNS[pairs] ?? 4;
}

function renderBoard() {
  boardEl.className = `board cols-${colsFor(pairCount)}`;
  boardEl.innerHTML = '';
  state.deck.forEach((card, index) => {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'card';
    button.dataset.cardId = card.id;
    button.dataset.index = String(index);
    button.setAttribute('aria-label', `Card ${index + 1} of ${state.deck.length}`);
    button.innerHTML =
      `<span class="card-inner">` +
      `<span class="card-face card-back"><span class="dot"></span></span>` +
      `<span class="card-face card-front"><svg viewBox="0 0 48 48" aria-hidden="true">${GLYPHS[card.glyphId]}</svg></span>` +
      `</span>`;
    button.addEventListener('click', () => onFlip(card.id));
    li.append(button);
    boardEl.append(li);
  });
}

function syncCardDom() {
  for (const card of state.deck) {
    const el = boardEl.querySelector(`[data-card-id="${card.id}"]`);
    if (!el) continue;
    el.classList.toggle('is-flipped', card.state !== 'hidden');
    el.classList.toggle('is-matched', card.state === 'matched');
    el.disabled = card.state === 'matched' || inputLocked;
    el.setAttribute(
      'aria-label',
      card.state === 'matched'
        ? `Matched ${card.glyphId} card`
        : card.state === 'revealed'
          ? `Revealed ${card.glyphId} card`
          : `Face-down card`,
    );
  }
}

function updateHud() {
  hudMoves.textContent = String(state.moves);
  hudStreak.textContent = `×${state.streak}`;
  hudProgress.textContent = `${state.matchedPairs} / ${state.pairCount}`;
}

function updateBestLine() {
  const best = loadBest();
  bestLine.innerHTML = best
    ? `Best for this board: <strong>${best.moves} moves</strong> in <strong>${formatMMSS(best.seconds)}</strong>.`
    : 'No best record yet for this board size.';
}

function announce(message) {
  announcer.textContent = message;
}

function onFlip(cardId) {
  if (inputLocked || !state || state.complete) return;
  if (state.moves === 0 && state.pending.length === 0) startTimer();
  const beforePending = state.pending.length;
  const next = flipCard(state, cardId);
  if (next === state) return; // ignored flip (matched / revealed / locked)
  state = next;
  syncCardDom();
  updateHud();

  if (state.pending.length === 2) {
    // Mismatch: lock input for the reveal delay, then flip back.
    inputLocked = true;
    syncCardDom();
    announce('No match. Cards flip back.');
    mismatchTimer = setTimeout(() => {
      state = resolveMismatch(state);
      inputLocked = false;
      syncCardDom();
      updateHud();
    }, MISMATCH_DELAY_MS);
  } else if (beforePending === 0 && state.pending.length === 1) {
    announce('Card revealed.');
  }

  if (isGameComplete(state)) {
    stopTimer();
    finishGame();
  }
}

function finishGame() {
  const { score, stars } = calculateScore({
    moves: state.moves,
    pairCount: state.pairCount,
    elapsedSec,
    maxStreak: state.maxStreak,
  });
  const record = { moves: state.moves, seconds: elapsedSec };
  const prevBest = loadBest();
  const best = betterRecord(prevBest, record);
  const isNewBest = best === record && prevBest !== record;
  if (isNewBest) saveBest(best);

  document.getElementById('victory-stars').textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
  document.getElementById('victory-stars').setAttribute('aria-label', `${stars} out of 3 stars`);
  document.getElementById('victory-score').textContent = String(score);
  document.getElementById('victory-moves').textContent = String(state.moves);
  document.getElementById('victory-time').textContent = formatMMSS(elapsedSec);
  document.getElementById('victory-streak').textContent = `×${state.maxStreak}`;
  document.getElementById('victory-best').hidden = !isNewBest;
  victoryEl.hidden = false;
  updateBestLine();
  announce(`Board complete in ${state.moves} moves and ${formatMMSS(elapsedSec)}. Score ${score}, ${stars} stars.`);
  document.getElementById('play-again').focus();
}

/* Difficulty tabs + New game */
document.querySelectorAll('.difficulty-tabs button').forEach((button) => {
  button.addEventListener('click', () => {
    pairCount = Number(button.dataset.pairs);
    document.querySelectorAll('.difficulty-tabs button').forEach((b) =>
      b.setAttribute('aria-pressed', String(b === button)),
    );
    newGame();
  });
});
document.getElementById('new-game').addEventListener('click', newGame);
document.getElementById('play-again').addEventListener('click', newGame);

/* Keyboard navigation: arrows move focus, Enter/Space flips. */
boardEl.addEventListener('keydown', (event) => {
  const current = document.activeElement;
  if (!current || !current.classList.contains('card')) return;
  const index = Number(current.dataset.index);
  const cols = colsFor(pairCount);
  const total = state.deck.length;
  let target = null;
  if (event.key === 'ArrowRight') target = (index + 1) % total;
  else if (event.key === 'ArrowLeft') target = (index - 1 + total) % total;
  else if (event.key === 'ArrowDown') target = (index + cols) % total;
  else if (event.key === 'ArrowUp') target = (index - cols + total) % total;
  else return; // Enter/Space are handled natively by the button click.
  event.preventDefault();
  const next = boardEl.querySelector(`[data-index="${target}"]`);
  if (next) next.focus();
});

newGame();
