// Rules of Frog Hop Math. Runs the page's own #logic script, no browser needed.
//   node scripts/test-math.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const test = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'math-game.html'), 'utf8');
const source = html.match(/<script id="logic">([\s\S]*?)<\/script>/);
assert(source, 'math-game.html must contain <script id="logic">');
const sandbox = {};
vm.runInNewContext(source[1] + '\nthis.M = FrogMath;', sandbox);
const M = sandbox.M;
const plain = (v) => JSON.parse(JSON.stringify(v));

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Works the answer out from the text the player sees, without using the game's own maths.
function num(s) {
  const m = s.replace(/−/g, '-').match(/^(-?[\d.]+)(?:\/(\d+))?$/);
  assert(m, 'not a number: ' + s);
  return Number(m[1]) / Number(m[2] || 1);
}
function solves(ask, shown) {
  const s = ask.replace(/−/g, '-').replace(/×/g, '*').replace(/÷/g, '/'), v = num(shown);
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const calc = (e) => vm.runInNewContext(e.replace(/(\d+)\/(\d+)/g, '($1/$2)').replace(/(\d)x/g, '$1*x'), { x: v });
  let m;
  if ((m = s.match(/^(\d+)% of (\d+)$/))) return near(v, m[1] * m[2] / 100);
  if ((m = s.match(/^(\d+) (increased|decreased) by (\d+)%$/))) return near(v, m[1] * (1 + (m[2][0] === 'i' ? 1 : -1) * m[3] / 100));
  if ((m = s.match(/^(\d+) : (\d+) = (\d+) : \?$/))) return near(m[1] / m[2], m[3] / v);
  if ((m = s.match(/^(\d+)\/(\d+) = \?\/(\d+)$/))) return near(m[1] / m[2], v / m[3]);
  if ((m = s.match(/^(.+), when x = (\d+)$/))) return near(vm.runInNewContext(m[1].replace(/(\d)x/, '$1*x'), { x: Number(m[2]) }), v);
  if ((m = s.match(/^Solve (.+) = (.+)$/))) return near(calc(m[1]), calc(m[2]));
  if ((m = s.match(/^Slope through \((-?\d+), (-?\d+)\) and \((-?\d+), (-?\d+)\)$/))) return near((m[4] - m[2]) / (m[3] - m[1]), v);
  if ((m = s.match(/legs (\d+) and (\d+)/))) return near(Math.hypot(m[1], m[2]), v);
  if ((m = s.match(/hypotenuse (\d+), one leg (\d+)/))) return near(Math.hypot(v, m[2]), Number(m[1]));
  if (s.includes('^')) {
    const [l, r] = s.replace(/\^/g, '**').split(' = ');
    return near(Math.log(vm.runInNewContext(l)), Math.log(vm.runInNewContext(r.replace('?', v))));
  }
  return near(calc(s), v);
}

function everyQuestion(check) {
  for (const id of Object.keys(M.SKILLS)) {
    const rng = seeded(id.length * 31 + id.charCodeAt(0));
    for (let i = 0; i < 1500; i++) { const q = M.makeQuestion(id, rng); check(M.build(q), q, rng); }
  }
}

test('grades 4 to 8 each have four skills', () => {
  const count = {};
  Object.values(M.SKILLS).forEach((s) => { count[s.grade] = (count[s.grade] || 0) + 1; });
  assert.deepStrictEqual(count, { 4: 4, 5: 4, 6: 4, 7: 4, 8: 4 });
});

test('the marked answer really solves the question shown', () => {
  everyQuestion((b, q) => assert(solves(b.ask, b.answer), JSON.stringify([q, b.ask, b.answer])));
});

test('four choices with four different values, one of them the answer', () => {
  everyQuestion((b, q, rng) => {
    const c = plain(M.choicesFor(q, rng)), values = c.map((s) => num(s).toFixed(9));
    assert.strictEqual(c.length, 4);
    assert.strictEqual(new Set(values).size, 4, JSON.stringify([b.ask, c]));
    assert(c.includes(b.answer), JSON.stringify([b.ask, c]));
  });
});

test('fraction answers are in simplest form', () => {
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  everyQuestion((b) => {
    const m = b.answer.match(/(\d+)\/(\d+)/);
    if (m) assert(gcd(+m[1], +m[2]) === 1 && +m[2] > 1, b.ask + ' ' + b.answer);
  });
});

test('negative choices only appear from grade 7 on', () => {
  everyQuestion((b, q, rng) => {
    if (M.SKILLS[q.id].grade < 7) assert(plain(M.choicesFor(q, rng)).every((s) => num(s) > 0), b.ask);
  });
});

test('the last worked step ends with the answer', () => {
  everyQuestion((b) => {
    assert(b.steps.length >= 2 && b.steps.length <= 3, b.ask);
    const end = plain(b.steps).pop().replace(/\.$/, '');
    assert(end.endsWith(' ' + b.answer) || end.endsWith('^' + b.answer), b.ask + ' | ' + end + ' | ' + b.answer);
    assert(!/NaN|undefined/.test(b.steps.join() + b.ask));
  });
});

test('neither the position nor the size rank gives the answer away', () => {
  const pos = [0, 0, 0, 0], rank = [0, 0, 0, 0]; let runs = 0;
  everyQuestion((b, q, rng) => {
    const c = plain(M.choicesFor(q, rng)); runs++;
    pos[c.indexOf(b.answer)]++;
    rank[c.slice().sort((x, y) => num(x) - num(y)).indexOf(b.answer)]++;
  });
  pos.forEach((n) => assert(Math.abs(n / runs - 0.25) < 0.03, 'position ' + pos));
  rank.forEach((n) => assert(n / runs > 0.15 && n / runs < 0.4, 'rank ' + rank));
});

const wrongOne = (r) => M.hop(r, 'wrong');
const rightOne = (r) => M.hop(r, M.build(M.current(r)).answer);

test('a round has ten different questions from the chosen skill', () => {
  for (const id of Object.keys(M.SKILLS)) for (let s = 0; s < 40; s++) {
    const r = M.newRound(M.SKILLS[id].grade, id, [], seeded(s));
    assert.strictEqual(new Set(r.questions.map(M.keyOf)).size, 10, id);
    assert(r.questions.every((q) => q.id === id));
  }
});

test('a mixed round stays inside its grade', () => {
  for (let g = 4; g <= 8; g++) {
    const r = M.newRound(g, 'mix', [], seeded(g));
    assert(r.questions.every((q) => M.SKILLS[q.id].grade === g));
    assert(new Set(r.questions.map((q) => q.id)).size > 1);
  }
});

test('a wrong hop stays on the question and does not count as first try', () => {
  const r = M.newRound(5, 'mix', [], seeded(1));
  assert.strictEqual(wrongOne(r).correct, false);
  assert.strictEqual(r.index, 0);
  assert.strictEqual(rightOne(r).correct, true);
  assert.deepStrictEqual([r.index, r.firstTry], [1, 0]);
});

test('a missed question returns three hops later and is cleared once known', () => {
  const r = M.newRound(7, 'mix', [], seeded(2)), key = M.keyOf(M.current(r));
  wrongOne(r); wrongOne(r);
  assert.strictEqual(r.missed.length, 1);
  assert.strictEqual(M.keyOf(r.questions[3]), key);
  for (let i = 0; i < 4; i++) rightOne(r);
  assert.deepStrictEqual([r.missed.length, r.firstTry], [0, 3]);
});

test('a miss near the end carries into the next round', () => {
  const r = M.newRound(8, 'mix', [], seeded(3));
  for (let i = 0; i < 9; i++) rightOne(r);
  const key = M.keyOf(M.current(r));
  wrongOne(r);
  assert.strictEqual(rightOne(r).done, true);
  assert.strictEqual(r.firstTry, 9);
  const next = M.newRound(8, 'mix', r.missed, seeded(4));
  assert(next.questions.some((q) => M.keyOf(q) === key));
  assert.strictEqual(new Set(next.questions.map(M.keyOf)).size, 10);
});

test('every skill has a tip that explains the method without doing the sum', () => {
  everyQuestion((b, q) => {
    const tip = M.tipFor(q);
    assert(tip.length > 20 && !/=|NaN|undefined/.test(tip), b.ask + ' | ' + tip);
  });
});

test('the first hint is free', () => {
  const r = M.newRound(6, 'mix', [], seeded(7)), q = M.current(r);
  assert.deepStrictEqual(plain(M.hint(r)), [M.tipFor(q)]);
  rightOne(r);
  assert.deepStrictEqual([r.firstTry, r.missed.length, r.hints], [1, 0, 0]);
});

test('the second hint adds only the first step and brings the question back', () => {
  const r = M.newRound(6, 'mix', [], seeded(8)), q = M.current(r), key = M.keyOf(q);
  M.hint(r);
  const shown = [M.tipFor(q), M.build(q).steps[0]];
  assert.deepStrictEqual(plain(M.hint(r)), shown);
  assert.deepStrictEqual(plain(M.hint(r)), shown);
  assert.strictEqual(M.keyOf(r.questions[3]), key);
  rightOne(r);
  assert.deepStrictEqual([r.index, r.firstTry, r.missed.length], [1, 0, 1]);
  rightOne(r); rightOne(r); rightOne(r);
  assert.deepStrictEqual([r.firstTry, r.missed.length], [3, 0]);
});

test('hopping after the round ended changes nothing', () => {
  const r = M.newRound(4, 'mix', [], seeded(6));
  for (let i = 0; i < 10; i++) rightOne(r);
  const before = JSON.stringify(r);
  wrongOne(r);
  assert.deepStrictEqual(plain(M.hint(r)), []);
  assert.strictEqual(JSON.stringify(r), before);
});

test('saved progress survives a round trip', () => {
  const s = M.readSave(null), q = M.makeQuestion('slope', seeded(1));
  s.grade = 8; s.stars.slope = 3; s.missed.slope = [q]; s.missed.mix8 = [q];
  assert.deepStrictEqual(plain(M.readSave(JSON.stringify(s))), plain(s));
});

test('damaged saved progress falls back to safe values', () => {
  const fresh = plain(M.readSave(null));
  for (const raw of ['', '{', 'null', '[]', '7', '{"stars":null,"missed":3,"grade":99}']) {
    assert.deepStrictEqual(plain(M.readSave(raw)), fresh, raw);
  }
  const good = plain(M.makeQuestion('slope', seeded(1)));
  const s = plain(M.readSave(JSON.stringify({ stars: { slope: 9, powers: '3', ratios: 2 }, missed: {
    slope: [null, { id: 'nope', p: [] }, { id: 'constructor', p: [] }, { id: 'slope', p: [1] }, { id: 'slope', p: 'x' },
      { id: 'slope', p: [1, 1, 0, 0] }, { id: 'ratios', p: [2, 3, 4] }, good, good], mix4: [good] } })));
  assert.deepStrictEqual(s.missed.slope, [good]);
  assert.deepStrictEqual(s.missed.mix4, []);
  assert.deepStrictEqual([s.stars.slope, s.stars.powers, s.stars.ratios], [0, 0, 2]);
});
