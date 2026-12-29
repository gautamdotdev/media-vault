import { Suspense, lazy } from 'react'
import { useLocation } from 'react-router-dom'
import { NetworkStatusProvider } from '@/components/NetworkStatusProvider'
import { VaultGridSkeleton } from '@/components/vault/Skeletons'

export const App = lazy(() => import('./App.tsx'))
export const AdminApp = lazy(() => import('./admin/AdminApp'))

export function BootScreen() {
  return (
    <div className="flex h-dvh-app w-full items-center justify-center bg-vault-bg text-vault-text">
      <div className="w-full max-w-5xl">
        <VaultGridSkeleton count={4} />
      </div>
    </div>
  )
}

export default function AppShell() {
  const { pathname } = useLocation()
  const isAdminRoute = pathname === '/admin' || pathname.startsWith('/admin/')

  return isAdminRoute ? (
    <Suspense fallback={<BootScreen />}>
      <AdminApp />
    </Suspense>
  ) : (
    <NetworkStatusProvider>
      <Suspense fallback={<BootScreen />}>
        <App />
      </Suspense>
    </NetworkStatusProvider>
  )
}
