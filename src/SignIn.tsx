import { useState } from 'react'
import { Cover } from './Cover'
import { supabase } from './supabase'

export function SignIn({ problem }: { problem?: string }) {
  const [error, setError] = useState(problem)

  async function signIn() {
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
