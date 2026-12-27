import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { Boundary } from './trip/Boundary'
import { cards, offlineCards } from './trip/cards'
import { Hero } from './trip/Hero'
import { QuickActions } from './trip/QuickActions'
import { Sheets } from './trip/Sheets'
import { useDocuments } from './tools/DocumentsCard'
import { useDays, useTripData, type Open, type TripView } from './trip/view'

export function TripPage({ userId }: { userId: string }) {
  const { id } = useParams()
  const { data, failed, savedAt, load } = useTripData(id)
  const days = useDays(data?.trip)
  const documents = useDocuments(id!)
  const [open, setOpen] = useState<Open | null>(null)

  if (failed && !data) return <main className="plainpage"><p>Couldn't load this trip.</p><button onClick={() => void load()}>Try again</button></main>
  if (data === undefined) return <main className="plainpage"><p>Loading…</p></main>
  if (data === null) return <main className="plainpage"><p>You don't have access to this trip, or it was deleted.</p><Link to="/">See your trips</Link></main>

  const role = data.members.find((m) => m.user_id === userId)?.role
  const view: TripView = {
    ...data, ...days, userId, role, documents,
    canEdit: !savedAt && (role === 'owner' || role === 'editor'),
    open: setOpen,
    reload: () => void load(),
  }

  return (
    <main className="trip">
      <Hero view={view} />
      <QuickActions view={view} />
      <div className="cards">
        {savedAt && <p className="offline" role="status">You're looking at the copy saved on this device {new Date(savedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.</p>}
        {(savedAt ? offlineCards : cards).map((Card, i) =>
          <Boundary key={i} message="This part couldn't load. Reload the page to try again."><Card view={view} /></Boundary>)}
      </div>
      <Sheets open={open} view={view} onClose={() => setOpen(null)} />
    </main>
  )
}
