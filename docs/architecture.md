# Architecture

    Phone or laptop (web app on GitHub Pages, under /tripboard/)
      |-- Supabase Auth       Google sign-in
      |-- Supabase Postgres   trips, items, bookings; access decided by row-level security
      |-- Supabase Realtime   live edits
      |-- Edge Functions      hold secret keys (flight lookup)
      |-- OpenFreeMap           map tiles from OpenStreetMap data, no key
      |-- Photon, Nominatim     place search in the same data, no key
      |-- Google Maps links    routes opened from the itinerary order, no key

## Rules
1. The database decides who sees what. The app is never trusted to enforce access.
2. Schema changes only happen through files in `supabase/migrations`.
3. Every new table gets row-level security and a break-in test in the same commit.
4. Secret keys live only in Supabase function secrets. Anything named `VITE_` is public.
5. Never store passport numbers, payment cards or passwords.

## Who can do what
| | Owner | Editor | Viewer | Anyone else |
|---|---|---|---|---|
| Read the trip and shared bookings | yes | yes | yes | no |
| Change the itinerary | yes | yes | no | no |
| Invite, remove, change roles, delete trip | yes | no | no | no |
| See another person's private booking | no | no | no | no |

"Private" means hidden from other users, including the trip's owner.

## Encryption
- **Everything** travels over TLS and sits on encrypted disks (Supabase does both).
- **Booking codes, seats and booking notes** are also encrypted in the database with a
  random key kept in Supabase Vault. The app reads and writes them only through
  `trip_reservations` and `save_reservation`. A copied table or database dump does not
  show them.
- **Not covered:** trip names, itinerary, addresses and flights are readable by whoever
  administers the Supabase project, and so are bookings, since an administrator can use
  the key. This is not end-to-end encryption. That would need a key on each device, and
  losing it would lose the trip.
- Moving the data to another project by hand needs the old project's Vault root key.

## Accounts
A trigger on `auth.users` refuses anyone who does not come through Google, and refuses
everyone once `private.settings.max_accounts` (2) is reached. It works whatever the
dashboard says. To add a traveler, raise the number in the Supabase SQL editor.

## Publishing
A push to `main` runs every check, then publishes `dist` to GitHub Pages. Pages has no
rewrites or custom headers, so the build adds `404.html` and `join.html` copies of the app
and puts the content security policy in a meta tag (`vite.config.ts`). A meta tag cannot
forbid framing, so the app refuses to start inside a frame. In code, build links from
`BASE` in `src/base.ts`, never from `/`.

All of one account's GitHub Pages sites share a browser origin. Any other site published
under the same `github.io` name could read a Tripboard session, so publish nothing
untrusted there.

## Decisions
- **Invites:** random link, works once, expires in 3 days. Only its hash is stored.
- **Conflicts:** last save wins per row.
- **Time:** itinerary times are local to the city. Flights store real instants plus both time zones.
- **Flight lookup:** the `flight-lookup` function checks the sign-in, then the database checks that
  the person can edit the trip. Answers are saved for up to 7 days (the provider's limit), and
  calls stop at 180 a month, or 15 a day per person, to stay inside the free plan. Without the
  `AERODATABOX_RAPIDAPI_KEY` secret, lookup is off and flights are typed in by hand.
- **Maps:** OpenStreetMap data, because Google's free demo key bans production use and a
  standard key needs a card. If Google is added later, switch search and map together: its
  terms forbid showing Places results on another map, or keeping coordinates past 30 days.
- **Place search** runs only when asked, never per keystroke. Photon is tried first,
  then Nominatim. Both are for occasional use, promise no uptime, and see the search text
  and a rough area.
- **Route links** hold at most 5 stops on phones and 11 elsewhere, Google's documented limit.
- **Live sync:** Realtime does not filter delete events by access rules, so they can reveal a
  deleted row's random ID, never its contents.
- **Leaving a trip** erases that person's private bookings. The last owner must hand over or
  delete the trip first, and that also applies before deleting an account.
- **Day order:** stops with a time sort by the clock. A stop without one keeps `position`, counted in
  minutes into the day, so it stays between its neighbors (`src/trip/order.ts`).
- **Travel** is stored on the stop you arrive at: how you got there from the stop before.
- **Cover photos** are shrunk and redrawn on the device, which drops hidden location data, then kept
  in `trip_covers` under the same access rules as the trip. No outside image host is used.
