// Google place suggestions, a chosen place's address and position, and the map's key.
// Needs two secrets, GOOGLE_PLACES_KEY and GOOGLE_MAPS_KEY, and the switch in google_switch.
import { adminKey } from '../_shared/adminKey.ts'
import { handle } from './handler.ts'

declare const Deno: { env: { get(name: string): string | undefined }; serve(h: (req: Request) => Promise<Response>): void }

Deno.serve((req) => handle(req, {
  url: Deno.env.get('SUPABASE_URL') ?? '',
  adminKey: adminKey(),
  placesKey: Deno.env.get('GOOGLE_PLACES_KEY') ?? '',
  mapsKey: Deno.env.get('GOOGLE_MAPS_KEY') ?? '',
}, fetch))
