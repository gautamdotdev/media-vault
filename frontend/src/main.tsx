import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { NetworkStatusProvider } from '@/components/NetworkStatusProvider'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <NetworkStatusProvider>
        <App />
      </NetworkStatusProvider>
    </BrowserRouter>
  </StrictMode>,
)

