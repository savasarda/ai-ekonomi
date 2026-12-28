import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { AuthProvider } from './contexts/AuthContext.jsx'
import { registerSW } from 'virtual:pwa-register'

registerSW({
  immediate: true,
  onNeedRefresh() {
    window.location.reload()
  },
  onOfflineReady() {}
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AuthProvider>
      <Suspense fallback={
        <div role="status" className="grid min-h-dvh place-items-center">
          <span className="size-8 animate-spin rounded-full border-4 border-indigo-200 border-t-indigo-600" />
        </div>
      }>
        <App />
      </Suspense>
    </AuthProvider>
  </StrictMode>,
)
