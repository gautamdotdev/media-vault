import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { NetworkStatusProvider } from '@/components/NetworkStatusProvider'
import { installAppFeel } from '@/lib/appFeel'
import './pwa'
import './index.css'

installAppFeel()

const App = lazy(() => import('./App.tsx'))
const AdminApp = lazy(() => import('./admin/AdminApp'))

const isAdminRoute =
  window.location.pathname === '/admin' || window.location.pathname.startsWith('/admin/')

function BootScreen({ label }: { label: string }) {
  return (
    <div className="flex h-dvh-app items-center justify-center bg-vault-bg text-vault-text">
      <div className="flex flex-col items-center gap-4">
        <div className="h-12 w-12 animate-spin rounded-full border-2 border-vault-accent border-t-transparent"></div>
        <p className="text-sm font-medium uppercase tracking-widest opacity-50">{label}</p>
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
