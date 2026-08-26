import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import App from './App'

gsap.registerPlugin(useGSAP)
;(globalThis as { __pfloorEnc?: number }).__pfloorEnc = 1

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
