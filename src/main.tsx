import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './App'
import { BASE } from './base'
import { UpdateBar } from './UpdateBar'
import { watchForUpdates } from './updates'
import './styles.css'

// GitHub Pages can't forbid framing by header, so refuse to run inside another site.
if (window.self !== window.top) throw new Error('Tripboard does not run inside a frame.')

// iPhones can ignore the page's own no-zoom setting. The map zooms by itself, without this event.
document.addEventListener('gesturestart', (e) => e.preventDefault())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={BASE}>
      <App />
    </BrowserRouter>
    <UpdateBar />
  </StrictMode>,
)

// Lets the app open without a connection. It stores the app's own files, never trip data.
if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register(`${BASE}/sw.js`).catch(() => {})
watchForUpdates()
