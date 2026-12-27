import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { BASE } from './base'
import { supabase } from './supabase'

const KEY = 'tripboard.invite'

// The token sits after "#", which browsers never send to a server. It is held
// in this tab only, so it survives the trip to Google and back.
export function rememberInvite() {
  if (window.location.pathname !== `${BASE}/join`) return
  const token = window.location.hash.slice(1)
  if (!/^[0-9a-f]{64}$/.test(token)) return
  sessionStorage.setItem(KEY, token)
  window.history.replaceState(null, '', `${BASE}/join`)
}

export function Join() {
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    const token = sessionStorage.getItem(KEY)
    if (!token) return setError('This invite link is incomplete. Ask for a new one.')
    void supabase.rpc('accept_invite', { p_token: token }).then(({ data, error }) => {
      if (error && error.code !== 'P0002') {
        return setError("Couldn't join. Check your connection and reload the page.")
      }
      sessionStorage.removeItem(KEY)
      if (error) return setError('This invite link has expired or was already used. Ask for a new one.')
      void navigate(`/trip/${data as string}`, { replace: true })
    })
  }, [navigate])

  if (!error) return <p>Joining the trip…</p>
  return <><h1>Couldn't join</h1><p role="alert">{error}</p><Link className="button" to="/">See your trips</Link></>
}
