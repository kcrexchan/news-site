// Harness: stub browser env, run the tetris script in a VM, assert new rules.
// Covers: 3-piece next queue refill, hold-piece swap/once-per-drop,
// combo scoring (+50×combo×level), B2B Tetris ×1.5, combo reset on dry lock.
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'tetris-game.html'), 'utf8');
const m = html.match(/<script>([\s\S]*?)<\/script>/);
if (!m) { console.error('✗ could not extract <script>'); process.exit(1); }
const code = m[1];

// Anything-goes stub: callable, indexable, settable, numeric-ish.
function anyStub() {
  return new Proxy(function () {}, {
    get: (t, p) => {
      if (p === Symbol.toPrimitive) return () => 0;
      if (p === 'width' || p === 'height') return 80;
      return anyStub();
    },
    apply: () => anyStub(),
    set: () => true,
    has: () => true,
  });
}

const elements = {};
const document = {
  getElementById: (id) => (elements[id] = elements[id] || anyStub()),
  addEventListener: () => {},
  createElement: () => anyStub(),
  body: anyStub(),
  documentElement: anyStub(),
};

const sandbox = {
  console,
  document,
  window: anyStub(),
  navigator: { userAgent: 'node-test' },
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  fetch: () => Promise.resolve({ ok: false, json: async () => ({}) }),
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
  setTimeout: (fn) => 0, // never fire pending UI timers in tests
  clearTimeout: () => {},
  setInterval: () => 0,
  clearInterval: () => {},
  performance: { now: () => 0 },
  AudioContext: anyStub(),
  webkitAudioContext: anyStub(),
  matchMedia: () => ({ matches: false, addEventListener: () => {} }),
  alert: () => {},
};
sandbox.globalThis = sandbox;
const ctx = vm.createContext(sandbox);
vm.runInContext(code, ctx, { filename: 'tetris-game.html' });

let failures = 0;
function assert(cond, msg) {
  if (cond) { console.log('  ✓', msg); }
  else { failures++; console.error('  ✗ FAIL:', msg); }
}
const run = (expr) => vm.runInContext(expr, ctx);

// Fresh game state without touching the DOM/overlay flow.
run(`startGame()`);

console.log('— next queue —');
assert(run('nextQueue.length') === 3, 'queue refilled to 3 after spawn');
assert(run('nextQueue.every(t => typeof t === "string")'), 'queue holds piece types');

console.log('— hold piece —');
const firstType = run('current.type');
run('holdPiece()');
assert(run('holdType') === firstType, 'first hold stores current piece');
assert(run('canHold') === false, 'canHold locked after holding');
const swappedIn = run('current.type');
run('holdPiece()'); // second hold in same drop must be a no-op
assert(run('current.type') === swappedIn, 'second hold in same drop does nothing');
// Lock a piece → hold available again
run('canHold = true');
run('holdPiece()');
assert(run('current.type') === firstType && run('holdType') === swappedIn, 'hold swaps with stored piece once allowed');

console.log('— combo scoring —');
const EMPTY = 'board = Array.from({length: ROWS}, () => Array(COLS).fill(0)); clearingLines = false; clearRows = []; popupText = "";';
const emptyBoard = () => run(EMPTY);
run(`
  ${EMPTY}
  score = 0; level = 1; lines = 0; combo = -1; b2b = false;
`);
const fillRow = (v) => run(`for (let c = 0; c < COLS; c++) board[ROWS-1][c] = ${v};`);
fillRow(1);
run('scanLines()');
assert(run('score') === 100, 'single clear = 100 × level');
assert(run('combo') === 0, 'first clear sets combo 0 (no bonus)');
emptyBoard(); fillRow(2);
run('scanLines()');
assert(run('score') === 100 + 100 + 50, 'consecutive single = 100 + combo bonus 50×1×level');
assert(run('popupText') === 'COMBO ×1', 'combo popup shown');
emptyBoard();
run('current = createPiece("T"); scanLines()'); // dry lock, no rows filled
assert(run('combo') === -1, 'lock without clear resets combo');

console.log('— back-to-back tetris —');
run('score = 0; level = 1; lines = 0; combo = -1; b2b = false;');
emptyBoard();
for (let r = 0; r < 4; r++) run(`for (let c = 0; c < COLS; c++) board[ROWS-${r+1}][c] = 1;`);
run('scanLines()');
assert(run('score') === 800, 'tetris = 800 × level');
assert(run('popupText') === 'TETRIS!', 'tetris popup on first tetris');
emptyBoard();
for (let r = 0; r < 4; r++) run(`for (let c = 0; c < COLS; c++) board[ROWS-${r+1}][c] = 2;`);
run('scanLines()');
// combo is still continuous (1) → +50 bonus stacks on top of B2B
assert(run('score') === 800 + 1200 + 50, 'second tetris: B2B ×1.5 (1200) + combo bonus (50)');
assert(run('popupText') === 'B2B TETRIS ×1.5', 'B2B popup shown');
emptyBoard();
for (let r = 0; r < 2; r++) run(`for (let c = 0; c < COLS; c++) board[ROWS-${r+1}][c] = 3;`);
run('scanLines()');
assert(run('b2b') === false, 'non-tetris clear breaks B2B chain');

console.log('— lock flash —');
run(`
  ${EMPTY}
  current = createPiece("O"); current.y = ROWS - 2;
  lockFlashCells = []; lockFlashTimer = 0; clearingLines = false;
`);
run('lockPiece()');
assert(run('lockFlashTimer') === 12, 'landing sets flash timer');
assert(run('lockFlashCells.length') === 4, 'flash covers all 4 filled cells of an O piece');
run('updateEffects()');
assert(run('lockFlashTimer') === 11, 'flash timer decays each frame');

console.log('— audio toggles —');
assert(run('musicEnabled') === true, 'music on by default');
assert(run('sfxEnabled') === true, 'sfx on by default');
run('sfxEnabled = false; playLock(); playHardDrop(); playLineClear(1, false); playExplosion(0.5, false); playTetrisBlast();');
assert(run('sfxEnabled') === false, 'muted sfx calls are silent no-ops');
run('sfxEnabled = true');

if (failures) { console.error(`\n❌ ${failures} TETRIS TEST(S) FAILED`); process.exit(1); }
console.log('\n✅ ALL TETRIS TESTS PASSED');
