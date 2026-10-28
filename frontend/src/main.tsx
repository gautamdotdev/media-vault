import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { NetworkStatusProvider } from '@/components/NetworkStatusProvider'
import './pwa'
import './index.css'

const App = lazy(() => import('./App.tsx'))
const AdminApp = lazy(() => import('./admin/AdminApp'))

const isAdminRoute =
  window.location.pathname === '/admin' || window.location.pathname.startsWith('/admin/')

function BootScreen({ label }: { label: string }) {
  return (
    <div className="h-screen flex items-center justify-center bg-vault-bg text-vault-text">
      <div className="flex flex-col items-center gap-4">
        <div className="w-12 h-12 border-2 border-vault-accent border-t-transparent rounded-full animate-spin"></div>
        <p className="text-sm font-medium tracking-widest uppercase opacity-50">{label}</p>
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      {isAdminRoute ? (
        <Suspense fallback={<BootScreen label="Opening Admin Console..." />}>
          <AdminApp />
        </Suspense>
      ) : (
        <NetworkStatusProvider>
          <Suspense fallback={<BootScreen label="Opening Vaults..." />}>
            <App />
          </Suspense>
        </NetworkStatusProvider>
      )}
    </BrowserRouter>
  </StrictMode>,
)
