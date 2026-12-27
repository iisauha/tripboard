import assert from 'node:assert/strict'
import { test } from 'node:test'
import { linkName } from '../src/trip/links.ts'

test('well-known sites get their name', () => {
  for (const [url, name] of [
    ['https://www.airbnb.com/rooms/1', 'Airbnb'], ['https://www.airbnb.co.uk/rooms/1', 'Airbnb'], ['https://airbnb.fr/', 'Airbnb'],
    ['https://www.viator.com/tours/x', 'Viator'], ['https://www.google.com/maps/place/x', 'Google Maps'],
    ['https://maps.google.es/?q=x', 'Google Maps'], ['https://www.google.com/search?q=x', 'Google'],
    ['https://maps.app.goo.gl/x', 'Google Maps'], ['https://www.tripadvisor.com.au/x', 'Tripadvisor'],
  ] as const) assert.equal(linkName(url), name)
})

test('a lookalike address shows its real host', () => {
  for (const host of ['airbnb.example.com', 'google.example.com', 'tripadvisor.example.co.uk', 'viator.com.example.org', 'notairbnb.com'])
    assert.equal(linkName(`https://${host}/maps`), host)
})
