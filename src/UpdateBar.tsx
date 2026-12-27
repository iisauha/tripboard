import { useState, useSyncExternalStore } from 'react'
import { onUpdateFound, reloadNow, updateReady, wouldLoseWork } from './updates'
import './updates.css'

// Shown only while someone is using the app. Left alone, it updates by itself.
export function UpdateBar() {
  const ready = useSyncExternalStore(onUpdateFound, updateReady)
  const [blocked, setBlocked] = useState(false)
  if (!ready) return null
  return (
    <div className="updatebar" role="status">
      <span>{blocked ? 'Save or clear what you typed first.' : 'A new version is ready.'}</span>
      <button onClick={() => { setBlocked(wouldLoseWork()); reloadNow() }}>Update</button>
    </div>
  )
}
