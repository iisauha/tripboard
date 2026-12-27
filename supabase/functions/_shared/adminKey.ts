declare const Deno: { env: { get(name: string): string | undefined } }

export const adminKey = () => {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>
    const key = keys.default ?? Object.values(keys)[0]
    if (key) return key
  } catch { /* fall back to the older name */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
}
