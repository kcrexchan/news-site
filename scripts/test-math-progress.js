// Player progress for Frog Hop Math: validation, saving, and the summary for parents.
//   node scripts/test-math-progress.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const test = require('node:test');
const L = require('../lib/math-progress.js');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'math-game.html'), 'utf8');
const K = require('../lib/math-key.js');
const sandbox = {};
vm.runInNewContext(html.match(/<script id="logic">([\s\S]*?)<\/script>/)[1] + '\nthis.M = FrogMath;', sandbox);
const M = sandbox.M;
const plain = (v) => JSON.parse(JSON.stringify(v));

const PLAYERS = [{ id: 'ann', name: 'Ann', grade: 4 }, { id: 'bo', name: 'Bo', grade: 6 }];
function bucket(files = { 'math/players.json': JSON.stringify(PLAYERS) }) {
  return { files,
    get: async (k) => (k in files ? { text: async () => files[k] } : null),
    put: async (k, v) => { await new Promise((r) => setTimeout(r, 1)); files[k] = v; } };
}
// Behaves like R2: etags change on every write, and a failed condition returns null.
function r2() {
  const files = { 'math/players.json': { body: JSON.stringify(PLAYERS), etag: 'p' } };
  let n = 0;
  const wait = () => new Promise((r) => setTimeout(r, Math.random() * 3));
  return { files, conflicts: 0,
    async get(k) { await wait(); const f = files[k]; return f ? { text: async () => f.body, etag: f.etag } : null; },
    async put(k, body, { onlyIf } = {}) {
      await wait();
      const now = files[k];
      if (onlyIf instanceof Headers ? now : onlyIf && (!now || now.etag !== onlyIf.etagMatches)) { this.conflicts++; return null; }
      return (files[k] = { body, etag: 'e' + ++n });
    } };
}
const NOW = Date.parse('2027-01-02T20:00:00Z');
const round = (over) => ({ player: 'ann', id: 'round00001', at: NOW - 1000, grade: 4, topic: 'multiply',
  results: [true], hints: 0, missed: [], ...over });
const rejects = (b, r) => assert.rejects(L.saveRound(b, r, NOW), (e) => e.status === 400);

test('topics match the game', () => {
  assert.deepStrictEqual(L.TOPICS, plain(Object.fromEntries(Object.entries(M.SKILLS).map(([id, s]) => [id, { grade: s.grade, name: s.name }]))));
});

test('players come from storage; no file means no players', async () => {
  assert.deepStrictEqual(await L.listPlayers(bucket()), PLAYERS);
  assert.deepStrictEqual(await L.listPlayers(bucket({})), []);
  const bad = [{ id: '../x', name: 'X', grade: 4 }, { id: 'ok', name: '', grade: 4 }, { id: 'ok', name: 'Ok', grade: 3 }, null, PLAYERS[0]];
  assert.deepStrictEqual(await L.listPlayers(bucket({ 'math/players.json': JSON.stringify(bad) })), [PLAYERS[0]]);
});

test('a round grows as questions are answered and repeats change nothing', async () => {
  const b = bucket();
  await L.saveRound(b, round(), NOW);
  await L.saveRound(b, round({ results: [true, false], hints: 1 }), NOW);
  const before = b.files['math/log-ann.json'];
  await L.saveRound(b, round({ results: [true, false], hints: 1 }), NOW);
  await L.saveRound(b, round(), NOW);                            // an old copy arriving late
  assert.strictEqual(b.files['math/log-ann.json'], before);
  const doc = JSON.parse(before);
  assert.strictEqual(doc.rounds.length, 1);
  assert.deepStrictEqual(doc.rounds[0].results, [true, false]);
});

test('players do not share progress', async () => {
  const b = bucket();
  await L.saveRound(b, round(), NOW);
  assert.strictEqual((await L.readState(b, 'ann')).rounds.length, 1);
  assert.strictEqual((await L.readState(b, 'bo')).rounds.length, 0);
});

test('saves arriving together are all kept', async () => {
  const b = bucket();
  await Promise.all(Array.from({ length: 25 }, (_, i) => L.saveRound(b, round({ id: 'round000' + (10 + i) }), NOW)));
  assert.strictEqual((await L.readState(b, 'ann')).rounds.length, 25);
});

test('stars need a finished round and never go down', async () => {
  const b = bucket(), ten = (n) => Array.from({ length: 10 }, (_, i) => i < n);
  await L.saveRound(b, round({ results: ten(9).slice(0, 9) }), NOW);
  assert.strictEqual((await L.readState(b, 'ann')).stars.multiply, undefined);
  await L.saveRound(b, round({ results: ten(9) }), NOW);
  await L.saveRound(b, round({ id: 'round00002', results: ten(2) }), NOW);
  assert.strictEqual((await L.readState(b, 'ann')).stars.multiply, 3);
  for (let n = 0; n <= 10; n++) assert.strictEqual(L.starsFor(n), M.starsFor(n));
});

test('bad input is refused and nothing is written', async () => {
  const b = bucket();
  for (const bad of [null, 'x', [], round({ player: 'zed' }), round({ player: '../ann' }), round({ id: 'x' }), round({ id: '__proto__' }),
    round({ grade: 5 }), round({ grade: '4' }), round({ topic: 'constructor' }), round({ results: [] }), round({ results: [1] }),
    round({ results: Array(11).fill(true) }), round({ hints: -1 }), round({ hints: 999 }), round({ missed: 'x' }),
    round({ missed: [{ id: 'slope', p: [1], ask: 'x' }] }), round({ missed: [{ id: 'multiply', p: ['a'], ask: 'x' }] }),
    round({ missed: [{ id: 'multiply', p: [1], ask: 'x'.repeat(200) }] }),
    round({ missed: Array(21).fill({ id: 'multiply', p: [12, 3], ask: 'x' }) })]) await rejects(b, bad);
  assert.deepStrictEqual(Object.keys(b.files), ['math/players.json']);
});

test('an impossible time falls back to the server clock', async () => {
  const b = bucket();
  await L.saveRound(b, round({ id: 'round00001', at: NOW + 9e9 }), NOW);
  await L.saveRound(b, round({ id: 'round00002', at: 'x' }), NOW);
  await L.saveRound(b, round({ id: 'round00003', at: NOW - 864e5 }), NOW);
  assert.deepStrictEqual((await L.readState(b, 'ann')).rounds.map((r) => r.at), [NOW, NOW, NOW - 864e5]);
});

test('a damaged log is reported and never overwritten', async () => {
  const b = bucket({ 'math/players.json': JSON.stringify(PLAYERS), 'math/log-ann.json': '{"rounds":[' });
  await assert.rejects(L.saveRound(b, round(), NOW), (e) => !e.status);
  assert.strictEqual(b.files['math/log-ann.json'], '{"rounds":[');
  await L.saveRound(b, round({ player: 'bo', grade: 6, topic: 'ratios' }), NOW);   // one failure does not block the next save
});

test('what the game sends is accepted, and comes back as a usable save', async () => {
  const b = bucket();
  for (const g of M.GRADES) for (const topic of [...M.skillsOf(g), 'mix']) {
    const r = M.newRound(g, topic, [], Math.random);
    M.hint(r); M.hint(r);
    M.hop(r, M.build(M.current(r)).answer);
    const rec = plain(M.record(r));
    assert.deepStrictEqual([rec.results, rec.hints, rec.missed.length], [[false], 2, 1]);
    await L.saveRound(b, { player: 'ann', id: 'game' + g + topic, at: NOW, ...rec }, NOW);
    const save = plain(M.readSave(JSON.stringify(await L.readState(b, 'ann'))));
    assert.deepStrictEqual(save.missed[M.topicKey(g, topic)], plain(r.missed));
  }
});

test('the summary adds up', async () => {
  const b = bucket();
  await L.saveRound(b, round({ results: [true, true, false, true], hints: 2, missed: [{ id: 'multiply', p: [47, 6], ask: '47 × 6' }] }), NOW);
  await L.saveRound(b, round({ id: 'round00002', at: NOW, results: Array(10).fill(true) }), NOW);
  await L.saveRound(b, round({ id: 'round00003', at: NOW - 5000, topic: 'mix', results: [false] }), NOW);
  const s = L.summarize(await L.readState(b, 'ann'));
  assert.deepStrictEqual([s.questions, s.firstTry, s.finished], [15, 13, 1]);
  const m = s.topics.find((t) => t.name === 'Multiply');
  assert.deepStrictEqual([m.questions, m.firstTry, m.stars, m.practice], [14, 13, 3, []]);
  assert.strictEqual(s.topics.length, 2);
  assert.deepStrictEqual(s.recent.map((r) => r.at), [NOW, NOW - 1000, NOW - 5000]);
});

test('two servers saving at once on R2 lose nothing', async () => {
  const b = r2(), other = { ...require('../lib/math-progress.js') };
  const unqueued = (r) => { globalThis.__mathSaves = undefined; return other.saveRound(b, r, NOW); };
  await Promise.all(Array.from({ length: 4 }, (_, i) => unqueued(round({ id: 'round0000' + i }))));
  assert(b.conflicts > 0, 'the test must create conflicts');
  assert.strictEqual((await L.readState(b, 'ann')).rounds.length, 4);
});

test('players can be replaced, but only with a valid list', async () => {
  const b = bucket({});
  await L.savePlayers(b, PLAYERS);
  assert.deepStrictEqual(await L.listPlayers(b), PLAYERS);
  for (const bad of [null, 'x', [{ id: 'A B', name: 'x', grade: 4 }], [PLAYERS[0], PLAYERS[0]], Array(21).fill(PLAYERS[0])]) {
    await assert.rejects(L.savePlayers(b, bad), (e) => e.status === 400);
  }
  assert.deepStrictEqual(await L.listPlayers(b), PLAYERS);
});

test('only the right family key is accepted', () => {
  const hash = require('crypto').createHash('sha256').update('k'.repeat(48)).digest('hex');
  assert.strictEqual(K.isFamilyKey('k'.repeat(48), hash), true);
  for (const bad of ['', undefined, null, 5, {}, ['k'.repeat(48)], 'k'.repeat(47), 'K'.repeat(48), hash]) assert.strictEqual(K.isFamilyKey(bad, hash), false);
  assert(/^[0-9a-f]{64}$/.test(K.KEY_HASH));
  assert.strictEqual(K.isFamilyKey(K.KEY_HASH), false);
});
