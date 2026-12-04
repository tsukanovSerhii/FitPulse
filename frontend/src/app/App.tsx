import { BrowserRouter } from 'react-router-dom'
import { ErrorBoundary, ErrorScreen } from '@/shared/ui'
import { LoadingIndicator } from './layout/LoadingIndicator'
import { DataInitializer } from './providers/DataInitializer'
import { ThemedToaster } from './providers/ThemedToaster'
import { AppRoutes } from './router/AppRoutes'

export function App() {
  return (
    <>
      {/* Outside the boundary: a crash still dismisses the start screen */}
      <LoadingIndicator />
      <ErrorBoundary fallback={({ error }) => <ErrorScreen error={error} fullScreen />}>
        <BrowserRouter>
          <DataInitializer>
            <AppRoutes />
            <ThemedToaster />
          </DataInitializer>
        </BrowserRouter>
      </ErrorBoundary>
    </>
  )
}
