import { useState, type InputHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react'
import { Badge, Icon, type IconName } from './Icon'
import { clock, dayAndDate } from './time'
import './form.css'

// The parts every sheet is made of, so they all look and work the same: a title, one row per
// question with the answer in a soft pill on the right, and one main button at the bottom.
// Ask for as little as possible, and one thing per sheet.
//
//   <Sheet title="Add activity" onClose={onClose}>
//     <form onSubmit={save}>
//       <Chosen icon="activity" title={name} note={address} onChange={searchAgain} />
//       <Pick label="Day" value={day} options={days.map((d) => [d, dayAndDate(d)])} onChange={setDay} />
//       <PickTime label="Time" value={time} onChange={setTime} />
//       <Actions><button className="primary">Add activity</button></Actions>
//     </form>
//   </Sheet>

// The real control lies over the pill, unseen, so a tap opens the phone's own list or wheel
// while the pill stays only as wide as its answer.
const Pill = ({ text, empty, arrow = true, children }: { text: string; empty: boolean; arrow?: boolean; children: ReactNode }) => (
  <span className={empty ? 'pill none' : 'pill'}><span className="pilltext" aria-hidden="true">{text}</span>{arrow && <Icon name="down" />}{children}</span>
)
// The question alone, for a row with two pills, such as a day and a time:
//   <Ask label="Check in"><SelectPill label="Check in" … /><TimePill label="Check in time" … /></Ask>
export const Ask = ({ label, children }: { label: string; children: ReactNode }) => <div className="pick"><span className="ask" aria-hidden="true">{label}</span>{children}</div>
const openPicker = (e: { currentTarget: HTMLInputElement }) => { try { e.currentTarget.showPicker() } catch { /* The field still takes typing. */ } }

type Answer = { label: string; value: string; onChange: (value: string) => void; disabled?: boolean }
// `short` shows in the pill when the list needs more words, such as "Casa Azul, your stay".
export type Options = readonly (readonly [value: string, label: string, short?: string])[]

export function SelectPill({ label, value, options, onChange, disabled }: Answer & { options: Options }) {
  const picked = options.find(([v]) => v === value)
  const shown = picked?.[2] ?? picked?.[1] ?? 'Choose'
  return <Pill text={shown} empty={!value}><select aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
    {!options.some(([v]) => v === value) && <option value={value} disabled>Choose</option>}
    {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Pill>
}
export function TimePill({ label, value, empty = 'Any time', onChange, disabled }: Answer & { empty?: string }) {
  return <Pill text={value ? clock(value) ?? empty : empty} empty={!value} arrow={false}>
    <input type="time" aria-label={label} value={value} disabled={disabled} onClick={openPicker} onChange={(e) => onChange(e.target.value)} /></Pill>
}

// One answer from a list.
export const Pick = (p: Answer & { options: Options }) => <Ask label={p.label}><SelectPill {...p} /></Ask>
// A time of day, "HH:MM", or empty.
export const PickTime = (p: Answer & { empty?: string }) => <Ask label={p.label}><TimePill {...p} /></Ask>
// Any date, "YYYY-MM-DD". For a day of the trip use Pick with the trip's days.
export const PickDate = ({ label, value, onChange, disabled, min, max, required }: Answer & { min?: string; max?: string; required?: boolean }) => (
  <Ask label={label}><Pill text={value ? dayAndDate(value) : 'Choose'} empty={!value}>
    <input type="date" aria-label={label} value={value} min={min} max={max} required={required} disabled={disabled} onClick={openPicker} onChange={(e) => onChange(e.target.value)} /></Pill></Ask>
)
// A short thing to type, such as an airport code or a rate. `size` is its width in letters.
export const TextPill = ({ label, size = 6, ...input }: { label: string } & InputHTMLAttributes<HTMLInputElement>) => (
  <input className="pill typed" aria-label={label} style={{ width: `${size + 3}ch` }} autoComplete="off" {...input} />
)
// What to call it. It starts as the place's own name, which comes back when it is left empty.
export const NameRow = ({ value, place, onChange }: { value: string; place: string; onChange: (value: string) => void }) => (
  <Ask label="Name"><input className="pill typed named" aria-label="Name" value={value} placeholder={place} maxLength={200} autoComplete="off" autoCapitalize="words" enterKeyHint="done"
    onChange={(e) => onChange(e.target.value)} /></Ask>
)
// A pill that opens something of your own.
export const ButtonPill = ({ label, text, onClick, disabled }: { label: string; text: string; onClick: () => void; disabled?: boolean }) => (
  <button type="button" className="pill" aria-label={`${label}: ${text}`} disabled={disabled} onClick={onClick}><span className="pilltext">{text}</span><Icon name="down" /></button>
)

// The one big thing to type in a sheet, with an icon instead of a label above it.
export const Big = ({ label, icon, ...input }: { label: string; icon: IconName } & InputHTMLAttributes<HTMLInputElement>) => (
  <label className="big"><Icon name={icon} /><input aria-label={label} placeholder={label} autoComplete="off" {...input} /></label>
)

// The place that was picked, with a way back to the search.
// An address that starts with the place's own name doesn't show it twice.
export const Chosen = ({ icon, title, note, onChange }: { icon: IconName; title: string; note?: string | null; onChange?: () => void }) => (
  <div className="chosenplace"><Badge name={icon} /><p className="name">{title}{note && note !== title && <small>{note.startsWith(`${title}, `) ? note.slice(title.length + 2) : note}</small>}</p>
    {onChange && <button type="button" className="more" onClick={onChange}>Change</button>}</div>
)

// A list to tap through. `badge` is the round colored icon, `icon` the plain gray one.
export const Lines = ({ children }: { children: ReactNode }) => <ul className="lines">{children}</ul>
// `arrow={false}` is for rows in a card, where the value on the right is enough.
export function Line({ badge, icon, title, note, value, href, onClick, arrow = true, children }: {
  badge?: IconName; icon?: IconName; title: ReactNode; note?: ReactNode; value?: ReactNode; href?: string; onClick?: () => void; arrow?: boolean; children?: ReactNode
}) {
  const inside = <>{badge && <Badge name={badge} />}{icon && <span className="plainicon"><Icon name={icon} /></span>}
    <span className="name">{title}{note && <small>{note}</small>}</span>{value && <span className="when">{value}</span>}{children}</>
  return <li>{href ? <a href={href} target="_blank" rel="noopener noreferrer">{inside}<Icon name="right" /></a>
    : onClick ? <button type="button" onClick={onClick}>{inside}{arrow && <Icon name="right" />}</button> : <div>{inside}</div>}</li>
}

// Someone's initial in a circle. `n` is their place in the list, so neighbors differ in color.
export const Initial = ({ name, n = 0 }: { name: string; n?: number }) => <i className={n % 2 ? 'initial other' : 'initial'} aria-hidden="true">{name[0]}</i>

// Small buttons that each add one more thing, such as a file or a link.
export const AddBits = ({ bits }: { bits: { label: string; onClick: () => void }[] }) => (
  <div className="bits">{bits.map((b) => <button type="button" key={b.label} aria-label={`Add ${b.label.toLowerCase()}`} onClick={b.onClick}><Icon name="plus" />{b.label}</button>)}</div>
)

// A quiet button in words across the sheet, such as "Add place" or "Delete trip".
export const TextButton = ({ danger, children, onClick, disabled }: { danger?: boolean; children: ReactNode; onClick: () => void; disabled?: boolean }) => (
  <button type="button" className={danger ? 'textbutton danger' : 'textbutton'} disabled={disabled} onClick={onClick}>{children}</button>
)

// For a form's onKeyDown. On a phone the return key puts the keyboard away, and saving takes a
// tap on the main button. It would otherwise save a form that is only half filled in.
export function doneOnReturn(e: KeyboardEvent) {
  if (e.key !== 'Enter' || e.defaultPrevented || !(e.target instanceof HTMLInputElement) || !matchMedia('(pointer: coarse)').matches) return
  e.preventDefault()
  e.target.blur()
}

// The bottom of a sheet: the main button first, then at most one other.
export const Actions = ({ children }: { children: ReactNode }) => <div className="actions">{children}</div>
// Asks once more before it deletes.
export function Delete({ label = 'Delete', sure = 'Really delete?', disabled, onDelete }: { label?: string; sure?: string; disabled?: boolean; onDelete: () => void }) {
  const [asked, setAsked] = useState(false)
  return <button type="button" className="danger" disabled={disabled} onClick={() => (asked ? onDelete() : setAsked(true))}>{asked ? sure : label}</button>
}
