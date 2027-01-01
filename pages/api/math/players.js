import { getEnv } from "../../../lib/storage";
import { listPlayers, savePlayers, readState, saveRound, summarize } from "../../../lib/math-progress";
import { isFamilyKey } from "../../../lib/math-key";

// Frog Hop Math players and their progress.
//
// The self-hosted hub is only reachable over Tailscale and needs no key. The public site
// shows nothing without the family key, which a device trades for an HttpOnly cookie.
//   GET            -> { players: [{ id, name, grade }] }   empty on a device that is not unlocked
//   GET ?id=ann    -> { stars, missed }                    what the game needs to carry on
//   GET ?log=1     -> { players: [{ ..., summary }] }      for the progress page
//   POST {unlock}  -> { ok: true } and the cookie
//   POST round     -> { ok: true }                         safe to repeat
//   PUT {players}  -> { ok: true }                         always needs the key
// 401 makes the game keep its unsent rounds; 400 makes it drop them.
export const config = { api: { bodyParser: { sizeLimit: "16kb" } } };

const COOKIE = "math_family";
const YEAR = 365 * 86400;

function remember(res, key) {
  res.setHeader("Set-Cookie", `${COOKIE}=${key}; Path=/api/math; Max-Age=${YEAR}; HttpOnly; Secure; SameSite=Strict`);
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const selfHosted = Boolean(process.env.LOCAL_STORAGE_DIR);
  const key = req.cookies[COOKIE];
  const hasKey = isFamilyKey(key);
  const open = selfHosted || hasKey;
  const refuse = () => res.status(401).json({ error: "Family link needed" });
  try {
    if (req.method === "GET") {
      if (!open) return req.query.id === undefined ? res.status(200).json({ players: [] }) : refuse();
      const bucket = getEnv().TETRIS_LEADERBOARD;
      if (req.query.id !== undefined) {
        const { stars, missed } = await readState(bucket, req.query.id);
        return res.status(200).json({ stars, missed });
      }
      if (hasKey) remember(res, key);                             // a device in use never expires
      const body = { players: await listPlayers(bucket) };
      if (req.query.log) for (const p of body.players) p.summary = summarize(await readState(bucket, p.id));
      if (selfHosted) {
        const link = await bucket.get("math/family-link.txt");
        if (link) body.familyLink = (await link.text()).trim();
      }
      return res.status(200).json(body);
    }
    if (req.method === "POST" && req.body && req.body.unlock !== undefined) {
      if (!isFamilyKey(req.body.unlock)) return refuse();
      remember(res, req.body.unlock);
      return res.status(200).json({ ok: true });
    }
    if (req.method === "POST") {
      if (!open) return refuse();
      await saveRound(getEnv().TETRIS_LEADERBOARD, req.body);
      return res.status(200).json({ ok: true });
    }
    if (req.method === "PUT") {
      if (!hasKey) return refuse();
      await savePlayers(getEnv().TETRIS_LEADERBOARD, req.body && req.body.players);
      return res.status(200).json({ ok: true });
    }
    res.setHeader("Allow", "GET, POST, PUT");
    return res.status(405).json({ error: "Method not allowed" });
  } catch (e) {
    if (e.status === 400) return res.status(400).json({ error: e.message });
    console.error("math progress:", e);
    return res.status(500).json({ error: "Progress storage failed" });
  }
}
