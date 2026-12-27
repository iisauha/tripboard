import { useState } from 'react'
import { Cover } from './Cover'
import { googleIsOn, supabase } from './supabase'

// Supabase sends people back here with the reason in the address when it refuses them.
function refusal() {
  const { search, hash } = window.location
  const params = [new URLSearchParams(search), new URLSearchParams(hash.slice(1))]
  if (!params.some((p) => p.has('error') || p.has('error_code'))) return undefined
  if (params.some((p) => p.get('error') === 'access_denied')) return 'Google sign-in was cancelled. Try again when you are ready.'
  return "You couldn't be signed in. Tripboard only accepts invited travelers, so if you're new here, ask the trip's owner to make room for you."
}

export function SignIn({ problem }: { problem?: string }) {
  const [error, setError] = useState(problem ?? refusal)

  async function signIn() {
    setError(undefined)
    try {
      if (!await googleIsOn()) return setError("Google sign-in isn't switched on for Tripboard yet. The trip's owner needs to finish setting it up.")
    } catch {
      return setError("Couldn't reach Tripboard. Check your connection and try again.")
    }
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + window.location.pathname },
    })
    if (error) setError("Couldn't reach Google sign-in. Check your connection and try again.")
  }

  return (
    <main className="signin">
      <Cover />
      <h1>Plan the trip together</h1>
      <p>One itinerary, both of you editing it, every booking where you can find it.</p>
      <button className="primary" disabled={Boolean(problem)} onClick={() => void signIn()}>
        Continue with Google
      </button>
      {error && <p role="alert">{error}</p>}
    </main>
  )
}
