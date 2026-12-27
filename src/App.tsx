import { useEffect, useState } from 'react'
import { Link, Route, Routes, useLocation } from 'react-router'
import type { Session } from '@supabase/supabase-js'
import { configured, supabase } from './supabase'
import { Loading } from './Loading'
import { Join, rememberInvite } from './Join'
import { SignIn } from './SignIn'
import { TripPage } from './TripPage'
import { Trips } from './Trips'
import { forgetAllTrips, forgetOthersTrips, savedTrips, type Saved } from './tools/offline'
import { SavedTrips } from './tools/SavedTrips'

rememberInvite()

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [copies, setCopies] = useState<Saved[]>([])
  const [signingIn, setSigningIn] = useState(false)
  const online = useOnline()
  const { pathname } = useLocation()

  useEffect(() => {
    if (!configured) return
    let latest = 0
    // Offline, renewing an old session keeps retrying for half a minute. Don't wait for it.
    if (!navigator.onLine) void savedTrips().then(setCopies)
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      const turn = ++latest
      if (next) {
        setSession(next)
        void forgetOthersTrips(next.user.id)
        return
      }
      void (event === 'SIGNED_OUT' ? forgetAllTrips() : Promise.resolve()).then(savedTrips).then((saved) => {
        if (turn !== latest) return
        setCopies(saved)
        setSession(null)
      })
    })
    return () => data.subscription.unsubscribe()
  }, [])

  if (!configured) return <SignIn problem="This copy of Tripboard isn't connected to a database yet." />
  if (session === undefined && (online || !copies.length)) return <Loading />
  // Without a connection an old session can't be renewed, but signing out erases
  // the saved trips. So if there are any, this person never signed out.
  const offline = !session || !online
  const userId = session?.user.id ?? copies[0]?.userId
  if (!userId || (!session && (signingIn || pathname === '/join'))) return <SignIn />

  return (
    <Routes>
      <Route path="/" element={offline ? <SavedTrips onSignIn={session ? undefined : () => setSigningIn(true)} /> : <Trips />} />
      <Route path="/join" element={<main className="plainpage"><Join /></main>} />
      <Route path="/trip/:id" element={<TripPage userId={userId} />} />
      <Route path="*" element={<main className="plainpage"><h1>Page not found</h1><p>The link may be old or mistyped.</p><Link className="button" to="/">See your trips</Link></main>} />
    </Routes>
  )
}

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update) }
  }, [])
  return online
}
