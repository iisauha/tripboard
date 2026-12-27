import type { TripData } from '../trip/view'

// Trips a person chose to keep on this device. Off by default, because every
// site on iisauha.github.io shares this browser storage and could read it.
// Booking codes, documents, costs and lists are never saved here.
export type Saved = { id: string; userId: string; savedAt: string; data: TripData }

function store<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('tripboard', 1)
    opening.onupgradeneeded = () => opening.result.createObjectStore('trips', { keyPath: 'id' })
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => {
      const db = opening.result
      const tx = db.transaction('trips', mode)
      const request = work(tx.objectStore('trips'))
      tx.oncomplete = () => { db.close(); resolve(request.result) }
      tx.onabort = tx.onerror = () => { db.close(); reject(tx.error) }
    }
  })
}

export const savedTrip = (id: string) => store<Saved | undefined>('readonly', (s) => s.get(id)).catch(() => undefined)
export const savedTrips = () => store<Saved[]>('readonly', (s) => s.getAll()).catch(() => [])
export const saveTrip = (userId: string, data: TripData) =>
  store('readwrite', (s) => s.put({ id: data.trip.id, userId, savedAt: new Date().toISOString(), data } satisfies Saved))
export const forgetTrip = (id: string) => store('readwrite', (s) => s.delete(id)).catch(() => undefined)
export const forgetAllTrips = () => store('readwrite', (s) => s.clear()).catch(() => undefined)

// Refreshes a copy only if the person already asked for one.
export async function updateSaved(data: TripData) {
  const old = await savedTrip(data.trip.id)
  if (old) await saveTrip(old.userId, data).catch(() => undefined)
}

// Someone else signed in on this device, so the last person's copies go.
export async function forgetOthersTrips(userId: string) {
  for (const copy of await savedTrips()) if (copy.userId !== userId) await forgetTrip(copy.id)
}
