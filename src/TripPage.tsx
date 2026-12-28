import { useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { Loading } from './Loading'
import { Boundary } from './trip/Boundary'
import { offlineTabs, tabs } from './trip/cards'
import { Hero } from './trip/Hero'
import { QuickActions } from './trip/QuickActions'
import { Sheets } from './trip/Sheets'
import { useDocuments } from './tools/DocumentsCard'
import { useRows } from './tools/live'
import type { Fork } from './trip/forks'
import type { Moved } from './trip/late'
import { TabBar } from './trip/TabBar'
import { TopBar } from './trip/TopBar'
import { useDays, useTripData, type Open, type TripView } from './trip/view'

export function TripPage({ userId }: { userId: string }) {
  const { id } = useParams()
  const { data, failed, savedAt, load } = useTripData(id)
  const days = useDays(data?.trip)
  const documents = useDocuments(id!)
  const forks = useRows<Fork>(id!, 'forks', '*', 'created_at')
  const [open, setOpen] = useState<Open | null>(null)
  const [moved, setMoved] = useState<Moved | null>(null)
  const [params, setParams] = useSearchParams()
  const content = useRef<HTMLDivElement>(null)
  const places = useRef<Record<string, number>>({})

  if (failed && !data) return <main className="plainpage"><h1>Couldn't load this trip</h1><p>Check your connection, then try again.</p><button onClick={() => void load()}>Try again</button></main>
  if (data === undefined) return <Loading />
  if (data === null) return <main className="plainpage"><h1>This trip isn't open to you</h1><p>It may have been deleted, or its owner may need to invite you.</p><Link className="button" to="/">See your trips</Link></main>

  const role = data.members.find((m) => m.user_id === userId)?.role
  const view: TripView = {
    ...data, ...days, userId, role, documents, forks,
    canEdit: !savedAt && (role === 'owner' || role === 'editor'),
    open: setOpen,
    moved, setMoved,
    reload: load,
  }
  const shown = savedAt ? offlineTabs : tabs
  const tab = shown.find((t) => t.id === params.get('tab')) ?? shown[0]!

  function pick(next: string) {
    const box = content.current
    // On a computer the cards scroll by themselves, on a phone the whole page does.
    const go = (top: number, behavior: ScrollBehavior = 'instant') => { box?.scrollTo({ top, behavior }); window.scrollTo({ top, behavior }) }
    if (next === tab.id) return go(0, 'smooth')
    places.current[tab.id] = Math.max(window.scrollY, box?.scrollTop ?? 0)
    setParams(next === shown[0]!.id ? {} : { tab: next }, { replace: true, preventScrollReset: true })
    // Each tab opens where it was left.
    requestAnimationFrame(() => go(places.current[next] ?? 0))
  }

  return (
    <main className="trip" data-tab={tab === shown[0] ? undefined : tab.id}>
      <TopBar view={view} always={tab !== shown[0]} />
      <Hero view={view} />
      <QuickActions view={view} />
      {shown.length > 1 && <TabBar tabs={shown} current={tab.id} onPick={pick} />}
      <div className="cards" ref={content}>
        {savedAt && <p className="offline" role="status">You're looking at the copy saved on this device {new Date(savedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.</p>}
        {/* Every tab stays loaded, so switching is instant and nothing typed is lost. */}
        {shown.map((t) => <div key={t.id} className="tabpanel" hidden={t !== tab}>{t.cards.map((Card, i) =>
          <Boundary key={i} message="This part couldn't load. Reload the page to try again."><Card view={view} /></Boundary>)}</div>)}
      </div>
      <Sheets open={open} view={view} onClose={() => setOpen(null)} />
    </main>
  )
}
