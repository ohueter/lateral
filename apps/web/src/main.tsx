import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@lateral/web/index.css'
import App from '@lateral/web/app'
import { initTheme } from "@lateral/editor/ui/theme"

initTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
