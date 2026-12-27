import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './App'
import { BASE } from './base'
import './styles.css'

// GitHub Pages can't forbid framing by header, so refuse to run inside another site.
if (window.self !== window.top) throw new Error('Tripboard does not run inside a frame.')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={BASE}>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
