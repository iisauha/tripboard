import { useEffect, useState } from 'react'
import { Link, Route, Routes } from 'react-router'
import type { Session } from '@supabase/supabase-js'
import { configured, supabase } from './supabase'
import { Join, rememberInvite } from './Join'
import { SignIn } from './SignIn'
import { TripPage } from './TripPage'
import { Trips } from './Trips'

rememberInvite()

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)

  useEffect(() => {
    if (!configured) return
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [])

  if (!configured) return <SignIn problem="This copy of Tripboard isn't connected to a database yet." />
  if (session === undefined) return <p className="page quiet">Loading…</p>
  if (!session) return <SignIn />

  return (
    <>
      <header className="bar">
        <Link to="/" className="brand"><img src="/icon.svg" alt="" width="28" height="28" />Tripboard</Link>
        <button className="plain" onClick={() => void supabase.auth.signOut()}>Sign out</button>
      </header>
      <main className="page">
        <Routes>
          <Route path="/" element={<Trips />} />
          <Route path="/join" element={<Join />} />
          <Route path="/trip/:id" element={<TripPage userId={session.user.id} />} />
          <Route path="*" element={<p>That page doesn't exist. <Link to="/">See your trips</Link></p>} />
        </Routes>
      </main>
    </>
  )
}
