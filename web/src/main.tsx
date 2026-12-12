import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './display'
import { Gate } from './Gate.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Gate />
  </StrictMode>,
)
