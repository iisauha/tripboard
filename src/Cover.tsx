import type { City } from './places/cities'
import { PlacePhoto } from './places/PlacePhoto'

// The trip's own photo, then one of the place, then a drawing made for the name.
export const Cover = ({ image, city, name = '' }: { image?: string | null; city?: City; name?: string }) =>
  image ? <img className="cover" src={image} alt="" /> : <PlacePhoto city={city} name={name} />
