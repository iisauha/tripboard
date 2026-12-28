import type { PDFDocumentLoadingTask } from 'pdfjs-dist'
import type { Doc } from './DocumentsCard'
import { download } from './files'

// One sheet of paper: a page of a PDF, or a photo.
export type Page = { url: string; name: string; first: boolean }
export type Files = { pages: Page[]; missing: string[]; free: () => void }

const MOST = 60 // More pages than this can run a phone out of memory.
const LONG_SIDE = 2200 // Pixels. About 190 dots an inch, enough to scan a ticket's code.

// A browser can't print a PDF from inside a page, so Mozilla's PDF.js draws each page as a
// picture first. Everything happens on the device. It loads only when someone prints files.
async function openPdf(file: File): Promise<PDFDocumentLoadingTask> {
  const [pdfjs, { default: worker }] = await Promise.all([
    // The build for older browsers, since phones aren't always up to date.
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ])
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  // Fonts and image formats that a PDF can leave out, copied by vite.config.ts.
  const parts = `${window.location.origin}${import.meta.env.BASE_URL}pdf/`
  return pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), enableXfa: false,
    cMapUrl: `${parts}cmaps/`, standardFontDataUrl: `${parts}standard_fonts/`, wasmUrl: `${parts}wasm/`, iccUrl: `${parts}iccs/` })
}

async function drawPdf(file: File, room: number, add: (picture: Blob) => void, stopped: () => boolean) {
  const task = await openPdf(file)
  try {
    const pdf = await task.promise
    for (let n = 1; n <= Math.min(pdf.numPages, room) && !stopped(); n++) {
      const page = await pdf.getPage(n)
      const size = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: LONG_SIDE / Math.max(size.width, size.height) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      await page.render({ canvas, viewport, intent: 'print' }).promise
      const picture = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', .92))
      canvas.width = canvas.height = 0 // Safari keeps the memory otherwise.
      page.cleanup()
      if (!picture) throw new Error('The page could not be drawn')
      add(picture)
    }
    return pdf.numPages
  } finally { void task.destroy() }
}

// Every file in order. One that won't open is named in `missing`, and the rest still print.
export async function loadFiles(docs: Doc[], onNext: (n: number) => void, stopped: () => boolean): Promise<Files> {
  const pages: Page[] = []
  const missing: string[] = []
  for (const [n, d] of docs.entries()) {
    if (stopped()) break
    onNext(n + 1)
    const before = pages.length
    const add = (picture: Blob) => { pages.push({ url: URL.createObjectURL(picture), name: d.title, first: pages.length === before }) }
    try {
      const file = pages.length < MOST && d.path && d.mime_type ? await download(d.path, d.mime_type, d.title) : null
      if (!file) throw new Error('No file')
      if (file.type === 'application/pdf') {
        const room = MOST - pages.length
        if (await drawPdf(file, room, add, stopped) > room) missing.push(`the rest of ${d.title}`)
      } else {
        // Not every browser can show every photo, such as an iPhone's HEIC.
        const url = URL.createObjectURL(file)
        const photo = new Image()
        photo.src = url
        await photo.decode().finally(() => URL.revokeObjectURL(url))
        add(file)
      }
    } catch {
      missing.push(pages.length > before ? `the rest of ${d.title}` : d.title)
    }
  }
  return { pages, missing, free: () => pages.forEach((p) => URL.revokeObjectURL(p.url)) }
}
