import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Icon } from '../Icon'
import { shortDay } from '../time'
import type { TripView } from './view'

// Takes over from the photo once the trip's name has scrolled away, and on every tab without the photo.
export function TopBar({ view: { trip }, always }: { view: TripView; always: boolean }) {
  const [passed, setPassed] = useState(false)
  const shown = passed || always
  useEffect(() => {
    const title = document.querySelector('.hero .title')
    if (!title) return
    const watch = new IntersectionObserver(([e]) => setPassed(!e!.isIntersecting && e!.boundingClientRect.top < 0))
    watch.observe(title)
    return () => watch.disconnect()
  }, [])
  return (
    <div className="topbar" data-shown={shown} inert={!shown}>
      <p><b>{trip.title}</b><span>{shortDay(trip.start_date)} → {shortDay(trip.end_date)}</span></p>
      <Link to="/" className="round small" aria-label="Back to your trips"><Icon name="close" /></Link>
    </div>
  )
}
