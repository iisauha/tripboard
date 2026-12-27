# Tripboard

A private, shared trip planner: one itinerary that everyone on the trip can edit.

- `src/` web app (React, TypeScript, Vite)
- `supabase/migrations/` the database, including every access rule
- `supabase/tests/` security tests that try to break in as an outsider, viewer, editor and owner
- `docs/architecture.md` how it fits together and why

## Run it

    cp .env.example .env.local   # fill in the project URL and publishable key
    npm ci
    npm run dev

`npm run test:fn` tests the flight lookup function without calling any outside service.
`npm run test:db` runs the security tests in a throwaway local Postgres database.
`npm run test:screens` opens the built app at phone and laptop size with a stand-in for the database, so run `npm run build` first.
