import type { PDFDocumentLoadingTask } from 'pdfjs-dist'
import type { Doc } from './DocumentsCard'
import { download } from './files'
import { HEIGHT, toPicture, type Page } from './pdf'

const MOST = 60 // More pages than this can run a phone out of memory.
const LONG_SIDE = 2200 // Pixels. About 200 dots an inch, enough to scan a ticket's code.
const STRIP = 56 // Room for the file's name above its first page.

// Mozilla's PDF.js draws each page of a saved PDF as a picture. Everything happens on the
// device. It loads only when someone asks for their files.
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

// One page of a file on a white page of its own shape, with the file's name above the first.
async function toPage(width: number, height: number, name: string | undefined, paint: (canvas: HTMLCanvasElement, c: CanvasRenderingContext2D, top: number) => unknown): Promise<Page> {
  const top = name ? STRIP : 0
  const canvas = document.createElement('canvas')
  const pixels: [number, number] = [canvas.width, canvas.height] = [Math.round(width), Math.round(height) + top]
  const c = canvas.getContext('2d')!
  c.fillStyle = '#fff'
  c.fillRect(0, 0, ...pixels)
  await paint(canvas, c, top)
  if (name) {
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.fillStyle = '#626c6f'
    c.font = '28px -apple-system, system-ui, sans-serif'
    c.fillText(name, 24, 38)
  }
  const size = HEIGHT / Math.max(...pixels)
  return { picture: await toPicture(canvas), pixels, width: pixels[0] * size, height: pixels[1] * size, links: [] }
}

async function addPdf(file: File, title: string, room: number, pages: Page[], stopped: () => boolean) {
  const task = await openPdf(file)
  try {
    const pdf = await task.promise
    for (let n = 1; n <= Math.min(pdf.numPages, room) && !stopped(); n++) {
      const page = await pdf.getPage(n)
      const size = page.getViewport({ scale: 1 })
      const scale = LONG_SIDE / Math.max(size.width, size.height)
      pages.push(await toPage(size.width * scale, size.height * scale, n === 1 ? title : undefined, (canvas, _, offsetY) =>
        page.render({ canvas, viewport: page.getViewport({ scale, offsetY }), intent: 'print' }).promise))
      page.cleanup()
    }
    return pdf.numPages
  } finally { void task.destroy() }
}

async function photoPage(file: File, title: string) {
  const url = URL.createObjectURL(file)
  try {
    const photo = new Image()
    photo.src = url
    await photo.decode() // Not every browser can show every photo, such as an iPhone's HEIC.
    const scale = Math.min(1, LONG_SIDE / Math.max(photo.naturalWidth, photo.naturalHeight))
    const [w, h] = [photo.naturalWidth * scale, photo.naturalHeight * scale]
    return await toPage(w, h, title, (_, c, top) => c.drawImage(photo, 0, top, w, h))
  } finally { URL.revokeObjectURL(url) }
}

// Every file in order. One that won't open is named in `missing`, and the rest still go in.
export async function filePages(docs: Doc[], onNext: (n: number) => void, stopped: () => boolean) {
  const pages: Page[] = []
  const missing: string[] = []
  for (const [n, d] of docs.entries()) {
    if (stopped()) break
    onNext(n + 1)
    const before = pages.length
    try {
      const file = pages.length < MOST && d.path && d.mime_type ? await download(d.path, d.mime_type, d.title) : null
      if (!file) throw new Error('No file')
      if (file.type !== 'application/pdf') pages.push(await photoPage(file, d.title))
      else {
        const room = MOST - pages.length
        if (await addPdf(file, d.title, room, pages, stopped) > room) missing.push(`the rest of ${d.title}`)
      }
    } catch {
      missing.push(pages.length > before ? `the rest of ${d.title}` : d.title)
    }
  }
  return { pages, missing }
}
