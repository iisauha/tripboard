import type { ComponentType } from 'react'
import { CostCard } from './CostCard'
import { DayCard } from './DayCard'
import { AllFlights, NextFlight } from './FlightCard'
import { IdeasCard, ToBookCard } from './ListCards'
import type { TripView } from './view'

// The trip page from top to bottom. To add a feature, write a component that
// takes `view`, returns null when it has nothing to show, and list it here.
export const cards: ComponentType<{ view: TripView }>[] = [
  NextFlight,
  DayCard,
  ToBookCard,
  IdeasCard,
  CostCard,
  AllFlights,
]
