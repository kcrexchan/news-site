import Head from 'next/head'
import { useEffect, useState } from 'react'

const day = (at) => new Date(at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
const time = (at) => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

function Player({ player }) {
  const s = player.summary
  return (
    <section>
      <h2>{player.name} <small>Grade {player.grade}</small></h2>
      {!s.questions ? <p>No questions answered yet.</p> : <>
        <p>{s.questions} questions answered, {Math.round(100 * s.firstTry / s.questions)}% right the first time. {s.finished} {s.finished === 1 ? 'round' : 'rounds'} finished.</p>
        <h3>Topics</h3>
        <ul>
          {s.topics.map((t) => (
            <li key={t.key}>
              <div className="row">
                <b>{t.name}{t.grade !== player.grade || t.name === 'Mix' ? ` (grade ${t.grade})` : ''}</b>
                <span>{t.firstTry} of {t.questions} right first time</span>
                <span className="stars" role="img" aria-label={`${t.stars} of 3 stars`}>{'★'.repeat(t.stars)}<i>{'★'.repeat(3 - t.stars)}</i></span>
              </div>
              {t.practice.length > 0 && <div className="practice">Needs practice: {t.practice.slice(-5).join('; ')}</div>}
            </li>
          ))}
        </ul>
        <h3>Latest rounds</h3>
        <ul>
          {s.recent.map((r) => (
            <li key={r.id} className="row">
              <span>{day(r.at)}, {time(r.at)}</span>
              <span>{r.name}</span>
              <span>{r.firstTry} of {r.questions}{r.questions < 10 ? ', not finished' : ''}{r.hints ? `, ${r.hints} ${r.hints === 1 ? 'hint' : 'hints'}` : ''}</span>
            </li>
          ))}
        </ul>
      </>}
    </section>
  )
}

export default function MathProgress() {
  const [players, setPlayers] = useState(null)
  const [failed, setFailed] = useState(false)
  const [link, setLink] = useState('')
  useEffect(() => {
    fetch('/api/math/players?log=1', { cache: 'no-store' })
      .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json() })
      .then((d) => { setPlayers(d.players); setLink(d.familyLink || '') })
      .catch((e) => { console.error(e); setFailed(true) })
  }, [])
  return (
    <main className="mp">
      <Head><title>Math progress 🐸</title></Head>
      <style>{`
        .mp { min-height: 100vh; background: #14595c; color: #fff6dc; padding: 14px 16px 48px; font-family: ui-rounded, 'Arial Rounded MT Bold', 'Trebuchet MS', 'Segoe UI', sans-serif; font-size: 17px; line-height: 1.45; }
        .mp > * { max-width: 1100px; margin-left: auto; margin-right: auto; }
        .mp .back { display: flex; align-items: center; min-height: 44px; margin-bottom: 14px; }
        .mp a { color: #fff6dc; text-decoration: underline; text-underline-offset: 4px; }
        .mp h1 { font-size: 34px; line-height: 1.15; margin-bottom: 24px; color: inherit; }
        .mp .players { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr)); gap: 40px; }
        .mp h2 { font-size: 27px; color: #9fd35f; margin: 0 0 6px; }
        .mp h2 small { font-size: 17px; color: #fff6dc; font-weight: 400; margin-left: 6px; }
        .mp h3 { font-size: 18px; color: #ffc94d; margin: 22px 0 4px; }
        .mp p { margin: 0; color: inherit; }
        .mp ul { list-style: none; margin: 0; padding: 0; }
        .mp li { padding: 9px 0; border-top: 1px solid #3f8385; }
        .mp .row { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 14px; }
        .mp .row > :first-child { flex: 1 1 150px; }
        .mp .stars { color: #ffc94d; letter-spacing: 2px; }
        .mp .stars i { color: #3f8385; font-style: normal; }
        .mp .family { display: grid; gap: 18px; justify-items: start; }
        .mp input { display: block; width: 100%; margin-top: 8px; padding: 12px; font: 16px ui-monospace, Consolas, monospace; color: #17351b; background: #fff6dc; border: 0; border-radius: 8px; }
        .mp .practice { font-size: 15px; color: #ffe2a0; }
      `}</style>
      <div className="back"><a href="/math">Play Frog Hop Math</a></div>
      <h1>Math progress</h1>
      {failed ? <p role="alert">Progress could not be loaded. Reload the page to try again.</p>
        : !players ? <p>Loading…</p>
        : link ? <section className="family">
            <p>The profiles and their progress are on the public site now.</p>
            <p><a href={link}>Open them on this device</a></p>
            <label>For another device, send it this private link. Anyone who has it can see the profiles.
              <input readOnly value={link} onFocus={(e) => e.target.select()} />
            </label>
          </section>
        : !players.length ? <p>No profiles on this device. Open your family link here first.</p>
        : <div className="players">{players.map((p) => <Player key={p.id} player={p} />)}</div>}
    </main>
  )
}
