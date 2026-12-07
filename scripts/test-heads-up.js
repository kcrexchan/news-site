// Harness: stub browser env, run the heads-up script in a VM, assert fixes.
// Covers: word-list dedupe, whole-game clock, team scoreboard/results rendering,
// team play-again reset.
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'heads-up-game.html'), 'utf8');
const m = html.match(/<script>([\s\S]*?)<\/script>/);
if (!m) { console.error('✗ could not extract <script>'); process.exit(1); }
const code = m[1];

// Anything-goes stub: callable, indexable, settable (set props recorded for asserts).
function anyStub() {
  const store = {};
  return new Proxy(function () {}, {
    get: (t, p) => {
      if (p === Symbol.toPrimitive) return () => 0;
      if (p in store) return store[p];
      if (p === 'width' || p === 'height') return 80;
      return anyStub();
    },
    apply: () => anyStub(),
    set: (t, p, v) => { store[p] = v; return true; },
    has: () => true,
  });
}

const elements = {};
const document = {
  getElementById: (id) => (elements[id] = elements[id] || anyStub()),
  querySelector: () => anyStub(),
  querySelectorAll: () => anyStub(),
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
  setTimeout: (fn) => 0, // never fire pending UI timers in tests
  clearTimeout: () => {},
  setInterval: () => 0,
  clearInterval: () => {},
};
sandbox.globalThis = sandbox;
const ctx = vm.createContext(sandbox);
vm.runInContext(code, ctx, { filename: 'heads-up-game.html' });

let failures = 0;
function assert(cond, msg) {
  if (cond) { console.log('  ✓', msg); }
  else { failures++; console.error('  ✗ FAIL:', msg); }
}
const run = (expr) => vm.runInContext(expr, ctx);

console.log('— word lists —');
assert(run('Object.values(CATEGORIES).every(c => new Set(c.words).size === c.words.length && new Set(c.wordsZh).size === c.wordsZh.length)'),
  'every category word list is duplicate-free');

run(`selectedCategories = ['Movies', 'Music']; lang = 'en'; headMode = false; teamsMode = false; beginRound();`);
assert(run('new Set(gameWords.map(w => w.word)).size === gameWords.length'), 'round pool has no repeated words');
assert(run('gameWords.length') === 20, 'round capped at 20 words');

console.log('— whole-game clock —');
const t0 = run('gameStartTime');
run('startTimer()');
assert(run('gameStartTime') === t0, 'startTimer does not reset the game clock');

console.log('— team mode —');
run(`
  teamsMode = true;
  teams = [
    { name: 'Reds', color: '#f00', score: 0, correct: 0, skipped: 0, results: [] },
    { name: 'Blues', color: '#00f', score: 0, correct: 0, skipped: 0, results: [] },
  ];
  currentTeamIdx = 0;
  beginRound();
  score = 5; correctCount = 5; skippedCount = 2;
  results = [{ word: 'x', correct: true }];
  endGame();
`);
assert(run('currentTeamIdx') === 1, 'first team turn advances rotation');
run('score = 3; correctCount = 3; skippedCount = 1; results = []; endGame();');
assert(run('currentTeamIdx') === 2, 'second team turn ends the match');
const lbHtml = elements['leaderboardList'].innerHTML;
assert(typeof lbHtml === 'string' && lbHtml.includes('rank-1') && lbHtml.includes('Reds'),
  'team results render (no t() shadowing crash) with rank styling');
assert(run('teams[0].score') === 5 && run('teams[1].score') === 3, 'team scores recorded');

console.log('— team play again —');
run('playAgain()');
assert(run('currentTeamIdx') === 0, 'play again restarts at first team');
assert(run('teams.every(x => x.score === 0 && x.correct === 0 && x.skipped === 0)'), 'play again zeroes team stats');
run('teamsMode = false; playAgain();');
assert(true, 'solo play again does not throw');

if (failures) { console.error(`\n❌ ${failures} HEADS-UP TEST(S) FAILED`); process.exit(1); }
console.log('\n✅ ALL HEADS-UP TESTS PASSED');