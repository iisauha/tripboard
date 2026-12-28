import { useState } from 'react'
import { BASE } from './base'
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

const GoogleMark = () => (
  <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
)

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
      <img className="mark" src={`${BASE}/suitcase.svg`} alt="" />
      <h1>Tripboard</h1>
      <p>One shared plan for the whole trip: days, flights, bookings and costs.</p>
      <button className="primary" disabled={Boolean(problem)} onClick={() => void signIn()}>
        <GoogleMark />Continue with Google
      </button>
      {error && <p role="alert">{error}</p>}
    </main>
  )
}
