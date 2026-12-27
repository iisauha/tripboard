import type { ComponentType } from 'react'
import type { IconName } from '../Icon'
import { DayCard } from './DayCard'
import { NextFlight, OtherFlights } from './FlightCard'
import { ToBookCard } from './ListCards'
import { DocumentsCard } from '../tools/DocumentsCard'
import { ExpensesCard } from '../tools/ExpensesCard'
import { IdeasCard, VoteCard } from '../tools/IdeasCard'
import { JournalCard } from '../tools/JournalCard'
import { ListsCard } from '../tools/ListsCard'
import { TakeAlongCard } from '../tools/TakeAlongCard'
import type { TripView } from './view'

type Card = ComponentType<{ view: TripView }>
export type Tab = { id: string; label: string; icon: IconName; cards: Card[] }

// The trip page, tab by tab and top to bottom. To add a feature, write a component
// that takes `view`, returns null when it has nothing to show, and list it here.
export const tabs: Tab[] = [
  { id: 'plan', label: 'Plan', icon: 'calendar', cards: [NextFlight, DayCard, ToBookCard, OtherFlights] },
  { id: 'ideas', label: 'Ideas', icon: 'bulb', cards: [IdeasCard, VoteCard] },
  { id: 'costs', label: 'Costs', icon: 'wallet', cards: [ExpensesCard] },
  { id: 'documents', label: 'Documents', icon: 'folder', cards: [DocumentsCard, ListsCard, TakeAlongCard] },
  { id: 'journal', label: 'Journal', icon: 'journal', cards: [JournalCard] },
]

// These need only the saved itinerary, so they also work without a connection.
export const offlineTabs: Tab[] = [
  tabs[0]!,
  { ...tabs[1]!, cards: [IdeasCard] },
]
