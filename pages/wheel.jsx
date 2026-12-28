import Head from 'next/head'
import { useRouter } from 'next/router'

// The wheel has its own header, so Back sits in a bar above it instead of floating over it.
export default function WheelPage() {
  const router = useRouter()
  return (
    <>
      <Head><title>Lucky Wheel 🎡</title></Head>
      <div style={{position:'fixed', inset:0, display:'flex', flexDirection:'column', background:'#09332a'}}>
        <div style={{flex:'0 0 72px', display:'flex', alignItems:'center', padding:'0 16px'}}>
          <button onClick={() => router.back()} style={{minHeight:44,padding:'8px 14px',fontSize:'14px',fontWeight:600,background:'transparent',color:'#f6ead0',border:'1px solid #2f6a5b',borderRadius:'6px',cursor:'pointer'}}>
            ← Back
          </button>
        </div>
        <iframe src="/wheel-game.html" style={{width:'100%',flex:'1 1 auto',border:'none',minHeight:0}} title="Lucky Wheel" />
      </div>
    </>
  )
}
