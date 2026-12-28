import { copyFileSync, cpSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// GitHub Pages can't send security headers, so the policy ships inside index.html.
// Allow a new outside service here, and only the directive it needs.
function contentSecurityPolicy(supabaseUrl: string): Plugin {
  const live = supabaseUrl.replace(/^http/, 'ws')
  const policy = {
    'default-src': ["'none'"],
    'script-src': ["'self'"],
    'style-src': ["'self'"],
    // Photos of destinations.
    'img-src': ["'self'", 'data:', 'blob:', 'https://thumb.wikimedia.org', 'https://upload.wikimedia.org'],
    'font-src': ["'self'"],
    // Map tiles, place search and photo search. None needs a key.
    'connect-src': ["'self'", supabaseUrl, live, 'https://tiles.openfreemap.org', 'https://photon.komoot.io', 'https://nominatim.openstreetmap.org', 'https://commons.wikimedia.org'],
    'manifest-src': ["'self'"],
    'worker-src': ["'self'"],
    'base-uri': ["'none'"],
    'form-action': ["'self'"],
  }
  const content = Object.entries(policy).map(([k, v]) => [k, ...v].join(' ').trim()).join('; ')
  return {
    name: 'content-security-policy',
    apply: 'build', // the dev server needs inline scripts
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content }, injectTo: 'head-prepend' },
    ],
  }
}

// GitHub Pages has no rewrites. 404.html makes deep links load the app, and
// join.html lets invite links open without a 404 status.
function pagesFallback(): Plugin {
  let dist = ''
  return {
    name: 'pages-fallback',
    apply: 'build',
    configResolved: (config) => { dist = resolve(config.root, config.build.outDir) },
    closeBundle: () => {
      for (const page of ['404.html', 'join.html']) copyFileSync(resolve(dist, 'index.html'), resolve(dist, page))
    },
  }
}

// Fonts and image decoders that PDF.js fetches only when a PDF needs them. Used for the PDF of saved documents.
function pdfParts(): Plugin {
  let dist = ''
  return {
    name: 'pdf-parts',
    apply: 'build',
    configResolved: (config) => { dist = resolve(config.root, config.build.outDir) },
    closeBundle: () => {
      for (const part of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) cpSync(resolve('node_modules/pdfjs-dist', part), resolve(dist, 'pdf', part), {
        recursive: true, filter: (file) => !file.includes('quickjs'), // that one runs scripts inside PDFs, which we never do
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  return {
    base: '/tripboard/',
    plugins: [react(), contentSecurityPolicy(env.VITE_SUPABASE_URL ?? ''), pagesFallback(), pdfParts()],
  }
})
