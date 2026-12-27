// A trip's own photo, or this drawn arch until it has one.
export function Cover({ image }: { image?: string | null }) {
  if (image) return <img className="cover" src={image} alt="" />
  return (
    <svg className="cover" viewBox="0 0 400 440" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <path fill="#3fa3ad" d="M0 0h400v440H0z" />
      <g fill="#cfe9e6">
        <path opacity=".55" d="M-20 92c40-26 78-8 96-22 30-22 66-4 74 8 26-6 44 4 50 16-60 16-160 22-220 14z" />
        <path opacity=".75" d="M228 58c22-20 46-10 60-18 26-14 54 0 60 12 30-6 56 2 72 12v26c-64 6-142-2-192-32z" />
        <path opacity=".4" d="M-10 214c70-30 120-8 180-20s160-26 240-4v60H-10z" />
      </g>
      <path fill="#5c7f68" d="M0 318c14-18 30-14 38-24 16-16 40-6 46 6 14-8 28 0 32 10h168c6-14 22-18 34-10 8-16 34-18 46-4 12-8 30-2 36 8v136H0z" />
      <path fill="#d9c4a4" d="M96 150h208v200h-62V262a42 42 0 0 0-84 0v88H96z" />
      <path fill="#b89c78" d="M286 150h18v200h-18zM158 262a42 42 0 0 1 84 0v88h-12v-86a34 34 0 0 0-72-14z" />
      <path fill="#ead9bd" d="M88 138h224v14H88zM96 118h208v20H96zM92 196h216v8H92zM88 344h76v10H88zM236 344h76v10h-76z" />
      <path fill="#c4aa86" d="M108 160h30v28h-30zM146 160h30v28h-30zM185 160h30v28h-30zM224 160h30v28h-30zM258 160h24v28h-24zM108 216h34v44h-34zM258 216h24v44h-24zM108 280h34v52h-34zM258 280h24v52h-24zM104 124h192v4H104z" />
      <path fill="#8c9a8b" d="M0 352h400v88H0z" /><path fill="#a9b0a0" d="M150 352h100l70 88H80z" />
    </svg>
  )
}

export const Flags = ({ countries }: { countries: string[] }) => (
  <div className="flags">
    {countries.map((c) => <span key={c} role="img" aria-label={countryName(c)}>
      {String.fromCodePoint(...[...c].map((l) => 127397 + l.charCodeAt(0)))}</span>)}
  </div>
)

const names = new Intl.DisplayNames(undefined, { type: 'region', fallback: 'none' })
export const countryName = (code: string) => names.of(code) ?? code

const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
const notCountries = new Set(['EU', 'EZ', 'UN', 'QO', 'XA', 'XB', 'ZZ'])
export const allCountries = letters.flatMap((a) => letters.map((b) => a + b))
  .filter((c) => !notCountries.has(c) && names.of(c)).map((c) => [c, countryName(c)] as const)
  .sort((a, b) => a[1].localeCompare(b[1]))
