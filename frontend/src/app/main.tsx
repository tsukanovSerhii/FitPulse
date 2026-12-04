import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Provider } from 'react-redux'
import { store } from './store/store'
import '@fontsource-variable/manrope/wght.css'
import '@fontsource-variable/oswald/wght.css'
import '@fontsource-variable/jetbrains-mono/wght.css'
import './styles/index.css'
import { App } from './App'
import { registerServiceWorker } from './pwa/registerServiceWorker'
import { installErrorReporting } from '@/shared/lib/errorReporter'
import { setTransport } from '@/shared/api/http'
import { restoreSession } from '@/features/auth/model'
import { startSync, startSyncTimers } from './store/syncListeners'
import { preloadLikelyPages, preloadRoute } from './router/pages'

installErrorReporting()

// The frontend-only demo answers /api/* in the browser. Read inline so other builds drop the chunk
if (import.meta.env.VITE_DEMO === 'true') setTransport(async (path, init) => (await import('./demo/demoServer')).handleDemoRequest(path, init))

// The cached user shows at once; the server confirms the session in the background
store.dispatch(restoreSession()).then((action) => {
  if (action.payload !== 'offline') return
  window.addEventListener('online', () => void store.dispatch(restoreSession()), { once: true })
})

const signedIn = Boolean(store.getState().auth.user)
// The first render waits for the page's chunk (already fetching through the preload links), so it
// shows the page itself, not an empty fallback that React keeps for at least 300 ms. A slow or failed
// download renders anyway: the page then suspends or reports the error as usual
const firstPage = Promise.race([preloadRoute(window.location.pathname, signedIn), new Promise((resolve) => setTimeout(resolve, 3000))])
void firstPage
  .catch(() => {})
  .then(() => {
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <Provider store={store}>
          <App />
        </Provider>
      </StrictMode>,
    )
    preloadLikelyPages(signedIn)
  })

registerServiceWorker()
startSync()
startSyncTimers(store)
