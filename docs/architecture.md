# Architecture

    Phone or laptop (web app on GitHub Pages, under /tripboard/)
      |-- Supabase Auth       Google sign-in
      |-- Supabase Postgres   trips, items, bookings; access decided by row-level security
      |-- Supabase Realtime   live edits
      |-- Edge Functions      hold secret keys (flight lookup)
      |-- OpenFreeMap           map tiles from OpenStreetMap data, no key
      |-- Photon, Nominatim     place search in the same data, no key
      |-- Wikimedia Commons     photos of destinations, no key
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
| Vote on options, keep private lists and documents | yes | yes | yes | no |
| Pick the winner, change costs, shared lists and documents | yes | yes | no | no |
| See another person's private booking, list or document | no | no | no | no |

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

Open and installed apps move to a new build by themselves (`src/updates.ts`). They look for
one on opening, on coming back to the app and every 5 minutes. They reload only when nobody
has touched the screen for a minute (or the app was just opened) and no sheet, typed text or
save would be lost. Otherwise a bar offers the update. Put forms in a `Sheet`, or in fields
that empty after saving, so this keeps working.

All of one account's GitHub Pages sites share a browser origin. Any other site published
under the same `github.io` name could read a Tripboard session, so publish nothing
untrusted there.

## Decisions
- **Invites:** random link, works once, expires in 3 days. Only its hash is stored.
  Every unused link for a trip ends when anyone leaves, is removed or changes role.
- **Conflicts:** last save wins per row.
- **Time:** itinerary times are local to the city. Flights store real instants plus both time zones.
- **Flight lookup:** the `flight-lookup` function checks the sign-in, then the database checks that
  the person can edit the trip. Answers are saved for up to 7 days (the provider's limit), and
  calls stop at 180 a month, or 15 a day per person, to stay inside the free plan. Without the
  `AERODATABOX_RAPIDAPI_KEY` secret, lookup is off and flights are typed in by hand.
- **Maps:** OpenStreetMap data, because Google's free demo key bans production use and a
  standard key needs a card. If Google is added later, switch search and map together: its
  terms forbid showing Places results on another map, or keeping coordinates past 30 days.
- **Place search** never sends a web address, and typing sends nothing. It runs only on the Find row,
  the Search button, Return, or a pasted Google link, which holds a place's name. Photon is tried first,
  then Nominatim when Photon fails or finds nothing within about 50 km. Results near that day's
  events or city come first, and only a rough area (0.1 degree) or the city's name is sent. Photon
  allows "very occasional searches" and Nominatim bans autocomplete, so no suggestions while typing.
  Neither promises uptime, and both see the search text and a rough area. Anything typed can be used
  as the address without a match, and Google Maps routes send it as typed.
- **Day route:** `src/maps/dayRoute.ts` works out one route per day from `buildSchedule`'s entries
  each time it draws, so it follows any change of order, time, backup or plan. Nothing is stored.
  A flight splits it. One link holds one way of travelling, so a mixed day opens by car.
  Two events in a row at one place are one stop, except dropping bags and checking in, which each
  get a number. Google still gets that place once.
  Tapping the row picks where it starts and ends (`RoutePicker.tsx`), kept in `day_routes` for everyone on the trip. Each end is the id of a
  stop, not a place in line, so the route follows the day. An empty end is the day's own, and so is one whose stop was deleted. The day's map
  shows the same stops. A viewer's choice lasts until they leave the page.
- **What Google gets per stop** (`placeText` in `src/maps/routes.ts`): the address when it has a
  house number, or the place's name with it when it only names the area, so stops show as real
  places. Coordinates are the fallback when neither would surely find the right spot. Typed titles
  stay out where possible: "Check in" plus a full address opened the shop next door when tried.
- **Names:** an event's title starts as the place's own name and can be anything. When it differs, `items.place_name`
  keeps the place's name, and Google gets that or the address, never the title. Renaming also puts the street in
  the address if it was only in the name (`fullAddress`).
- **Day map** numbers every stop like the route. Stops with only an address are looked up when the
  map opens, and an editor's app saves the spot on the event, so each is looked up once. A spot for
  a vague address is a guess, so it is not saved. When only the street is found the pin is dashed and
  not saved either. An editor can put such a stop, or one not found, on the map with a tap. All place searches keep 1.1 seconds apart. Airport positions come from OurAirports (public domain).
- **Route links** hold at most 5 stops on phones and 11 elsewhere, Google's documented limit.
- **Directions from here** (`fromHere` in `src/trip/travel.ts`) is a Google Maps link without a start. Google
  then uses the phone's location, and asks for it itself. This app never asks for, sees or stores it.
- **Live sync:** Realtime does not filter delete events by access rules, so they can reveal a
  deleted row's random ID, never its contents.
- **Leaving a trip** erases that person's private bookings. The last owner must hand over or
  delete the trip first, and that also applies before deleting an account.
- **Day order:** stops with a time sort by the clock. A stop without one keeps `position`, counted in
  minutes into the day, so it stays between its neighbors (`src/trip/order.ts`).
- **Travel lines** (`WayRow` in `src/trip/Timeline.tsx`): all travel, airport rides too, is a small line with a bent arrow
  under the event before it, with no divider around it and no clock time (that is in its popup). Between two events with a place, `src/trip/ways.ts` guesses one when nobody saved it: a walk
  up to 30 minutes, else Taxi/Uber, with minutes from the distance alone. A guess is never stored. A tap changes
  the way of going (`travel_mode`, or `items.ways` for a bag drop or check-out) and the minutes (`items.ways`), which count
  only from the row they were set from, so they never move to two other places. When an editor opens a
  day, `src/maps/useSpots.ts` sends addresses without a position to the free place search, once each, and saves the exact ones.
- **Travel** to the next event is stored on that event, and shows as that line. Any other way,
  such as "Walk back to the hotel", is an item of its own: `kind` transport with a `travel_mode`. It follows
  the event in `after_item_id`, or the backup that replaced it, so it moves when that event's time does. When the event is
  deleted or on another day, it keeps its own place. Both open in `src/trip/TravelSheet.tsx`; names are in `modes.ts`.
- **Whole-trip schedule** (`src/trip/schedule.ts`) is worked out on the device from flights, stays and
  stops. Landings, layovers, bag drops and check-outs are never stored as events. "Now" uses the time zone of the last
  place flown to, or of the city due by that day.
- **One list, one row:** the itinerary is the only place an event shows. Every event except travel is an `EventRow` of the
  same height (`src/trip/Timeline.tsx`): its name, one short line of details (`details.ts`, at most two things), and
  its time. Everything else is in `EventSheet.tsx`. Under the day sit
  "Easy to forget" and "Extras" (`DayExtras.tsx`).
- **Extras** are ideas that are not on the itinerary: items whose `day` is empty. `extra_day` says which day an extra is for, and it shows
  only under that day. Without one, or when that day is no longer in the trip, it shows under every day as "Any day", so none gets lost.
  They stay out of the schedule, the day's route and the travel lines until someone gives them a `day`. Each has its own directions
  from where the phone is (`fromHere`).
- **Places inside an event** (`item_places`, `src/trip/EventPlaces.tsx`) are for an activity or food that covers several, such as exploring one
  part of town. They show as bullets under its row, and in its popup each has its own directions from here. They have an order but
  no times. On the day's route and map they are the stops, in place of the event, which is only an area. An event with a house number
  stays a stop before them (`src/trip/inside.ts`). Travel lines lead to the first and leave from the last. Deleting the event deletes them.
- **Added by:** an event's popup says who added it (`src/trip/addedBy.ts`), from `items.created_by`. The database sets that
  on insert and `keep_creator` stops anyone changing it. It is hidden on a trip with one person, and says "a former traveler" for someone who left.
- **Crossing off:** a row's icon is its checkbox, and the red X shows for everyone on the trip. `items.crossed` lists which
  of an event's rows are done (`src/trip/crossed.ts`), since a stay or flight has several. It changes nothing else: costs, the
  day's route and the order stay. Editors only, and not on the offline copy. `status` 'done' is older and unused.
  A whole day is a row in `crossed_days`, crossed off with the icon beside its name. Every event that day then shows an X, but
  keeps its own underneath, so bringing the day back changes none of them.
- **Must-do or optional** (`items.priority`, empty when nobody said) is picked on the Priority row of the event's popup and shades all of that
  event's rows, green or light red (`src/trip/priority.css`). The word always leads the line under the name, since color alone
  doesn't work for everyone. It says whether an event can be skipped, never whether its time can move. The older
  `items.optional` is unused.
- **Event icons** (`items.icon`, empty for the kind's own) are picked by tapping the icon before the name in an event's popup.
  Food and activities have 20 each, listed in `src/trip/eventIcons.ts`. A new one also needs its shape in `Icon.tsx` and a migration for
  the check on the column. The color always stays the kind's. Use `eventIcon(item)` wherever an event shows its icon.
- **Popups** are built from `src/Form.tsx`: a title, rows with the answer in a pill on the right, and one main
  button. Use these parts instead of new ones. The real `select` or `input` lies invisibly over its pill, so phones
  open their own picker. What can be added, and in which order, is listed once in `src/trip/AddSheet.tsx`. Each kind has one name, in `src/kinds.ts`, for every screen.
- **Top of an installed iPhone app:** since iOS 26 the system blurs whatever is under its status bar. It stops when the
  page starts below the bar (so no `apple-mobile-web-app-status-bar-style` in `index.html`) and a fixed, opaque strip
  sits at the top edge (`.statusband`). iOS reads the first part when the app is added to the Home Screen, so an older
  icon keeps the blur until it is added again.
- **One day per page** (`src/trip/DayPages.tsx`): up and down the whole screen scrolls, and turning a day
  never moves it. The sideways slide is our own, not browser scroll snapping, which could stop between days on an
  iPhone. A swipe turns one page, and it always ends on a whole day. The date strip and its
  highlight slide with it; every date is drawn dark and light so none changes while it moves. Only the current day and the two beside it are drawn.
- **Stays** end on `end_day`, and `end_time` is then the check-out time. `bags_time` is when you leave your bags
  there before check-in. It gets a row of its own that day, and the day's route stops there.
- **Airport rides** are options in an `option_groups` row tied to one end of a flight. Picking one uses
  `choose_option`. The sheet (`src/trip/Transfers.tsx`) asks the same as any other travel. The other end is that day's
  stay, or the place saved in `place_*`. Google Maps gets its address or position, never just a name.
  When to leave or be at the airport is picked as a time but saved as `buffer_minutes`, so it moves along with the flight.
  `travel_minutes` starts as a guess from the distance (`travelMinutes` in `src/maps/routes.ts`), can be changed, and
  decides when to leave for a flight. Another place gets a new guess. Older fares are kept, but no longer asked for. Deleting the flight deletes its rides.
- **Easy to forget** (`src/trip/gaps.ts`) reminders are worked out, not stored. Only the ones someone
  dismissed are kept, in `hidden_hints`, for the whole trip. Airline and hotel habits are worded as typical.
  "Set alarm for" (`src/trip/alarm.ts`) shows the evening before a check-out or flight, counted back from the first thing
  that morning, the airport ride included. `alarms` keeps only how long before, so the time moves with the plans. The app cannot
  set a phone's alarm, and the wording says so.
- **Cover photos** someone uploads are shrunk and redrawn on the device, which drops hidden location
  data, then kept in `trip_covers` under the same access rules as the trip. An uploaded cover always wins.
- **Destinations** are the `trip_cities` rows, ordered by date. A day belongs to the place where it ends,
  and the cover fades slowly between their photos in order (`src/places/rotation.tsx`). It holds still in
  the background, with Reduce Motion on, and when someone uploaded a cover. The time zone is filled in only when it is certain.
- **Destination photos** come from Wikimedia Commons (`src/places/photos.ts`). Adding or renaming a place
  sends its name to Commons, and anyone who opens the trip loads the photo from Wikimedia, which sees
  their IP address. The database stores the address and credit, never the file, and accepts only
  Wikimedia addresses. A photo is only picked by itself
  when its Commons categories name that very place, in the country the time zone points to, so Porto never
  gets Porto Alegre. Otherwise the drawing shows. Only public domain, CC BY and CC BY-SA photos are used, and the credit must link to
  the photo's page wherever it shows. Commons can be busy or remove a file. The app then shows a
  drawing made from the place's name (`PlaceArt.tsx`). Commons serves fixed widths only, such as 500 and 1280.
- **Backups:** an event and its backups are one `option_groups` row. The chosen item is on a day, and
  the others have no day, a `backup_reason`, and show only inside the event. `swap_backup` trades places:
  the day always follows the event, but an item keeps its own time, booking, files, cost and map pin, so
  swapping back restores it. Nothing is ever cancelled, and the app warns when the event is booked or has a file, which may be its ticket. It can't
  warn about another traveler's private booking. A stay swaps only with a stay, and flights have no backups.
  A `plan` of B without a fork is older: a spare for the whole day, until someone names its event.
- **Fork in the road:** a `forks` row splits part of a day into two plans, each with any number of events.
  An event's `fork_branch` says which plan it belongs to and never changes with a switch. `items.plan` says
  if it is on the itinerary now ('A') or waiting ('B'). Switching is one update of `forks.plan`, and a trigger
  moves all its events in the same transaction, so the schedule, route, costs and calendar follow without
  knowing about forks. Another trigger (`sit_in_fork`) keeps each event's day and plan right whoever writes it.
  Moving an event to another day takes it out of the fork. Removing the fork keeps the plan that is on, and
  the other plan's events wait without a day. Flights and airport rides stay in both plans.
- **Voting:** a group where nothing is chosen yet takes votes (`option_votes`), then an editor picks one.
- **Costs** work like a shared spreadsheet (`src/tools/money.ts`). `save_expense` is the only way to write one, so
  what people paid and what they owe both always add up. Each person has one `expense_shares` row: `paid` is what
  they put in, `amount` is their share, `weight` is the percentage or shares typed in. Only the charged and settled
  ticks can be changed directly.
  A cost that is not charged yet ("Not paid yet" on screen) counts in the total but nobody owes for it. A settled one is left out of who owes whom.
  Spending per person is their share of everything charged, whoever paid.
  `record_payment` saves a payback only if no open cost changed since the person saw it. The payment that leaves
  everyone even also settles every open cost, and deleting it opens them again (`settled_with`).
  Adding one asks only how much, what for and who paid. An event gives the cost its name and type. The split,
  the day, the rate and a note wait behind More. Notes about money live on the cost (`expenses.note`), not the event.
  Each cost keeps the exchange rate typed in when it was saved. A trip's home currency is fixed once
  it has costs. Someone who leaves stays on the costs they were part of.
- **Attachments:** a ticket, file, link or note can belong to one event (`documents.item_id`) or the
  whole trip. Deleting an event keeps them and moves them to the whole trip. `src/tools/Attachments.tsx`
  has the rows and buttons for any sheet about an event. Files start private, because tickets carry names
  and codes. A link or note added on an event starts shared, and the popup says so. Whoever added
  something can change who sees it later. An event's notes have a row of their own, between its links
  and its files (`src/trip/EventNotes.tsx`). They show only there, not in Documents, until the event is deleted.
- **Trip settings** (`src/trip/EditTrip.tsx`) save one thing at a time. A trip's countries and home currency
  are kept in the database but no longer asked for. New trips use USD.
- **Files:** a stored file can be reached only through its `documents` row, so both follow the
  same rule. PDF and photos only, 10 MB each, 60 per trip. The app checks a file's contents,
  not only its name. Files are not encrypted by us beyond Supabase's encrypted disks. When a
  member leaves, their private rows go but the stored bytes stay in the private bucket, where no
  user can reach them, until the trip is deleted. A file's id is never accepted twice
  (`private.retired_files`), so a new row cannot point at old bytes.
- **Deleting a trip** goes through the `delete-trip` function, because an owner can't see, or remove,
  other people's private files. It confirms the owner with the caller's own rights, clears the
  trip's folder in both buckets, then deletes the trip as the caller.

- **Reordering a day:** stops trade time slots to shorten the straight-line distance. Flights,
  reservations and stops with no position never move. `reorder_day` saves all of it or nothing, and
  refuses if anyone edited a stop since. Undo lasts until you leave that day.
- **Journal:** (hidden too, data kept) only the author edits an entry, and the owner can also delete a shared one. Photos
  are shrunk and redrawn on the device first, which drops their location, and are limited to 300 a trip.
- **PDFs** are made in the browser (`src/tools/PdfSheet.tsx`, `papers.tsx`, `pdf.ts`): the itinerary, the costs or
  the saved documents, each a real file that opens like any saved document. Printing went through `window.print()`
  before, which some installed iPhone apps ignore. A PDF holds only what the person can already see, never a booking
  code, and nothing is uploaded. Each page is one picture drawn on a canvas, so any language works without a PDF or
  font library, but its text can't be selected. Links sit on top as real links, http and https only. City photos load
  with CORS, or the browser would refuse to save the page.
  For saved documents PDF.js (Mozilla, loaded only then) draws the pages of saved PDFs, 60 at most. Keep it up to
  date, since it reads files from strangers. It never runs scripts inside a PDF.

## Offline
`public/sw.js` stores the app's own files and nothing from other hosts. Trip data is stored on a
device (IndexedDB) only after someone turns it on for that trip. The copy holds the itinerary,
notes, flights, destinations and uploaded cover, and leaves out booking codes, documents, costs and lists. It is
read-only and not encrypted, and any site on the same `github.io` name could read it, which is why
it is off by default. Signing out, or signing in as someone else, erases it. So does opening a trip
you no longer belong to, but only once the device is online again.
