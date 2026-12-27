// Looks up a flight by number and date. No dependencies, so there is nothing to pin or patch.
// Needs one secret: AERODATABOX_RAPIDAPI_KEY. Supabase provides the rest.
import { handle } from './handler.ts'

declare const Deno: { env: { get(name: string): string | undefined }; serve(h: (req: Request) => Promise<Response>): void }

const adminKey = () => {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>
    const key = keys.default ?? Object.values(keys)[0]
    if (key) return key
  } catch { /* fall back to the older name */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
}

Deno.serve((req) => handle(req, {
  url: Deno.env.get('SUPABASE_URL') ?? '',
  adminKey: adminKey(),
  providerKey: Deno.env.get('AERODATABOX_RAPIDAPI_KEY') ?? '',
}, fetch))
