import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { dateRange } from './dates'
import { supabase, type Member, type Role, type Trip } from './supabase'

export function TripPage({ userId }: { userId: string }) {
  const { id } = useParams()
  const [trip, setTrip] = useState<Trip | null>()
  const [members, setMembers] = useState<Member[]>([])
  const [link, setLink] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    let current = true
    void Promise.all([
      supabase.from('trips').select('id, title, start_date, end_date').eq('id', id).maybeSingle(),
      supabase.from('trip_members').select('user_id, role, profiles(display_name)').eq('trip_id', id)
        .order('joined_at').overrideTypes<Member[], { merge: false }>(),
    ]).then(([t, m]) => {
      if (!current) return
      setTrip(t.data)
      setMembers(m.data ?? [])
    })
    return () => { current = false }
  }, [id])

  if (trip === undefined) return <p className="quiet">Loading…</p>
  if (trip === null) return <p>You don't have access to this trip, or it was deleted. <Link to="/">See your trips</Link></p>

  const owner = members.some((m) => m.user_id === userId && m.role === 'owner')

  async function invite(role: Role) {
    setMessage('')
    const { data, error } = await supabase.rpc('create_invite', { p_trip: id, p_role: role })
    if (error) return setMessage("Couldn't create a link. Try again.")
    setLink(`${window.location.origin}/join#${data as string}`)
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setMessage('Link copied.')
    } catch {
      setMessage('Copying was blocked. Select the link and copy it yourself.')
    }
  }

  return (
    <>
      <h1>{trip.title}</h1>
      <p className="quiet">{dateRange(trip.start_date, trip.end_date)}</p>
      <section>
        <h2>Who's going</h2>
        <ul className="people">
          {members.map((m) => (
            <li key={m.user_id}>{m.profiles?.display_name ?? 'Traveler'}<span>{m.role}</span></li>
          ))}
        </ul>
        {owner && (
          <div className="invite">
            <button className="primary" onClick={() => void invite('editor')}>Invite someone to edit</button>
            <button onClick={() => void invite('viewer')}>Invite someone to view</button>
          </div>
        )}
        {link && (
          <div className="link">
            <input readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} />
            <button onClick={() => void copy()}>Copy link</button>
            <p className="quiet">Works once and expires in 3 days. Only send it to the person you're inviting.</p>
          </div>
        )}
        <p role="status">{message}</p>
      </section>
    </>
  )
}
