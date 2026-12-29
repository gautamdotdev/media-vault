import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { NetworkStatusProvider } from '@/components/NetworkStatusProvider'
import { VaultGridSkeleton } from '@/components/vault/Skeletons'
import { installAppFeel } from '@/lib/appFeel'
import './pwa'
import './index.css'

installAppFeel()

const App = lazy(() => import('./App.tsx'))
const AdminApp = lazy(() => import('./admin/AdminApp'))

const isAdminRoute =
  window.location.pathname === '/admin' || window.location.pathname.startsWith('/admin/')

function BootScreen() {
  return (
    <div className="flex h-dvh-app w-full items-center justify-center bg-vault-bg text-vault-text">
      <div className="w-full max-w-5xl">
        <VaultGridSkeleton count={4} />
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      {isAdminRoute ? (
        <Suspense fallback={<BootScreen />}>
          <AdminApp />
        </Suspense>
      ) : (
        <NetworkStatusProvider>
          <Suspense fallback={<BootScreen />}>
            <App />
          </Suspense>
        </NetworkStatusProvider>
      )}
    </BrowserRouter>
  </StrictMode>,
)
