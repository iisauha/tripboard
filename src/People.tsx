import { useState } from 'react'
import { BASE } from './base'
import { Sheet } from './Sheet'
import { supabase, type Member, type Role } from './supabase'

export function People({ tripId, members, owner, onClose }: { tripId: string; members: Member[]; owner: boolean; onClose: () => void }) {
  const [link, setLink] = useState('')
  const [message, setMessage] = useState('')

  async function invite(role: Role) {
    setMessage('')
    const { data, error } = await supabase.rpc('create_invite', { p_trip: tripId, p_role: role })
    if (error) return setMessage("Couldn't create a link. Try again.")
    setLink(`${window.location.origin}${BASE}/join#${data as string}`)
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
    <Sheet title="Who's going" onClose={onClose}>
      <ul className="people">
        {members.map((m) => <li key={m.user_id}>{m.profiles?.display_name ?? 'Traveler'}<span>{m.role}</span></li>)}
      </ul>
      {owner && <div className="actions">
        <button className="primary" onClick={() => void invite('editor')}>Invite to edit</button>
        <button onClick={() => void invite('viewer')}>Invite to view</button>
      </div>}
      {link && <div className="link">
        <input readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} />
        <button onClick={() => void copy()}>Copy link</button>
        <p>Works once and expires in 3 days. Only send it to the person you're inviting.</p>
      </div>}
      <p role="status">{message}</p>
    </Sheet>
  )
}
