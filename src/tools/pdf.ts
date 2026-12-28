// Writes a PDF on the device, with no server and no library. Each page is one picture, drawn
// on a canvas, so it uses the phone's own fonts and shows any language or emoji. The cost:
// text can't be selected. Links still work, because they are laid over the picture.

export type Link = { url: string; x: number; y: number; width: number; height: number }
// The size and links are in points (72 to an inch), measured from the top left.
export type Page = { picture: Blob; pixels: [number, number]; width: number; height: number; links: Link[] }

// Letters outside plain ASCII, brackets and slashes can't break out of a hex string.
const hex = (text: string) => `<FEFF${Array.from({ length: text.length }, (_, n) => text.charCodeAt(n).toString(16).padStart(4, '0')).join('')}>`
const hexUrl = (url: string) => `<${[...new TextEncoder().encode(url)].map((b) => b.toString(16).padStart(2, '0')).join('')}>`
const num = (n: number) => String(Math.round(n * 100) / 100)
// The rest, such as javascript: links, never gets in.
const safe = (url: string) => URL.canParse(url) && /^https?:$/.test(new URL(url).protocol)

export function writePdf(pages: Page[], title: string, name: string) {
  const parts: BlobPart[] = []
  const at: number[] = []
  let length = 0
  const add = (part: string | Blob) => { parts.push(part); length += typeof part === 'string' ? part.length : part.size }
  // Everything written as text is plain ASCII, so one letter is one byte.
  const object = (n: number, ...body: (string | Blob)[]) => { at[n] = length; add(`${n} 0 obj\n`); body.forEach(add); add('\nendobj\n') }
  const own = (n: number) => 4 + n * 3 // Three objects for each page.

  add('%PDF-1.4\n')
  object(1, '<</Type/Catalog/Pages 2 0 R/ViewerPreferences<</DisplayDocTitle true>>>>')
  object(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, n) => `${own(n)} 0 R`).join(' ')}]>>`)
  object(3, `<</Title${hex(title)}>>`)
  pages.forEach((p, n) => {
    const links = p.links.filter((l) => safe(l.url)).map((l) => `<</Type/Annot/Subtype/Link/Border[0 0 0]/Rect[${[l.x, p.height - l.y - l.height, l.x + l.width, p.height - l.y].map(num).join(' ')}]/A<</S/URI/URI${hexUrl(new URL(l.url).href)}>>>>`)
    const draw = `q ${num(p.width)} 0 0 ${num(p.height)} 0 0 cm /P Do Q`
    object(own(n), `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${num(p.width)} ${num(p.height)}]/Contents ${own(n) + 1} 0 R/Resources<</XObject<</P ${own(n) + 2} 0 R>>>>/Annots[${links.join('')}]>>`)
    object(own(n) + 1, `<</Length ${draw.length}>>stream\n${draw}\nendstream`)
    object(own(n) + 2, `<</Type/XObject/Subtype/Image/Width ${p.pixels[0]}/Height ${p.pixels[1]}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${p.picture.size}>>stream\n`, p.picture, '\nendstream')
  })
  const table = length
  const count = own(pages.length)
  add(`xref\n0 ${count}\n0000000000 65535 f \n${at.slice(1).map((a) => `${String(a).padStart(10, '0')} 00000 n \n`).join('')}`)
  add(`trailer<</Size ${count}/Root 1 0 R/Info 3 0 R>>\nstartxref\n${table}\n%%EOF`)
  return new File(parts, `${name.replace(/[^\p{L}\p{N}._-]+/gu, ' ').trim() || 'trip'}.pdf`, { type: 'application/pdf' })
}

export async function toPicture(canvas: HTMLCanvasElement) {
  const picture = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', .9))
  canvas.width = canvas.height = 0 // Safari keeps the memory otherwise.
  if (!picture) throw new Error('The page could not be drawn')
  return picture
}

// US Letter in points. It also fits A4 when printed.
export const WIDTH = 612
export const HEIGHT = 792
export const EDGE = 46
export const INNER = WIDTH - 2 * EDGE
const BOTTOM = HEIGHT - 54
const SHARP = 3 // Pixels to a point: 216 an inch, still clear when zoomed in on a phone.

const BODY = '-apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", Roboto, sans-serif'
const DISPLAY = 'Gloock, Georgia, serif'
// Without it, such as offline, the names are set in Georgia.
export const loadFont = (text: string) => document.fonts.load('30px Gloock', text).catch(() => [])

export type Look = { size?: number; bold?: boolean; display?: boolean; color?: string; x?: number; width?: number; align?: 'left' | 'center' | 'right'; link?: string }
type Draw = (c: CanvasRenderingContext2D) => void

const letters = (word: string) => [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(word)].map((s) => s.segment)
// Lines that fit. A word too long for a line, or a language without spaces, breaks anywhere.
export function wrap(text: string, width: number, measure: (text: string) => number): string[] {
  return text.split(/\r?\n/).flatMap((row) => {
    const lines: string[] = []
    let line = ''
    for (const word of row.match(/\S+\s*|\s+/g) ?? []) {
      if (measure((line + word).trimEnd()) <= width) { line += word; continue }
      if (line.trim()) { lines.push(line.trimEnd()); line = '' }
      if (measure(word.trimEnd()) <= width) { line = word; continue }
      for (const letter of letters(word)) {
        if (line && measure((line + letter).trimEnd()) > width) { lines.push(line); line = '' }
        line += letter
      }
    }
    return [...lines, line.trimEnd()]
  })
}

// Pages filled from the top down. `y` is where the next thing goes. Drawing waits for
// `render`, which keeps only one page in memory at a time.
export class Paper {
  y = 0
  private sheets: { draws: Draw[]; links: Link[] }[] = []
  private ruler = document.createElement('canvas').getContext('2d')!
  constructor() { this.turn() }

  turn() { this.sheets.push({ draws: [], links: [] }); this.y = EDGE }
  // Starts a new page when this much doesn't fit. Something taller than a page just flows on.
  room(height: number) { if (this.y + height > BOTTOM && height < BOTTOM - EDGE && this.y > EDGE) this.turn() }
  draw(draw: Draw) { this.sheets.at(-1)!.draws.push(draw) }

  private lines(text: string, { size = 11, bold, display, width = INNER }: Look) {
    const font = `${bold ? 600 : 400} ${size}px ${display ? DISPLAY : BODY}`
    this.ruler.font = font
    return { font, step: size * (display ? 1.15 : 1.36), lines: wrap(text, width, (t) => this.ruler.measureText(t).width) }
  }
  height(text: string, look: Look = {}) { const { lines, step } = this.lines(text, look); return lines.length * step }
  text(text: string, look: Look = {}) {
    const { size = 11, x = EDGE, width = INNER, align = 'left', color = '#0e1a1e', link } = look
    const { font, step, lines } = this.lines(text, look)
    const from = align === 'left' ? x : align === 'right' ? x + width : x + width / 2
    for (const line of lines) {
      if (this.y + step > BOTTOM) this.turn()
      const base = this.y + step / 2 + size * .35
      this.draw((c) => { c.font = font; c.fillStyle = color; c.textAlign = align; c.fillText(line, from, base) })
      if (link) this.sheets.at(-1)!.links.push({ url: link, x, y: this.y, width, height: step })
      this.y += step
    }
  }
  rule(color = '#d5dcdd') { const y = this.y; this.draw((c) => { c.fillStyle = color; c.fillRect(EDGE, y, INNER, .75) }) }
  // Fills the box and crops the rest, like the photos on screen.
  photo(image: HTMLImageElement, x: number, y: number, width: number, height: number) {
    this.draw((c) => {
      const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight)
      const [w, h] = [width / scale, height / scale]
      c.drawImage(image, (image.naturalWidth - w) / 2, (image.naturalHeight - h) / 2, w, h, x, y, width, height)
    })
  }

  // `foot` goes at the bottom of every page after the first `skip`.
  async render(foot: string, skip = 0): Promise<Page[]> {
    const pages: Page[] = []
    const { lines, font } = this.lines(foot, { size: 8, width: INNER - 60 })
    for (const [n, { draws, links }] of this.sheets.entries()) {
      const canvas = document.createElement('canvas')
      const pixels: [number, number] = [canvas.width, canvas.height] = [WIDTH * SHARP, HEIGHT * SHARP]
      const c = canvas.getContext('2d')!
      c.scale(SHARP, SHARP)
      c.fillStyle = '#fff'
      c.fillRect(0, 0, WIDTH, HEIGHT)
      c.imageSmoothingQuality = 'high'
      if (n >= skip) {
        c.font = font; c.fillStyle = '#626c6f'
        c.fillText(lines[0]!, EDGE, HEIGHT - 28)
        c.textAlign = 'right'
        c.fillText(`${n + 1} of ${this.sheets.length}`, WIDTH - EDGE, HEIGHT - 28)
      }
      for (const draw of draws) { c.save(); draw(c); c.restore() }
      pages.push({ picture: await toPicture(canvas), pixels, width: WIDTH, height: HEIGHT, links })
    }
    return pages
  }
}
