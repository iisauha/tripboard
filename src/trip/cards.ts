import type { ComponentType } from 'react'
import type { IconName } from '../Icon'
import { DayCard } from './DayCard'
import { NextFlight } from './FlightCard'
import { ToBookCard } from './ListCards'
import { DocumentsCard } from '../tools/DocumentsCard'
import { ExpensesCard } from '../tools/ExpensesCard'
import { ListsCard } from '../tools/ListsCard'
import { TakeAlongCard } from '../tools/TakeAlongCard'
import { Unscheduled } from './Unscheduled'
import type { TripView } from './view'

type Card = ComponentType<{ view: TripView }>
export type Tab = { id: string; label: string; icon: IconName; cards: Card[] }

// The trip page, tab by tab and top to bottom. To add a feature, write a component
// that takes `view`, returns null when it has nothing to show, and list it here.
// Ideas, voting and the journal are switched off on purpose. Their code (IdeasCard, VoteCard,
// JournalCard) and saved data are kept, so listing them again brings them back.
export const tabs: Tab[] = [
  { id: 'plan', label: 'Itinerary', icon: 'calendar', cards: [NextFlight, DayCard, Unscheduled, ToBookCard] },
  { id: 'costs', label: 'Costs', icon: 'wallet', cards: [ExpensesCard] },
  { id: 'documents', label: 'Documents', icon: 'folder', cards: [DocumentsCard, ListsCard, TakeAlongCard] },
]

// This needs only the saved itinerary, so it also works without a connection.
export const offlineTabs: Tab[] = [tabs[0]!]
