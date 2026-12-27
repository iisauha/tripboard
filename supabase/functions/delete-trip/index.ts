// Deletes a trip and its stored files. No dependencies and no secrets of its own.
import { adminKey } from '../_shared/adminKey.ts'
import { handle } from './handler.ts'

declare const Deno: { env: { get(name: string): string | undefined }; serve(h: (req: Request) => Promise<Response>): void }

Deno.serve((req) => handle(req, { url: Deno.env.get('SUPABASE_URL') ?? '', adminKey: adminKey() }, fetch))
