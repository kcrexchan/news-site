// Progress log for Frog Hop Math players.
//
// Players live only in storage, never in this public repository:
//   math/players.json   [{ "id": "ann", "name": "Ann", "grade": 4 }]
//   math/log-<id>.json  { stars, missed, rounds }
//
// The game sends the whole round again after every question, so a repeated or late
// message is harmless and a round that was left early is still logged.

const TOPICS = {
multiply: { grade: 4, name: 'Multiply' },
  divide: { grade: 4, name: 'Divide' },
  fractions: { grade: 4, name: 'Fractions' },
  equal: { grade: 4, name: 'Equal fractions' },
  decimals: { grade: 5, name: 'Decimals + −' },
  timesdec: { grade: 5, name: 'Decimals ×' },
  unlike: { grade: 5, name: 'Fractions + −' },
  order: { grade: 5, name: 'Order of operations' },
  percent: { grade: 6, name: 'Percent' },
  ratios: { grade: 6, name: 'Ratios' },
  dividefr: { grade: 6, name: 'Divide fractions' },
  expressions: { grade: 6, name: 'Expressions' },
  integers: { grade: 7, name: 'Integers + −' },
  signs: { grade: 7, name: 'Integers × ÷' },
  equations: { grade: 7, name: 'Equations' },
  change: { grade: 7, name: 'Percent change' },
  powers: { grade: 8, name: 'Exponents' },
  slope: { grade: 8, name: 'Slope' },
  triangle: { grade: 8, name: 'Pythagoras' },
  bothsides: { grade: 8, name: 'x on both sides' },
};
const HOPS = 10;
const MAX_MISSED = 20;
const MAX_ROUNDS = 3000;
const MAX_AGE = 30 * 864e5;
const PLAYERS_KEY = 'math/players.json';

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isGrade = (g) => Number.isInteger(g) && g >= 4 && g <= 8;
const logKey = (id) => 'math/log-' + id + '.json';
const starsFor = (firstTry) => (firstTry >= 9 ? 3 : firstTry >= 6 ? 2 : 1);
const firstTries = (r) => r.results.filter(Boolean).length;

function bad(message) {
  const e = new Error(message);
  e.status = 400;
  return e;
}

// Unreadable JSON throws: treating it as empty would overwrite the log on the next save.
async function readJson(bucket, key) {
  const obj = await bucket.get(key);
  return obj ? JSON.parse(await obj.text()) : null;
}

function cleanPlayers(list) {
  return (Array.isArray(list) ? list : [])
    .filter((p) => p && /^[a-z0-9-]{1,20}$/.test(p.id) && typeof p.name === 'string' && p.name.trim() && p.name.length <= 20 && isGrade(p.grade))
    .map((p) => ({ id: p.id, name: p.name, grade: p.grade }));
}

async function listPlayers(bucket) {
  return cleanPlayers(await readJson(bucket, PLAYERS_KEY));
}

async function savePlayers(bucket, list) {
  const players = cleanPlayers(list);
  const unique = new Set(players.map((p) => p.id)).size;
  if (!Array.isArray(list) || list.length > 20 || unique !== list.length) throw bad('Bad player list');
  await bucket.put(PLAYERS_KEY, JSON.stringify(players));
}

async function findPlayer(bucket, id) {
  const player = (await listPlayers(bucket)).find((p) => p.id === id);
  if (!player) throw bad('Unknown player');
  return player;
}

async function loadLog(bucket, id) {
  const player = await findPlayer(bucket, id);
  const obj = await bucket.get(logKey(player.id));
  return { doc: obj ? JSON.parse(await obj.text()) : { stars: {}, missed: {}, rounds: [] }, etag: obj && obj.etag, exists: Boolean(obj) };
}

async function readState(bucket, id) {
  return (await loadLog(bucket, id)).doc;
}

function cleanRound(r, now) {
  if (!r || typeof r !== 'object') throw bad('Round expected');
  if (typeof r.id !== 'string' || !/^[a-z0-9]{8,40}$/.test(r.id)) throw bad('Bad round id');
  if (!isGrade(r.grade)) throw bad('Bad grade');
  if (r.topic !== 'mix' && !(typeof r.topic === 'string' && has(TOPICS, r.topic) && TOPICS[r.topic].grade === r.grade)) throw bad('Bad topic');
  if (!Array.isArray(r.results) || !r.results.length || r.results.length > HOPS || !r.results.every((x) => typeof x === 'boolean')) throw bad('Bad results');
  if (!Number.isInteger(r.hints) || r.hints < 0 || r.hints > 2 * HOPS) throw bad('Bad hints');
  if (!Array.isArray(r.missed) || r.missed.length > MAX_MISSED) throw bad('Bad missed list');
  const missed = r.missed.map((q) => {
    const ok = q && typeof q.id === 'string' && has(TOPICS, q.id) && TOPICS[q.id].grade === r.grade && (r.topic === 'mix' || q.id === r.topic) &&
      Array.isArray(q.p) && q.p.length <= 6 && q.p.every((n) => Number.isInteger(n) && Math.abs(n) < 1e4) &&
      typeof q.ask === 'string' && q.ask.length <= 120;
    if (!ok) throw bad('Bad missed question');
    return { id: q.id, p: q.p, ask: q.ask };
  });
  // Rounds sent later from an offline device keep their own time, within reason.
  const at = Number.isInteger(r.at) && r.at <= now + 6e4 && r.at > now - MAX_AGE ? r.at : now;
  return { round: { id: r.id, at, grade: r.grade, topic: r.topic, results: r.results, hints: r.hints }, missed };
}

// False means someone else saved in between, so the caller must read again.
async function apply(bucket, body, now) {
  const { round, missed } = cleanRound(body, now);
  const { doc, etag, exists } = await loadLog(bucket, body.player);
  const at = doc.rounds.findIndex((r) => r.id === round.id);
  if (at >= 0 && doc.rounds[at].results.length >= round.results.length) return true;
  if (at >= 0) doc.rounds[at] = round; else doc.rounds.push(round);
  doc.rounds = doc.rounds.slice(-MAX_ROUNDS);
  const key = round.topic === 'mix' ? 'mix' + round.grade : round.topic;
  doc.missed[key] = missed;
  if (round.results.length === HOPS) doc.stars[key] = Math.max(doc.stars[key] || 0, starsFor(firstTries(round)));
  // R2 returns null when the condition fails. The file store on the self-hosted hub ignores
  // it and has no etag; there the queue in saveRound is enough, as it is a single process.
  const onlyIf = !exists ? new Headers({ 'If-None-Match': '*' }) : etag ? { etagMatches: etag } : undefined;
  return (await bucket.put(logKey(body.player), JSON.stringify(doc), { onlyIf })) !== null;
}

async function applyUntilSaved(bucket, body, now) {
  for (let tries = 0; tries < 6; tries++) {
    if (await apply(bucket, body, now)) return;
    await new Promise((r) => setTimeout(r, 50 * 2 ** tries * Math.random()));
  }
  throw new Error('Log kept changing while saving');              // the game keeps the round and sends it again
}

// One save at a time, so two devices cannot overwrite each other's read-then-write.
function saveRound(bucket, body, now = Date.now()) {
  const run = (globalThis.__mathSaves || Promise.resolve()).then(() => applyUntilSaved(bucket, body, now));
  globalThis.__mathSaves = run.catch(() => {});
  return run;
}

function summarize(doc) {
  const topics = {};
  const total = { questions: 0, firstTry: 0, finished: 0 };
  const nameOf = (r) => (r.topic === 'mix' ? 'Mix' : TOPICS[r.topic].name);
  for (const r of doc.rounds) {
    const key = r.topic === 'mix' ? 'mix' + r.grade : r.topic;
    const t = topics[key] || (topics[key] = { key, grade: r.grade, name: nameOf(r), questions: 0, firstTry: 0, last: 0,
      stars: doc.stars[key] || 0, practice: (doc.missed[key] || []).map((q) => q.ask) });
    const right = firstTries(r);
    t.questions += r.results.length; total.questions += r.results.length;
    t.firstTry += right; total.firstTry += right;
    t.last = Math.max(t.last, r.at);
    if (r.results.length === HOPS) total.finished++;
  }
  const recent = doc.rounds.slice().sort((a, b) => b.at - a.at).slice(0, 10)
    .map((r) => ({ id: r.id, at: r.at, grade: r.grade, name: nameOf(r), questions: r.results.length, firstTry: firstTries(r), hints: r.hints }));
  return { ...total, topics: Object.values(topics).sort((a, b) => b.last - a.last), recent };
}

module.exports = { TOPICS, starsFor, listPlayers, savePlayers, readState, saveRound, summarize };
