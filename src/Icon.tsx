import type { Kind } from './supabase'

const paths = {
  flight: 'M21 15.5v-2l-7.5-4.6V4.2a1.5 1.5 0 0 0-3 0v4.7L3 13.5v2l7.5-2.2v4.6L8.4 19.5V21l3.6-1 3.6 1v-1.5l-2.1-1.6v-4.6z',
  lodging: 'M3 6v13M3 16h18v3M21 16v-3a3 3 0 0 0-3-3h-7v6M7 13.2a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4z',
  food: 'M7 3v18M4 3v5a3 3 0 0 0 6 0V3M17 21v-7h-2.5V8c0-3 1.2-5 2.5-5z',
  activity: 'M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  transport: 'M5 17V9.5A3.5 3.5 0 0 1 8.5 6h7A3.5 3.5 0 0 1 19 9.5V17zM5 12.5h14M7.5 17v2.5M16.5 17v2.5M8.5 14.8h.01M15.5 14.8h.01',
  note: 'M6 3h9l4 4v14H6zM9.5 11h6M9.5 15h6',
  plus: 'M12 5v14M5 12h14',
  people: 'M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 5a3.3 3.3 0 0 1 0 6.3M18 14.5a6 6 0 0 1 3.5 5.5',
  calendar: 'M4 6h16v14H4zM4 10.5h16M8.5 3.5v4M15.5 3.5v4',
  wallet: 'M4 7h16v12H4zM4 7l11-3v3M16 13h.01',
  bell: 'M12 7.5v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  bulb: 'M9 18h6M10 21h4M8.5 15a6 6 0 1 1 7 0c-.5.5-.5 1.5-.5 3h-6c0-1.5 0-2.5-.5-3z',
  close: 'M6 6l12 12M18 6L6 18',
}
export type IconName = keyof typeof paths | Kind

export const Icon = ({ name }: { name: IconName }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" className={name === 'flight' ? 'solid' : ''}>
    <path d={paths[name]} />
  </svg>
)
export const Badge = ({ name }: { name: IconName }) => <span className={`badge ${name}`}><Icon name={name} /></span>
