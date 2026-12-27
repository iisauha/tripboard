// Keeps the app's own files so it opens without a connection. Requests to other
// hosts, such as Supabase, are never touched, so no trip data is stored here.
const CACHE = 'tripboard-app'
const HOME = new URL('./', self.location).href
const ASSETS = new URL('./assets/', self.location).href

async function storePage(response) {
  const cache = await caches.open(CACHE)
  const html = await response.clone().text()
  const files = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map((m) => new URL(m[1], HOME).href).filter((url) => url.startsWith(HOME) && url !== HOME)
  const had = new Set((await cache.keys()).map((r) => r.url))
  const missing = files.filter((url) => !had.has(url))
  await cache.addAll(missing)
  // The page goes in last, so a stored page always has its files.
  await cache.put(HOME, response)
  if (!missing.length) return // same version, so parts loaded later are still good
  const keep = new Set([HOME, ...files])
  await Promise.all([...had].filter((url) => !keep.has(url)).map((url) => cache.delete(url)))
}

self.addEventListener('install', (event) => {
  event.waitUntil(fetch(HOME, { cache: 'no-cache' }).then((r) => {
    if (!r.ok) throw new Error('The app could not be stored')
    return storePage(r)
  }).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || !request.url.startsWith(HOME)) return
  if (request.mode === 'navigate') {
    // Always ask the server, because GitHub Pages lets browsers reuse a page for 10 minutes.
    event.respondWith(fetch(request, { cache: 'no-cache' }).then((response) => {
      // Only the home page is stored. It serves every address in the app.
      if (response.ok && request.url.split(/[?#]/)[0] === HOME) event.waitUntil(storePage(response.clone()).catch(() => {}))
      return response
    }, async () => (await caches.match(HOME)) ?? Response.error()))
  } else if (request.url.startsWith(ASSETS)) {
    // Built files have a hash in their name, so a stored one never goes stale.
    event.respondWith(caches.match(request).then((hit) => hit ?? fetch(request).then((response) => {
      if (response.ok) { const copy = response.clone(); event.waitUntil(caches.open(CACHE).then((c) => c.put(request, copy))) }
      return response
    })))
  } else {
    event.respondWith(fetch(request).catch(async () => (await caches.match(request)) ?? Response.error()))
  }
})
