import type { City } from './places/cities'
import { PlacePhoto } from './places/PlacePhoto'

// The trip's own photo, then one of the place, then a drawing made for the name.
export const Cover = ({ image, city, name = '' }: { image?: string | null; city?: City; name?: string }) =>
  image ? <img className="cover" src={image} alt="" /> : <PlacePhoto city={city} name={name} />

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
