import type { ComponentType } from 'react'
import { DayCard } from './DayCard'
import { AllFlights, NextFlight } from './FlightCard'
import { ToBookCard } from './ListCards'
import { DocumentsCard } from '../tools/DocumentsCard'
import { ExpensesCard } from '../tools/ExpensesCard'
import { IdeasCard, VoteCard } from '../tools/IdeasCard'
import { JournalCard } from '../tools/JournalCard'
import { ListsCard } from '../tools/ListsCard'
import { TakeAlongCard } from '../tools/TakeAlongCard'
import type { TripView } from './view'

// The trip page from top to bottom. To add a feature, write a component that
// takes `view`, returns null when it has nothing to show, and list it here.
export const cards: ComponentType<{ view: TripView }>[] = [
  NextFlight,
  DayCard,
  ToBookCard,
  VoteCard,
  IdeasCard,
  ExpensesCard,
  DocumentsCard,
  ListsCard,
  JournalCard,
  AllFlights,
  TakeAlongCard,
]

// These need only the saved itinerary, so they also work without a connection.
export const offlineCards: typeof cards = [NextFlight, DayCard, ToBookCard, IdeasCard, AllFlights]
