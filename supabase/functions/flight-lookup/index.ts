// Looks up a flight by number and date. No dependencies, so there is nothing to pin or patch.
// Needs one secret: AERODATABOX_RAPIDAPI_KEY. Supabase provides the rest.
import { adminKey } from '../_shared/adminKey.ts'
import { handle } from './handler.ts'

declare const Deno: { env: { get(name: string): string | undefined }; serve(h: (req: Request) => Promise<Response>): void }

Deno.serve((req) => handle(req, {
  url: Deno.env.get('SUPABASE_URL') ?? '',
  adminKey: adminKey(),
  providerKey: Deno.env.get('AERODATABOX_RAPIDAPI_KEY') ?? '',
}, fetch))
