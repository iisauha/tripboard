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
  if (session === undefined) return <main className="plainpage"><p>Loading…</p></main>
  if (!session) return <SignIn />

  return (
    <Routes>
      <Route path="/" element={<Trips />} />
      <Route path="/join" element={<main className="plainpage"><Join /></main>} />
      <Route path="/trip/:id" element={<TripPage userId={session.user.id} />} />
      <Route path="*" element={<main className="plainpage"><p>That page doesn't exist.</p><Link to="/">See your trips</Link></main>} />
    </Routes>
  )
}
