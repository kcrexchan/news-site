import Head from 'next/head'
import { useRouter } from 'next/router'

// Back sits in a bar above the game, clear of the theme button and the game's own controls.
export default function MathPage() {
  const router = useRouter()
  return (
    <>
      <Head><title>Frog Hop Math 🐸</title></Head>
      <div style={{position:'fixed', inset:0, display:'flex', flexDirection:'column', background:'#0f474a'}}>
        <div style={{flex:'0 0 72px', display:'flex', alignItems:'center', padding:'0 16px'}}>
          <button onClick={() => router.back()} style={{minHeight:44,padding:'8px 14px',fontSize:'14px',fontWeight:600,background:'transparent',color:'#fff6dc',border:'1px solid #3f8385',borderRadius:'6px',cursor:'pointer'}}>
            ← Back
          </button>
        </div>
        <iframe src="/math-game.html" style={{width:'100%',flex:'1 1 auto',border:'none',minHeight:0}} title="Frog Hop Math" />
      </div>
    </>
  )
}
