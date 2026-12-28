import { useState } from 'react'
import { BASE } from './base'
import { Actions, Initial, Pick } from './Form'
import { Icon } from './Icon'
import { Sheet } from './Sheet'
import { supabase, type Member, type Role } from './supabase'

const roles: Record<Role, string> = { owner: 'Owner', editor: 'Can edit', viewer: 'Can view' }

export function People({ tripId, members, owner, onClose }: { tripId: string; members: Member[]; owner: boolean; onClose: () => void }) {
  const [inviting, setInviting] = useState(false)
  if (inviting) return <Invite tripId={tripId} onClose={onClose} />
  return (
    <Sheet title="Who's going" onClose={onClose}>
      <ul className="lines">{members.map((m, n) => { const name = m.profiles?.display_name ?? 'Traveler'; return (
        <li key={m.user_id}><div><Initial name={name} n={n} /><span className="name">{name}</span><span className="when">{roles[m.role]}</span></div></li>) })}</ul>
      {owner && <Actions><button className="primary" onClick={() => setInviting(true)}><Icon name="plus" />Invite someone</button></Actions>}
    </Sheet>
  )
}

function Invite({ tripId, onClose }: { tripId: string; onClose: () => void }) {
  const [role, setRole] = useState('editor')
  // Kept until the role changes, so a second try sends the same link instead of making another.
  const [link, setLink] = useState('')
  const [blocked, setBlocked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const canShare = window.matchMedia('(pointer: coarse)').matches && Boolean(navigator.share)

  async function send() {
    setMessage('')
    let url = link
    if (!url) {
      setBusy(true)
      const { data, error } = await supabase.rpc('create_invite', { p_trip: tripId, p_role: role })
      setBusy(false)
      if (error) return setMessage("Couldn't create a link. Try again.")
      url = `${window.location.origin}${BASE}/join#${data as string}`
      setLink(url)
    }
    try {
      if (canShare) await navigator.share({ url })
      else { await navigator.clipboard.writeText(url); setMessage('Link copied.') }
    } catch (e) {
      // They closed the share menu.
      if ((e as Error).name === 'AbortError') return
      // The browser wants a fresh tap once the link took a moment to make.
      if (canShare) return setMessage('The link is ready. Tap once more to share it.')
      setBlocked(true)
      setMessage('Copying was blocked. Select the link and copy it.')
    }
  }
  return (
    <Sheet title="Invite someone" onClose={onClose}>
      <Pick label="They can" value={role} disabled={busy} onChange={(r) => { setRole(r); setLink(''); setBlocked(false); setMessage('') }}
        options={[['editor', 'Edit the trip'], ['viewer', 'Only look']]} />
      {blocked && <input readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} />}
      <Actions><button className="primary" disabled={busy} onClick={() => void send()}>{canShare ? 'Share invite link' : 'Copy invite link'}</button></Actions>
      <p className="hint centered" role="status">{message || 'Works once, for 3 days.'}</p>
    </Sheet>
  )
}
