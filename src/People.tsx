import { useState } from 'react'
import { BASE } from './base'
import { Sheet } from './Sheet'
import { supabase, type Member, type Role } from './supabase'
import './tools/tools.css'

const roles: Record<Role, string> = { owner: 'Owner', editor: 'Can edit', viewer: 'Can view' }

export function People({ tripId, members, owner, onClose }: { tripId: string; members: Member[]; owner: boolean; onClose: () => void }) {
  const [link, setLink] = useState('')
  const [role, setRole] = useState<Role>('editor')
  const [blocked, setBlocked] = useState(false)
  const [busy, setBusy] = useState(false)
  const canShare = window.matchMedia('(pointer: coarse)').matches && Boolean(navigator.share)
  const [message, setMessage] = useState('')

  async function invite() {
    setMessage('')
    setBusy(true)
    const { data, error } = await supabase.rpc('create_invite', { p_trip: tripId, p_role: role })
    setBusy(false)
    if (error) return setMessage("Couldn't create a link. Try again.")
    setLink(`${window.location.origin}${BASE}/join#${data as string}`)
  }
  async function send() {
    if (canShare) return void navigator.share({ url: link }).catch(() => {})
    try {
      await navigator.clipboard.writeText(link)
      setMessage('Link copied.')
    } catch {
      setBlocked(true)
      setMessage('Copying was blocked. Select the link and copy it.')
    }
  }
  return (
    <Sheet title="Who's going" onClose={onClose}>
      <ul className="people">
        {members.map((m) => { const name = m.profiles?.display_name ?? 'Traveler'; return <li key={m.user_id}>
          <i aria-hidden="true">{name[0]}</i><b>{name}</b><span>{roles[m.role]}</span></li> })}
      </ul>
      {owner && (link ? <>
        <div className="actions"><button className="primary" onClick={() => void send()}>{canShare ? 'Send the link' : 'Copy the link'}</button></div>
        {blocked && <input className="spaced" readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} />}
        <p className="hint">For one person, for 3 days.</p>
      </> : <div className="invite">
        <select aria-label="They can" value={role} onChange={(e) => setRole(e.target.value as Role)}>
          <option value="editor">Can edit</option><option value="viewer">Can view</option></select>
        <button className="primary" disabled={busy} onClick={() => void invite()}>Invite someone</button>
      </div>)}
      <p role="status">{message}</p>
    </Sheet>
  )
}
