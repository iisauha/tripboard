import type { ReactNode } from 'react'
import { Line, Lines } from '../Form'
import { Icon } from '../Icon'
import type { Item } from '../supabase'
import { AttachedFiles, AttachmentButtons, AttachmentRows } from '../tools/Attachments'
import { EventNotes } from './EventNotes'
import { linkName, linksOf } from './links'
import type { TripView } from './view'

// What was added to an event: its links, then its notes, then its files last. `before` and
// `children` are more rows around them. `addNotes` keeps a row for notes while there are none.
export function ItemLines({ item, view, before, children, addNotes }: { item: Item; view: TripView; before?: ReactNode; children?: ReactNode; addNotes?: boolean }) {
  return <>
    <Lines>
      {before}
      <AttachmentRows itemId={item.id} view={view} />
      {linksOf(item).map((u) => <Line key={u} icon="link" title={linkName(u)} href={u} />)}
      <EventNotes item={item} view={view} add={addNotes} />
      {children}
    </Lines>
    <AttachedFiles itemId={item.id} view={view} />
  </>
}

// The small buttons that add one more thing to an event. Viewers can add files of their own.
export function ItemBits({ item, view, onBackup, onPlace }: { item: Item; view: TripView; onBackup?: () => void; onPlace?: () => void }) {
  if (!view.documents.rows && !onBackup && !onPlace) return null
  return <div className="bits">{onPlace && <button type="button" aria-label="Add place inside" onClick={onPlace}><Icon name="plus" />Place</button>}
    <AttachmentButtons itemId={item.id} view={view} />
    {onBackup && <button type="button" aria-label="Add backup" onClick={onBackup}><Icon name="plus" />Backup</button>}</div>
}
