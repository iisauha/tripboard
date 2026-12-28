import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { LngLatBounds, Map as MapView, Marker, NavigationControl, Popup, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'

// Free vector maps with no key: https://openfreemap.org
const STYLE = 'https://tiles.openfreemap.org/styles/liberty'
setWorkerUrl(workerUrl)

export type Pin = { label: string; title: string; lat: number; lng: number; rough?: boolean }

// While `placing` holds a pin's number, a tap on the map puts that pin there and tells onTap.
export default function MapCanvas({ pins, placing, onTap }: { pins: Pin[]; placing?: string; onTap?: (at: { lat: number; lng: number }) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  // Live updates hand over new arrays with the same places. Only redraw on a real change.
  const key = JSON.stringify(pins)

  const draft = useRef<Marker>(null)
  const tapped = useEffectEvent((map: MapView, at: { lat: number; lng: number }) => {
    if (!placing) return
    if (!draft.current) {
      const pin = document.createElement('div')
      pin.className = 'mappin draft'
      pin.textContent = placing
      draft.current = new Marker({ element: pin }).setLngLat(at).addTo(map)
    } else draft.current.setLngLat(at)
    onTap?.({ lat: at.lat, lng: at.lng })
  })
  useEffect(() => () => { draft.current?.remove(); draft.current = null }, [placing])

  useEffect(() => {
    const pins = JSON.parse(key) as Pin[]
    const bounds = new LngLatBounds()
    for (const p of pins) bounds.extend([p.lng, p.lat])
    let map: MapView
    try {
      map = new MapView({
        container: box.current!, style: STYLE, bounds, cooperativeGestures: true,
        fitBoundsOptions: { padding: { top: 48, bottom: 64, left: 48, right: 60 }, maxZoom: 15 }, attributionControl: { compact: true },
      })
    } catch { return setFailed(true) }   // no WebGL
    let ready = false
    setFailed(false)
    map.on('error', () => { if (!ready) setFailed(true) })
    map.addControl(new NavigationControl({ showCompass: false }))
    map.on('load', () => {
      ready = true
      map.addSource('order', { type: 'geojson', data: { type: 'Feature', properties: {},
        geometry: { type: 'LineString', coordinates: pins.map((p) => [p.lng, p.lat]) } } })
      map.addLayer({ id: 'order', type: 'line', source: 'order', layout: { 'line-cap': 'round' },
        paint: { 'line-color': '#c2410c', 'line-width': 3, 'line-dasharray': [0.1, 2] } })
    })

    // Pins that would cover each other at this zoom share one that shows every number, such
    // as the hotel in the morning and at night. Zooming in pulls neighbours apart.
    let markers: Marker[] = []
    let drawn = ''
    const draw = () => {
      const groups: { x: number; y: number; pins: Pin[] }[] = []
      for (const p of pins) {
        const { x, y } = map.project([p.lng, p.lat])
        const near = groups.find((g) => Math.abs(g.x - x) < 15 + g.pins.length * 13 && Math.abs(g.y - y) < 28)
        if (near) near.pins.push(p)
        else groups.push({ x, y, pins: [p] })
      }
      const now = groups.map((g) => g.pins.map((p) => p.label).join(' · '))
      if (now.join() === drawn) return
      drawn = now.join()
      markers.forEach((m) => m.remove())
      markers = groups.map(({ pins: here }, i) => {
        const pin = document.createElement('button')
        pin.type = 'button'
        pin.className = here.some((p) => p.rough) ? 'mappin rough' : 'mappin'
        pin.textContent = now[i]!
        const names = here.map((p) => `${p.label}. ${p.title}`).join('\n')
        pin.setAttribute('aria-label', names)
        return new Marker({ element: pin }).setLngLat([here[0]!.lng, here[0]!.lat])
          .setPopup(new Popup({ offset: 20, className: 'mapname' }).setText(names)).addTo(map)
      })
    }
    draw()
    map.on('click', (e) => tapped(map, e.lngLat))
    map.on('zoomend', draw)
    map.on('resize', draw)
    return () => { draft.current = null; map.remove() }
  }, [key])

  return <div className={placing ? 'daymap placing' : 'daymap'}>
    <div ref={box} />
    {failed && <p role="status">The map couldn't load. The day's route still works.</p>}
  </div>
}
