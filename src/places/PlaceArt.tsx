// A drawn scene for a place with no photo. The name decides the colors and the
// landscape, so each place gets its own and always the same one.
const SKIES = [['#3fa3ad', '#cfe9e6', '#f6d98b'], ['#e58f6b', '#f8d9b8', '#fff1cf'], ['#5b7fb8', '#d5e3f3', '#f7e6a6'],
  ['#c9788b', '#f4d3cf', '#ffe9c2'], ['#4b9a8b', '#d3ebdd', '#fbe3a1'], ['#7a6fae', '#e2d7ee', '#fbd9a8']] as const
const LANDS = [['#5c7f68', '#3f6151'], ['#c58a5c', '#8f5f42'], ['#4f7f93', '#365f73'], ['#8a9a5b', '#62733f']] as const

function numbers(name: string) {
  let h = 2166136261
  for (const c of name.toLowerCase()) h = Math.imul(h ^ c.codePointAt(0)!, 16777619)
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822519)
    h = Math.imul(h ^ (h >>> 13), 3266489917)
    return ((h ^= h >>> 16) >>> 0) / 4294967296
  }
}

export function PlaceArt({ name }: { name: string }) {
  const next = numbers(name)
  const pick = <T,>(list: readonly T[]) => list[Math.floor(next() * list.length)]!
  const [sky, cloud, sun] = pick(SKIES)
  const [far, near] = pick(LANDS)
  const scene = pick(['town', 'hills', 'coast'] as const)
  const ridge = (base: number, tall: number) =>
    `M0 440V${base}${Array.from({ length: 5 }, (_, i) => `q40 ${-tall * (0.4 + next())} 80 ${i % 2 ? 12 : -12}`).join('')}V440z`
  const houses = Array.from({ length: 9 }, (_, i) => ({ x: i * 46 - 6, w: 36 + next() * 14, h: 60 + next() * 130, roof: next() }))
  return (
    <svg className="cover" viewBox="0 0 400 440" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <path fill={sky} d="M0 0h400v440H0z" />
      <circle fill={sun} cx={70 + next() * 260} cy={80 + next() * 70} r={30 + next() * 16} />
      {[0, 1, 2].map((i) => <ellipse key={i} fill={cloud} opacity={0.45 + next() * 0.35} cx={next() * 400} cy={60 + i * 55} rx={60 + next() * 50} ry={13} />)}
      <path fill={far} opacity=".7" d={ridge(290, 70)} />
      {scene === 'town' && houses.map((b, i) => <g key={i} fill={i % 2 ? far : near}>
        <path d={`M${b.x} 440v${-b.h - 60}h${b.w}V440z`} />
        {b.roof > 0.45 && <path d={`M${b.x - 3} ${380 - b.h}l${b.w / 2 + 3} ${-14 - b.roof * 26} ${b.w / 2 + 3} ${14 + b.roof * 26}z`} />}
        <path fill={sun} opacity=".6" d={`M${b.x + 9} ${396 - b.h}h7v11h-7zM${b.x + b.w - 16} ${396 - b.h}h7v11h-7z`} /></g>)}
      {scene === 'hills' && <><path fill={near} d={ridge(340, 60)} /><path fill={far} d={ridge(395, 34)} /></>}
      {scene === 'coast' && <><path fill={sky} d="M0 330h400v110H0z" />
        <path stroke={cloud} strokeWidth="4" strokeLinecap="round" opacity=".7" d="M40 356h70M170 372h110M300 350h60M70 400h90" />
        <path fill={near} d="M0 440v-34q90-34 180-6t220-16v56z" /></>}
    </svg>
  )
}
