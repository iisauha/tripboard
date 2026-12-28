import { supabase } from '../supabase'

export const BUCKET = 'trip-files'
export const PHOTOS = 'trip-photos'
export const MAX_BYTES = 10 * 1024 * 1024
const ALLOWED = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic']

// Reads the file's first bytes, because a name or a browser's guess can be wrong.
export async function fileType(file: Blob): Promise<string | null> {
  const b = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  const text = String.fromCharCode(...b)
  if (text.startsWith('%PDF-')) return 'application/pdf'
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (text.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png'
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') return 'image/webp'
  if (text.slice(4, 8) === 'ftyp' && ['heic', 'heix', 'mif1', 'msf1'].includes(text.slice(8, 12))) return 'image/heic'
  return null
}

// Pages opened from a downloaded file run with this app's rights, so the type
// comes from our own list and must match the contents. Never from the server's reply.
export async function download(path: string, type: string, title: string, bucket = BUCKET) {
  const { data, error } = await supabase.storage.from(bucket).download(path)
  if (error || !ALLOWED.includes(type) || (await fileType(data)) !== type) return null
  const ending = type === 'application/pdf' ? 'pdf' : type === 'image/jpeg' ? 'jpg' : type.slice(6)
  return new File([data], `${title.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() || 'file'}.${ending}`, { type })
}

// Opens the phone's own photo and file picker straight from a tap, with no form around it.
export function pickFile(accept: string, onPick: (file: File) => void) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = accept
  input.hidden = true
  // Safari can lose a field that isn't on the page before the person has chosen.
  input.onchange = () => { input.remove(); if (input.files?.[0]) onPick(input.files[0]) }
  input.oncancel = () => input.remove()
  document.body.append(input)
  input.click()
}
export const PHOTO_OR_PDF = ALLOWED.join()
