import { expect, test } from '@playwright/test'
import { fake, flight, FRIEND, item, ME, TRIP } from './fake.ts'

const GONE = '00000000-0000-4000-8000-0000000000cc'

test('an event says who added it, and only when it is known', async ({ page }) => {
  const f = item({ kind: 'flight', title: 'JFK to LIS', day: '2030-06-02', created_by: FRIEND })
  await fake(page, { flights: [flight(f.id)], items: [f,
    item({ title: 'Old fort', start_time: '12:00:00', address: 'Harbor road 3', created_by: FRIEND }), item({ title: 'Fish market', start_time: '13:00:00', created_by: ME }),
    item({ title: 'Harbor hotel', kind: 'lodging', day: '2030-06-03', end_day: '2030-06-05', address: 'Harbor road 9', start_time: '18:00:00', created_by: FRIEND }),
    item({ title: 'City museum', start_time: '14:00:00', created_by: GONE }), item({ title: 'River cruise', start_time: '15:00:00', created_by: null }),
    item({ title: 'Walk to the pier', kind: 'transport', travel_mode: 'walk', start_time: '16:00:00', created_by: FRIEND })] })
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: 'Monday, Jun 3', exact: true }).click()
  const sheet = page.getByRole('dialog')
  for (const [name, by] of [['Old fort', 'Added by Sam'], ['Fish market', 'Added by you'], ['City museum', 'Added by a former traveler'],
    ['River cruise', null], ['Check in at Harbor hotel', 'Added by Sam'], ['Walk to the pier', 'Added by Sam'], ['Land in Lisbon', 'Added by Sam']] as const) {
    await page.getByRole('button', { name: new RegExp(name) }).first().click()
    await expect(sheet).toBeVisible()
    if (by) await expect(sheet.getByText(by, { exact: true })).toBeVisible()
    else await expect(sheet.getByText(/Added by/)).toHaveCount(0)
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-${name}.png` })
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
  }
})

test('a trip with one person does not say who added what', async ({ page }) => {
  await fake(page, { items: [item({ title: 'Old fort', created_by: ME })],
    trip_members: [{ trip_id: TRIP, user_id: ME, role: 'owner', joined_at: '1', profiles: { display_name: 'Alex Sample' } }] })
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: /Old fort/ }).first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByText(/Added by/)).toHaveCount(0)
})
